// One lane per algorithm: the same requests through each limiter, the decision
// and its reason for every request, and the limiter's state sampled over time
// so refills, leaks and window resets show as they happen.

import { nginxExcessAtMilli, takeNginxLeakyBucket, type NginxLeakyBucketState } from "../nginx-leaky-bucket.ts";
import { slidingLogCountAt, takeSlidingWindowLog, type SlidingLogState } from "../sliding-window-log.ts";
import { takeTokens, tokensAtMilli, type TokenBucketState } from "../token-bucket.ts";
import { takeFixedWindow, takeSlidingWindowCounter, type WindowState } from "../window-limit.ts";
import type { LaneDecision, StateSample, SceneRequest } from "./scene.ts";

const SAMPLE_STEP_MS = 10;

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)} s`;
const amount = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

// Runs requests through one limiter, recording decisions and the state curve.
// `peek` reads the state at a time without charging; `take` decides one request.
export function simulate<S>(
  requests: SceneRequest[],
  durationMs: number,
  peek: (state: S | null, tMs: number) => Omit<StateSample, "tMs">,
  take: (state: S | null, request: SceneRequest) => { allowed: boolean; why: string; state: S },
): { decisions: LaneDecision[]; samples: StateSample[] } {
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

export interface LaneRun {
  decisions: LaneDecision[];
  samples: StateSample[];
}

export function fixedWindowRun(requests: SceneRequest[], durationMs: number, limit: number, windowMs: number): LaneRun {
  const config = { limit, windowMs };
  const countAt = (state: WindowState | null, tMs: number) =>
    state !== null && Math.floor(tMs / windowMs) <= state.windowIndex ? state.currentCount : 0;
  return simulate<WindowState>(
    requests,
    durationMs,
    (state, tMs) => ({ value: countAt(state, tMs) }),
    (state, r) => {
      const before = countAt(state, r.tMs);
      const { decision, state: next } = takeFixedWindow(config, state, r.tMs, r.cost);
      const start = Math.floor(r.tMs / windowMs) * windowMs;
      const window = `window ${seconds(start)} to ${seconds(start + windowMs)}`;
      const why = decision.allowed
        ? `Admitted: ${before} + 1 = ${before + 1}, within the limit of ${limit} for the ${window}.`
        : `Rejected: the ${window} already has ${before} of ${limit}. The count starts again at ${seconds(start + windowMs)}.`;
      return { allowed: decision.allowed, why, state: next };
    },
  );
}

export function slidingWindowLogRun(requests: SceneRequest[], durationMs: number, limit: number, windowMs: number): LaneRun {
  const config = { limit, windowMs };
  return simulate<SlidingLogState>(
    requests,
    durationMs,
    (state, tMs) => ({ value: slidingLogCountAt(config, state, tMs) }),
    (state, r) => {
      const before = slidingLogCountAt(config, state, r.tMs);
      const { decision, state: next } = takeSlidingWindowLog(config, state, r.tMs, r.cost);
      const span = `since ${seconds(Math.max(0, r.tMs - windowMs))}`;
      const why = decision.allowed
        ? `Admitted: ${before} admitted ${span}, so this one makes ${before + 1} of ${limit}.`
        : `Rejected: ${before} admitted ${span}, the limit is ${limit}. The oldest leaves the window in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  );
}

export function slidingWindowCounterRun(requests: SceneRequest[], durationMs: number, limit: number, windowMs: number): LaneRun {
  const config = { limit, windowMs };
  // The estimate in parts: the previous window's count, weighted by how much of it
  // the last windowMs still covers, plus this window's count.
  const parts = (state: WindowState | null, tMs: number) => {
    if (state === null) return { previous: 0, weight: 0, carried: 0, current: 0 };
    const index = Math.floor(tMs / windowMs);
    const elapsed = tMs - index * windowMs;
    const weight = (windowMs - elapsed) / windowMs;
    let previous = 0;
    let current = 0;
    if (index === state.windowIndex) {
      previous = state.previousCount;
      current = state.currentCount;
    } else if (index === state.windowIndex + 1) {
      previous = state.currentCount;
    }
    return { previous, weight, carried: previous * weight, current };
  };
  return simulate<WindowState>(
    requests,
    durationMs,
    (state, tMs) => {
      const p = parts(state, tMs);
      return { value: p.carried + p.current, carried: p.carried };
    },
    (state, r) => {
      const p = parts(state, r.tMs);
      const { decision, state: next } = takeSlidingWindowCounter(config, state, r.tMs, r.cost);
      const estimate = `${p.previous} × ${p.weight.toFixed(2)} + ${p.current} + 1 = ${amount(p.carried + p.current + 1)}`;
      const why = decision.allowed
        ? `Admitted: estimate ${estimate}, within the limit of ${limit}.`
        : `Rejected: estimate ${estimate}, above the limit of ${limit}. Retry in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  );
}

export function tokenBucketRun(requests: SceneRequest[], durationMs: number, capacity: number, refillPerSecond: number): LaneRun {
  const config = { capacity, refillTokens: refillPerSecond, periodMs: 1000 };
  return simulate<TokenBucketState>(
    requests,
    durationMs,
    (state, tMs) => ({ value: tokensAtMilli(config, state, tMs) / 1000 }),
    (state, r) => {
      const before = tokensAtMilli(config, state, r.tMs) / 1000;
      const { decision, state: next } = takeTokens(config, state, r.tMs, r.cost);
      const why = decision.allowed
        ? `Admitted: ${amount(before)} tokens in the bucket, one taken, ${amount(decision.remainingMilli / 1000)} left.`
        : `Rejected: ${amount(before)} tokens, less than 1. The bucket refills ${refillPerSecond} per second, so the next token is in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  );
}

export function nginxLeakyBucketRun(requests: SceneRequest[], durationMs: number, ratePerSecond: number, burst: number): LaneRun {
  const config = { ratePerSecond, burst };
  return simulate<NginxLeakyBucketState>(
    requests,
    durationMs,
    (state, tMs) => ({ value: nginxExcessAtMilli(config, state, tMs) / 1000 }),
    (state, r) => {
      const before = nginxExcessAtMilli(config, state, r.tMs) / 1000;
      const { decision, state: next } = takeNginxLeakyBucket(config, state, r.tMs);
      const candidate = decision.candidateExcessMilli / 1000;
      const why =
        state === null
          ? `Admitted: the first request for this key starts the bucket at 0.`
          : decision.allowed
            ? `Admitted: excess ${amount(before)} + 1 = ${amount(candidate)}, within the burst of ${burst}.`
            : `Rejected: excess ${amount(before)} + 1 = ${amount(candidate)}, above the burst of ${burst}. It leaks ${ratePerSecond} per second.`;
      return { allowed: decision.allowed, why, state: next };
    },
  );
}
