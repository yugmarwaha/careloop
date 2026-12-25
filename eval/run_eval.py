"""Runs eval/cases.jsonl against the real model and writes eval/results.json.

How to run it is in eval/README.md. The harness itself is backend/evaluation/; this
script only puts backend/ on the import path and starts it. From the repository root:

    backend/.venv/bin/python eval/run_eval.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from evaluation.cli import main  # after the path above, which makes it importable

raise SystemExit(main())
