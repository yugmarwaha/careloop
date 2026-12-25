"""The evaluation harness (requirements.md, T7): runs `eval/cases.jsonl` against the
real model and writes `eval/results.json`. It lives beside `app/`, not in it, so the
image the API and worker run from does not carry it."""
