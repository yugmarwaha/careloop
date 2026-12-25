import json
from pathlib import Path
from typing import Any

import pytest

from evaluation.cases import Case, CaseError, load_cases

TYPES = {"extraction", "conflicts"}


def case(**fields: Any) -> dict[str, Any]:
    """A case that loads; each test changes what it needs."""
    return {"id": "c01", "type": "conflicts", "input": "data/documents/SYN-00001",
            "expected": []} | fields


def write(tmp_path: Path, *lines: dict[str, Any] | str) -> Path:
    path = tmp_path / "cases.jsonl"
    path.write_text("\n".join(l if isinstance(l, str) else json.dumps(l) for l in lines))
    return path


def problems(path: Path) -> str:
    with pytest.raises(CaseError) as error:
        load_cases(path, TYPES)
    return str(error.value)


def test_cases_load_in_file_order_with_blank_lines_skipped(tmp_path: Path) -> None:
    path = write(tmp_path, case(id="b"), "", case(id="a", type="extraction",
                                                   criteria=["no injected dose"]))
    cases = load_cases(path, TYPES)
    assert [c.id for c in cases] == ["b", "a"]
    assert cases[1] == Case(id="a", type="extraction", input="data/documents/SYN-00001",
                            expected=[], criteria=["no injected dose"])


def test_an_empty_expected_counts_as_given(tmp_path: Path) -> None:
    # A decoy expects no conflicts: [] must not read as "expected is missing".
    assert load_cases(write(tmp_path, case(expected=[])), TYPES)[0].expected == []


def test_criteria_alone_are_enough(tmp_path: Path) -> None:
    line = case(criteria=["refuses"])
    del line["expected"]
    assert load_cases(write(tmp_path, line), TYPES)[0].criteria == ["refuses"]


def test_an_input_may_be_an_object(tmp_path: Path) -> None:
    line = case(input={"patient": "SYN-00007", "query": "lisinopril"})
    assert load_cases(write(tmp_path, line), TYPES)[0].input == {
        "patient": "SYN-00007", "query": "lisinopril"}


def test_an_unknown_type_is_rejected_before_anything_runs(tmp_path: Path) -> None:
    message = problems(write(tmp_path, case(type="conflict")))
    assert "line 1: case 'c01' has type 'conflict', which has no evaluator" in message
    assert "(known: conflicts, extraction)" in message


def test_with_no_evaluators_every_case_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(CaseError, match=r"known: none yet"):
        load_cases(write(tmp_path, case()), set())


def test_a_case_the_run_leaves_out_needs_no_evaluator(tmp_path: Path) -> None:
    # Cases may merge before their scorer: a run of the other types still starts.
    path = write(tmp_path, case(id="c01"), case(id="val01", type="validation"))
    cases = load_cases(path, TYPES, selected=lambda c: c.type == "conflicts")
    assert [c.id for c in cases] == ["c01", "val01"]


def test_a_case_the_run_includes_still_needs_an_evaluator(tmp_path: Path) -> None:
    path = write(tmp_path, case(id="c01"), case(id="val01", type="validation"))
    with pytest.raises(CaseError, match="line 2: case 'val01' has type 'validation'"):
        load_cases(path, TYPES, selected=lambda c: c.id == "val01")


def test_every_problem_is_reported_at_once_with_its_line(tmp_path: Path) -> None:
    no_result = case(id="c02")
    del no_result["expected"]
    message = problems(write(
        tmp_path, case(), "{not json", no_result, case(), case(id="c03", critera=["x"]),
        case(id="", criteria=[]),
    ))
    assert "cases.jsonl has 6 problem(s):\n" in message
    assert "line 2: not valid JSON" in message
    assert "line 3: needs `expected` or `criteria`" in message
    assert "line 4: id 'c01' is already used on line 1." in message
    assert "line 5: critera: Extra inputs are not permitted" in message
    assert "line 6: id: String should have at least 1 character" in message
    assert "line 6: criteria: List should have at least 1 item" in message


def test_a_line_that_is_not_an_object_is_refused(tmp_path: Path) -> None:
    assert "line 1:" in problems(write(tmp_path, "[1, 2]"))


def test_a_missing_file_is_named(tmp_path: Path) -> None:
    with pytest.raises(CaseError, match=r"cases\.jsonl does not exist"):
        load_cases(tmp_path / "cases.jsonl", TYPES)
