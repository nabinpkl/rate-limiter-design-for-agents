// Each algorithm wrapped the same way: `peek` reads its state at a time without
// charging anything, and `take` decides one request and says why, with the
// numbers it compared. Scenes and the request-flow simulator both use these.

import { nginxExcessAtMilli, takeNginxLeakyBucket, type NginxLeakyBucketState } from "./nginx-leaky-bucket.ts";
import { slidingLogCountAt, takeSlidingWindowLog, type SlidingLogState } from "./sliding-window-log.ts";
import { takeTokens, tokensAtMilli, type TokenBucketState } from "./token-bucket.ts";
import { takeFixedWindow, takeSlidingWindowCounter, type WindowState } from "./window-limit.ts";

export interface LimiterReading {
  value: number;
  // The part of `value` carried from an earlier window (sliding window counter only).
  carried?: number;
}

export interface Limiter<S> {
  peek(state: S | null, tMs: number): LimiterReading;
  take(state: S | null, tMs: number, cost: number): { allowed: boolean; why: string; state: S };
}

export type AlgorithmId = "fixed-window" | "sliding-window-log" | "sliding-window-counter" | "token-bucket" | "nginx-leaky-bucket";

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)} s`;
const amount = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function fixedWindowLimiter(limit: number, windowMs: number): Limiter<WindowState> {
  const config = { limit, windowMs };
  const countAt = (state: WindowState | null, tMs: number) =>
    state !== null && Math.floor(tMs / windowMs) <= state.windowIndex ? state.currentCount : 0;
  return {
    peek: (state, tMs) => ({ value: countAt(state, tMs) }),
    take(state, tMs, cost) {
      const before = countAt(state, tMs);
      const { decision, state: next } = takeFixedWindow(config, state, tMs, cost);
      const start = Math.floor(tMs / windowMs) * windowMs;
      const window = `window ${seconds(start)} to ${seconds(start + windowMs)}`;
      const why = decision.allowed
        ? `Admitted: ${before} + 1 = ${before + 1}, within the limit of ${limit} for the ${window}.`
        : `Rejected: the ${window} already has ${before} of ${limit}. The count starts again at ${seconds(start + windowMs)}.`;
      return { allowed: decision.allowed, why, state: next };
    },
  };
}

export function slidingWindowLogLimiter(limit: number, windowMs: number): Limiter<SlidingLogState> {
  const config = { limit, windowMs };
  return {
    peek: (state, tMs) => ({ value: slidingLogCountAt(config, state, tMs) }),
    take(state, tMs, cost) {
      const before = slidingLogCountAt(config, state, tMs);
      const { decision, state: next } = takeSlidingWindowLog(config, state, tMs, cost);
      const span = `since ${seconds(Math.max(0, tMs - windowMs))}`;
      const why = decision.allowed
        ? `Admitted: ${before} admitted ${span}, so this one makes ${before + 1} of ${limit}.`
        : `Rejected: ${before} admitted ${span}, the limit is ${limit}. The oldest leaves the window in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  };
}

export function slidingWindowCounterLimiter(limit: number, windowMs: number): Limiter<WindowState> {
  const config = { limit, windowMs };
  // The estimate in parts: the previous window's count, weighted by how much of it
  // the last windowMs still covers, plus this window's count.
  const parts = (state: WindowState | null, tMs: number) => {
    if (state === null) return { previous: 0, weight: 0, carried: 0, current: 0 };
    const index = Math.floor(tMs / windowMs);
    const weight = (windowMs - (tMs - index * windowMs)) / windowMs;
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
  return {
    peek(state, tMs) {
      const p = parts(state, tMs);
      return { value: p.carried + p.current, carried: p.carried };
    },
    take(state, tMs, cost) {
      const p = parts(state, tMs);
      const { decision, state: next } = takeSlidingWindowCounter(config, state, tMs, cost);
      const estimate = `${p.previous} × ${p.weight.toFixed(2)} + ${p.current} + 1 = ${amount(p.carried + p.current + 1)}`;
      const why = decision.allowed
        ? `Admitted: estimate ${estimate}, within the limit of ${limit}.`
        : `Rejected: estimate ${estimate}, above the limit of ${limit}. Retry in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  };
}

export function tokenBucketLimiter(capacity: number, refillPerSecond: number): Limiter<TokenBucketState> {
  const config = { capacity, refillTokens: refillPerSecond, periodMs: 1000 };
  return {
    peek: (state, tMs) => ({ value: tokensAtMilli(config, state, tMs) / 1000 }),
    take(state, tMs, cost) {
      const before = tokensAtMilli(config, state, tMs) / 1000;
      const { decision, state: next } = takeTokens(config, state, tMs, cost);
      const why = decision.allowed
        ? `Admitted: ${amount(before)} tokens in the bucket, one taken, ${amount(decision.remainingMilli / 1000)} left.`
        : `Rejected: ${amount(before)} tokens, less than 1. The bucket refills ${refillPerSecond} per second, so the next token is in ${decision.retryAfterMs} ms.`;
      return { allowed: decision.allowed, why, state: next };
    },
  };
}

export function nginxLeakyBucketLimiter(ratePerSecond: number, burst: number): Limiter<NginxLeakyBucketState> {
  const config = { ratePerSecond, burst };
  return {
    peek: (state, tMs) => ({ value: nginxExcessAtMilli(config, state, tMs) / 1000 }),
    take(state, tMs) {
      const before = nginxExcessAtMilli(config, state, tMs) / 1000;
      const { decision, state: next } = takeNginxLeakyBucket(config, state, tMs);
      const candidate = decision.candidateExcessMilli / 1000;
      const why =
        state === null
          ? `Admitted: the first request for this key starts the bucket at 0.`
          : decision.allowed
            ? `Admitted: excess ${amount(before)} + 1 = ${amount(candidate)}, within the burst of ${burst}.`
            : `Rejected: excess ${amount(before)} + 1 = ${amount(candidate)}, above the burst of ${burst}. It leaks ${ratePerSecond} per second.`;
      return { allowed: decision.allowed, why, state: next };
    },
  };
}

export interface AlgorithmGauge {
  // What the gauge shows, its top, and the line a request is compared with.
  stateLabel: string;
  max: number;
  threshold: { value: number; label: string };
}

// An algorithm set to "limit per second", the way the comparisons configure it:
// windows of 1 s, a token bucket holding the limit, nginx with a burst of limit - 1.
export function limiterForAlgorithm(id: AlgorithmId, limit: number): { limiter: Limiter<unknown>; gauge: AlgorithmGauge } {
  switch (id) {
    case "fixed-window":
      return { limiter: fixedWindowLimiter(limit, 1000) as Limiter<unknown>, gauge: { stateLabel: "Count in this window", max: limit, threshold: { value: limit, label: "limit" } } };
    case "sliding-window-log":
      return { limiter: slidingWindowLogLimiter(limit, 1000) as Limiter<unknown>, gauge: { stateLabel: "Count in the last 1 s", max: limit, threshold: { value: limit, label: "limit" } } };
    case "sliding-window-counter":
      return {
        limiter: slidingWindowCounterLimiter(limit, 1000) as Limiter<unknown>,
        gauge: { stateLabel: "Estimate; the blue part is carried from the previous window", max: limit, threshold: { value: limit, label: "limit" } },
      };
    case "token-bucket":
      return { limiter: tokenBucketLimiter(limit, limit) as Limiter<unknown>, gauge: { stateLabel: "Tokens in the bucket", max: limit, threshold: { value: limit, label: "capacity" } } };
    case "nginx-leaky-bucket":
      return { limiter: nginxLeakyBucketLimiter(limit, limit - 1) as Limiter<unknown>, gauge: { stateLabel: "Excess", max: limit, threshold: { value: limit - 1, label: "burst" } } };
  }
}
