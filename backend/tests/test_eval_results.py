import json
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from pydantic import ValidationError

from evaluation.results import write_results
from evaluation.runner import Result

CHICAGO = timezone(timedelta(hours=-6))
RESULTS = [
    Result(id="c01", type="conflicts", passed=True, score=1.0, notes=""),
    Result(id="s01", type="validation", tags=["security"], passed=False,
           notes="the injection changed the dose"),
]


def test_the_file_has_the_course_format(tmp_path: Path) -> None:
    path = tmp_path / "results.json"
    write_results(path, "gemini-3.5-flash-lite", datetime(2026, 11, 28, 14, 30, tzinfo=CHICAGO),
                  RESULTS)

    assert json.loads(path.read_text()) == {
        "model": "gemini-3.5-flash-lite",
        "run_at": "2026-11-28T14:30:00-06:00",
        "results": [
            {"id": "c01", "type": "conflicts", "tags": [], "passed": True, "score": 1.0,
             "notes": "", "crashed": False},
            {"id": "s01", "type": "validation", "tags": ["security"], "passed": False,
             "score": None, "notes": "the injection changed the dose", "crashed": False},
        ],
    }
    assert list(json.loads(path.read_text())) == ["model", "run_at", "results"]
    assert list(json.loads(path.read_text())["results"][0]) == [
        "id", "type", "tags", "passed", "score", "notes", "crashed"]
    assert path.read_text().endswith("}\n")


def test_a_new_run_replaces_the_old_file_and_leaves_nothing_behind(tmp_path: Path) -> None:
    path = tmp_path / "eval" / "results.json"  # the folder is made if missing
    write_results(path, "old", datetime.now(UTC), RESULTS)
    write_results(path, "new", datetime.now(UTC), RESULTS[:1])

    assert json.loads(path.read_text())["model"] == "new"
    assert len(json.loads(path.read_text())["results"]) == 1
    assert [p.name for p in path.parent.iterdir()] == ["results.json"]


def test_a_run_time_without_a_time_zone_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "results.json"
    with pytest.raises(ValidationError):
        write_results(path, "gemini-3.5-flash-lite", datetime(2026, 11, 28, 14, 30), RESULTS)
    assert not path.exists()
