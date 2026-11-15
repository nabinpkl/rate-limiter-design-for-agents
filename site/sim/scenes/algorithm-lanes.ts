// The five algorithms as scene lanes, each configured to "limit per second" so
// they can be compared on the same traffic.

import { maxAdmittedInSpan, type Lane, type LaneState } from "./scene.ts";
import {
  fixedWindowRun,
  nginxLeakyBucketRun,
  slidingWindowCounterRun,
  slidingWindowLogRun,
  tokenBucketRun,
  type LaneRun,
} from "./lanes.ts";
import { ONE_CLIENT_DURATION_MS, WINDOW_MS } from "./one-client-traffic.ts";
import type { SceneRequest } from "./scene.ts";

export type AlgorithmId = "fixed-window" | "sliding-window-log" | "sliding-window-counter" | "token-bucket" | "nginx-leaky-bucket";

// The most each algorithm can admit inside any span shorter than one second,
// configured as below with limit L per second.
export function worstCaseInOneSecond(id: string, limit: number): number {
  if (id === "fixed-window") return 2 * limit;
  if (id === "sliding-window-log") return limit;
  return 2 * limit - 1;
}

function lane(id: AlgorithmId, label: string, rule: string, run: LaneRun, limit: number, state: Omit<LaneState, "samples">): Lane {
  const admitted = run.decisions.filter((d) => d.allowed).length;
  return {
    id,
    label,
    rule,
    decisions: run.decisions,
    state: { ...state, samples: run.samples },
    summary: [
      { label: "Whole run: admitted", value: `${admitted} of ${run.decisions.length}` },
      { label: "Most in any 1 s", value: `${maxAdmittedInSpan(run.decisions, WINDOW_MS)} (worst case ${worstCaseInOneSecond(id, limit)})` },
    ],
  };
}

export function algorithmLane(id: AlgorithmId, requests: SceneRequest[], limit: number): Lane {
  const d = ONE_CLIENT_DURATION_MS;
  switch (id) {
    case "fixed-window":
      return lane(id, "Fixed window", `Counts requests in each 1 s window; the count starts again at every boundary. Limit ${limit}.`, fixedWindowRun(requests, d, limit, WINDOW_MS), limit, {
        label: "Count in this window",
        max: limit,
        threshold: { value: limit, label: "limit" },
      });
    case "sliding-window-log":
      return lane(id, "Sliding window log", `Keeps the time of every admitted request and counts those in the last 1 s. Limit ${limit}.`, slidingWindowLogRun(requests, d, limit, WINDOW_MS), limit, {
        label: "Count in the last 1 s",
        max: limit,
        threshold: { value: limit, label: "limit" },
      });
    case "sliding-window-counter":
      return lane(id, "Sliding window counter", `Estimates the last 1 s from two counts: the previous window's, weighted by how much of it is still inside, plus this window's. Limit ${limit}.`, slidingWindowCounterRun(requests, d, limit, WINDOW_MS), limit, {
        label: "Estimate; the blue part is carried from the previous window",
        max: limit,
        threshold: { value: limit, label: "limit" },
      });
    case "token-bucket":
      return lane(id, "Token bucket", `Each request takes a token; the bucket holds ${limit} and refills ${limit} per second.`, tokenBucketRun(requests, d, limit, limit), limit, {
        label: "Tokens in the bucket",
        max: limit,
        threshold: { value: limit, label: "capacity" },
      });
    case "nginx-leaky-bucket":
      return lane(id, "Leaky bucket (nginx limit_req)", `Each request adds 1 to the excess, which leaks ${limit} per second; a request that would push it above the burst of ${limit - 1} is rejected.`, nginxLeakyBucketRun(requests, d, limit, limit - 1), limit, {
        label: "Excess",
        max: limit,
        threshold: { value: limit - 1, label: "burst" },
      });
  }
}
