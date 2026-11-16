// Runs a scene's requests through one limiter, recording each decision with its
// reason and the limiter's state sampled over time, so refills, leaks and window
// resets show as they happen.

import type { Limiter, LimiterReading } from "../limiters.ts";
import {
  fixedWindowLimiter,
  nginxLeakyBucketLimiter,
  slidingWindowCounterLimiter,
  slidingWindowLogLimiter,
  tokenBucketLimiter,
} from "../limiters.ts";
import type { LaneDecision, StateSample, SceneRequest } from "./scene.ts";

const SAMPLE_STEP_MS = 10;

export interface LaneRun {
  decisions: LaneDecision[];
  samples: StateSample[];
}

// `peek` reads the state at a time without charging; `take` decides one request.
export function simulate<S>(
  requests: SceneRequest[],
  durationMs: number,
  peek: (state: S | null, tMs: number) => LimiterReading,
  take: (state: S | null, request: SceneRequest) => { allowed: boolean; why: string; state: S },
): LaneRun {
  const decisions: LaneDecision[] = [];
  const samples: StateSample[] = [];
  let state: S | null = null;
  let nextSampleMs = 0;
  const sampleUntil = (tMs: number) => {
    for (; nextSampleMs < tMs; nextSampleMs += SAMPLE_STEP_MS) samples.push({ tMs: nextSampleMs, ...peek(state, nextSampleMs) });
  };
  for (const request of requests) {
    sampleUntil(request.tMs);
    samples.push({ tMs: request.tMs, ...peek(state, request.tMs) });
    const result = take(state, request);
    state = result.state;
    samples.push({ tMs: request.tMs, ...peek(state, request.tMs) });
    decisions.push({ tMs: request.tMs, group: request.group, allowed: result.allowed, why: result.why });
  }
  sampleUntil(durationMs + 1);
  return { decisions, samples };
}

export function runLimiter<S>(limiter: Limiter<S>, requests: SceneRequest[], durationMs: number): LaneRun {
  return simulate<S>(requests, durationMs, limiter.peek, (state, r) => limiter.take(state, r.tMs, r.cost));
}

export const fixedWindowRun = (requests: SceneRequest[], durationMs: number, limit: number, windowMs: number) =>
  runLimiter(fixedWindowLimiter(limit, windowMs), requests, durationMs);
export const slidingWindowLogRun = (requests: SceneRequest[], durationMs: number, limit: number, windowMs: number) =>
  runLimiter(slidingWindowLogLimiter(limit, windowMs), requests, durationMs);
export const slidingWindowCounterRun = (requests: SceneRequest[], durationMs: number, limit: number, windowMs: number) =>
  runLimiter(slidingWindowCounterLimiter(limit, windowMs), requests, durationMs);
export const tokenBucketRun = (requests: SceneRequest[], durationMs: number, capacity: number, refillPerSecond: number) =>
  runLimiter(tokenBucketLimiter(capacity, refillPerSecond), requests, durationMs);
export const nginxLeakyBucketRun = (requests: SceneRequest[], durationMs: number, ratePerSecond: number, burst: number) =>
  runLimiter(nginxLeakyBucketLimiter(ratePerSecond, burst), requests, durationMs);
