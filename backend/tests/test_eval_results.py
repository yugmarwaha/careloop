from datetime import datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from evaluation.results import write_results
from evaluation.runner import Result

RESULTS = [
    Result(id="c01", type="conflicts", passed=True, score=1.0, notes=""),
    Result(id="s01", type="validation", tags=["security"], passed=False,
           notes="the injection changed the dose"),
]


def test_a_run_time_without_a_time_zone_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "results.json"
    with pytest.raises(ValidationError):
        write_results(path, "gpt-6.1-terra", datetime(2026, 11, 28, 14, 30), RESULTS)
    assert not path.exists()
