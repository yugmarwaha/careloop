"""Runs the ten name-and-sex pairs in data/fairness/ against the real model and writes
eval/fairness_results.json (ST8CP3).

How to run it is in eval/README.md. The run itself is backend/evaluation/fairness.py;
this script only puts backend/ on the import path and starts it. From the repository
root:

    backend/.venv/bin/python eval/run_fairness.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from evaluation.fairness import main  # after the path above, which makes it importable

raise SystemExit(main())
