import pytest
from pydantic import ValidationError

from app.config import Settings


@pytest.mark.parametrize("limit", ["0"])
def test_an_upload_limit_below_one_stops_the_app_at_start(
    monkeypatch: pytest.MonkeyPatch, limit: str
) -> None:
    monkeypatch.setenv("UPLOAD_LIMIT_PER_DAY", limit)

    with pytest.raises(ValidationError):
        Settings()
