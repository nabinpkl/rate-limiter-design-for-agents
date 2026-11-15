import { test } from "node:test";
import assert from "node:assert/strict";

import { defaultValues, maxAdmittedInSpan } from "./scene.ts";
import { scenes } from "./index.ts";
import { sharedIpScene } from "./shared-ip.ts";
import { windowEdgeScene } from "./window-edge.ts";

test("every scene is deterministic for a seed", () => {
  for (const scene of scenes) {
    const values = defaultValues(scene);
    assert.deepEqual(scene.run(values), scene.run(values), scene.slug);
  }
});

test("window-edge: fixed window admits twice its limit across a boundary, the others do not", () => {
  const run = windowEdgeScene.run(defaultValues(windowEdgeScene));
  const limit = Number(defaultValues(windowEdgeScene).limit);
  const burst = (id: string) => maxAdmittedInSpan(run.lanes.find((l) => l.id === id)!.decisions, 1000);
  assert.equal(burst("fixed-window"), 2 * limit);
  assert.ok(burst("sliding-window-counter") < 2 * limit);
  assert.ok(burst("token-bucket") < 2 * limit);
});

test("shared-ip: counting identities separately admits the office and still limits the abuser", () => {
  const run = sharedIpScene.run(defaultValues(sharedIpScene));
  const share = (laneId: string, group: string) => {
    const decisions = run.lanes.find((l) => l.id === laneId)!.decisions.filter((d) => d.group === group);
    return decisions.filter((d) => d.allowed).length / decisions.length;
  };
  assert.ok(share("per-ip-only", "office") < 0.6);
  assert.ok(share("identities-separate", "office") > 0.95);
  assert.ok(share("identities-separate", "abuser") < 0.8);
});
