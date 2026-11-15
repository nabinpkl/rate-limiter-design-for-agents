import { test } from "node:test";
import assert from "node:assert/strict";

import { CostError } from "./token-bucket.ts";
import { takeSlidingWindowLog, type SlidingLogState } from "./sliding-window-log.ts";
import { loadVectorCases } from "./vectors.ts";

for (const vectorCase of loadVectorCases("sliding-window-log")) {
  test(`sliding-window-log: ${vectorCase.name}`, () => {
    const config = { limit: vectorCase.config.limit, windowMs: vectorCase.config.window_ms };
    let state: SlidingLogState | null = null;
    vectorCase.ops!.forEach((op, index) => {
      if ("error" in op.expect) {
        assert.throws(() => takeSlidingWindowLog(config, state, op.t_ms, op.cost), (e: unknown) => e instanceof CostError && e.code === op.expect.error);
        return;
      }
      const result = takeSlidingWindowLog(config, state, op.t_ms, op.cost);
      state = result.state;
      assert.deepEqual(
        { allowed: result.decision.allowed, remaining: result.decision.remaining, retry_after_ms: result.decision.retryAfterMs },
        op.expect,
        `operation ${index} at t_ms=${op.t_ms}`,
      );
    });
  });
}
