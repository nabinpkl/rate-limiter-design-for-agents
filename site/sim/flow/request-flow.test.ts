import { test } from "node:test";
import assert from "node:assert/strict";

import { defaultFlowParams, readingAt, runFlow, talliesAt, FLOW_DURATION_MS } from "./request-flow.ts";

const count = (params = defaultFlowParams) => {
  const run = runFlow(params);
  const by = (client: string, outcome: string) => run.requests.filter((r) => r.client === client && r.outcome === outcome).length;
  return { run, by };
};

test("the model is deterministic for its parameters", () => {
  assert.deepEqual(runFlow(defaultFlowParams), runFlow(defaultFlowParams));
});

test("defaults: the edge stops the scraper, the app trims the import's bursts, the office and Ana are served", () => {
  const { by } = count();
  assert.ok(by("scraper", "rejected-at-edge") > by("scraper", "served") * 1.5);
  assert.ok(by("import", "rejected-at-app") > 0);
  assert.equal(by("office", "rejected-at-edge") + by("office", "rejected-at-app"), 0);
  assert.equal(by("ana", "rejected-at-edge") + by("ana", "rejected-at-app"), 0);
});

test("anonymous requests never reach the per-caller limit", () => {
  const { run } = count();
  assert.ok(run.requests.filter((r) => r.client === "scraper").every((r) => r.app === null));
});

test("a per-IP limit set too low rejects the office, whose people share one address", () => {
  const { by } = count({ ...defaultFlowParams, edgeLimit: 2 });
  assert.ok(by("office", "rejected-at-edge") > 0);
});

test("nginx's leaky bucket and a token bucket at the edge give every request the same outcome", () => {
  const outcomes = (edgeAlgorithm: "nginx-leaky-bucket" | "token-bucket") => runFlow({ ...defaultFlowParams, edgeAlgorithm }).requests.map((r) => r.outcome);
  assert.deepEqual(outcomes("nginx-leaky-bucket"), outcomes("token-bucket"));
});

test("tallies count each answer once it is back, and add up at the end", () => {
  const { run } = count();
  const end = talliesAt(run, FLOW_DURATION_MS);
  for (const t of Object.values(end)) assert.equal(t.served + t.rejectedAtEdge + t.rejectedAtApp, t.sent);
  const early = talliesAt(run, 1000);
  assert.ok(Object.values(early).every((t) => t.served + t.rejectedAtEdge + t.rejectedAtApp <= t.sent));
});

test("gauges stay within their scale", () => {
  const { run } = count({ ...defaultFlowParams, edgeAlgorithm: "sliding-window-counter" });
  for (const g of [...Object.values(run.edgeGauges), ...Object.values(run.appGauges)]) {
    assert.ok(g.samples.every((s) => s.value >= 0 && s.value <= g.max + 1e-9), g.key);
    assert.ok(readingAt(g.samples, FLOW_DURATION_MS) !== null);
  }
});
