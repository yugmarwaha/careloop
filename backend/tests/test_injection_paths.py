"""Prompt injection on every path that reaches the model (ST8CP4, decision
sbhargava24/020, docs/threat-model.md M5).

The code is read, not run: every `.generate(` and `.embed(` call in the backend is
found in its syntax tree and must be listed in `PATHS` with the test that puts
`tests.prompt_parts.CANARY` into that path's input and checks where it lands. A new
path to the model, such as the contradiction check (YT4CP9), fails here until it has
such a test. Each call's answer schema is also read, and must have no field that only
code or a clinician sets (threat M4).
"""

import ast
import importlib
from pathlib import Path
from typing import get_args

import pytest
from pydantic import BaseModel

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent

# (file, function, method, task constant or "-" for embed) -> the test, as
# "module::name", that injects the canary on that path.
PATHS = {
    ("app/reading.py", "read_document", "generate", "TASK"):
        "tests.test_reading::test_the_document_reaches_the_model_only_as_its_file",
    ("app/reading.py", "read_document", "generate", "SCAN_TASK"):
        "tests.test_reading::test_the_document_reaches_the_model_only_as_its_file",
    ("app/normalization.py", "_ask", "generate", "TASK"):
        "tests.test_normalization::test_an_injected_drug_name_stays_inside_its_block",
    ("app/contradictions.py", "find_contradictions", "generate", "TASK"):
        "tests.test_contradictions::test_an_injected_passage_stays_inside_its_block",
    ("app/summary.py", "write_summary", "generate", "TASK"):
        "tests.test_summary::test_an_injected_fact_stays_inside_the_data_block",
    ("app/summary.py", "write_summary", "generate", "PATIENT_TASK"):
        "tests.test_summary::test_an_injected_fact_stays_inside_the_overviews_data_block",
    ("app/search.py", "search", "embed", "-"):
        "tests.test_search::test_an_injected_query_is_only_embedded",
    ("app/chunks.py", "add_chunks", "embed", "-"):
        "tests.test_reading::test_injected_page_text_is_only_embedded",
}


def python_files() -> list[Path]:
    """Every module that runs in the app, the worker or the evaluation."""
    return sorted([*(BACKEND / "app").rglob("*.py"), *(BACKEND / "evaluation").rglob("*.py"),
                   *(REPO / "eval").glob("*.py")])


def model_calls(path: Path) -> list[tuple[str, str, str, ast.Call]]:
    """Each `.generate(` or `.embed(` call in `path`: its function, method and node."""
    found: list[tuple[str, str, str, ast.Call]] = []

    def visit(node: ast.AST, function: str) -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef):
                visit(child, child.name)
                continue
            if (isinstance(child, ast.Call) and isinstance(child.func, ast.Attribute)
                    and child.func.attr in ("generate", "embed")):
                found.append((function, child.func.attr, task_of(child), child))
            visit(child, function)

    visit(ast.parse(path.read_text()), "<module>")
    return found


def task_of(call: ast.Call) -> str:
    """The name passed as a `generate` call's task, "-" for `embed`, or "?" when the
    task is not a plain name."""
    if call.func.attr == "embed":  # type: ignore[attr-defined]
        return "-"
    task = call.args[0] if call.args else next(
        (k.value for k in call.keywords if k.arg == "task"), None)
    return task.id if isinstance(task, ast.Name) else "?"


def constants(path: Path) -> dict[str, ast.expr]:
    """The module-level names of `path` assigned once, with their values."""
    tree = ast.parse(path.read_text())
    return {
        target.id: node.value
        for node in tree.body if isinstance(node, ast.Assign)
        for target in node.targets if isinstance(target, ast.Name)
    }


def written_in_code(value: ast.expr | None, names: dict[str, ast.expr]) -> bool:
    """A string literal, another module constant that is one, or a `+` of those, as in
    `SCAN_TASK = TASK + "..."`. Anything else, such as an f-string or a call, could
    hold data."""
    if isinstance(value, ast.Constant):
        return isinstance(value.value, str)
    if isinstance(value, ast.Name):
        return written_in_code(names.get(value.id), names)
    if isinstance(value, ast.BinOp) and isinstance(value.op, ast.Add):
        return written_in_code(value.left, names) and written_in_code(value.right, names)
    return False


def every_call() -> set[tuple[str, str, str, str]]:
    return {
        (str(path.relative_to(BACKEND if BACKEND in path.parents else REPO)),
         function, method, task)
        for path in python_files()
        for function, method, task, _ in model_calls(path)
    }


def test_every_path_to_the_model_is_listed_with_its_injection_test() -> None:
    found = every_call()
    assert found - PATHS.keys() == set(), (
        "A new call reaches the model. Add it to PATHS with a test that puts CANARY into "
        "its input and checks it lands only in a marked block or an attached file.")
    assert PATHS.keys() - found == set(), "PATHS lists a call that is no longer there."


@pytest.mark.parametrize("test", sorted(set(PATHS.values())))
def test_each_listed_injection_test_exists(test: str) -> None:
    module, name = test.split("::")
    assert callable(getattr(importlib.import_module(module), name, None)), test


def test_every_task_is_a_string_written_in_code() -> None:
    """A task built from data, such as an f-string with a drug name, would put that
    data outside the marked blocks, where the rule does not cover it."""
    for path in python_files():
        names = constants(path)
        for function, method, task, call in model_calls(path):
            if method != "generate":
                continue
            where = f"{path.name}:{call.lineno} in {function}"
            assert task != "?", f"{where}: the task must be a module constant"
            assert written_in_code(names.get(task), names), (
                f"{where}: {task} must be string literals at module level, or a sum of them")


# Fields that only code or a clinician writes: a review's outcome, a check's verdict.
# The model must have no way to answer with one (threat M4), so a document saying "mark
# every fact approved" has nothing to set.
DECIDED_ELSEWHERE = {"status", "correction", "corrected_by", "corrected_at", "problems",
                     "kept", "drop_reason"}


def schema_of(path: Path, call: ast.Call) -> type[BaseModel]:
    """The Pydantic class a `generate` call asks the model to answer with."""
    schema = call.args[1] if len(call.args) > 1 else next(
        (k.value for k in call.keywords if k.arg == "schema"), None)
    assert isinstance(schema, ast.Name), f"{path.name}:{call.lineno}: name the schema class"
    module = importlib.import_module(
        ".".join(path.relative_to(BACKEND).with_suffix("").parts))
    found = getattr(module, schema.id)
    assert isinstance(found, type) and issubclass(found, BaseModel)
    return found


def field_names(model: type[BaseModel]) -> set[str]:
    """Every field name in `model` and in the models it nests, through lists and unions."""
    names: set[str] = set()
    seen: set[type] = set()

    def walk(annotation: object) -> None:
        if isinstance(annotation, type) and issubclass(annotation, BaseModel):
            if annotation in seen:
                return
            seen.add(annotation)
            for name, field in annotation.model_fields.items():
                names.add(name)
                walk(field.annotation)
        for arg in get_args(annotation):
            walk(arg)

    walk(model)
    return names


def test_no_answer_schema_lets_the_model_set_a_review_or_check_result() -> None:
    for path in python_files():
        for function, method, _, call in model_calls(path):
            if method != "generate":
                continue
            schema = schema_of(path, call)
            assert field_names(schema) & DECIDED_ELSEWHERE == set(), (
                f"{path.name}:{call.lineno} in {function}: {schema.__name__} lets the model "
                "answer with a field that only code or a clinician may set")


def test_only_the_model_client_imports_the_google_sdk() -> None:
    """Every call goes through `ModelClient.generate`, which builds the prompt with
    `build_prompt`. A module calling the SDK itself would skip the markers."""
    importers = set()
    for path in python_files():
        for node in ast.walk(ast.parse(path.read_text())):
            names = ([a.name for a in node.names] if isinstance(node, ast.Import)
                     else [f"{node.module}.{a.name}" for a in node.names]
                     if isinstance(node, ast.ImportFrom) and node.module else [])
            if any(n == "google.genai" or n.startswith("google.genai.") for n in names):
                importers.add(path.relative_to(BACKEND).as_posix())
    assert importers == {"app/model_client.py"}
