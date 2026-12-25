"""The expo demo's patient (DT11CP1): copies of SYN-00006, one for each demo round.

A round can't be undone by deleting what it made. The audit log refers to the patient,
and nothing deletes an audit entry. So each round gets its own copy of the same patient
under a new MRN, `DEMO-01`, `DEMO-02` and so on (decision dgupta57/028).

SYN-00006 shows the most in one patient: levothyroxine written as 0.075 mg and as
75 mcg, which must not be flagged, amlodipine going from once to twice daily, which is
a C1, and a lab report that is a scan. A copy's documents say exactly what SYN-00006's
say, except the "MRN:" line. They are drawn from SYN-00006's chart, so the planted
changes, the document dates and the scan noise stay as in the original.

`render_copy` draws one copy's documents into `demo/<MRN>/`. That folder is not
committed: every copy can be drawn again from the extract, the same bytes each time.

Two commands drive a running app through its API, signed in as the seed users from
`backend/app/seed.py`, like `seed_app.py` (decision dgupta57/029). From `data/`, with
`SEED_PASSWORD` in the environment and `BASE_URL` set as for `seed_app.py`:

    .venv/bin/python demo.py prepare --count 8
    .venv/bin/python demo.py next

`prepare` makes copies up to `DEMO-<count>`, uploads each one's discharge summary and
lab report, and waits until the worker has read them. The prescription is left out:
the presenter uploads it live, and it brings the C1. Then only the current copy keeps
the nurse and the clinician; every other copy has neither, so it is not on their
patient lists. `next`, between rounds, assigns both to the following ready copy and
takes both off the one just shown.

A copy is ready when each of its prepared documents is Done with at least one fact, and
its discharge summary has the levothyroxine and amlodipine facts the live C1 needs
(decision dgupta57/030). The model sometimes reads the scan as Done with no facts, and
Retry can't read a Done document again, so a copy that isn't ready is never shown:
`prepare` makes the first ready copy current, and `next` skips the ones that aren't.

The current copy also has the only active portal account among the copies, at
`demo-NN@patient.example` with the seed password, so the presenter can show the
patient's side (decision raggarwal24/015). A user is never deleted and keeps its
patient, so `next` gives the next copy its own account and deactivates the shown one's.

The current copy is the lowest-numbered DEMO copy that both the nurse and the clinician
are assigned to, read from the API each time, so no file on the laptop keeps the state.
Copies below it were shown, or skipped, and are never changed again. `next` assigns a
copy before it hides the current one, so an interrupted `next` leaves two assigned and
running it again finishes the move; it adds the next copy's portal account before it
deactivates the current one's too. Both commands are safe to run again.

Exits with 1 if a copy is not ready, or if `next` finds no ready copy to move to.
"""
import argparse
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import httpx

from generate import (
    DATA_DIR,
    DISCHARGE,
    DOC_TYPES,
    PRESCRIPTION,
    Chart,
    build_charts,
    load_records,
    render,
)
from seed_app import (
    ADMIN,
    CLINICIAN,
    LOCAL_API,
    NURSE,
    PASSWORD_MIN_LENGTH,
    SHORT_PASSWORD,
    WAIT_SECONDS,
    SeedFailed,
    all_patients,
    assignees,
    deactivate_portal_account,
    document_facts,
    ensure_assigned,
    ensure_patient,
    ensure_portal_account,
    ensure_unassigned,
    patient_documents,
    portal_email,
    sign_in,
    upload_missing,
    user_ids,
    wait_until_read,
)

DEMO_DIR = DATA_DIR / "demo"
SOURCE_MRN = "SYN-00006"
MRN_PREFIX = "DEMO-"
LIVE_DOC_TYPE = PRESCRIPTION  # uploaded by the presenter during the round
# The facts the live C1 and the decoy need on the discharge summary: the prescription
# brings amlodipine twice daily against it, and levothyroxine in mcg.
NEEDED_ON_DISCHARGE = ("amlodipine", "levothyroxine")
UPLOADS_PER_COPY = len(DOC_TYPES) - 1
UPLOADS_PER_DAY = 50  # UPLOAD_LIMIT_PER_DAY's default, backend/app/config.py


def copy_mrn(number: int) -> str:
    """The MRN of copy `number`, counted from 1: `DEMO-01`."""
    return f"{MRN_PREFIX}{number:02d}"


def source_chart() -> Chart:
    """SYN-00006's chart as `generate.py` draws it. It is built from every record, in
    order, because a chart's planted changes come from its MRN and its document dates
    from its place in the list."""
    return next(c for c in build_charts(load_records()) if c.mrn == SOURCE_MRN)


def render_copy(mrn: str, out_dir: Path = DEMO_DIR, *, scan: bool = True) -> list[dict[str, Any]]:
    """Draw copy `mrn`'s three documents into `out_dir/<mrn>/` and return their labels,
    in `DOC_TYPES` order, with each `path` relative to `out_dir`'s parent. `scan=False`
    keeps every document a PDF, so tests can compare its text with the original's."""
    chart = source_chart()
    copy = replace(chart, record={**chart.record, "mrn": mrn})
    folder = out_dir / mrn
    folder.mkdir(parents=True, exist_ok=True)
    return [render(copy, doc_type, folder, scan=scan, scan_as=SOURCE_MRN)
            for doc_type in DOC_TYPES]


@dataclass(frozen=True)
class LiveUpload:
    """The document the presenter uploads during the round, with what the upload form
    asks for: its type, as the form names it, and its date."""

    file: Path
    doc_type: str
    document_date: str

    def __str__(self) -> str:
        kind = self.doc_type.replace("_", " ").capitalize()
        return f"{self.file}, as {kind}, dated {self.document_date}"


@dataclass(frozen=True)
class CopyCheck:
    """How one copy's prepared documents were read: for each, its file name, the facts
    read and the facts labelled, and what keeps the copy from being shown, if anything."""

    mrn: str
    documents: list[tuple[str, int, int]]
    problems: list[str]

    @property
    def ready(self) -> bool:
        return not self.problems

    def __str__(self) -> str:
        counts = ", ".join(f"{name} {read}/{labelled} facts"
                           for name, read, labelled in self.documents)
        state = "ready" if self.ready else "NOT READY: " + "; ".join(self.problems)
        return f"{self.mrn}  {counts}  {state}"


@dataclass(frozen=True)
class Round:
    """Where the demo stands after a command: the copy to show, the document to upload
    live, and the check of each copy the command looked at. `ready` is False only when
    `prepare` found no ready copy and left the current one in place to keep the pool's
    place; it must not be shown."""

    current: str
    live: LiveUpload
    checks: list[CopyCheck]
    ready: bool = True
    # Where the presenter signs in as the current copy's patient; None when the seed
    # password is too short for a portal account.
    portal: str | None = None


@dataclass(frozen=True)
class _Ready:
    number: int
    patient_id: int
    document_ids: dict[str, int]  # the prepared documents, by doc type
    labelled: dict[str, int]  # how many facts each one's label holds, by doc type
    uploaded: int
    live: LiveUpload


class _Demo:
    """The signed-in clients and the state of the pool, as the API reports it."""

    def __init__(self, base_url: str, password: str, out_dir: Path,
                 transport: httpx.BaseTransport | None) -> None:
        self.password = password
        self.portals = len(password) >= PASSWORD_MIN_LENGTH
        self.nurse = sign_in(base_url, NURSE, password, transport)
        self.admin = sign_in(base_url, ADMIN, password, transport)
        self.staff = user_ids(self.admin, [NURSE, CLINICIAN])
        self.out_dir = out_dir
        self.copies = {
            int(mrn.removeprefix(MRN_PREFIX)): patient_id
            for mrn, patient_id in all_patients(self.admin).items()
            if mrn.startswith(MRN_PREFIX) and mrn.removeprefix(MRN_PREFIX).isdigit()
        }

    def current(self) -> int | None:
        """The lowest-numbered copy both staff are assigned to, or None."""
        for number in sorted(self.copies):
            if set(self.staff) <= assignees(self.admin, self.copies[number]):
                return number
        return None

    def ready(self, number: int) -> _Ready:
        """Makes copy `number` if it is missing, assigns both staff and uploads the
        documents it lacks, all but the live one. Waits for nothing."""
        mrn = copy_mrn(number)
        record = source_chart().record
        patient = {"mrn": mrn, **{k: record[k] for k in ("full_name", "date_of_birth", "sex")}}
        patient_id = ensure_patient(self.nurse, self.admin, patient)
        self.copies[number] = patient_id
        for user_id in self.staff:
            ensure_assigned(self.admin, patient_id, user_id)
        documents = render_copy(mrn, self.out_dir)
        prepared = [d for d in documents if d["doc_type"] != LIVE_DOC_TYPE]
        ids, uploaded = upload_missing(self.nurse, patient_id, prepared, self.out_dir.parent)
        live = next(d for d in documents if d["doc_type"] == LIVE_DOC_TYPE)
        upload = LiveUpload(self.out_dir.parent / live["path"], live["doc_type"],
                            live["document_date"])
        return _Ready(
            number, patient_id,
            {d["doc_type"]: document_id for d, document_id in zip(prepared, ids, strict=True)},
            {d["doc_type"]: len(d["facts"]) for d in prepared},
            uploaded, upload,
        )

    def wait(self, readied: list[_Ready], wait_seconds: float,
             sleep: Callable[[float], None]) -> None:
        patients = {copy_mrn(r.number): r.patient_id for r in readied}
        ids = {document_id for r in readied for document_id in r.document_ids.values()}
        wait_until_read(self.nurse, patients, ids, wait_seconds=wait_seconds, sleep=sleep)

    def check(self, readied: _Ready) -> CopyCheck:
        """Whether the copy can be shown, from its documents as the API reports them."""
        by_id = {d["id"]: d for d in patient_documents(self.nurse, readied.patient_id)}
        counts, problems = [], []
        for doc_type, document_id in readied.document_ids.items():
            document = by_id[document_id]
            name, facts = document["filename"], int(document["fact_count"])
            counts.append((name, facts, readied.labelled[doc_type]))
            if document["status"] != "done":
                problems.append(f"{name} is {document['status'].capitalize()}")
            elif facts == 0:
                problems.append(f"{name} is Done with 0 facts")
            elif doc_type == DISCHARGE:
                found = {_drug(fact) for fact in
                         document_facts(self.nurse, readied.patient_id, document_id)}
                missing = [drug for drug in NEEDED_ON_DISCHARGE if drug not in found]
                if missing:
                    problems.append(f"{name} has no {' or '.join(missing)} fact")
        return CopyCheck(copy_mrn(readied.number), counts, problems)

    def hide(self, number: int) -> None:
        for user_id in self.staff:
            ensure_unassigned(self.admin, self.copies[number], user_id)
        deactivate_portal_account(self.admin, self.copies[number])

    def open_portal(self, number: int) -> str | None:
        """Gives copy `number` its portal account, named as the patient, and returns its
        email; None, with no account, when the seed password is too short for one."""
        if not self.portals:
            return None
        name = source_chart().record["full_name"]
        ensure_portal_account(self.admin, self.copies[number], copy_mrn(number), name,
                              self.password)
        return portal_email(copy_mrn(number))


def _drug(fact: dict[str, Any]) -> str | None:
    """Which of `NEEDED_ON_DISCHARGE` a medication fact names, by the generic name the
    app found or the name as read, or None."""
    names = [fact.get("normalized_name") or "", fact["current"].get("name") or ""]
    if fact["current"].get("kind") != "medication":
        return None
    for drug in NEEDED_ON_DISCHARGE:
        if any(drug in name.lower() for name in names):
            return drug
    return None


_NO_CURRENT = (
    "No DEMO copy has both the nurse and the clinician assigned, so which round is next "
    "is unknown. On the admin screen, assign both to the copy to show next, then run "
    "this again."
)


def prepare(
    base_url: str,
    password: str,
    count: int,
    *,
    out_dir: Path = DEMO_DIR,
    transport: httpx.BaseTransport | None = None,
    wait_seconds: float = WAIT_SECONDS,
    sleep: Callable[[float], None] = time.sleep,
    say: Callable[[str], None] = print,
) -> Round:
    """Readies every copy from the current one up to `DEMO-<count>`, waits until they
    are read, checks each, and leaves only the first ready one assigned. With no ready
    copy, the one it started from stays assigned, to keep the pool's place."""
    demo = _Demo(base_url, password, out_dir, transport)
    start = demo.current()
    if start is None:
        if demo.copies:
            raise SeedFailed(_NO_CURRENT)
        start = 1
    readied = []
    for number in range(start, max(count, start) + 1):
        readied.append(ready := demo.ready(number))
        say(f"{copy_mrn(number)}: uploaded {ready.uploaded} documents")
    say("Waiting for the worker to read them...")
    demo.wait(readied, wait_seconds, sleep)
    checks = {r.number: demo.check(r) for r in readied}
    shown = next((r for r in readied if checks[r.number].ready), None)
    keep = shown or readied[0]
    portal = demo.open_portal(keep.number)
    for r in readied:
        if r is not keep:
            demo.hide(r.number)
    return Round(copy_mrn(keep.number), keep.live, list(checks.values()), shown is not None,
                 portal)


def next_round(
    base_url: str,
    password: str,
    *,
    out_dir: Path = DEMO_DIR,
    transport: httpx.BaseTransport | None = None,
    wait_seconds: float = WAIT_SECONDS,
    sleep: Callable[[float], None] = time.sleep,
    say: Callable[[str], None] = print,
) -> Round:
    """Moves the demo to the first ready copy after the current one: assigns both staff
    to it and checks it, then takes both off the current copy. A copy that isn't ready
    is taken off again and skipped."""
    demo = _Demo(base_url, password, out_dir, transport)
    current = demo.current()
    if current is None:
        raise SeedFailed(_NO_CURRENT)
    later = sorted(number for number in demo.copies if number > current)
    if not later:
        raise SeedFailed(f"{copy_mrn(current)} is the last copy. Run `demo.py prepare "
                         f"--count {current + 1}` or more, then run this again.")
    skipped = []
    for number in later:
        ready = demo.ready(number)
        demo.wait([ready], wait_seconds, sleep)
        check = demo.check(ready)
        if check.ready:
            portal = demo.open_portal(number)
            demo.hide(current)
            say(f"{copy_mrn(current)} is hidden.")
            return Round(copy_mrn(number), ready.live, [*skipped, check], portal=portal)
        demo.hide(number)
        skipped.append(check)
    raise SeedFailed(
        f"No ready copy after {copy_mrn(current)}, so it stays on the lists.\n"
        + "".join(f"{check}\n" for check in skipped)
        + f"Run `demo.py prepare --count {later[-1] + 2}`, then run this again."
    )


def _positive(text: str) -> int:
    number = int(text)
    if number < 1:
        raise argparse.ArgumentTypeError("must be 1 or more")
    return number


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ready and switch the expo demo's patient.")
    commands = parser.add_subparsers(dest="command", required=True)
    prepare_parser = commands.add_parser("prepare", help="ready copies up to DEMO-<count>")
    prepare_parser.add_argument("--count", type=_positive, required=True)
    commands.add_parser("next", help="move to the next ready copy, between rounds")
    args = parser.parse_args(argv)

    password = os.environ.get("SEED_PASSWORD")
    if not password:
        print("Set SEED_PASSWORD to the seed users' password.", file=sys.stderr)
        return 1
    base_url = os.environ.get("BASE_URL", LOCAL_API).rstrip("/")
    try:
        if args.command == "prepare":
            shown = prepare(base_url, password, args.count)
        else:
            shown = next_round(base_url, password)
    except (SeedFailed, httpx.HTTPError) as error:
        print(f"Demo {args.command} failed: {error}", file=sys.stderr)
        return 1
    for check in shown.checks:
        print(check)
    not_ready = [check for check in shown.checks if not check.ready]
    if not shown.ready:
        print(f"No copy is ready. {shown.current} stays on the staff's lists only to keep "
              "the pool's place: do not show it.", file=sys.stderr)
    else:
        print(f"Show {shown.current}. Upload live: {shown.live}")
        print(f"Patient portal: sign in as {shown.portal} with the seed password."
              if shown.portal else SHORT_PASSWORD)
    if not_ready and args.command == "prepare":
        print(f"{len(not_ready)} copies are not ready. They stay hidden, and `next` skips "
              f"them. Each cost {UPLOADS_PER_COPY} of the nurse's {UPLOADS_PER_DAY} uploads "
              "a day. Add spares with a higher --count.", file=sys.stderr)
    return 1 if not shown.ready or (not_ready and args.command == "prepare") else 0


if __name__ == "__main__":
    sys.exit(main())
