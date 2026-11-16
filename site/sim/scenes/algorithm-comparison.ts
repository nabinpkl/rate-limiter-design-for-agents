// Scene algorithm-comparison (catalog page algorithms): one client's traffic through
// the five algorithms, each set to the same limit per second.

import { algorithmLane } from "./algorithm-lanes.ts";
import { ONE_CLIENT_DURATION_MS, oneClientTraffic, trafficParam, windowMarkers } from "./one-client-traffic.ts";
import type { SceneDefinition } from "./scene.ts";

export const algorithmComparisonScene: SceneDefinition = {
  slug: "algorithm-comparison",
  title: "Five algorithms, one client",
  home: { kind: "catalog", name: "algorithms" },
  takeaway:
    "One client's traffic through five limiters set to the same limit: what each remembers decides how its bursts get through.",
  params: [
    trafficParam,
    { kind: "number", id: "limit", label: "Limit per second", min: 2, max: 40, step: 1, defaultValue: 10 },
    { kind: "number", id: "seed", label: "Seed", min: 1, max: 999, step: 1, defaultValue: 7 },
  ],
  run(values) {
    const limit = Number(values.limit);
    const requests = oneClientTraffic(String(values.pattern), limit, Number(values.seed));
    return {
      durationMs: ONE_CLIENT_DURATION_MS,
      markersMs: windowMarkers,
      groups: [{ id: "client", label: "One client" }],
      lanes: (["fixed-window", "sliding-window-log", "sliding-window-counter", "token-bucket", "nginx-leaky-bucket"] as const).map((id) =>
        algorithmLane(id, requests, limit),
      ),
    };
  },
};
