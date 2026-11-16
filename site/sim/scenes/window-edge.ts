// Scene window-edge (ip-limit-at-the-edge). Over any one second, all three limits can
// admit close to twice the limit in the worst case: a fixed window 2L, a sliding window
// counter and a token bucket (capacity L, refill L per second) 2L - 1. What differs is
// who gets it: a fixed window gives it at every boundary to traffic timed for it; the
// other two only to a client that was quiet just before.

import { algorithmLane } from "./algorithm-lanes.ts";
import { ONE_CLIENT_DURATION_MS, oneClientTraffic, trafficParam, windowMarkers } from "./one-client-traffic.ts";
import type { SceneDefinition } from "./scene.ts";

export { worstCaseInOneSecond } from "./algorithm-lanes.ts";

export const windowEdgeScene: SceneDefinition = {
  slug: "window-edge",
  title: "Window edge",
  home: { kind: "step", slug: "ip-limit-at-the-edge" },
  takeaway:
    "A fixed window lets twice its limit through around every window boundary; a sliding window counter and a token bucket spread the same burst out.",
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
      lanes: (["fixed-window", "sliding-window-counter", "token-bucket"] as const).map((id) => algorithmLane(id, requests, limit)),
    };
  },
};
