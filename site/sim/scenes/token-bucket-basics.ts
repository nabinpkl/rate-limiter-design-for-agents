// Scene token-bucket (home page): one client's bursts against a token bucket,
// showing capacity for bursts and a steady refill.

import { poissonArrivals, seededRandom } from "../random.ts";
import { tokenBucketRun } from "./lanes.ts";
import { maxAdmittedInSpan, type SceneDefinition, type SceneRequest } from "./scene.ts";

const DURATION_MS = 8000;

export const tokenBucketScene: SceneDefinition = {
  slug: "token-bucket",
  title: "Token bucket",
  home: { kind: "step", slug: "identity-limit-one-server" },
  takeaway:
    "A full bucket lets a burst through at once; after that, requests pass only as fast as the bucket refills.",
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
    const requests: SceneRequest[] = times.sort((a, b) => a - b).map((tMs) => ({ tMs, client: "client", group: "client", cost: 1 }));
    const run = tokenBucketRun(requests, DURATION_MS, capacity, rate);
    const admitted = run.decisions.filter((d) => d.allowed).length;
    return {
      durationMs: DURATION_MS,
      markersMs: Array.from({ length: DURATION_MS / 1000 - 1 }, (_, i) => (i + 1) * 1000),
      groups: [{ id: "client", label: "One client" }],
      lanes: [
        {
          id: "token-bucket",
          label: "Token bucket",
          rule: `Each request takes a token; the bucket holds ${capacity} and refills ${rate} per second.`,
          decisions: run.decisions,
          state: { label: "Tokens in the bucket", max: capacity, threshold: { value: capacity, label: "capacity" }, samples: run.samples },
          summary: [
            { label: "Whole run: admitted", value: `${admitted} of ${run.decisions.length}` },
            { label: "Most in any 1 s", value: `${maxAdmittedInSpan(run.decisions, 1000)}` },
          ],
        },
      ],
    };
  },
};
