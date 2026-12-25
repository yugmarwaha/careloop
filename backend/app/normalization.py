"""Drug-name normalization: the generic name and class of each medication and allergy
name, from the model, cached in `drug_aliases`.

Conflict rules C1 and C2 compare drugs by generic name and class, which only the model
can give for names written many ways ("Glucophage XR", "metformin ER"). The model answers
into `Normalization`, whose `drug_class` is the fixed `DrugClass` list, so two
spellings of one class cannot both appear. Each answer is cached by `alias_key` of the
name as written, for every patient, because a drug name is not patient data
(`docs/decisions/dgupta57/015-drug-alias-cache.md`). An entry made under another
`PROMPT_VERSION` counts as not cached.

Change `TASK` or `DrugClass` and bump `PROMPT_VERSION` with it, so every cached entry
is asked again (`docs/decisions/dgupta57/018-normalization-one-call-fixed-classes.md`).

Two entry points fill `facts.normalized_name` and `facts.drug_class` from the cache,
first asking the model, in one call, about every name it does not hold:

- `normalize_facts(session, rows, client)`, for facts the caller already has, such as
  the ones a reading just added.
- `normalize_patient(session, patient_id, client)`, for all of a patient's facts, such
  as after a correction to a name with no cached entry.

`known_drug_names(session)` lists every name the cache holds, for the summary's
citation check.

A request never calls the model: fact review takes a corrected name's answer from the
cache with `cached_alias`, and when `waiting_for_names` says a fact still has none, it
queues `normalize_patient` (`queue.enqueue_normalization`).

Both add to the caller's session and never commit. A model failure is logged and
leaves the facts without a generic name: the conflict rules then compare those names
as written, and the next run asks again.
"""

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel
from sqlalchemy import String, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.config import get_settings
from app.database import Base, created_at_column, enum_column, insert_for
from app.facts import FactKind, FactStatus
from app.model_client import ModelClient, ModelError
from app.tables import FactRow

log = logging.getLogger(__name__)

PROMPT_VERSION = "normalize-v1"

# The longest name sent to the model and the longest generic name kept. A longer name
# is never sent, so one fact cannot carry a long instruction to the other names in the
# same call.
MAX_NAME_LENGTH = 100


class DrugClass(StrEnum):
    """The classes rule C2 matches an allergy and a medication by. `other` never
    matches: a drug outside the list is matched by generic name only."""

    penicillins = "penicillins"
    cephalosporins = "cephalosporins"
    sulfonamides = "sulfonamides"
    macrolides = "macrolides"
    fluoroquinolones = "fluoroquinolones"
    tetracyclines = "tetracyclines"
    nsaids = "nsaids"
    opioids = "opioids"
    ace_inhibitors = "ace_inhibitors"
    statins = "statins"
    other = "other"


class NameAnswer(BaseModel):
    """The model's answer for one name. `name` echoes the name it answers, so code can
    match the answer to the name it asked about. The schema leaves the lengths open:
    code drops one bad answer rather than failing the whole call."""

    name: str
    generic_name: str
    drug_class: DrugClass


class Normalization(BaseModel):
    """The model's answer for one call. Empty by default, so the fake model's `{}`
    validates and `MODEL_PROVIDER=mock` normalizes nothing."""

    answers: list[NameAnswer] = []


TASK = (
    "Each marked block holds one medication or allergy name, exactly as a clinical "
    "document writes it. For each name, give back the name unchanged as `name`, its "
    "generic name as `generic_name`, in lowercase and without brand, salt or release "
    "form (\"Glucophage XR\" is \"metformin\", \"amoxicillin trihydrate\" is "
    "\"amoxicillin\"), and its class as `drug_class`, from the list only. Use `other` "
    "when no class on the list fits. A name that is not a drug, such as an allergy to "
    "\"Grass pollen\", keeps its own name in lowercase as `generic_name`, with the "
    "class `other`. Answer once for each block."
)


def alias_key(name: str) -> str:
    """The cache key of a name as written: lowercase, with runs of spaces as one. The
    one place the key's format is decided."""
    return " ".join(name.split()).lower()


class DrugAlias(Base):
    """One cached answer, keyed by `alias_key` of the name as written. Linked to no
    other table: one entry serves every patient."""

    __tablename__ = "drug_aliases"

    name: Mapped[str] = mapped_column(String(MAX_NAME_LENGTH), primary_key=True)
    generic_name: Mapped[str] = mapped_column(String(MAX_NAME_LENGTH))
    drug_class: Mapped[DrugClass] = mapped_column(enum_column(DrugClass))
    model_name: Mapped[str] = mapped_column(String(64))
    prompt_version: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = created_at_column()  # when this answer was given


# Diagnoses and lab results are not drugs, so the conflict rules never match them by
# generic name.
NORMALIZED_KINDS = frozenset({FactKind.medication, FactKind.allergy})


@dataclass(frozen=True)
class Alias:
    """One cached answer: what a name as written stands for."""

    generic_name: str
    drug_class: DrugClass


def cached_alias(session: Session, name: str) -> Alias | None:
    """The cached answer for a name as written under this `PROMPT_VERSION`, or None.
    Never calls the model, so a request can use it."""
    alias = session.get(DrugAlias, alias_key(name))
    if alias is None or alias.prompt_version != PROMPT_VERSION:
        return None
    return Alias(alias.generic_name, alias.drug_class)


def known_drug_names(session: Session) -> set[str]:
    """Every medication and allergen name in the cache, as written and as its generic
    name, from every patient's documents. Names only, which say nothing about anyone.
    The summary's citation check uses them to catch a drug that no cited fact names
    (`validation.check_sentence`, decision raggarwal24/013)."""
    rows = session.execute(select(DrugAlias.name, DrugAlias.generic_name)).all()
    return {name for row in rows for name in row if name and name.strip()}


def count_waiting_names(session: Session, patient_id: int) -> int:
    """How many of the patient's medication and allergy facts that are not rejected
    have no generic name yet, for a name that can be sent: what `normalize_patient`
    would ask about. The conflicts list shows it, because the rules compare these
    facts by the name as written and may miss a conflict until they have one."""
    return sum(
        row.normalized_name is None
        and 0 < len(alias_key(row.to_fact().current().name)) <= MAX_NAME_LENGTH
        for row in _normalized_rows(session, patient_id)
    )


def waiting_for_names(session: Session, patient_id: int) -> bool:
    """Whether `normalize_patient` would have something to ask (`count_waiting_names`)."""
    return count_waiting_names(session, patient_id) > 0


def normalize_facts(session: Session, rows: Iterable[FactRow], client: ModelClient) -> None:
    """Fills the generic name and class of each medication and allergy in `rows`, from
    the cache, after one model call for the names it does not hold. A fact whose name
    gets no answer keeps what it had. Adds to the session; never commits."""
    rows = [row for row in rows if row.to_fact().current().kind in NORMALIZED_KINDS]
    aliases = _aliases(session, (row.to_fact().current().name for row in rows), client)
    _fill(rows, aliases)


def normalize_patient(session: Session, patient_id: int, client: ModelClient) -> None:
    """`normalize_facts` for every one of the patient's facts that is not rejected.

    The model is asked before any fact is locked, so a slow call never holds up a
    review. The facts are then read again with a row lock and filled by their names at
    that moment, so a correction made during the call is not overwritten with the old
    name's answer. Facts are locked before anything else (`app.conflicts` locks the
    patient after them). Adds to the session; never commits."""
    names = [row.to_fact().current().name for row in _normalized_rows(session, patient_id)]
    aliases = _aliases(session, names, client)
    _fill(_normalized_rows(session, patient_id, lock=True), aliases)


def _normalized_rows(session: Session, patient_id: int, lock: bool = False) -> list[FactRow]:
    query = select(FactRow).where(
        FactRow.patient_id == patient_id, FactRow.status != FactStatus.rejected
    )
    if lock:
        # FOR NO KEY UPDATE, so a reading can still insert a conflict that points at
        # these facts (`conflicts.detect_conflicts`, Lock order).
        query = query.with_for_update(key_share=True).execution_options(populate_existing=True)
    return [r for r in session.scalars(query) if r.to_fact().current().kind in NORMALIZED_KINDS]


def _fill(rows: Iterable[FactRow], aliases: dict[str, Alias]) -> None:
    for row in rows:
        alias = aliases.get(alias_key(row.to_fact().current().name))
        if alias is not None:
            row.normalized_name = alias.generic_name
            row.drug_class = alias.drug_class.value


def _aliases(session: Session, names: Iterable[str], client: ModelClient) -> dict[str, Alias]:
    """The cached answer for each name, by key, after asking the model about the ones
    not cached under this `PROMPT_VERSION`. A name past `MAX_NAME_LENGTH` is never sent
    and gets no answer."""
    # One spelling as written per key: the first one seen is the one sent.
    written: dict[str, str] = {}
    for name in names:
        key = alias_key(name)
        if key and len(key) <= MAX_NAME_LENGTH:
            written.setdefault(key, name.strip())
    if not written:
        return {}

    cached = {
        alias.name: Alias(alias.generic_name, alias.drug_class)
        for alias in session.scalars(
            select(DrugAlias).where(
                DrugAlias.name.in_(written), DrugAlias.prompt_version == PROMPT_VERSION
            )
        )
    }
    missing = {key: name for key, name in written.items() if key not in cached}
    if missing:
        answered = _ask(client, missing)
        _store(session, answered)
        cached.update(answered)
    return cached


def _ask(client: ModelClient, missing: dict[str, str]) -> dict[str, Alias]:
    """One call for every name in `missing` (key -> name as written), each in its own
    marked block. Keeps the first answer for each name asked about, matched by the key
    of the name the model echoes, with a generic name of 1 to `MAX_NAME_LENGTH`
    characters, and drops every other answer."""
    untrusted = {
        f"drug name {n}": name for n, name in enumerate(missing.values(), start=1)
    }
    try:
        answer = client.generate(TASK, Normalization, untrusted=untrusted)
    except ModelError as error:
        log.warning("Normalizing %d names failed", len(missing), exc_info=error)
        return {}

    kept: dict[str, Alias] = {}
    for item in answer.answers:
        key = alias_key(item.name)
        generic = alias_key(item.generic_name)  # compared like the names it stands for
        if key in missing and key not in kept and 0 < len(generic) <= MAX_NAME_LENGTH:
            kept[key] = Alias(generic, item.drug_class)
    log.info("Normalized %d of %d names", len(kept), len(missing))
    return kept


def _store(session: Session, answered: dict[str, Alias]) -> None:
    """Inserts each answer, or replaces an entry from another prompt version. An upsert,
    because two workers can ask about the same new name at once."""
    if not answered:
        return
    insert = insert_for(session)
    model_name = get_settings().model_name
    statement = insert(DrugAlias).values([
        {"name": key, "generic_name": alias.generic_name, "drug_class": alias.drug_class,
         "model_name": model_name, "prompt_version": PROMPT_VERSION}
        for key, alias in answered.items()
    ])
    replaced = ("generic_name", "drug_class", "model_name", "prompt_version", "created_at")
    session.execute(statement.on_conflict_do_update(
        index_elements=[DrugAlias.name],
        set_={column: statement.excluded[column] for column in replaced},
    ))

