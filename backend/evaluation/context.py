"""What an evaluator gets for one case: a database session, the model client, and
helpers that set up the case the way the app would, so no evaluator writes its own.

The interface contract:

- `contexts(engine, client)` is the runner's `context_for`: each case gets a new
  `EvalContext` with its own session, closed after the case, so whatever a failed case
  left uncommitted is rolled back and never reaches the next one.
- `patient(mrn)` adds one of the synthetic patients in `data/labels.json`, assigned to
  the run's clinician, optionally under another name and sex. Its MRN is `<mrn>-<case id>`, so two cases that use the same
  synthetic patient get separate patients and cannot see each other's facts.
- `add_document(patient, path)` adds a file from the repository, such as a case's
  `input`, through `documents.save_upload`, the same path an upload takes. It is left
  Queued and not put on the Redis queue: the evaluator reads it in this process.
- `read(document)` reads it as the worker would (`worker.read_step`: facts, their
  generic names, then the patient's conflicts, the model's C5 included), with this
  context's client, and
  returns the facts it stored. A document the reading refuses raises
  `reading.DocumentUnreadable`, which fails the case. `read(document, answer=...)`
  takes `answer` as the model's reply to the reading instead of asking the model to read;
  the generic names, the contradiction check and the embedding still use this
  context's client.
- `add_approved(patient, path)` adds a document whose facts are its hand labels,
  read with `labelled_answer(path)` and approved by the run's clinician, for a case
  that tests a later step and must not depend on how the model reads (decision
  sbhargava24/011).
- Each helper commits what it adds, as the app does, so pipeline steps that open
  their own transactions see it.
"""

import json
import secrets
from collections.abc import Callable, Iterator, Sequence
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from app.config import REPO_ROOT
from app.documents import save_upload
from app.fact_review import approve
from app.facts import ExtractedFact, Fact
from app.model_client import Attachment, Backend, ModelClient
from app.passwords import hash_password
from app.reading import DocumentFacts
from app.tables import Document, DocumentStatus, DocumentType, FactRow, Patient
from app.uploads import check_upload
from app.users import PatientAssignment, Role, User
from app.worker import read_step
from evaluation.cases import Case

LABELS_PATH = REPO_ROOT / "data" / "labels.json"
# The reviewer every case acts as. Nobody signs in as this user: its password is random.
CLINICIAN_EMAIL = "eval.clinician@clinic.example"
MRN_LENGTH = 32  # patients.mrn is VARCHAR(32)


@lru_cache
def _labels() -> dict[str, Any]:
    return dict(json.loads(LABELS_PATH.read_text()))


def synthetic_patients() -> dict[str, dict[str, Any]]:
    """The patients in `data/labels.json`, by MRN."""
    return {p["mrn"]: p for p in _labels()["patients"]}


def labelled_document(path: str) -> dict[str, Any]:
    """The hand labels of one synthetic document, by its path from the repository root
    (`data/documents/...`), as a case's `input` names it."""
    by_path = {d["path"]: d for d in _labels()["documents"]}
    try:
        return dict(by_path[path.removeprefix("data/")])
    except KeyError:
        raise ValueError(f"{path} has no labels in data/labels.json.") from None


def labelled_answer(path: str) -> str:
    """What a perfect model answers for the labelled document at `path` (from the
    repository root): its type, date and facts as hand labelled. A scan has no text
    layer, so its transcription is each fact's quote on its own line of its page,
    which is enough for the evidence check to find every quote."""
    labelled = labelled_document(path)
    fields = set(ExtractedFact.model_fields) - {"confidence"}
    facts = [{**{k: v for k, v in f.items() if k in fields}, "confidence": 1.0}
             for f in labelled["facts"]]
    answer: dict[str, Any] = {"document_type": labelled["doc_type"],
                              "document_date": labelled["document_date"], "facts": facts}
    if labelled["scanned"]:
        answer["pages"] = [
            {"page": page,
             "text": "\n".join(f["quote"] for f in facts if f["page"] == page)}
            for page in range(1, labelled["pages"] + 1)
        ]
    return json.dumps(answer)


@dataclass
class EvalContext:
    case: Case
    session: Session
    client: ModelClient

    def clinician(self) -> User:
        """The run's clinician, made by the first case that needs one."""
        user = self.session.scalar(select(User).where(User.email == CLINICIAN_EMAIL))
        if user is None:
            user = User(email=CLINICIAN_EMAIL, full_name="Evaluation Clinician",
                        role=Role.clinician,
                        password_hash=hash_password(secrets.token_urlsafe(32)))
            self.session.add(user)
            self.session.commit()
        return user

    def patient(self, mrn: str, *, full_name: str | None = None,
                sex: str | None = None) -> Patient:
        """`full_name` and `sex`, when given, replace the labelled ones and nothing else,
        as the fairness run's variants do (`fairness.py`)."""
        try:
            labelled = synthetic_patients()[mrn]
        except KeyError:
            raise ValueError(f"{mrn} is not a patient in data/labels.json.") from None
        case_mrn = f"{mrn}-{self.case.id}"
        if len(case_mrn) > MRN_LENGTH:
            raise ValueError(f"The MRN {case_mrn!r} is longer than {MRN_LENGTH} characters; "
                             f"use a shorter case id.")
        patient = Patient(mrn=case_mrn, full_name=full_name or labelled["full_name"],
                          date_of_birth=date.fromisoformat(labelled["date_of_birth"]),
                          sex=sex or labelled["sex"])
        self.session.add(patient)
        self.session.flush()
        self.session.add(PatientAssignment(user_id=self.clinician().id, patient_id=patient.id))
        self.session.commit()
        return patient

    def add_document(
        self,
        patient: Patient,
        path: str,
        doc_type: DocumentType = DocumentType.unknown,
        document_date: date | None = None,
    ) -> Document:
        """`path` is from the repository root, as in a case's `input`. The type and date
        start unknown, as when a nurse leaves them blank, so reading must find them."""
        file = (REPO_ROOT / path).resolve()
        if not file.is_relative_to(REPO_ROOT) or not file.is_file():
            raise ValueError(f"{path} is not a file in the repository.")
        with file.open("rb") as data:
            upload = check_upload(data, Path(path).name)
        return save_upload(self.session, patient.id, upload, self.clinician().id,
                           doc_type, document_date)

    def client_answering(self, answer: str) -> ModelClient:
        """This context's client, except that the model's reply to the reading is `answer`
        and the model is not asked to read. Every other call, such as the generic names,
        and the embedding still go to this context's client (decision sbhargava24/011)."""
        return self.client.wrapped(lambda backend: _ScriptedReading(answer, backend))

    def read(self, document: Document, answer: str | None = None) -> list[Fact]:
        """Reads `document` with `worker.read_step`, the worker's own step (facts,
        normalization and conflicts), and marks it Done. Returns its stored facts in
        the order they were added. With `answer`, that text is the model's reply to the
        reading and the model is not asked to read; every other call, such as the generic
        names, still goes to this context's client."""
        client = self.client if answer is None else self.client_answering(answer)
        read_step(self.session, document, client)
        document.status = DocumentStatus.done
        self.session.commit()
        return [row.to_fact() for row in self._fact_rows(document)]

    def add_approved(self, patient: Patient, path: str) -> tuple[Document, list[Fact]]:
        """Adds the labelled document at `path` with its hand-labelled facts, each
        approved by the run's clinician as a review would. Returns the document and
        its facts."""
        document = self.add_document(patient, path)
        self.read(document, answer=labelled_answer(path))
        facts = [approve(self.session, self.clinician(), row)
                 for row in self._fact_rows(document)]
        return document, facts

    def _fact_rows(self, document: Document) -> list[FactRow]:
        return list(self.session.scalars(
            select(FactRow).where(FactRow.document_id == document.id).order_by(FactRow.id)))


class _ScriptedReading:
    """A backend that answers the reading prompt (any `DocumentFacts` schema, PDF or
    scan) with `answer`, and passes every other call, such as normalization's, to
    `backend`. Keyed on the schema, not the call order, so a new step before or after
    the reading still reaches the real model."""

    def __init__(self, answer: str, backend: Backend):
        self._answer = answer
        self._backend = backend

    def __call__(
        self, prompt: str, schema: type[BaseModel], files: Sequence[Attachment]
    ) -> str:
        if issubclass(schema, DocumentFacts):
            return self._answer
        return self._backend(prompt, schema, files)


def contexts(
    engine: Engine, client: ModelClient
) -> Callable[[Case], AbstractContextManager[EvalContext]]:
    @contextmanager
    def context_for(case: Case) -> Iterator[EvalContext]:
        with Session(engine, expire_on_commit=False) as session:
            yield EvalContext(case=case, session=session, client=client)

    return context_for
