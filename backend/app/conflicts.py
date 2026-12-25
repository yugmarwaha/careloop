"""Conflicts: two of a patient's facts that disagree, or one fact missing what it needs.

Rules C1 to C4 are code here, not model calls, so the same facts always give the same
conflicts. C5, a contradiction the model finds (`app.contradictions`), is stored in the
same table through the same `insert_open` and reviewed the same way. A clinician
decides each one in `conflict_review`.

A conflict about two facts stores the smaller fact id first, and a C4, about one fact,
has no `fact_b_id`. The table makes a second copy of a conflict impossible, so the rules
can run again at any time: a pair is unique by `(rule, fact_a_id, fact_b_id)`, and a C4
by `(rule, fact_a_id)` among the rows with no `fact_b_id`. That second key is a partial
index rather than `NULLS NOT DISTINCT`, because the tests' SQLite has no such option
(`docs/decisions/dgupta57/020-single-fact-conflicts-partial-index.md`). Both facts
must be the conflict's patient's, and a conflict is deleted with its facts.
"""

import logging
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum
from itertools import combinations

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    SQLColumnExpression,
    String,
    Text,
    UniqueConstraint,
    func,
    select,
    text,
)
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql.selectable import ScalarSelect

from app.database import Base, created_at_column, enum_column, insert_for
from app.facts import (
    FactKind,
    FactStatus,
    FactValues,
    comparable_dose,
    parse_frequency,
    parse_route,
    parse_unit,
)
from app.normalization import DrugClass, alias_key
from app.tables import Document, FactRow, JsonB, Patient


class ConflictRule(StrEnum):
    c1 = "C1"  # the same drug, written differently: dose, frequency or route
    c2 = "C2"  # an allergy and a medication of the same drug or class
    c3 = "C3"  # a drug stopped in one document and listed as active in a later one
    c4 = "C4"  # required information missing from one fact
    c5 = "C5"  # a contradiction the model found (app.contradictions)


class ConflictStatus(StrEnum):
    open = "open"  # waiting for a clinician
    resolved = "resolved"  # a clinician decided, with a note
    dismissed = "dismissed"  # a clinician judged it not a conflict


_SINGLE_FACT = text("fact_b_id IS NULL")


class Conflict(Base):
    __tablename__ = "conflicts"
    __table_args__ = (
        CheckConstraint("fact_a_id < fact_b_id", name="ck_conflicts_ordered_pair"),
        UniqueConstraint("rule", "fact_a_id", "fact_b_id"),
        Index("uq_conflicts_single_fact", "rule", "fact_a_id", unique=True,
              postgresql_where=_SINGLE_FACT, sqlite_where=_SINGLE_FACT),
        # Each fact belongs to the conflict's patient. A null `fact_b_id` is not checked.
        ForeignKeyConstraint(["fact_a_id", "patient_id"], ["facts.id", "facts.patient_id"],
                             ondelete="CASCADE"),
        ForeignKeyConstraint(["fact_b_id", "patient_id"], ["facts.id", "facts.patient_id"],
                             ondelete="CASCADE"),
        Index("ix_conflicts_patient_status", "patient_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"))
    rule: Mapped[ConflictRule] = mapped_column(enum_column(ConflictRule))
    fact_a_id: Mapped[int] = mapped_column(Integer, index=True)
    fact_b_id: Mapped[int | None] = mapped_column(Integer, index=True)
    # One reason per difference, in plain words for the clinician.
    reasons: Mapped[list[str]] = mapped_column(JsonB, default=list)
    status: Mapped[ConflictStatus] = mapped_column(
        enum_column(ConflictStatus), default=ConflictStatus.open
    )
    # Set when a clinician resolves or dismisses it, and cleared when one reopens it
    # (`conflict_review`); the audit log keeps every decision.
    note: Mapped[str | None] = mapped_column(Text)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_at_column()
    # The prompt that found a C5 (`contradictions.PROMPT_VERSION`); None for C1 to C4,
    # which code decides.
    prompt_version: Mapped[str | None] = mapped_column(String(32))


def open_count(patient_id: SQLColumnExpression[int]) -> ScalarSelect[int]:
    """How many of a patient's conflicts are still open, as a subquery correlated to
    the query it is placed in, so a list of patients counts them in one query:
    `select(Patient, open_count(Patient.id))`. What counts as open lives here only."""
    return (
        select(func.count(Conflict.id))
        .where(Conflict.patient_id == patient_id, Conflict.status == ConflictStatus.open)
        .correlate_except(Conflict)
        .scalar_subquery()
    )


# ---- The rules -----------------------------------------------------------------------
#
# Pure functions of the patient's facts, so the same facts always give the same
# conflicts. `detect_conflicts` loads the facts and stores what the rules find.


@dataclass(frozen=True)
class RuleFact:
    """What the rules know about one fact: its values in use now (the correction, if
    there is one), its generic name and class, and its document's name and date."""

    id: int
    values: FactValues
    document_id: int
    document_name: str
    document_date: date
    normalized_name: str | None = None
    drug_class: str | None = None

    @property
    def stopped(self) -> bool:
        """The document says the medication was stopped. Unknown counts as not."""
        return self.values.active is False

    @property
    def where(self) -> str:
        return f"{self.values.name} in {self.document_name}"


@dataclass(frozen=True)
class Found:
    """One conflict the rules found: a pair stored smaller id first, or one fact."""

    rule: ConflictRule
    fact_a_id: int
    fact_b_id: int | None
    reasons: tuple[str, ...]

    @property
    def key(self) -> tuple[ConflictRule, int, int | None]:
        return self.rule, self.fact_a_id, self.fact_b_id


def find_conflicts(facts: Sequence[RuleFact]) -> list[Found]:
    """Every C1 to C4 among one patient's facts, ordered by rule and fact ids. The
    caller leaves out rejected facts."""
    pairs = (rule(a, b) for a, b in combinations(facts, 2) for rule in (_c1, _c2, _c3))
    found = [*_c4(facts), *(f for f in pairs if f is not None)]
    return sorted(found, key=lambda f: (f.rule, f.fact_a_id, f.fact_b_id or 0))


def same_drug(a: RuleFact, b: RuleFact) -> bool:
    """One drug, by generic name when both facts have one, else by the names as
    written, compared like cache keys ("Glucophage XR" and "glucophage  xr")."""
    if a.normalized_name and b.normalized_name:
        return a.normalized_name == b.normalized_name
    return alias_key(a.values.name) == alias_key(b.values.name)


def _pair(rule: ConflictRule, a: RuleFact, b: RuleFact, reasons: list[str]) -> Found:
    first, second = sorted((a.id, b.id))
    return Found(rule, first, second, tuple(reasons))


def _c1(a: RuleFact, b: RuleFact) -> Found | None:
    """The same drug in two documents, neither stopped, with a different dose,
    frequency or route; one reason for each field that differs. A field is compared
    only when both facts have it, since a missing one is C4's
    (`docs/decisions/dgupta57/016-c1-compares-each-field.md`)."""
    if not (a.values.kind is b.values.kind is FactKind.medication):
        return None
    if a.document_id == b.document_id or a.stopped or b.stopped or not same_drug(a, b):
        return None
    va, vb = a.values, b.values
    reasons = []

    dose_a = comparable_dose(va.dose, parse_unit(va.dose_unit_text))
    dose_b = comparable_dose(vb.dose, parse_unit(vb.dose_unit_text))
    # Doses in units that do not convert (mL against mg) are not compared.
    if dose_a and dose_b and dose_a[1] is dose_b[1] and dose_a != dose_b:
        reasons.append(f"Dose: {_dose(va)} in {a.document_name}, "
                       f"{_dose(vb)} in {b.document_name}.")

    per_day_a, per_day_b = parse_frequency(va.frequency), parse_frequency(vb.frequency)
    if per_day_a is not None and per_day_b is not None and per_day_a != per_day_b:
        reasons.append(f"Frequency: {va.frequency} in {a.document_name}, "
                       f"{vb.frequency} in {b.document_name}.")

    route_a, route_b = parse_route(va.route), parse_route(vb.route)
    if route_a and route_b and route_a != route_b:
        reasons.append(f"Route: {va.route} in {a.document_name}, "
                       f"{vb.route} in {b.document_name}.")

    return _pair(ConflictRule.c1, a, b, reasons) if reasons else None


# How a reason names one drug of each class: "amoxicillin is also a penicillin".
_ONE_OF_CLASS = {
    DrugClass.penicillins: "a penicillin",
    DrugClass.cephalosporins: "a cephalosporin",
    DrugClass.sulfonamides: "a sulfonamide",
    DrugClass.macrolides: "a macrolide",
    DrugClass.fluoroquinolones: "a fluoroquinolone",
    DrugClass.tetracyclines: "a tetracycline",
    DrugClass.nsaids: "an NSAID",
    DrugClass.opioids: "an opioid",
    DrugClass.ace_inhibitors: "an ACE inhibitor",
    DrugClass.statins: "a statin",
}


def _c2(a: RuleFact, b: RuleFact) -> Found | None:
    """An allergy and a medication that is not stopped, in any of the patient's
    documents, of the same drug or the same class. `other` never matches."""
    kinds = {a.values.kind, b.values.kind}
    if kinds != {FactKind.allergy, FactKind.medication}:
        return None
    allergy, drug = (a, b) if a.values.kind is FactKind.allergy else (b, a)
    if drug.stopped:
        return None
    said = (f"Allergy to {allergy.values.name} ({allergy.document_name}); "
            f"{drug.values.name} ({drug.document_name})")
    if same_drug(allergy, drug):
        return _pair(ConflictRule.c2, a, b, [f"{said} is the same drug."])
    shared = allergy.drug_class if allergy.drug_class == drug.drug_class else None
    if shared and shared in _ONE_OF_CLASS:
        return _pair(ConflictRule.c2, a, b, [f"{said} is also {_ONE_OF_CLASS[DrugClass(shared)]}."])
    return None


def _c3(a: RuleFact, b: RuleFact) -> Found | None:
    """A medication stopped in one document, and the same drug not stopped in a
    document dated later. Two documents of the same day are not compared, because
    their order is unknown."""
    if not (a.values.kind is b.values.kind is FactKind.medication) or a.stopped == b.stopped:
        return None
    stopped, active = (a, b) if a.stopped else (b, a)
    if active.document_date <= stopped.document_date or not same_drug(a, b):
        return None
    reason = (f"{stopped.values.name} was stopped in {stopped.document_name} "
              f"({stopped.document_date:%d %b %Y}) and is listed as active in "
              f"{active.document_name} ({active.document_date:%d %b %Y}).")
    return _pair(ConflictRule.c3, a, b, [reason])


def _c4(facts: Iterable[RuleFact]) -> Iterator[Found]:
    """Each fact missing what its kind needs, with one reason per missing field: a
    medication that is not stopped needs a dose, a dose unit and a frequency, and a lab
    result needs a number with a unit, or a text result. A diagnosis or an allergy
    needs only its name."""
    for fact in facts:
        v = fact.values
        missing = []
        if v.kind is FactKind.medication and not fact.stopped:
            missing = [what for what, value in (("dose", v.dose),
                                                ("dose unit", v.dose_unit_text),
                                                ("frequency", v.frequency))
                       if value is None]
        elif v.kind is FactKind.lab_result:
            if v.value is not None and v.value_unit_text is None:
                missing = ["unit"]
            elif v.value is None and v.value_text is None:
                missing = ["result"]
        if missing:
            yield Found(ConflictRule.c4, fact.id, None,
                        tuple(f"No {what} for {fact.where}." for what in missing))


def _dose(values: FactValues) -> str:
    return f"{values.dose:g} {values.dose_unit_text}"

# ---- Detection -----------------------------------------------------------------------

# The rules this module decides. C5 rows belong to the model's check
# (`app.contradictions`), so detection never changes or deletes them.
CODE_RULES = (ConflictRule.c1, ConflictRule.c2, ConflictRule.c3, ConflictRule.c4)

log = logging.getLogger(__name__)


def detect_conflicts(session: Session, patient_id: int) -> None:
    """Works out the patient's C1 to C4 from their facts now and brings the stored
    conflicts in line (`docs/decisions/dgupta57/017-detect-conflicts-reruns.md`): a
    new one is inserted as open, an open one found again gets its reasons updated, and
    an open one not found again is deleted, because a correction or a rejection took
    away its cause. Resolved and dismissed ones are never touched, so a clinician's
    decision stays made. Running it twice gives the same rows.

    It sees the caller's unsaved changes and leaves its own flushed, so queries on
    either side agree even in a session without autoflush. It never commits, so the worker calls it in the commit that stores a reading, and a
    review in the transaction of the review. It never calls the model.

    Lock order: facts, then the patient. It locks the patient's row, so two runs for
    one patient take turns, and it only reads facts. A caller that changes facts does
    so, and takes their row locks, before it calls this; no path takes the patient lock
    and then updates facts, so two transactions never wait on each other in a circle.

    Inserting a conflict locks its facts too: PostgreSQL checks each foreign key to
    `facts` by taking FOR KEY SHARE on the fact's row, while this run holds the patient
    lock. FOR KEY SHARE waits for FOR UPDATE, so if a review locked fact X FOR UPDATE and
    then waited here for the patient, a reading that holds the patient and inserts a
    conflict on X would wait for the review, a deadlock. So every path that locks facts
    locks them FOR NO KEY UPDATE (`fact_review._visible_fact`,
    `normalization.normalize_patient`): it still makes two writers of one fact take
    turns, and it does not block FOR KEY SHARE. A fact's id never changes, so nothing
    needs the stronger lock.

    The patient's lock is FOR NO KEY UPDATE for the same reason. Every audit entry and
    every conflict points at its patient, so inserting one takes FOR KEY SHARE on the
    patient's row. If this run held the patient FOR UPDATE and waited to delete an open
    conflict that a clinician's resolve had locked, the resolve's audit entry would
    wait for this run, a deadlock. FOR NO KEY UPDATE still makes two runs for one
    patient take turns, and a patient's id never changes either.

    Last, it locks the patient's stored conflicts as it reads them, so the full order is
    facts, then the patient, then the patient's conflicts. A clinician's decision
    (`conflict_review`) locks one conflict and then needs only FOR KEY SHARE on the
    patient, so the two never wait in a circle. Without this lock, a run could read a
    conflict as open while a decision on it commits, and then delete it, losing the
    decision. With it, the read waits for the decision and sees it (`populate_existing`
    refreshes a copy the session already holds).
    """
    session.flush()
    locked = session.scalars(
        select(Patient.id).where(Patient.id == patient_id).with_for_update(key_share=True)
    ).one_or_none()
    if locked is None:
        return

    found = {f.key: f for f in find_conflicts(_rule_facts(session, patient_id))}
    stored = session.scalars(
        select(Conflict)
        .where(Conflict.patient_id == patient_id, Conflict.rule.in_(CODE_RULES))
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    ).all()
    kept = deleted = 0
    for conflict in stored:
        key = (conflict.rule, conflict.fact_a_id, conflict.fact_b_id)
        again = found.pop(key, None)
        if conflict.status is not ConflictStatus.open:
            continue  # decided: kept as it is, found again or not
        if again is None:
            session.delete(conflict)
            deleted += 1
        elif list(again.reasons) != conflict.reasons:
            conflict.reasons = list(again.reasons)
        kept += again is not None
    for new in found.values():
        insert_open(session, patient_id, new)
    session.flush()  # so the caller's later queries see the result, autoflush or not
    log.info("Conflicts of patient %s: %d new, %d open kept, %d gone",
             patient_id, len(found), kept, deleted)


def _rule_facts(session: Session, patient_id: int) -> list[RuleFact]:
    """The patient's facts that are not rejected, with their documents, as the rules
    take them: the values in use now, Unverified ones included."""
    rows = session.execute(
        select(FactRow, Document)
        .join(Document, FactRow.document_id == Document.id)
        .where(FactRow.patient_id == patient_id, FactRow.status != FactStatus.rejected)
        .order_by(FactRow.id)
    ).all()
    return [
        RuleFact(
            id=row.id, values=row.to_fact().current(), document_id=document.id,
            document_name=document.filename, document_date=document.dated_on,
            normalized_name=row.normalized_name, drug_class=row.drug_class,
        )
        for row, document in rows
    ]


def insert_open(
    session: Session, patient_id: int, new: Found, prompt_version: str | None = None
) -> None:
    """Inserts one conflict as open, or nothing if an overlapping run stored it first:
    the pair key for a pair, the partial index for a single-fact conflict. The one
    insert for every rule; `prompt_version` names the prompt of a C5."""
    statement = insert_for(session)(Conflict).values(
        patient_id=patient_id, rule=new.rule, fact_a_id=new.fact_a_id,
        fact_b_id=new.fact_b_id, reasons=list(new.reasons), status=ConflictStatus.open,
        prompt_version=prompt_version,
    )
    if new.fact_b_id is None:
        statement = statement.on_conflict_do_nothing(
            index_elements=["rule", "fact_a_id"], index_where=_SINGLE_FACT
        )
    else:
        statement = statement.on_conflict_do_nothing(
            index_elements=["rule", "fact_a_id", "fact_b_id"]
        )
    session.execute(statement)
