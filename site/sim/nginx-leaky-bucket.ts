// nginx limit_req with nodelay: the "leaky bucket" nginx documents, following
// ngx_http_limit_req_lookup in nginx release-1.31.8, checked against
// vectors/nginx-leaky-bucket.json. Each request adds one request of "excess";
// the excess leaks away at the rate; a request that would push it above the
// burst is rejected and changes nothing. Integer arithmetic in thousandths.

export interface NginxLeakyBucketConfig {
  ratePerSecond: number;
  burst: number;
}

export interface NginxLeakyBucketState {
  excessMilli: number;
  lastMs: number;
}

export interface NginxLeakyBucketDecision {
  allowed: boolean;
  // The excess this request would have, in thousandths: what was compared with the burst.
  candidateExcessMilli: number;
}

function elapsedMs(state: NginxLeakyBucketState, nowMs: number): number {
  const ms = nowMs - state.lastMs;
  if (ms < -60000) return 1;
  return Math.max(0, ms);
}

function leaked(config: NginxLeakyBucketConfig, ms: number): number {
  // nginx stores the rate in thousandths per second and divides by 1000, truncating.
  return Math.floor((config.ratePerSecond * 1000 * ms) / 1000);
}

// The stored excess after leaking until atMs, without adding a request.
export function nginxExcessAtMilli(config: NginxLeakyBucketConfig, state: NginxLeakyBucketState | null, atMs: number): number {
  if (state === null) return 0;
  return Math.max(0, state.excessMilli - leaked(config, elapsedMs(state, atMs)));
}

export function takeNginxLeakyBucket(
  config: NginxLeakyBucketConfig,
  state: NginxLeakyBucketState | null,
  nowMs: number,
): { decision: NginxLeakyBucketDecision; state: NginxLeakyBucketState } {
  if (state === null) {
    return { decision: { allowed: true, candidateExcessMilli: 0 }, state: { excessMilli: 0, lastMs: nowMs } };
  }
  const ms = elapsedMs(state, nowMs);
  const excess = Math.max(0, state.excessMilli - leaked(config, ms) + 1000);
  if (excess > config.burst * 1000) {
    return { decision: { allowed: false, candidateExcessMilli: excess }, state };
  }
  return { decision: { allowed: true, candidateExcessMilli: excess }, state: { excessMilli: excess, lastMs: ms ? nowMs : state.lastMs } };
}
