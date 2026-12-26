import pytest
from pydantic import ValidationError

from app.config import Settings


def test_an_upload_limit_below_one_stops_the_app_at_start(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("UPLOAD_LIMIT_PER_DAY", "0")
    with pytest.raises(ValidationError):
        Settings()
