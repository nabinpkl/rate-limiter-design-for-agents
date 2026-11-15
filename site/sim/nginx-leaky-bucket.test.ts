import { test } from "node:test";
import assert from "node:assert/strict";

import { takeNginxLeakyBucket, type NginxLeakyBucketState } from "./nginx-leaky-bucket.ts";
import { loadVectorCases } from "./vectors.ts";

for (const vectorCase of loadVectorCases("nginx-leaky-bucket")) {
  test(`nginx-leaky-bucket: ${vectorCase.name}`, () => {
    const config = { ratePerSecond: vectorCase.config.rate_per_second, burst: vectorCase.config.burst };
    let state: NginxLeakyBucketState | null = null;
    vectorCase.ops!.forEach((op, index) => {
      const result = takeNginxLeakyBucket(config, state, op.t_ms);
      state = result.state;
      assert.deepEqual({ allowed: result.decision.allowed, excess_milli: result.state.excessMilli }, op.expect, `operation ${index} at t_ms=${op.t_ms}`);
    });
  });
}
