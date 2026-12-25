"""Which evaluator scores each case type: the one list every teammate adds to.

To add a type, write `backend/evaluation/<type>.py` with

    def evaluate(case: Case, context: EvalContext) -> Outcome:
        ...  # run case.input through the pipeline with context, compare with case.expected

and add one line below, `"<type>": <type>.evaluate`. Until a type is listed here,
`load_cases` refuses its cases in any run that includes them, so that run stops before
any model call; a run of other types still goes (decision sbhargava24/010).

A scorer that compares named results, not items, can build its `Outcome` with
`evaluation.checks.Checks` (decision sbhargava24/013).
"""

from evaluation import (
    conflicts,
    correction_note,
    extraction,
    patient_overview,
    retrieved_text,
    search,
    summary,
    validation,
)
from evaluation.context import EvalContext
from evaluation.runner import Evaluator

EVALUATORS: dict[str, Evaluator[EvalContext]] = {
    "conflicts": conflicts.evaluate,
    "extraction": extraction.evaluate,
    "summary": summary.evaluate,
    "validation": validation.evaluate,
    "search": search.evaluate,
    "correction_note": correction_note.evaluate,
    "retrieved_text": retrieved_text.evaluate,
    "patient_overview": patient_overview.evaluate,
}
