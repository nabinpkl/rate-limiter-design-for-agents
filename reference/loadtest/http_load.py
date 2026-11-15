"""Send HTTP requests at a target for a fixed time and print a JSON summary.

Two shapes: a flood (as many requests as `--concurrency` connections allow) and a
probe (a steady `--rate` of requests per second, standing in for legitimate traffic).
"""

import argparse
import asyncio
import json
import time
from collections import Counter

import aiohttp


def percentile(sorted_values: list[float], fraction: float) -> float | None:
    if not sorted_values:
        return None
    index = min(len(sorted_values) - 1, int(fraction * len(sorted_values)))
    return round(sorted_values[index], 2)


async def run(url: str, duration_s: float, concurrency: int, rate: float | None) -> dict:
    statuses: Counter[str] = Counter()
    latencies_ms: list[float] = []
    # From the first admitted request's send to the last admitted response: the span
    # a limit's bound (burst + rate x span) applies to. Requests in flight at the
    # deadline finish after it, so this can be a little longer than duration_s.
    admitted_span: list[float] = []
    deadline = time.monotonic() + duration_s
    timeout = aiohttp.ClientTimeout(total=10)
    connector = aiohttp.TCPConnector(limit=concurrency)

    async def one(session: aiohttp.ClientSession) -> None:
        started = time.perf_counter()
        sent_at = time.monotonic()
        try:
            async with session.get(url) as response:
                await response.read()
                statuses[str(response.status)] += 1
                if response.status == 200:
                    done_at = time.monotonic()
                    if not admitted_span:
                        admitted_span[:] = [sent_at, done_at]
                    admitted_span[0] = min(admitted_span[0], sent_at)
                    admitted_span[1] = max(admitted_span[1], done_at)
        except (aiohttp.ClientError, TimeoutError) as error:
            statuses[type(error).__name__] += 1
            return
        latencies_ms.append((time.perf_counter() - started) * 1000)

    async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
        if rate is None:
            async def worker() -> None:
                while time.monotonic() < deadline:
                    await one(session)

            await asyncio.gather(*(worker() for _ in range(concurrency)))
        else:
            tasks = []
            interval = 1 / rate
            next_at = time.monotonic()
            while next_at < deadline:
                tasks.append(asyncio.create_task(one(session)))
                next_at += interval
                await asyncio.sleep(max(0.0, next_at - time.monotonic()))
            await asyncio.gather(*tasks)

    latencies_ms.sort()
    return {
        "url": url,
        "duration_s": duration_s,
        "admitted_span_s": round(admitted_span[1] - admitted_span[0], 3) if admitted_span else 0.0,
        "sent": sum(statuses.values()),
        "statuses": dict(statuses),
        "latency_ms": {"p50": percentile(latencies_ms, 0.5), "p95": percentile(latencies_ms, 0.95), "p99": percentile(latencies_ms, 0.99)},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--duration", type=float, default=10)
    parser.add_argument("--concurrency", type=int, default=100)
    parser.add_argument("--rate", type=float, default=None, help="requests per second; omit for a flood")
    args = parser.parse_args()
    print(json.dumps(asyncio.run(run(args.url, args.duration, args.concurrency, args.rate))))


if __name__ == "__main__":
    main()
