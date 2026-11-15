import { test } from "node:test";
import assert from "node:assert/strict";

import { CostExceedsCapacity, LimitConfigError, takeTokens, validateTokenBucketConfig, type TokenBucketState } from "./token-bucket.ts";
import { loadVectorCases } from "./vectors.ts";

for (const vectorCase of loadVectorCases("token-bucket")) {
  test(`token bucket: ${vectorCase.name}`, () => {
    const config = { capacity: vectorCase.config.capacity, refillTokens: vectorCase.config.refill_tokens, periodMs: vectorCase.config.period_ms };
    if (vectorCase.expect_config_error) {
      assert.throws(() => validateTokenBucketConfig(config), (e: unknown) => e instanceof LimitConfigError && e.code === vectorCase.expect_config_error);
      return;
    }
    validateTokenBucketConfig(config);
    let state: TokenBucketState | null = null;
    vectorCase.ops!.forEach((op, index) => {
      if ("error" in op.expect) {
        assert.throws(() => takeTokens(config, state, op.t_ms, op.cost), (e: unknown) => e instanceof CostExceedsCapacity && e.code === op.expect.error);
        return;
      }
      const result = takeTokens(config, state, op.t_ms, op.cost);
      state = result.state;
      assert.deepEqual(
        { allowed: result.decision.allowed, remaining_milli: result.decision.remainingMilli, retry_after_ms: result.decision.retryAfterMs },
        op.expect,
        `operation ${index} at t_ms=${op.t_ms}`,
      );
    });
  });
}
