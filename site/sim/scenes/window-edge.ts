// Scene window-edge (ip-limit-at-the-edge). Over any one second, all three limits can
// admit close to twice the limit in the worst case: a fixed window 2L, a sliding window
// counter and a token bucket (capacity L, refill L per second) 2L - 1. What differs is
// who gets it: a fixed window gives it at every boundary to traffic timed for it; the
// other two only to a client that was quiet just before.

import { poissonArrivals, seededRandom } from "../random.ts";
import { takeTokens, type TokenBucketState } from "../token-bucket.ts";
import { takeFixedWindow, takeSlidingWindowCounter, type WindowState } from "../window-limit.ts";
import { maxAdmittedInSpan, type Lane, type LaneDecision, type SceneDefinition, type SceneRequest } from "./scene.ts";

const WINDOW_MS = 1000;
const DURATION_MS = 8000;

function traffic(pattern: string, limit: number, seed: number): SceneRequest[] {
  const random = seededRandom(seed);
  const times: number[] = [];
  if (pattern === "boundary-burst") {
    for (let boundary = 1000; boundary < DURATION_MS; boundary += 2000) {
      for (let i = 0; i < limit; i++) {
        times.push(boundary - 150 + Math.floor((i * 150) / limit));
        times.push(boundary + Math.floor((i * 150) / limit));
      }
    }
  } else if (pattern === "steady") {
    times.push(...poissonArrivals(random, limit * 1.5, 0, DURATION_MS));
  } else {
    for (let start = 0; start < DURATION_MS; start += 500 + Math.floor(random() * 1000)) {
      times.push(...poissonArrivals(random, limit * 8, start, start + 250));
    }
  }
  return times.sort((a, b) => a - b).map((tMs) => ({ tMs, client: "client", group: "client", cost: 1 }));
}

// The most each lane can admit inside any span shorter than one second.
export function worstCaseInOneSecond(laneId: string, limit: number): number {
  return laneId === "fixed-window" ? 2 * limit : 2 * limit - 1;
}

function lane(id: string, label: string, levelMax: number, limit: number, decisions: LaneDecision[]): Lane {
  const admitted = decisions.filter((d) => d.allowed).length;
  return {
    id,
    label,
    levelLabel: "requests left",
    levelMax,
    decisions,
    summary: [
      { label: "Admitted", value: `${admitted} of ${decisions.length}` },
      { label: "Most in any 1 s", value: `${maxAdmittedInSpan(decisions, WINDOW_MS)} (worst case ${worstCaseInOneSecond(id, limit)})` },
    ],
  };
}

export const windowEdgeScene: SceneDefinition = {
  slug: "window-edge",
  title: "Window edge",
  stepSlug: "ip-limit-at-the-edge",
  params: [
    {
      kind: "choice",
      id: "pattern",
      label: "Traffic",
      options: [
        { value: "boundary-burst", label: "Bursts at window edges" },
        { value: "steady", label: "Steady, 1.5 times the limit" },
        { value: "random", label: "Random bursts" },
      ],
      defaultValue: "boundary-burst",
    },
    { kind: "number", id: "limit", label: "Limit per second", min: 2, max: 40, step: 1, defaultValue: 10 },
    { kind: "number", id: "seed", label: "Seed", min: 1, max: 999, step: 1, defaultValue: 7 },
  ],
  run(values) {
    const limit = Number(values.limit);
    const requests = traffic(String(values.pattern), limit, Number(values.seed));
    const windowConfig = { limit, windowMs: WINDOW_MS };
    const bucketConfig = { capacity: limit, refillTokens: limit, periodMs: WINDOW_MS };

    let fixed: WindowState | null = null;
    let sliding: WindowState | null = null;
    let bucket: TokenBucketState | null = null;
    const fixedDecisions: LaneDecision[] = [];
    const slidingDecisions: LaneDecision[] = [];
    const bucketDecisions: LaneDecision[] = [];
    for (const r of requests) {
      const f = takeFixedWindow(windowConfig, fixed, r.tMs, r.cost);
      fixed = f.state;
      fixedDecisions.push({ tMs: r.tMs, group: r.group, allowed: f.decision.allowed, level: f.decision.remaining });
      const s = takeSlidingWindowCounter(windowConfig, sliding, r.tMs, r.cost);
      sliding = s.state;
      slidingDecisions.push({ tMs: r.tMs, group: r.group, allowed: s.decision.allowed, level: s.decision.remaining });
      const b = takeTokens(bucketConfig, bucket, r.tMs, r.cost);
      bucket = b.state;
      bucketDecisions.push({ tMs: r.tMs, group: r.group, allowed: b.decision.allowed, level: b.decision.remainingMilli / 1000 });
    }
    return {
      durationMs: DURATION_MS,
      markersMs: Array.from({ length: DURATION_MS / WINDOW_MS - 1 }, (_, i) => (i + 1) * WINDOW_MS),
      groups: [{ id: "client", label: "One client" }],
      lanes: [
        lane("fixed-window", "Fixed window", limit, limit, fixedDecisions),
        lane("sliding-window-counter", "Sliding window counter", limit, limit, slidingDecisions),
        lane("token-bucket", "Token bucket", limit, limit, bucketDecisions),
      ],
    };
  },
};
