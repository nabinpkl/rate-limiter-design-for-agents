"""Measured run for the ip-limit-at-the-edge step.

Sends the same flood from one client address, with a steady legitimate probe from
another, in three modes:

- baseline: probe only, through the edge, no flood;
- edge: the flood meets nginx's per-IP limit (port 8080), the app has none;
- app: nginx only proxies (port 8081), and the app applies the same per-IP limit.

For each mode it records the api container's CPU time (cgroup cpu.stat) and the
probe's latency and status codes. Run from reference/ with `just measure-edge`.
"""

import argparse
import json
import subprocess
import time
from pathlib import Path

RESULTS_PATH = Path(__file__).parent / "results" / "ip-limit-at-the-edge.json"


def compose(*args: str, env: dict[str, str] | None = None, capture: bool = True) -> str:
    import os

    completed = subprocess.run(
        ["docker", "compose", *args],
        check=True,
        capture_output=capture,
        text=True,
        env={**os.environ, **(env or {})},
    )
    return completed.stdout if capture else ""


def cpu_seconds(service: str) -> float:
    stat = compose("exec", "-T", service, "cat", "/sys/fs/cgroup/cpu.stat")
    usage_usec = next(int(line.split()[1]) for line in stat.splitlines() if line.startswith("usage_usec"))
    return usage_usec / 1_000_000


def load(service: str, url: str, *flags: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        ["docker", "compose", "run", "--rm", "-T", service, url, *flags],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def result_of(process: subprocess.Popen[str], name: str) -> dict:
    stdout, stderr = process.communicate()
    if process.returncode != 0 or not stdout.strip():
        raise RuntimeError(f"{name} failed with exit code {process.returncode}:\n{stderr[-2000:]}")
    return json.loads(stdout.strip().splitlines()[-1])


def run_mode(mode: str, flood_seconds: int, concurrency: int, probe_rate: float) -> dict:
    app_limit = "true" if mode == "app" else "false"
    port = 8081 if mode == "app" else 8080
    compose("up", "-d", "--wait", "api", "edge", env={"APP_IP_LIMIT_ENABLED": app_limit})
    time.sleep(1)
    url = f"http://edge:{port}/public/ping"
    api_before, edge_before = cpu_seconds("api"), cpu_seconds("edge")
    started = time.monotonic()
    flood = None if mode == "baseline" else load("flood", url, "--duration", str(flood_seconds), "--concurrency", str(concurrency))
    time.sleep(3)
    probe = load("probe", url, "--duration", str(flood_seconds - 6), "--rate", str(probe_rate), "--concurrency", "20")
    probe_result = result_of(probe, "probe")
    flood_result = result_of(flood, "flood") if flood else None
    wall_seconds = time.monotonic() - started
    api_cpu = cpu_seconds("api") - api_before
    edge_cpu = cpu_seconds("edge") - edge_before
    return {
        "mode": mode,
        "api_cpu_seconds": round(api_cpu, 2),
        "edge_cpu_seconds": round(edge_cpu, 2),
        "wall_seconds": round(wall_seconds, 1),
        "api_cpu_share": round(api_cpu / wall_seconds, 2),
        "flood": flood_result,
        "probe": probe_result,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--flood-seconds", type=int, default=20)
    parser.add_argument("--concurrency", type=int, default=200)
    parser.add_argument("--probe-rate", type=float, default=10)
    args = parser.parse_args()

    results = [run_mode(mode, args.flood_seconds, args.concurrency, args.probe_rate) for mode in ("baseline", "edge", "app")]
    compose("up", "-d", "--wait", "api", "edge", env={"APP_IP_LIMIT_ENABLED": "false"})
    RESULTS_PATH.parent.mkdir(exist_ok=True)
    RESULTS_PATH.write_text(json.dumps({"settings": vars(args), "runs": results}, indent=2) + "\n")

    bound = 20 * args.flood_seconds + 40
    print(f"Admitted flood bound: 20 per second x {args.flood_seconds} s + burst 40 = {bound}\n")
    print("| Mode | Flood sent | Flood admitted | api CPU s | edge CPU s | api CPU share | Probe p50 ms | Probe p99 ms | Probe statuses |")
    print("|---|---|---|---|---|---|---|---|---|")
    for r in results:
        flood = r["flood"] or {"sent": 0, "statuses": {}}
        p = r["probe"]
        print(
            f"| {r['mode']} | {flood['sent']} | {flood['statuses'].get('200', 0)} | {r['api_cpu_seconds']} | {r['edge_cpu_seconds']} | {r['api_cpu_share']} "
            f"| {p['latency_ms']['p50']} | {p['latency_ms']['p99']} | {p['statuses']} |"
        )
    print(f"\nWritten to {RESULTS_PATH}")


if __name__ == "__main__":
    main()
