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
