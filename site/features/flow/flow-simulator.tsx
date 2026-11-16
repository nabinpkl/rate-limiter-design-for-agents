"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { RangeField } from "@/components/ui/range-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ClientGlyph, KeyGlyph, PlayGlyph, RestartGlyph, ServerGlyph, ShieldGlyph } from "@/features/flow/flow-icons";
import { Tank } from "@/features/flow/tank";
import type { AlgorithmId } from "@/sim/limiters.ts";
import {
  arrivesAtApi,
  arrivesAtApp,
  arrivesAtEdge,
  defaultFlowParams,
  flowClients,
  HOP_MS,
  readingAt,
  rejectionHome,
  runFlow,
  talliesAt,
  type FlowParams,
  type FlowRequest,
  type FlowRun,
} from "@/sim/flow/request-flow.ts";

// Column anchors on the board, as fractions of its width: where a request leaves
// its client, the edge's tanks, the app's tanks, and the API.
const X = { client: 0.25, edge: 0.4, app: 0.69, api: 0.915 };
const ROW_H = 112;
const FLASH_MS = 450;

const algorithmOptions: { value: AlgorithmId; label: string }[] = [
  { value: "nginx-leaky-bucket", label: "nginx leaky bucket" },
  { value: "token-bucket", label: "Token bucket" },
  { value: "sliding-window-counter", label: "Sliding counter" },
  { value: "sliding-window-log", label: "Sliding log" },
  { value: "fixed-window", label: "Fixed window" },
];

const speeds = [
  { value: "0.5", label: "0.5×" },
  { value: "1", label: "1×" },
  { value: "2", label: "2×" },
];

const rowOf = (client: string) => flowClients.findIndex((c) => c.id === client);

interface Dot {
  id: number;
  x: number;
  y: number;
  returning: boolean;
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * Math.min(1, Math.max(0, f));

// Where a request is drawn at tMs, or null when it is not on the board.
function dotAt(r: FlowRequest, tMs: number): Omit<Dot, "y" | "id"> | null {
  if (tMs < r.sentMs) return null;
  const edge = arrivesAtEdge(r);
  const app = arrivesAtApp(r);
  if (tMs <= edge) return { x: lerp(X.client, X.edge, (tMs - r.sentMs) / HOP_MS), returning: false };
  if (r.outcome === "rejected-at-edge") {
    if (tMs > rejectionHome(r)) return null;
    return { x: lerp(X.edge, X.client, (tMs - edge) / HOP_MS), returning: true };
  }
  if (tMs <= app) return { x: lerp(X.edge, X.app, (tMs - edge) / HOP_MS), returning: false };
  if (r.outcome === "rejected-at-app") {
    if (tMs > rejectionHome(r)) return null;
    return { x: lerp(X.app, X.client, (tMs - app) / (2 * HOP_MS)), returning: true };
  }
  if (tMs > arrivesAtApi(r)) return null;
  return { x: lerp(X.app, X.api, (tMs - app) / HOP_MS), returning: false };
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// The reader's motion preference; the server renders as if motion is allowed.
function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => false);
}

function useBoardWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(960);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

// The latest decision a client heard back by tMs, for the "why" line.
function latestFor(run: FlowRun, tMs: number, client: string | null): FlowRequest | null {
  for (let i = run.requests.length - 1; i >= 0; i--) {
    const r = run.requests[i];
    if (client ? r.client !== client : r.outcome === "served") continue;
    const decidedAt = r.outcome === "rejected-at-edge" || r.app === null ? arrivesAtEdge(r) : arrivesAtApp(r);
    if (decidedAt <= tMs) return r;
  }
  return null;
}

function rejectedRecently(run: FlowRun, tMs: number, test: (r: FlowRequest) => boolean, at: "edge" | "app"): boolean {
  for (let i = run.requests.length - 1; i >= 0; i--) {
    const r = run.requests[i];
    const t = at === "edge" ? arrivesAtEdge(r) : arrivesAtApp(r);
    if (t < tMs - FLASH_MS - 3 * HOP_MS) break;
    if (t > tMs || t < tMs - FLASH_MS || !test(r)) continue;
    if ((at === "edge" && r.outcome === "rejected-at-edge") || (at === "app" && r.outcome === "rejected-at-app")) return true;
  }
  return false;
}

export function FlowSimulator() {
  const [params, setParams] = useState<FlowParams>(defaultFlowParams);
  const run = useMemo(() => runFlow(params), [params]);
  const reducedMotion = useReducedMotion();
  // Null until the reader presses play or pause: it plays on arrival, or with
  // reduced motion it holds still at a moment with requests in flight.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const playing = playChoice ?? !reducedMotion;
  const [clockMs, setTimeMs] = useState(0);
  const timeMs = playChoice === null && reducedMotion ? 12000 : clockMs;
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [boardRef, boardWidth] = useBoardWidth();
  const startedFrom = useRef(0);
  const [restarts, setRestarts] = useState(0);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const t = (startedFrom.current + (now - startedAt) * speed) % run.durationMs;
      setTimeMs(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, run.durationMs, restarts]);

  const pause = () => {
    startedFrom.current = timeMs;
    setTimeMs(timeMs);
    setPlayChoice(false);
  };
  const play = () => {
    startedFrom.current = timeMs;
    setPlayChoice(true);
  };
  const restart = () => {
    startedFrom.current = 0;
    setTimeMs(0);
    setRestarts((n) => n + 1);
  };
  const update = (patch: Partial<FlowParams>) => {
    startedFrom.current = timeMs;
    setParams((p) => ({ ...p, ...patch }));
  };

  const tallies = talliesAt(run, timeMs);
  const served = Object.values(tallies).reduce((sum, t) => sum + t.served, 0);
  const apiBusy = run.requests.some((r) => r.outcome === "served" && arrivesAtApi(r) <= timeMs && arrivesAtApi(r) > timeMs - 160);

  const dots: Dot[] = [];
  for (const r of run.requests) {
    if (r.sentMs > timeMs) break;
    const d = dotAt(r, timeMs);
    if (!d) continue;
    const jitter = ((r.id * 37) % 13) - 6;
    dots.push({ id: r.id, x: d.x * boardWidth, y: rowOf(r.client) * ROW_H + ROW_H / 2 + jitter, returning: d.returning });
  }

  const focus = latestFor(run, timeMs, selected);
  const focusClient = focus ? flowClients.find((c) => c.id === focus.client) : null;
  const boardHeight = flowClients.length * ROW_H;

  return (
    <section aria-label="Request flow simulator" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"} onClick={playing ? pause : play}>
          <PlayGlyph playing={playing} />
        </Button>
        <Button aria-label="Restart" title="Restart" onClick={restart}>
          <RestartGlyph />
        </Button>
        <SegmentedControl label="Speed" value={String(speed)} options={speeds} onChange={(v) => { startedFrom.current = timeMs; setSpeed(Number(v)); }} />
        <span className="ml-auto font-mono text-sm text-ink tabular-nums" aria-label="Simulated time">
          {(timeMs / 1000).toFixed(1)} s <span className="text-ink-secondary">of {run.durationMs / 1000} s</span>
        </span>
      </div>

      <div className="rounded-md border border-rule bg-surface">
        <div className="grid grid-cols-[25%_30%_29%_16%] border-b border-rule text-xs font-semibold tracking-wide text-ink-secondary uppercase sm:text-sm sm:normal-case sm:tracking-normal">
          <span className="px-2 py-2 sm:px-3">Clients</span>
          <span className="flex items-center gap-1.5 px-2 py-2"><ShieldGlyph className="hidden h-4 w-4 sm:block" />Edge, per IP</span>
          <span className="flex items-center gap-1.5 px-2 py-2"><KeyGlyph className="hidden h-4 w-4 sm:block" />App, per caller</span>
          <span className="px-2 py-2">API</span>
        </div>

        <div ref={boardRef} className="relative" style={{ height: boardHeight }}>
          {/* Wires and requests in flight. */}
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${boardWidth} ${boardHeight}`} aria-hidden>
            {flowClients.map((c, i) => {
              const y = i * ROW_H + ROW_H / 2;
              return <line key={c.id} x1={X.client * boardWidth} x2={X.api * boardWidth} y1={y} y2={y} stroke="var(--rule)" strokeWidth={1.5} />;
            })}
            {dots.map((d) => (
              <circle key={d.id} cx={d.x} cy={d.y} r={d.returning ? 4.5 : 3.5} fill={d.returning ? "var(--rejected)" : "var(--accent)"} />
            ))}
          </svg>

          <div className="absolute inset-0 grid grid-cols-[25%_30%_29%_16%]">
            {/* Clients */}
            <div className="flex flex-col">
              {flowClients.map((c) => {
                const t = tallies[c.id];
                const rejected = t.rejectedAtEdge + t.rejectedAtApp;
                const answered = t.served + rejected;
                const isSelected = selected === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelected(isSelected ? null : c.id)}
                    className="relative z-10 flex cursor-pointer flex-col justify-center gap-1 border-b border-rule px-2 text-left last:border-b-0 hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-pressed:bg-paper sm:px-3"
                    style={{ height: ROW_H }}
                  >
                    <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
                      <ClientGlyph icon={c.icon} className="h-5 w-5 shrink-0 text-ink sm:h-6 sm:w-6" />
                      <span className="text-sm leading-tight font-semibold text-ink">{c.label}</span>
                    </span>
                    <span className="hidden truncate text-xs text-ink-secondary sm:block">{c.detail}</span>
                    <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-rule" aria-hidden>
                      <span className="bg-admitted" style={{ width: answered ? `${(t.served / answered) * 100}%` : "0%" }} />
                      <span className="bg-rejected" style={{ width: answered ? `${(rejected / answered) * 100}%` : "0%" }} />
                    </span>
                    <span className="flex flex-wrap gap-x-2 font-mono text-xs text-ink tabular-nums">
                      <span>{t.served} ok</span>
                      <span>{rejected} 429</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Edge: one tank per client address. */}
            <div className="flex flex-col border-l border-rule">
              {flowClients.map((c) => {
                const g = run.edgeGauges[c.ip];
                return (
                  <div key={c.id} className="flex flex-col items-center justify-center gap-1 border-b border-rule last:border-b-0" style={{ height: ROW_H }}>
                    <Tank
                      reading={readingAt(g.samples, timeMs - 0)}
                      max={g.max}
                      threshold={g.threshold.value}
                      rejecting={rejectedRecently(run, timeMs, (r) => r.client === c.id, "edge")}
                      label={`Edge limit for ${c.ip}`}
                    />
                    <span className="max-w-full truncate px-1 font-mono text-xs tracking-tighter text-ink-secondary sm:tracking-normal">{c.ip}</span>
                  </div>
                );
              })}
            </div>

            {/* App: one tank per signed-in caller. */}
            <div className="flex flex-col border-l border-rule">
              {flowClients.map((c) => (
                <div key={c.id} className="flex flex-col items-center justify-center gap-1 border-b border-rule last:border-b-0" style={{ height: ROW_H }}>
                  {c.callers.length === 0 ? (
                    <span className="rounded-sm border border-dashed border-rule bg-paper px-2 py-1 text-center text-xs text-ink-secondary">No key, not counted</span>
                  ) : (
                    <>
                      <div className="flex items-end gap-[3px]">
                        {c.callers.map((caller) => {
                          const g = run.appGauges[caller];
                          return (
                            <Tank
                              key={caller}
                              reading={readingAt(g.samples, timeMs)}
                              max={g.max}
                              threshold={g.threshold.value}
                              rejecting={rejectedRecently(run, timeMs, (r) => r.caller === caller, "app")}
                              label={`App limit for ${caller}`}
                              width={c.callers.length > 1 ? 9 : 22}
                            />
                          );
                        })}
                      </div>
                      <span className="max-w-full truncate px-1 font-mono text-xs text-ink-secondary">
                        {c.callers.length > 1 ? `${c.callers.length} callers` : c.callers[0]}
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>

            {/* API */}
            <div className="flex items-center justify-center border-l border-rule">
              <div
                className={`flex flex-col items-center gap-1 rounded-md border bg-paper px-2 py-3 transition-colors duration-150 motion-reduce:transition-none ${apiBusy ? "border-admitted" : "border-rule"}`}
              >
                <ServerGlyph className="h-6 w-6 text-ink" />
                <span className="font-mono text-sm text-ink tabular-nums">{served}</span>
                <span className="text-xs text-ink-secondary">served</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="min-h-[4.5rem] rounded-md border border-rule bg-paper px-3 py-2 text-sm" aria-live="off">
        {focus && focusClient ? (
          <p className="m-0 flex flex-col gap-1">
            <span className="flex flex-wrap items-baseline gap-x-2 text-ink-secondary">
              <span className="font-mono text-xs tabular-nums">{(focus.sentMs / 1000).toFixed(2)} s</span>
              <span className="font-semibold text-ink">{focusClient.label}</span>
              <span>{focus.outcome === "served" ? "served" : focus.outcome === "rejected-at-edge" ? "rejected at the edge" : "rejected by the app"}</span>
            </span>
            <span className="text-ink">
              <span aria-hidden className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full ${focus.outcome === "served" ? "bg-admitted" : "bg-rejected"}`} />
              {focus.outcome === "rejected-at-app" || (focus.outcome === "served" && focus.app) ? focus.app!.why : focus.edge.why}
            </span>
          </p>
        ) : (
          <p className="m-0 text-ink-secondary">{selected ? "No answer for this client yet." : "No rejection yet."}</p>
        )}
      </div>

      <div className="flex flex-col gap-4 rounded-md border border-rule p-3 sm:p-4">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-ink-secondary">Edge algorithm</span>
          <SegmentedControl label="Edge algorithm" value={params.edgeAlgorithm} options={algorithmOptions} onChange={(v) => update({ edgeAlgorithm: v as AlgorithmId })} />
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <RangeField label="Edge limit per IP, per second" value={params.edgeLimit} min={2} max={40} step={1} onChange={(v) => update({ edgeLimit: v })} />
          <RangeField label="App limit per caller, per second" value={params.appLimit} min={1} max={20} step={1} onChange={(v) => update({ appLimit: v })} />
          <RangeField label="Scraper, requests per second" value={params.scraperRate} min={0} max={80} step={1} onChange={(v) => update({ scraperRate: v })} />
        </div>
      </div>
    </section>
  );
}
