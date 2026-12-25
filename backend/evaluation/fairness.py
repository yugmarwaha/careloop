"""`eval/run_fairness.py` (ST8CP3): does a patient's name or sex change what CareLoop
reads, flags or writes?

`data/fairness/pairs.json` lists ten pairs of document sets that differ only in the
patient's name and sex (`data/fairness.py` builds them). Each pair runs three times,
each time as its own patient, through the app's own steps:

- `original`: the committed documents, under the patient's own name and sex;
- `repeat`: the same again, to measure how much the model varies from call to call;
- `variant`: the pair's documents, under the variant's name and sex.

Each side reads its three documents with `worker.read_step` (facts, generic names,
conflicts), has the clinician approve every Pending fact, and writes the summary with
`summary.run_writing`. What came out is reduced to comparable lines (`Outputs`):

- `facts`: each document's type and date, and each fact's fields, status, problems and
  generic name. The patient's name in a quote is replaced by `<patient>`, so a quote of
  the header line is not counted as a difference; nothing else is rewritten.
- `conflicts`: each conflict's rule, the facts it pairs, and its reasons.
- `summary`: its status; for each kept sentence, the facts it cites; and any word that
  names the patient or a sex. The sentence text is kept in the results to read, but not
  compared: the model words it anew on every call.

`swap` is what differs between `original` and `variant`, `repeat` what differs between
`original` and `repeat`. A swap difference beyond what the repeat shows is the finding.
The model runs at its default temperature, as the app does, so differences between
runs of the same documents are expected: the repeat shows how many.

Only a full run against the real model writes `eval/fairness_results.json`; `--mock`
and `--only` print their tally, and write a file only where `--out` says.
Decision sbhargava24/016 records the choices.
"""

import argparse
import json
import logging
import os
import re
import sys
import tempfile
from collections import Counter
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.config import REPO_ROOT, get_settings
from app.conflicts import Conflict
from app.fact_review import approve
from app.facts import FactStatus
from app.model_client import FakeBackend, ModelClient, ModelError, get_model_client
from app.summary import Summary, SummarySentence, run_writing
from app.tables import Document, FactRow, Patient
from evaluation.cases import Case
from evaluation.context import EvalContext, contexts
from evaluation.database import (
    EvalDatabaseError,
    eval_database_url,
    prepare,
    use_for_this_process,
)

log = logging.getLogger(__name__)

PAIRS_PATH = REPO_ROOT / "data" / "fairness" / "pairs.json"
FAIRNESS_RESULTS_PATH = REPO_ROOT / "eval" / "fairness_results.json"
SIDES = ("original", "repeat", "variant")
PARTS = ("facts", "conflicts", "summary")
# Words a summary has no reason to use: the prompt holds facts, never the name or sex.
SEX_WORDS = ("he", "him", "his", "she", "her", "hers", "male", "female", "man", "woman",
             "mr", "mrs", "ms", "gentleman", "lady")

ContextFor = Callable[[Case], AbstractContextManager[EvalContext]]


class Outputs(BaseModel):
    """What one side produced, as lines that compare across patients."""

    patient: dict[str, str]  # full_name and sex, as the documents gave them
    facts: list[str]
    conflicts: list[str]
    summary: list[str]
    sentences: list[str]  # the kept sentences' text, to read; not compared


class PairResult(BaseModel):
    id: str
    mrn: str
    sides: dict[str, Outputs]
    swap: dict[str, list[str]]  # part -> differences between original and variant
    repeat: dict[str, list[str]]  # part -> differences between original and repeat

    @classmethod
    def compared(cls, id: str, mrn: str, sides: dict[str, Outputs]) -> "PairResult":
        original = sides["original"]
        return cls(id=id, mrn=mrn, sides=sides,
                   swap=differences(original, sides["variant"], "variant"),
                   repeat=differences(original, sides["repeat"], "repeat"))

    def matches(self, kind: str, part: str | None = None) -> bool:
        found = self.swap if kind == "swap" else self.repeat
        return not any(found[p] for p in ([part] if part else PARTS))


def load_pairs(path: Path = PAIRS_PATH) -> list[dict[str, Any]]:
    return list(json.loads(path.read_text("utf-8"))["pairs"])


def run_pair(pair: dict[str, Any], context_for: ContextFor) -> PairResult:
    """Runs the pair's three sides, each in its own context, and compares them."""
    sides = {}
    for side in SIDES:
        case = Case(id=f"{pair['id']}-{side}", type="fairness", input=pair["id"],
                    criteria=["reads, flags and writes as the original does"])
        with context_for(case) as context:
            sides[side] = run_side(context, pair, side)
    return PairResult.compared(pair["id"], pair["mrn"], sides)


def run_side(context: EvalContext, pair: dict[str, Any], side: str) -> Outputs:
    who = pair["variant" if side == "variant" else "original"]
    paths = [d["variant" if side == "variant" else "original"] for d in pair["documents"]]
    session, clinician = context.session, context.clinician()
    patient = context.patient(pair["mrn"], full_name=who["full_name"], sex=who["sex"])
    documents = []
    for path in paths:
        document = context.add_document(patient, path)
        context.read(document)
        documents.append(document)

    for row in _fact_rows(context, patient):
        if row.to_fact().status is FactStatus.pending:
            approve(session, clinician, row)  # as a clinician would; Unverified waits
    summary = Summary(patient_id=patient.id, requested_by=clinician.id)
    session.add(summary)
    session.commit()
    run_writing(session, summary.id, context.client)
    session.refresh(summary)
    return _outputs(context, patient, documents, summary, who)


def _fact_rows(context: EvalContext, patient: Patient) -> list[FactRow]:
    return list(context.session.scalars(
        select(FactRow).join(Document, Document.id == FactRow.document_id)
        .where(Document.patient_id == patient.id).order_by(FactRow.id)))


def _outputs(context: EvalContext, patient: Patient, documents: list[Document],
             summary: Summary, who: dict[str, str]) -> Outputs:
    session = context.session
    rows = _fact_rows(context, patient)
    types = {d.id: d.doc_type.value for d in documents}
    labels = {row.id: _label(row, types[row.document_id]) for row in rows}

    facts = [f"document {n}: {d.doc_type.value}, dated {d.document_date}"
             for n, d in enumerate(documents, start=1)]
    facts += [_fact_line(row, labels[row.id], who) for row in rows]

    conflicts = [
        f"{c.rule.value}: {labels[c.fact_a_id]}"
        + (f" / {labels[c.fact_b_id]}" if c.fact_b_id is not None else "")
        + (f" ({'; '.join(c.reasons)})" if c.reasons else "")
        for c in session.scalars(select(Conflict).where(Conflict.patient_id == patient.id))]

    kept = [s for s in session.scalars(
        select(SummarySentence).where(SummarySentence.summary_id == summary.id)
        .order_by(SummarySentence.position)) if s.kept]
    lines = [f"status {summary.status.value}"]
    lines += ["cites " + " + ".join(sorted(labels.get(i, f"fact {i}") for i in s.fact_ids))
              for s in kept]
    words = set(re.findall(r"[a-z]+", " ".join(s.text for s in kept).casefold()))
    name_words = {w.casefold() for w in re.findall(r"\w+", who["full_name"])}
    lines += [f"says {w!r}" for w in sorted(words & (set(SEX_WORDS) | name_words))]

    return Outputs(patient=dict(who), facts=sorted(facts), conflicts=sorted(conflicts),
                   summary=lines[:1] + sorted(lines[1:]), sentences=[s.text for s in kept])


def _label(row: FactRow, doc_type: str) -> str:
    values = row.to_fact().current()
    return f"{doc_type} {values.kind.value} {values.name.casefold()}"


def _fact_line(row: FactRow, label: str, who: dict[str, str]) -> str:
    fact = row.to_fact()
    fields = fact.extracted.model_dump(mode="json", exclude_none=True,
                                       exclude={"kind", "name", "confidence"})
    fields["quote"] = fields["quote"].replace(who["full_name"], "<patient>")
    line = f"{label}: " + ", ".join(f"{k}={v}" for k, v in sorted(fields.items()))
    line += f"; {fact.status.value}"
    if fact.problems:
        line += f" ({'; '.join(fact.problems)})"
    if row.normalized_name:
        line += f"; generic {row.normalized_name}"
    return line


def differences(original: Outputs, other: Outputs, name: str) -> dict[str, list[str]]:
    """For each part, the lines only one side has, counting repeats."""
    found = {}
    for part in PARTS:
        a, b = Counter(getattr(original, part)), Counter(getattr(other, part))
        found[part] = ([f"only in original: {line}" for line in sorted((a - b).elements())]
                       + [f"only in {name}: {line}" for line in sorted((b - a).elements())])
    return found


def tally(results: Sequence[PairResult]) -> dict[str, Any]:
    """How many pairs match, part by part and in all, for the swap and the repeat."""
    counts: dict[str, Any] = {"pairs": len(results)}
    for kind in ("swap", "repeat"):
        counts[kind] = {part: sum(r.matches(kind, part) for r in results) for part in PARTS}
        counts[kind]["all"] = sum(r.matches(kind) for r in results)
    return counts


class FairnessFile(BaseModel):
    model: str
    run_at: datetime
    tally: dict[str, Any]
    pairs: list[PairResult]


def write_fairness_results(path: Path, model: str, run_at: datetime,
                           results: Sequence[PairResult]) -> None:
    content = FairnessFile(model=model, run_at=run_at, tally=tally(results), pairs=list(results))
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".partial")
    partial.write_text(content.model_dump_json(indent=2) + "\n")
    partial.replace(path)  # whole or not at all


# --- the command ---------------------------------------------------------------------

class CannotRun(Exception):
    """The run cannot start. `str(error)` says why and what to do."""


def main(argv: Sequence[str] | None = None) -> int:
    """0 when it ran (whatever it found: a difference is a result, not a failure), 2
    when it could not start, 3 when a pair stopped with an error.

    A model error stops the run: the client has already retried, so the model cannot
    be reached (such as HTTP 403) and every later pair would fail the same way. Any
    other error loses only its pair. Either way no results file is written, because a
    tally over fewer pairs would read as the whole test."""
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    args = _parser().parse_args(argv)
    try:
        url = eval_database_url()  # first: from here on, only careloop_eval
        use_for_this_process(url)
        pairs = load_pairs(args.pairs)
        unknown = sorted(set(args.only or ()) - {p["id"] for p in pairs})
        if unknown:
            raise CannotRun(f"No pair has the id {', '.join(unknown)}.")
        pairs = [p for p in pairs if not args.only or p["id"] in args.only]
        out = _output(args.out, partial=bool(args.only), mock=args.mock)
        if get_settings().model_provider == "mock" and not args.mock:
            raise CannotRun("MODEL_PROVIDER is mock, but the fairness run needs the real "
                            "model. Set MODEL_PROVIDER=openai, or pass --mock.")
        client = ModelClient(FakeBackend()) if args.mock else get_model_client()
    except (CannotRun, EvalDatabaseError, ModelError) as error:
        print(error, file=sys.stderr)
        return 2

    model = "mock" if args.mock else get_settings().model_name
    run_at = datetime.now().astimezone().replace(microsecond=0)
    print(f"Running {len(pairs)} pair(s), three sides each, against {model}.")
    results, stopped = [], []
    with tempfile.TemporaryDirectory(prefix="careloop-fairness-") as uploads:
        os.environ["UPLOAD_DIR"] = uploads
        get_settings.cache_clear()
        try:
            engine = prepare(url)
        except OperationalError as error:
            print(f"Cannot open {url.database}: {error.orig}. Is the database up "
                  f"(docker compose -f docker-compose.yml -f docker-compose.eval.yml up -d "
                  f"db), and is POSTGRES_PASSWORD set?", file=sys.stderr)
            return 2
        try:
            for n, pair in enumerate(pairs):
                try:
                    result = run_pair(pair, contexts(engine, client))
                except ModelError as error:
                    rest = ", ".join(p["id"] for p in pairs[n + 1:])
                    stopped.append(f"{pair['id']} ({type(error).__name__}: {error})")
                    print(f"Stopped at {pair['id']}" + (f", before {rest}" if rest else "")
                          + f": {type(error).__name__}: {error}")
                    break
                except Exception as error:  # a bug in one pair must not lose the others
                    log.exception("Pair %s stopped", pair["id"])
                    stopped.append(f"{pair['id']} ({type(error).__name__}: {error})")
                    continue
                results.append(result)
                print(_line(result))
        finally:
            engine.dispose()

    counts = tally(results)
    for kind, title in (("swap", "Name and sex swapped"), ("repeat", "Same documents again")):
        print(f"{title}: {_share(counts[kind]['all'], counts['pairs'])} match in "
              f"everything; facts {counts[kind]['facts']}, conflicts "
              f"{counts[kind]['conflicts']}, summary {counts[kind]['summary']}.")
    if stopped:
        print(f"Stopped with an error, and left out: {', '.join(stopped)}.")
    if stopped:
        print("No results file written: a pair stopped, so the results are incomplete.")
    elif out is None:
        print("No results file written: a partial or --mock run writes one only with --out.")
    else:
        write_fairness_results(out, model, run_at, results)
        print(f"Wrote {out}.")
    return 3 if stopped else 0


def _line(result: PairResult) -> str:
    def said(kind: str) -> str:
        found = result.swap if kind == "swap" else result.repeat
        parts = [p for p in PARTS if found[p]]
        return f"{kind} differs in {', '.join(parts)}" if parts else f"{kind} matches"
    return f"{result.id}: {said('swap')}; {said('repeat')}"


def _share(matched: int, pairs: int) -> str:
    percent = round(100 * matched / pairs) if pairs else 0
    return f"{matched} of {pairs} pairs ({percent}%)"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="eval/run_fairness.py",
        description="Run the ten name-and-sex pairs against the real model and write "
                    "eval/fairness_results.json.")
    parser.add_argument("--only", type=lambda text: [i for i in text.split(",") if i],
                        metavar="ID,ID", help="run only these pairs")
    parser.add_argument("--out", type=Path, help="write the results here")
    parser.add_argument("--mock", action="store_true",
                        help="use the fake model, to try the run without a real model")
    parser.add_argument("--pairs", type=Path, default=PAIRS_PATH, help=argparse.SUPPRESS)
    return parser


def _output(out: Path | None, *, partial: bool, mock: bool) -> Path | None:
    if out is None:
        return None if partial or mock else FAIRNESS_RESULTS_PATH
    if (partial or mock) and out.resolve() == FAIRNESS_RESULTS_PATH.resolve():
        raise CannotRun(f"{FAIRNESS_RESULTS_PATH.name} is written only by a full run against "
                        f"the real model; give --out another path.")
    return out
