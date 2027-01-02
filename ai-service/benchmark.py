"""Send a fixed JSONL corpus to an already-running inference service."""
import argparse
import json
import math
from collections import Counter
from contextlib import ExitStack
from itertools import islice
from pathlib import Path
from time import perf_counter
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def run_request(url, row, timeout):
    body = {key: row[key] for key in ("instruction", "scene")}
    request = Request(
        url, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    start = perf_counter()
    try:
        with urlopen(request, timeout=timeout) as response:
            output = json.load(response)
        result = {"outcome": "valid_plan", "plan": output}
    except HTTPError as exc:
        with exc:
            error = json.load(exc)
        result = {"outcome": f"http_{exc.code}", "error": error}
    except (URLError, TimeoutError):
        result = {"outcome": "transport_error"}
    return {**result, "milliseconds": round((perf_counter() - start) * 1000, 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path, help="JSONL of instruction, scene and optional gold output")
    parser.add_argument("--url", default="http://127.0.0.1:8010/v1/plan")
    parser.add_argument("--limit", type=int, default=25)
    parser.add_argument("--warmup", type=int, default=2)
    parser.add_argument("--client-timeout", type=float, default=130)
    parser.add_argument("--predictions", type=Path, help="Create a new JSONL file of per-row outcomes and plans")
    args = parser.parse_args()
    if args.limit < 1 or args.warmup < 0 or args.client_timeout <= 0:
        parser.error("Use a positive limit and client timeout, and a nonnegative warmup.")

    with args.corpus.open(encoding="utf-8") as stream:
        rows = [json.loads(line) for line in islice((line for line in stream if line.strip()), args.limit)]
    if not rows:
        parser.error("The corpus contains no records.")

    for _ in range(args.warmup):
        result = run_request(args.url, rows[0], args.client_timeout)
        if result["outcome"] == "transport_error":
            parser.error("Unable to connect to the inference service during warmup.")

    outcomes = Counter()
    quality = Counter()
    times = []
    with ExitStack() as stack:
        output = None
        if args.predictions is not None:
            output = stack.enter_context(args.predictions.open("x", encoding="utf-8"))
        for index, row in enumerate(rows, start=1):
            result = run_request(args.url, row, args.client_timeout)
            outcomes[result["outcome"]] += 1
            times.append(result["milliseconds"])
            gold = row.get("output")
            plan = result.get("plan", {})
            if isinstance(gold, dict):
                quality["labeled"] += 1
                quality["status_match"] += plan.get("status") == gold.get("status")
                if gold["status"] == "ok":
                    quality["labeled_executable"] += 1
                    quality["exact_steps"] += plan.get("steps") == gold["steps"]
            if output is not None:
                print(json.dumps({"row": index, **result}, ensure_ascii=False), file=output)

    times.sort()
    print(json.dumps({
        "requests": len(times),
        "outcomes": outcomes,
        "latency_ms": {
            f"p{percent}": times[math.ceil(len(times) * percent / 100) - 1] for percent in (50, 95)
        },
        "quality": quality,
    }, indent=2))


if __name__ == "__main__":
    main()
