// Fixed window and sliding window counter, the two counters edge products use.
// Pure functions of config, state, time and cost, checked against
// vectors/fixed-window.json and vectors/sliding-window-counter.json.
// Neither counts a rejected request. Windows are aligned to time zero.

import { CostExceedsCapacity } from "./token-bucket.ts";

export interface WindowConfig {
  limit: number;
  windowMs: number;
}

export interface WindowState {
  windowIndex: number;
  currentCount: number;
  previousCount: number;
}

export interface WindowDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

function advance(config: WindowConfig, state: WindowState | null, nowMs: number): { state: WindowState; effectiveMs: number } {
  const index = Math.floor(nowMs / config.windowMs);
  if (state === null) return { state: { windowIndex: index, currentCount: 0, previousCount: 0 }, effectiveMs: nowMs };
  // A clock that steps back is treated as the start of the stored window.
  if (index <= state.windowIndex) {
    return { state, effectiveMs: Math.max(nowMs, state.windowIndex * config.windowMs) };
  }
  const previousCount = index === state.windowIndex + 1 ? state.currentCount : 0;
  return { state: { windowIndex: index, currentCount: 0, previousCount }, effectiveMs: nowMs };
}

export function takeFixedWindow(
  config: WindowConfig,
  state: WindowState | null,
  nowMs: number,
  cost = 1,
): { decision: WindowDecision; state: WindowState } {
  if (cost > config.limit) throw new CostExceedsCapacity(`cost ${cost} exceeds limit ${config.limit}`);
  const { state: current, effectiveMs } = advance(config, state, nowMs);
  if (current.currentCount + cost <= config.limit) {
    const next = { ...current, currentCount: current.currentCount + cost };
    return { decision: { allowed: true, remaining: config.limit - next.currentCount, retryAfterMs: 0 }, state: next };
  }
  const windowEndMs = (current.windowIndex + 1) * config.windowMs;
  return {
    decision: { allowed: false, remaining: config.limit - current.currentCount, retryAfterMs: windowEndMs - effectiveMs },
    state: current,
  };
}

export function takeSlidingWindowCounter(
  config: WindowConfig,
  state: WindowState | null,
  nowMs: number,
  cost = 1,
): { decision: WindowDecision; state: WindowState } {
  if (cost > config.limit) throw new CostExceedsCapacity(`cost ${cost} exceeds limit ${config.limit}`);
  const W = config.windowMs;
  const { state: current, effectiveMs } = advance(config, state, nowMs);
  const elapsed = effectiveMs - current.windowIndex * W;
  const weightedPrevious = current.previousCount * (W - elapsed);
  const budget = config.limit * W;
  const remainingAfter = (count: number) => Math.max(0, Math.floor((budget - weightedPrevious - count * W) / W));

  if (weightedPrevious + (current.currentCount + cost) * W <= budget) {
    const next = { ...current, currentCount: current.currentCount + cost };
    return { decision: { allowed: true, remaining: remainingAfter(next.currentCount), retryAfterMs: 0 }, state: next };
  }
  return { decision: { allowed: false, remaining: remainingAfter(current.currentCount), retryAfterMs: slidingRetryAfter(config, current, elapsed, cost) }, state: current };
}

function slidingRetryAfter(config: WindowConfig, state: WindowState, elapsed: number, cost: number): number {
  const W = config.windowMs;
  const roomInCurrent = config.limit - state.currentCount - cost;
  if (roomInCurrent >= 0 && state.previousCount > 0) {
    const allowedAt = W - Math.floor((roomInCurrent * W) / state.previousCount);
    if (allowedAt < W) return allowedAt - elapsed;
  }
  // In the next window this window's count becomes the previous count.
  const allowedAtNext = state.currentCount > 0 ? Math.max(0, W - Math.floor(((config.limit - cost) * W) / state.currentCount)) : 0;
  return W - elapsed + allowedAtNext;
}
