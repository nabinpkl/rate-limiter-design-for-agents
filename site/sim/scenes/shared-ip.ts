// Scene shared-ip (ip-limit-at-the-edge): office users and one abuser behind one
// IPv4 address. Under a per-IP limit the abuser uses up the office's share; with
// verified identities counted separately, only the abuser meets the IP limit.

import { poissonArrivals, seededRandom } from "../random.ts";
import { takeTokens, tokensAtMilli, type TokenBucketState } from "../token-bucket.ts";
import { simulate, tokenBucketRun, type LaneRun } from "./lanes.ts";
import type { Lane, LaneDecision, SceneDefinition, SceneRequest } from "./scene.ts";

const DURATION_MS = 10000;
const PER_USER_RATE = 2;
const PER_USER_BURST = 5;

function traffic(officeUsers: number, abuserRate: number, seed: number): SceneRequest[] {
  const random = seededRandom(seed);
  const requests: SceneRequest[] = [];
  for (let u = 0; u < officeUsers; u++) {
    for (const tMs of poissonArrivals(random, 0.5, 0, DURATION_MS)) requests.push({ tMs, client: `user-${u}`, group: "office", cost: 1 });
  }
  for (const tMs of poissonArrivals(random, abuserRate, 0, DURATION_MS)) requests.push({ tMs, client: "abuser", group: "abuser", cost: 1 });
  return requests.sort((a, b) => a.tMs - b.tMs);
}

function summarize(decisions: LaneDecision[]): { label: string; value: string }[] {
  const share = (group: string) => {
    const all = decisions.filter((d) => d.group === group);
    const admitted = all.filter((d) => d.allowed).length;
    return all.length ? `${Math.round((admitted / all.length) * 100)}% of ${all.length}` : "none sent";
  };
  return [
    { label: "Whole run: office admitted", value: share("office") },
    { label: "Abuser admitted", value: share("abuser") },
  ];
}

export const sharedIpScene: SceneDefinition = {
  slug: "shared-ip",
  title: "Shared IP",
  home: { kind: "step", slug: "ip-limit-at-the-edge" },
  takeaway:
    "Behind one shared address, an abuser uses up the office's per-IP limit, unless verified users are counted under their own identity.",
  params: [
    { kind: "number", id: "officeUsers", label: "Office users", min: 1, max: 80, step: 1, defaultValue: 40 },
    { kind: "number", id: "abuserRate", label: "Abuser requests per second", min: 0, max: 80, step: 1, defaultValue: 30 },
    { kind: "number", id: "ipRate", label: "IP limit per second", min: 5, max: 100, step: 1, defaultValue: 20 },
    { kind: "number", id: "seed", label: "Seed", min: 1, max: 999, step: 1, defaultValue: 7 },
  ],
  run(values) {
    const officeUsers = Number(values.officeUsers);
    const ipRate = Number(values.ipRate);
    const requests = traffic(officeUsers, Number(values.abuserRate), Number(values.seed));
    const ipConfig = { capacity: ipRate * 2, refillTokens: ipRate, periodMs: 1000 };
    const userConfig = { capacity: PER_USER_BURST, refillTokens: PER_USER_RATE, periodMs: 1000 };

    const ipOnly = tokenBucketRun(requests, DURATION_MS, ipConfig.capacity, ipRate);

    // A verified office user is counted under their identity, not against the IP.
    interface SeparateState {
      ip: TokenBucketState | null;
      users: ReadonlyMap<string, TokenBucketState>;
    }
    const separate: LaneRun = simulate<SeparateState>(
      requests,
      DURATION_MS,
      (state, tMs) => ({ value: tokensAtMilli(ipConfig, state?.ip ?? null, tMs) / 1000 }),
      (state, r) => {
        const current: SeparateState = state ?? { ip: null, users: new Map() };
        if (r.group === "office") {
          const before = tokensAtMilli(userConfig, current.users.get(r.client) ?? null, r.tMs) / 1000;
          const b = takeTokens(userConfig, current.users.get(r.client) ?? null, r.tMs);
          const users = new Map(current.users).set(r.client, b.state);
          const why = b.decision.allowed
            ? `Admitted: verified ${r.client} has ${before.toFixed(2)} of ${PER_USER_BURST} tokens of their own; the IP limit does not count them.`
            : `Rejected: verified ${r.client} used up their own ${PER_USER_BURST} tokens.`;
          return { allowed: b.decision.allowed, why, state: { ip: current.ip, users } };
        }
        const before = tokensAtMilli(ipConfig, current.ip, r.tMs) / 1000;
        const b = takeTokens(ipConfig, current.ip, r.tMs);
        const why = b.decision.allowed
          ? `Admitted: anonymous, so it takes one of the IP's ${before.toFixed(2)} tokens.`
          : `Rejected: anonymous, and the IP's bucket has ${before.toFixed(2)} tokens.`;
        return { allowed: b.decision.allowed, why, state: { ip: b.state, users: current.users } };
      },
    );

    const ipState = (samples: LaneRun["samples"]) => ({
      label: "IP tokens in the bucket",
      max: ipConfig.capacity,
      threshold: { value: ipConfig.capacity, label: "capacity" },
      samples,
    });
    const lanes: Lane[] = [
      {
        id: "per-ip-only",
        label: "Per-IP limit only",
        rule: `Every request takes a token from the one IP bucket: ${ipConfig.capacity} at most, refilled ${ipRate} per second.`,
        decisions: ipOnly.decisions,
        state: ipState(ipOnly.samples),
        summary: summarize(ipOnly.decisions),
      },
      {
        id: "identities-separate",
        label: "Verified identities counted separately",
        rule: `Verified users take from their own bucket (${PER_USER_BURST}, refilled ${PER_USER_RATE} per second); only anonymous requests take from the IP bucket.`,
        decisions: separate.decisions,
        state: ipState(separate.samples),
        summary: summarize(separate.decisions),
      },
    ];
    return {
      durationMs: DURATION_MS,
      markersMs: Array.from({ length: DURATION_MS / 1000 - 1 }, (_, i) => (i + 1) * 1000),
      groups: [
        { id: "office", label: `Office users (${officeUsers}, verified)` },
        { id: "abuser", label: "Abuser (anonymous)" },
      ],
      lanes,
    };
  },
};
