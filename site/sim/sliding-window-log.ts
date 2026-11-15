// Sliding window log: the exact count of admitted requests in the last window.
// A pure function of config, state, time and cost, checked against
// vectors/sliding-window-log.json. A rejected request is not logged.

import { checkCost } from "./token-bucket.ts";

export interface SlidingLogConfig {
  limit: number;
  windowMs: number;
}

export interface SlidingLogEntry {
  tMs: number;
  cost: number;
}

// Admitted requests still inside the window, oldest first.
export type SlidingLogState = readonly SlidingLogEntry[];

export interface SlidingLogDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

function effectiveNow(state: SlidingLogState | null, nowMs: number): number {
  // A clock that steps back is treated as the time of the newest entry.
  const newest = state && state.length > 0 ? state[state.length - 1].tMs : nowMs;
  return Math.max(nowMs, newest);
}

function inWindow(config: SlidingLogConfig, state: SlidingLogState | null, atMs: number): SlidingLogEntry[] {
  return (state ?? []).filter((entry) => entry.tMs > atMs - config.windowMs);
}

const total = (entries: readonly SlidingLogEntry[]) => entries.reduce((sum, entry) => sum + entry.cost, 0);

// The count inside the window at atMs, without charging anything.
export function slidingLogCountAt(config: SlidingLogConfig, state: SlidingLogState | null, atMs: number): number {
  return total(inWindow(config, state, effectiveNow(state, atMs)));
}

export function takeSlidingWindowLog(
  config: SlidingLogConfig,
  state: SlidingLogState | null,
  nowMs: number,
  cost = 1,
): { decision: SlidingLogDecision; state: SlidingLogState } {
  checkCost(cost, config.limit, "limit");
  const now = effectiveNow(state, nowMs);
  const kept = inWindow(config, state, now);
  const count = total(kept);
  if (count + cost <= config.limit) {
    return { decision: { allowed: true, remaining: config.limit - count - cost, retryAfterMs: 0 }, state: [...kept, { tMs: now, cost }] };
  }
  // The oldest entries leave first; wait until enough of them have left.
  let toFree = count + cost - config.limit;
  let retryAfterMs = 0;
  for (const entry of kept) {
    toFree -= entry.cost;
    if (toFree <= 0) {
      retryAfterMs = entry.tMs + config.windowMs - now;
      break;
    }
  }
  return { decision: { allowed: false, remaining: config.limit - count, retryAfterMs }, state: kept };
}
