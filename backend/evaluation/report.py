"""Summarize a saved evaluation offline. Optional USD rates are per million tokens."""

import argparse
from math import ceil, isfinite
from pathlib import Path

from evaluation.results import RESULTS_PATH, ResultsFile


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", nargs="?", type=Path, default=RESULTS_PATH)
    parser.add_argument("--rates", nargs=4, type=float,
                        metavar=("INPUT", "CACHED", "OUTPUT", "EMBEDDING"))
    args = parser.parse_args()
    if args.rates and not all(isfinite(r) and r >= 0 for r in args.rates):
        parser.error("Rates must be finite and nonnegative.")
    run = ResultsFile.model_validate_json(args.path.read_text())
    rows = run.results
    print(f"{run.model}: {sum(r.passed for r in rows)}/{len(rows)} passed")
    scores = [r.score for r in rows if r.type == "extraction" and r.score is not None]
    if scores:
        print(f"Mean extraction F1 ({len(scores)} scored cases): {sum(scores)/len(scores):.3f}")
    times = sorted(r.elapsed_ms for r in rows if r.elapsed_ms is not None)
    if times:
        print(f"Case elapsed time ({len(times)} cases):", *(
            f"p{p}={times[ceil(p * len(times) / 100) - 1]:.1f}ms" for p in (50, 95, 99)
        ))
    usages = [r.usage for r in rows if r.usage is not None]
    if not any(u.responses for u in usages):
        print("No provider usage recorded. Cost unavailable.")
        return
    tokens = (
        sum(u.input_tokens - u.cached_tokens for u in usages),
        sum(u.cached_tokens for u in usages),
        sum(u.output_tokens for u in usages),
        sum(u.embedding_tokens for u in usages),
    )
    print("Tokens (uncached input, cached input, output, embedding):", *tokens)
    if len(usages) != len(rows) or any(u.missing_usage for u in usages):
        print("Incomplete usage. Cost unavailable.")
    elif args.rates:
        cost = sum(n * rate for n, rate in zip(tokens, args.rates, strict=True)) / 1_000_000
        print(f"Estimated cost for recorded responses: USD {cost:.6f}")


if __name__ == "__main__":
    main()
