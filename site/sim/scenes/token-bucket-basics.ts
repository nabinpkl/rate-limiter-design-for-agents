// Scene token-bucket (home page): one client's bursts against a token bucket,
// showing capacity for bursts and a steady refill.

import { poissonArrivals, seededRandom } from "../random.ts";
import { takeTokens, type TokenBucketState } from "../token-bucket.ts";
import { maxAdmittedInSpan, type LaneDecision, type SceneDefinition } from "./scene.ts";

const DURATION_MS = 8000;

export const tokenBucketScene: SceneDefinition = {
  slug: "token-bucket",
  title: "Token bucket",
  stepSlug: "identity-limit-one-server",
  params: [
    { kind: "number", id: "capacity", label: "Burst capacity", min: 1, max: 40, step: 1, defaultValue: 10 },
    { kind: "number", id: "rate", label: "Refill per second", min: 1, max: 40, step: 1, defaultValue: 5 },
    { kind: "number", id: "seed", label: "Seed", min: 1, max: 999, step: 1, defaultValue: 7 },
  ],
  run(values) {
    const capacity = Number(values.capacity);
    const rate = Number(values.rate);
    const random = seededRandom(Number(values.seed));
    const times: number[] = [];
    for (let start = 200; start < DURATION_MS; start += 1500 + Math.floor(random() * 1000)) {
      times.push(...poissonArrivals(random, rate * 6, start, start + 600));
    }
    times.sort((a, b) => a - b);
    const config = { capacity, refillTokens: rate, periodMs: 1000 };
    let state: TokenBucketState | null = null;
    const decisions: LaneDecision[] = times.map((tMs) => {
      const result = takeTokens(config, state, tMs);
      state = result.state;
      return { tMs, group: "client", allowed: result.decision.allowed, level: result.decision.remainingMilli / 1000 };
    });
    const admitted = decisions.filter((d) => d.allowed).length;
    return {
      durationMs: DURATION_MS,
      markersMs: Array.from({ length: DURATION_MS / 1000 - 1 }, (_, i) => (i + 1) * 1000),
      groups: [{ id: "client", label: "One client" }],
      lanes: [
        {
          id: "token-bucket",
          label: "Token bucket",
          levelLabel: "tokens left",
          levelMax: capacity,
          decisions,
          summary: [
            { label: "Admitted", value: `${admitted} of ${decisions.length}` },
            { label: "Most in any 1 s", value: `${maxAdmittedInSpan(decisions, 1000)}` },
          ],
        },
      ],
    };
  },
};
