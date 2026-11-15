import { test } from "node:test";
import assert from "node:assert/strict";

import { defaultValues, maxAdmittedInSpan } from "./scene.ts";
import { scenes } from "./index.ts";
import { sharedIpScene } from "./shared-ip.ts";
import { windowEdgeScene, worstCaseInOneSecond } from "./window-edge.ts";

test("every scene is deterministic for a seed", () => {
  for (const scene of scenes) {
    const values = defaultValues(scene);
    assert.deepEqual(scene.run(values), scene.run(values), scene.slug);
  }
});

test("window-edge: at the default boundary bursts, only the fixed window admits twice its limit", () => {
  const run = windowEdgeScene.run(defaultValues(windowEdgeScene));
  const limit = Number(defaultValues(windowEdgeScene).limit);
  const burst = (id: string) => maxAdmittedInSpan(run.lanes.find((l) => l.id === id)!.decisions, 1000);
  assert.equal(burst("fixed-window"), 2 * limit);
  assert.ok(burst("sliding-window-counter") <= 1.5 * limit);
  assert.ok(burst("token-bucket") <= 1.5 * limit);
});

test("window-edge: no lane exceeds its stated worst case, for every pattern", () => {
  const patterns = windowEdgeScene.params.find((p) => p.id === "pattern");
  assert.ok(patterns && patterns.kind === "choice");
  for (const { value: pattern } of patterns.options) {
    for (const limit of [2, 10, 40]) {
      for (let seed = 1; seed <= 40; seed++) {
        const run = windowEdgeScene.run({ pattern, limit, seed });
        for (const lane of run.lanes) {
          const most = maxAdmittedInSpan(lane.decisions, 1000);
          assert.ok(most <= worstCaseInOneSecond(lane.id, limit), `${pattern} limit ${limit} seed ${seed} ${lane.id}: ${most}`);
        }
      }
    }
  }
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
