// Scene shared-ip (ip-limit-at-the-edge): office users and one abuser behind one
// IPv4 address. Under a per-IP limit the abuser uses up the office's share; with
// verified identities counted separately, only the abuser meets the IP limit.

import { poissonArrivals, seededRandom } from "../random.ts";
import { takeTokens, type TokenBucketState } from "../token-bucket.ts";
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
    { label: "Office admitted", value: share("office") },
    { label: "Abuser admitted", value: share("abuser") },
  ];
}

export const sharedIpScene: SceneDefinition = {
  slug: "shared-ip",
  title: "Shared IP",
  stepSlug: "ip-limit-at-the-edge",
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

    let ipOnly: TokenBucketState | null = null;
    const ipOnlyDecisions: LaneDecision[] = [];
    let ipForAnonymous: TokenBucketState | null = null;
    const perUser = new Map<string, TokenBucketState>();
    const separateDecisions: LaneDecision[] = [];

    for (const r of requests) {
      const a = takeTokens(ipConfig, ipOnly, r.tMs);
      ipOnly = a.state;
      ipOnlyDecisions.push({ tMs: r.tMs, group: r.group, allowed: a.decision.allowed, level: a.decision.remainingMilli / 1000 });

      if (r.group === "office") {
        // A verified user is counted under their identity, not against the IP.
        const b = takeTokens(userConfig, perUser.get(r.client) ?? null, r.tMs);
        perUser.set(r.client, b.state);
        const ipLevel = ipForAnonymous ? takeTokens(ipConfig, ipForAnonymous, r.tMs, 0).decision.remainingMilli / 1000 : ipConfig.capacity;
        separateDecisions.push({ tMs: r.tMs, group: r.group, allowed: b.decision.allowed, level: ipLevel });
      } else {
        const b = takeTokens(ipConfig, ipForAnonymous, r.tMs);
        ipForAnonymous = b.state;
        separateDecisions.push({ tMs: r.tMs, group: r.group, allowed: b.decision.allowed, level: b.decision.remainingMilli / 1000 });
      }
    }

    const lanes: Lane[] = [
      { id: "per-ip-only", label: "Per-IP limit only", levelLabel: "IP tokens left", levelMax: ipConfig.capacity, decisions: ipOnlyDecisions, summary: summarize(ipOnlyDecisions) },
      { id: "identities-separate", label: "Verified identities counted separately", levelLabel: "IP tokens left", levelMax: ipConfig.capacity, decisions: separateDecisions, summary: summarize(separateDecisions) },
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
