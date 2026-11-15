import { test } from "node:test";
import assert from "node:assert/strict";

import { CostError } from "./token-bucket.ts";
import { takeFixedWindow, takeSlidingWindowCounter, type WindowState } from "./window-limit.ts";
import { loadVectorCases } from "./vectors.ts";

const algorithms = { "fixed-window": takeFixedWindow, "sliding-window-counter": takeSlidingWindowCounter };

for (const [algorithm, take] of Object.entries(algorithms)) {
  for (const vectorCase of loadVectorCases(algorithm)) {
    test(`${algorithm}: ${vectorCase.name}`, () => {
      const config = { limit: vectorCase.config.limit, windowMs: vectorCase.config.window_ms };
      let state: WindowState | null = null;
      vectorCase.ops!.forEach((op, index) => {
        if ("error" in op.expect) {
          assert.throws(() => take(config, state, op.t_ms, op.cost), (e: unknown) => e instanceof CostError && e.code === op.expect.error);
          return;
        }
        const result = take(config, state, op.t_ms, op.cost);
        state = result.state;
        assert.deepEqual(
          { allowed: result.decision.allowed, remaining: result.decision.remaining, retry_after_ms: result.decision.retryAfterMs },
          op.expect,
          `operation ${index} at t_ms=${op.t_ms}`,
        );
      });
    });
  }
}
