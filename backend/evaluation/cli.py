"""`eval/run_eval.py`: run the cases, print each result, and write the results file.

Everything that can stop the run is checked before the first model call: the database
URL, the cases, the selection, the output path and the model provider. The run needs
`EVAL_DATABASE_URL` and never reads `DATABASE_URL`: it points the process at
`careloop_eval` before anything else. Then the
database is made new, every selected case runs, and the results are printed.

Only a full run against the real model writes `eval/results.json`, the file that is
committed and graded. A run of some cases (`--only`, `--type`) or with the fake model
(`--mock`) prints its results, or writes them where `--out` says, but never there.

Exit status: 0 when every case passed, 1 when any failed, 2 when the run could not
start, and 3 when an evaluator crashed. A crash is a bug in a scorer, not a result
about the model, so it gets its own status and line rather than hiding among the
failures.
"""

import argparse
import logging
import os
import sys
import tempfile
from collections.abc import Callable, Sequence
from datetime import datetime
from pathlib import Path

from sqlalchemy.exc import OperationalError

from app.config import get_settings
from app.model_client import FakeBackend, ModelClient, ModelError, get_model_client
from evaluation.cases import CASES_PATH, Case, CaseError, load_cases
from evaluation.context import contexts
from evaluation.database import (
    EvalDatabaseError,
    eval_database_url,
    prepare,
    use_for_this_process,
)
from evaluation.evaluators import EVALUATORS
from evaluation.results import RESULTS_PATH, write_results
from evaluation.runner import Result, run


class CannotRun(Exception):
    """The run cannot start. `str(error)` says why and what to do."""


def main(argv: Sequence[str] | None = None) -> int:
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    args = _parser().parse_args(argv)
    try:
        # First, so that from here on nothing in this process can reach another
        # database, and the app's settings load without DATABASE_URL.
        url = eval_database_url()
        use_for_this_process(url)
        chosen = _chosen(args.only, args.type)
        cases = _selected(load_cases(args.cases, EVALUATORS.keys(), chosen), args.only, chosen)
        partial = bool(args.only or args.type)
        out = _output(args.out, partial=partial, mock=args.mock)
        if get_settings().model_provider == "mock" and not args.mock:
            raise CannotRun("MODEL_PROVIDER is mock, but the evaluation runs against the "
                            "real model. Set MODEL_PROVIDER=openai, or pass --mock to try "
                            "the harness with the fake model.")
        client = ModelClient(FakeBackend()) if args.mock else get_model_client()
    except (CaseError, CannotRun, EvalDatabaseError, ModelError) as error:
        print(error, file=sys.stderr)
        return 2

    model = "mock" if args.mock else get_settings().model_name
    run_at = datetime.now().astimezone().replace(microsecond=0)  # as in eval/README.md
    print(f"Running {len(cases)} case(s) against {model}.")
    # Uploaded copies of the documents live only as long as the run.
    with tempfile.TemporaryDirectory(prefix="careloop-eval-") as uploads:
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
            results = run(cases, EVALUATORS, contexts(engine, client), on_result=_print,
                          metrics=args.metrics)
        finally:
            engine.dispose()

    passed = sum(r.passed for r in results)
    crashed = [r.id for r in results if r.crashed]
    print(f"{passed} of {len(results)} passed.")
    if crashed:
        print(f"{len(crashed)} stopped in their evaluator, a scorer bug and not a model "
              f"result: {', '.join(crashed)}. Fix the scorer before committing the results.")
    if out is None:
        print("No results file written: a partial or --mock run writes one only with --out.")
    else:
        write_results(out, model, run_at, results)
        print(f"Wrote {out}.")
    if crashed:
        return 3
    return 0 if passed == len(results) else 1


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="eval/run_eval.py",
        description="Run the evaluation cases against the real model and write "
                    "eval/results.json.")
    parser.add_argument("--only", type=lambda text: [i for i in text.split(",") if i],
                        metavar="ID,ID", help="run only these cases")
    parser.add_argument("--type", help="run only the cases of this type")
    parser.add_argument("--out", type=Path, help="write the results here")
    parser.add_argument("--metrics", action="store_true",
                        help="include case timings and provider token counts in results")
    parser.add_argument("--mock", action="store_true",
                        help="use the fake model, to try the harness without a real model")
    parser.add_argument("--cases", type=Path, default=CASES_PATH, help=argparse.SUPPRESS)
    return parser


def _chosen(only: list[str] | None, type: str | None) -> Callable[[Case], bool]:
    """Whether `--only` and `--type` include a case. Only these need an evaluator."""
    return lambda case: (not only or case.id in only) and (not type or case.type == type)


def _selected(cases: list[Case], only: list[str] | None,
              chosen: Callable[[Case], bool]) -> list[Case]:
    unknown = sorted(set(only or ()) - {c.id for c in cases})
    if unknown:
        raise CannotRun(f"No case has the id {', '.join(unknown)}.")
    cases = [c for c in cases if chosen(c)]
    if not cases:
        raise CannotRun("No case matches; nothing to run.")
    return cases


def _output(out: Path | None, *, partial: bool, mock: bool) -> Path | None:
    if out is None:
        return None if partial or mock else RESULTS_PATH
    if (partial or mock) and out.resolve() == RESULTS_PATH.resolve():
        raise CannotRun(f"{RESULTS_PATH.name} is written only by a full run against the "
                        f"real model; give --out another path.")
    return out


def _print(result: Result) -> None:
    mark = "CRASH" if result.crashed else "pass" if result.passed else "FAIL"
    score = "" if result.score is None else f" {result.score:.2f}"
    notes = f"  {result.notes}" if result.notes else ""
    print(f"{mark} {result.id} ({result.type}){score}{notes}")
