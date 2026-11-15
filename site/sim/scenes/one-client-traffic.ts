// Traffic from one client, shared by the scenes that compare algorithms.

import { poissonArrivals, seededRandom } from "../random.ts";
import type { ChoiceParam, SceneRequest } from "./scene.ts";

export const ONE_CLIENT_DURATION_MS = 8000;
export const WINDOW_MS = 1000;

export const trafficParam: ChoiceParam = {
  kind: "choice",
  id: "pattern",
  label: "Traffic",
  options: [
    { value: "boundary-burst", label: "Bursts at window edges" },
    { value: "steady", label: "Steady, 1.5 times the limit" },
    { value: "random", label: "Random bursts" },
  ],
  defaultValue: "boundary-burst",
};

export function oneClientTraffic(pattern: string, limit: number, seed: number): SceneRequest[] {
  const random = seededRandom(seed);
  const times: number[] = [];
  if (pattern === "boundary-burst") {
    // The limit just before a window boundary, and the limit again just after it.
    for (let boundary = 1000; boundary < ONE_CLIENT_DURATION_MS; boundary += 2000) {
      for (let i = 0; i < limit; i++) {
        times.push(boundary - 150 + Math.floor((i * 150) / limit));
        times.push(boundary + Math.floor((i * 150) / limit));
      }
    }
  } else if (pattern === "steady") {
    times.push(...poissonArrivals(random, limit * 1.5, 0, ONE_CLIENT_DURATION_MS));
  } else {
    for (let start = 0; start < ONE_CLIENT_DURATION_MS; start += 500 + Math.floor(random() * 1000)) {
      times.push(...poissonArrivals(random, limit * 8, start, start + 250));
    }
  }
  return times.sort((a, b) => a - b).map((tMs) => ({ tMs, client: "client", group: "client", cost: 1 }));
}

export const windowMarkers = Array.from({ length: ONE_CLIENT_DURATION_MS / WINDOW_MS - 1 }, (_, i) => (i + 1) * WINDOW_MS);
