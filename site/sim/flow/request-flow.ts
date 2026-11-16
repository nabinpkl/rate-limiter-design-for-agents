// The request-flow model behind the home page: four clients send requests to an
// API through two limiters. The edge limits per client address with a chosen
// algorithm; the app limits per signed-in caller with a token bucket. Every
// request is decided by the same pure functions the scenes and vectors use.

import { limiterForAlgorithm, tokenBucketLimiter, type AlgorithmGauge, type AlgorithmId, type Limiter } from "../limiters.ts";
import { poissonArrivals, seededRandom } from "../random.ts";
import type { StateSample } from "../scenes/scene.ts";

export const FLOW_DURATION_MS = 20000;
// Time a request takes to travel one hop on screen: client to edge, edge to app, app to API.
export const HOP_MS = 350;
const SAMPLE_STEP_MS = 50;

export type ClientIcon = "person" | "job" | "script" | "office";

export interface FlowClient {
  id: string;
  label: string;
  detail: string;
  icon: ClientIcon;
  ip: string;
  // Signed-in callers behind this client; empty for anonymous traffic.
  callers: string[];
}

export interface FlowParams {
  edgeAlgorithm: AlgorithmId;
  edgeLimit: number;
  appLimit: number;
  scraperRate: number;
  seed: number;
}

export const defaultFlowParams: FlowParams = { edgeAlgorithm: "nginx-leaky-bucket", edgeLimit: 10, appLimit: 4, scraperRate: 30, seed: 7 };

export const OFFICE_PEOPLE = 8;

export const flowClients: FlowClient[] = [
  { id: "ana", label: "Ana", detail: "Browser, signed in", icon: "person", ip: "203.0.113.10", callers: ["ana"] },
  { id: "import", label: "Nightly import", detail: "Bursts of 20, signed in", icon: "job", ip: "198.51.100.7", callers: ["import-job"] },
  { id: "scraper", label: "Scraper", detail: "No API key", icon: "script", ip: "192.0.2.66", callers: [] },
  {
    id: "office",
    label: "Office",
    detail: `${OFFICE_PEOPLE} people, one IP`,
    icon: "office",
    ip: "203.0.113.200",
    callers: Array.from({ length: OFFICE_PEOPLE }, (_, i) => `office-${i + 1}`),
  },
];

export type Outcome = "served" | "rejected-at-edge" | "rejected-at-app";

export interface FlowDecision {
  allowed: boolean;
  why: string;
}

export interface FlowRequest {
  id: number;
  client: string;
  caller: string | null;
  sentMs: number;
  edge: FlowDecision;
  // Null when the request never reached the app's limit: rejected at the edge, or anonymous.
  app: FlowDecision | null;
  outcome: Outcome;
}

export interface FlowGauge extends AlgorithmGauge {
  key: string;
  samples: StateSample[];
}

export interface FlowRun {
  durationMs: number;
  requests: FlowRequest[];
  // One gauge per client address at the edge, and one per signed-in caller in the app.
  edgeGauges: Record<string, FlowGauge>;
  appGauges: Record<string, FlowGauge>;
}

export const arrivesAtEdge = (r: FlowRequest) => r.sentMs + HOP_MS;
export const arrivesAtApp = (r: FlowRequest) => r.sentMs + 2 * HOP_MS;
export const arrivesAtApi = (r: FlowRequest) => r.sentMs + 3 * HOP_MS;
// When a rejected request's 429 is back at its client.
export const rejectionHome = (r: FlowRequest) => (r.outcome === "rejected-at-edge" ? r.sentMs + 2 * HOP_MS : r.sentMs + 4 * HOP_MS);

function arrivals(params: FlowParams): { client: string; caller: string | null; sentMs: number }[] {
  const random = seededRandom(params.seed);
  const end = FLOW_DURATION_MS - 4 * HOP_MS;
  const out: { client: string; caller: string | null; sentMs: number }[] = [];
  for (const t of poissonArrivals(random, 2, 0, end)) out.push({ client: "ana", caller: "ana", sentMs: t });
  // The import sends 20 requests within half a second, every 5 seconds.
  for (let start = 1500; start < end; start += 5000) {
    for (let i = 0; i < 20; i++) out.push({ client: "import", caller: "import-job", sentMs: start + Math.floor((i * 500) / 20) });
  }
  for (const t of poissonArrivals(random, params.scraperRate, 0, end)) out.push({ client: "scraper", caller: null, sentMs: t });
  for (let p = 1; p <= OFFICE_PEOPLE; p++) {
    for (const t of poissonArrivals(random, 0.6, 0, end)) out.push({ client: "office", caller: `office-${p}`, sentMs: t });
  }
  return out.sort((a, b) => a.sentMs - b.sentMs || a.client.localeCompare(b.client));
}

// Runs one limiter per key over events at given times, recording its state as samples.
class KeyedLimiter {
  private states = new Map<string, unknown>();
  private samples = new Map<string, StateSample[]>();
  private sampledTo = new Map<string, number>();

  private readonly limiter: Limiter<unknown>;

  constructor(limiter: Limiter<unknown>, keys: string[]) {
    this.limiter = limiter;
    for (const key of keys) {
      this.samples.set(key, []);
      this.sampledTo.set(key, 0);
    }
  }

  private sampleUntil(key: string, tMs: number): void {
    const samples = this.samples.get(key)!;
    let next = this.sampledTo.get(key)!;
    for (; next < tMs; next += SAMPLE_STEP_MS) samples.push({ tMs: next, ...this.limiter.peek((this.states.get(key) ?? null) as never, next) });
    this.sampledTo.set(key, next);
  }

  take(key: string, tMs: number): FlowDecision {
    this.sampleUntil(key, tMs);
    const samples = this.samples.get(key)!;
    samples.push({ tMs, ...this.limiter.peek((this.states.get(key) ?? null) as never, tMs) });
    const result = this.limiter.take((this.states.get(key) ?? null) as never, tMs, 1);
    this.states.set(key, result.state);
    samples.push({ tMs, ...this.limiter.peek(result.state as never, tMs) });
    return { allowed: result.allowed, why: result.why };
  }

  finish(key: string, durationMs: number): StateSample[] {
    this.sampleUntil(key, durationMs + 1);
    return this.samples.get(key)!;
  }
}

export function runFlow(params: FlowParams): FlowRun {
  const edge = limiterForAlgorithm(params.edgeAlgorithm, params.edgeLimit);
  // The app's per-caller limit: a token bucket holding twice the per-second rate.
  const appGauge: AlgorithmGauge = { stateLabel: "Tokens in the bucket", max: params.appLimit * 2, threshold: { value: params.appLimit * 2, label: "capacity" } };
  const appLimiter = tokenBucketLimiter(params.appLimit * 2, params.appLimit) as Limiter<unknown>;

  const edgeKeys = new KeyedLimiter(edge.limiter, flowClients.map((c) => c.ip));
  const callers = flowClients.flatMap((c) => c.callers);
  const appKeys = new KeyedLimiter(appLimiter, callers);
  const ipOf = new Map(flowClients.map((c) => [c.id, c.ip]));

  // Every request reaches the edge one hop after it is sent and the app one hop
  // later, so deciding in send order is also deciding in arrival order at each limiter.
  const requests: FlowRequest[] = arrivals(params).map((a, id) => {
    const sent = { id, client: a.client, caller: a.caller, sentMs: a.sentMs };
    const edgeDecision = edgeKeys.take(ipOf.get(a.client)!, a.sentMs + HOP_MS);
    if (!edgeDecision.allowed) return { ...sent, edge: edgeDecision, app: null, outcome: "rejected-at-edge" };
    if (a.caller === null) return { ...sent, edge: edgeDecision, app: null, outcome: "served" };
    const appDecision = appKeys.take(a.caller, a.sentMs + 2 * HOP_MS);
    return { ...sent, edge: edgeDecision, app: appDecision, outcome: appDecision.allowed ? "served" : "rejected-at-app" };
  });

  const edgeGauges: Record<string, FlowGauge> = {};
  for (const c of flowClients) edgeGauges[c.ip] = { key: c.ip, ...edge.gauge, samples: edgeKeys.finish(c.ip, FLOW_DURATION_MS) };
  const appGauges: Record<string, FlowGauge> = {};
  for (const caller of callers) appGauges[caller] = { key: caller, ...appGauge, samples: appKeys.finish(caller, FLOW_DURATION_MS) };
  return { durationMs: FLOW_DURATION_MS, requests, edgeGauges, appGauges };
}

// The sample in effect at tMs (the last one at or before it).
export function readingAt(samples: StateSample[], tMs: number): StateSample | null {
  let lo = 0;
  let hi = samples.length - 1;
  let found: StateSample | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].tMs <= tMs) {
      found = samples[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

export interface ClientTally {
  sent: number;
  served: number;
  rejectedAtEdge: number;
  rejectedAtApp: number;
}

// What each client has heard back by tMs: a request counts once its answer is home.
export function talliesAt(run: FlowRun, tMs: number): Record<string, ClientTally> {
  const tallies: Record<string, ClientTally> = {};
  for (const c of flowClients) tallies[c.id] = { sent: 0, served: 0, rejectedAtEdge: 0, rejectedAtApp: 0 };
  for (const r of run.requests) {
    if (r.sentMs > tMs) break;
    const t = tallies[r.client];
    t.sent++;
    if (r.outcome === "served" && arrivesAtApi(r) <= tMs) t.served++;
    if (r.outcome === "rejected-at-edge" && rejectionHome(r) <= tMs) t.rejectedAtEdge++;
    if (r.outcome === "rejected-at-app" && rejectionHome(r) <= tMs) t.rejectedAtApp++;
  }
  return tallies;
}
