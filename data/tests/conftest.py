"""Make the backend's `app` package importable, so the tests check the labels against
the real `Fact` schema and `check_fact` instead of a copy of them."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
