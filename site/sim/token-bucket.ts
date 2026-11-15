// Token bucket as a pure function of config, state, time and cost.
// Same arithmetic as reference/src/ratelimit_ref/algorithms/token_bucket.py,
// checked against vectors/token-bucket.json: one token is `periodMs` units and
// each millisecond adds `refillTokens` units, so no remainder is lost.

export const SAFE_INTEGER_LIMIT = 2 ** 53;

export interface TokenBucketConfig {
  capacity: number;
  refillTokens: number;
  periodMs: number;
}

export interface TokenBucketState {
  units: number;
  refilledAtMs: number;
}

export interface LimitDecision {
  allowed: boolean;
  remainingMilli: number;
  retryAfterMs: number;
}

export class LimitConfigError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

// A cost the limit cannot charge. An error, never a rejection: retrying cannot help.
export class CostError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

// A negative cost would add tokens; a cost above the maximum can never be admitted.
export function checkCost(cost: number, max: number, maxName: string): void {
  if (!Number.isInteger(cost) || cost < 1) throw new CostError("invalid_cost", `cost must be a positive integer, got ${cost}`);
  if (cost > max) throw new CostError("cost_exceeds_capacity", `cost ${cost} exceeds ${maxName} ${max}`);
}

function requirePositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new LimitConfigError("invalid_config", `${name} must be a positive integer, got ${value}`);
  }
}

export function validateTokenBucketConfig(config: TokenBucketConfig): TokenBucketConfig {
  requirePositiveInteger("capacity", config.capacity);
  requirePositiveInteger("refillTokens", config.refillTokens);
  requirePositiveInteger("periodMs", config.periodMs);
  if (config.capacity * config.periodMs * 1000 >= SAFE_INTEGER_LIMIT) {
    throw new LimitConfigError("exceeds_safe_integer_range", "capacity * periodMs * 1000 must stay below 2**53");
  }
  return config;
}

const ceilDiv = (a: number, b: number): number => Math.floor((a + b - 1) / b);

function refill(config: TokenBucketConfig, state: TokenBucketState | null, nowMs: number): TokenBucketState {
  const capacityUnits = config.capacity * config.periodMs;
  const fullRefillMs = ceilDiv(capacityUnits, config.refillTokens);
  const current = state ?? { units: capacityUnits, refilledAtMs: nowMs };
  // A clock that steps back adds nothing, and the stored time never moves back.
  const elapsedMs = Math.min(Math.max(0, nowMs - current.refilledAtMs), fullRefillMs);
  return {
    units: Math.min(capacityUnits, current.units + elapsedMs * config.refillTokens),
    refilledAtMs: Math.max(current.refilledAtMs, nowMs),
  };
}

function remainingMilliOf(config: TokenBucketConfig, units: number): number {
  return Math.floor((units * 1000) / config.periodMs);
}

// Tokens left at nowMs, in thousandths, without charging anything.
export function tokensAtMilli(config: TokenBucketConfig, state: TokenBucketState | null, nowMs: number): number {
  return remainingMilliOf(config, refill(config, state, nowMs).units);
}

export function takeTokens(
  config: TokenBucketConfig,
  state: TokenBucketState | null,
  nowMs: number,
  cost = 1,
): { decision: LimitDecision; state: TokenBucketState } {
  checkCost(cost, config.capacity, "capacity");
  const refilled = refill(config, state, nowMs);
  let units = refilled.units;
  const refilledAtMs = refilled.refilledAtMs;

  const costUnits = cost * config.periodMs;
  if (units >= costUnits) {
    units -= costUnits;
    return { decision: { allowed: true, remainingMilli: remainingMilliOf(config, units), retryAfterMs: 0 }, state: { units, refilledAtMs } };
  }
  return {
    decision: { allowed: false, remainingMilli: remainingMilliOf(config, units), retryAfterMs: ceilDiv(costUnits - units, config.refillTokens) },
    state: { units, refilledAtMs },
  };
}
