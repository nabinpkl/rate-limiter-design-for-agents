import type { Lane, SceneRun, StateSample } from "@/sim/scenes/scene.ts";

const WIDTH = 1000;
const STRIP = 30;
const STATE_TOP_GAP = 10;
const STATE_HEIGHT = 84;
const TICK = 11;

export interface TimeView {
  startMs: number;
  endMs: number;
}

interface LaneChartProps {
  lane: Lane;
  run: SceneRun;
  playheadMs: number;
  view: TimeView;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(3)} s`;

// The samples inside the view up to the playhead, with one sample before the view so the curve starts at its edge.
function visibleSamples(samples: StateSample[], view: TimeView, playheadMs: number): StateSample[] {
  const shown: StateSample[] = [];
  let before: StateSample | null = null;
  for (const s of samples) {
    if (s.tMs > playheadMs || s.tMs > view.endMs) break;
    if (s.tMs < view.startMs) before = s;
    else shown.push(s);
  }
  return before ? [{ ...before, tMs: view.startMs }, ...shown] : shown;
}

export function LaneChart({ lane, run, playheadMs, view }: LaneChartProps) {
  const rows = run.groups.length;
  const stateTop = rows * STRIP + STATE_TOP_GAP;
  const height = stateTop + STATE_HEIGHT;
  const span = view.endMs - view.startMs;
  const x = (t: number) => ((t - view.startMs) / span) * WIDTH;
  const y = (value: number) => stateTop + STATE_HEIGHT - (Math.max(0, Math.min(value, lane.state.max)) / lane.state.max) * STATE_HEIGHT;
  const baseline = stateTop + STATE_HEIGHT;
  const pct = (value: number, total: number) => `${(value / total) * 100}%`;

  const decided = lane.decisions.filter((d) => d.tMs <= playheadMs);
  const inView = decided.filter((d) => d.tMs >= view.startMs && d.tMs <= view.endMs);
  const admitted = decided.filter((d) => d.allowed).length;
  const latest = decided.at(-1);
  const rowOf = (group: string) => Math.max(0, run.groups.findIndex((g) => g.id === group));

  const samples = visibleSamples(lane.state.samples, view, playheadMs);
  const line = samples.map((s, i) => `${i ? "L" : "M"}${x(s.tMs).toFixed(1)} ${y(s.value).toFixed(1)}`).join(" ");
  const area = samples.length ? `${line} L${x(samples.at(-1)!.tMs).toFixed(1)} ${baseline} L${x(samples[0].tMs).toFixed(1)} ${baseline} Z` : "";
  const hasCarried = samples.some((s) => s.carried !== undefined && s.carried > 0);
  const carried = hasCarried
    ? `${samples.map((s, i) => `${i ? "L" : "M"}${x(s.tMs).toFixed(1)} ${y(s.carried ?? 0).toFixed(1)}`).join(" ")} L${x(samples.at(-1)!.tMs).toFixed(1)} ${baseline} L${x(samples[0].tMs).toFixed(1)} ${baseline} Z`
    : "";

  const thresholdY = y(lane.state.threshold.value);
  const markers = run.markersMs.filter((m) => m > view.startMs && m < view.endMs);
  const playheadInView = playheadMs >= view.startMs && playheadMs <= view.endMs;

  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-sm font-semibold text-ink">{lane.label}</span>
          <span className="font-mono text-xs text-ink-secondary tabular-nums">
            {admitted} admitted, {decided.length - admitted} rejected so far
          </span>
        </span>
        <span className="text-sm text-ink-secondary">{lane.rule}</span>
      </figcaption>

      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        {/* Axis labels sit outside the SVG so text is never stretched. */}
        <div className="relative w-7 font-mono text-[11px] text-ink-secondary tabular-nums" style={{ height: `${height}px` }} aria-hidden>
          <span className="absolute right-0 -translate-y-1/2" style={{ top: pct(y(lane.state.max), height) }}>
            {lane.state.max}
          </span>
          <span className="absolute right-0 -translate-y-1/2" style={{ top: pct(baseline, height) }}>
            0
          </span>
        </div>
        <div className="relative">
          <svg
            viewBox={`0 0 ${WIDTH} ${height}`}
            preserveAspectRatio="none"
            className="block w-full rounded-sm border border-rule bg-paper"
            style={{ height: `${height}px` }}
            role="img"
            aria-label={`${lane.label}: ${admitted} requests admitted and ${decided.length - admitted} rejected. The area shows ${lane.state.label.toLowerCase()}.`}
          >
            {markers.map((m) => (
              <line key={m} x1={x(m)} x2={x(m)} y1={0} y2={height} stroke="var(--marker)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {run.groups.map((g, i) => {
              const mid = i * STRIP + STRIP / 2;
              return (
                <g key={g.id}>
                  {rows > 1 && <rect x={0} y={i * STRIP + 3} width={4} height={STRIP - 6} fill={`var(--group-${g.id})`} />}
                  <line x1={0} x2={WIDTH} y1={mid} y2={mid} stroke="var(--rule)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
            {inView.map((d, i) => {
              const mid = rowOf(d.group) * STRIP + STRIP / 2;
              return (
                <rect
                  key={i}
                  x={x(d.tMs) - 1}
                  y={d.allowed ? mid - TICK - 1 : mid + 1}
                  width={2.5}
                  height={TICK}
                  fill={d.allowed ? "var(--admitted)" : "var(--rejected)"}
                />
              );
            })}
            <line x1={0} x2={WIDTH} y1={baseline} y2={baseline} stroke="var(--rule)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {area && <path d={area} fill="var(--state-fill)" />}
            {carried && <path d={carried} fill="var(--state-carried)" />}
            {line && <path d={line} fill="none" stroke="var(--level)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
            <line
              x1={0}
              x2={WIDTH}
              y1={thresholdY}
              y2={thresholdY}
              stroke="var(--threshold)"
              strokeWidth={1}
              strokeDasharray="5 4"
              vectorEffect="non-scaling-stroke"
            />
            {playheadInView && (
              <line x1={x(playheadMs)} x2={x(playheadMs)} y1={0} y2={height} stroke="var(--playhead)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          <span
            className="pointer-events-none absolute right-1 -translate-y-full bg-paper px-1 font-mono text-[11px] leading-tight text-ink-secondary"
            style={{ top: pct(thresholdY, height) }}
            aria-hidden
          >
            {lane.state.threshold.label} {lane.state.threshold.value}
          </span>
          <div className="relative h-4 font-mono text-[11px] text-ink-secondary tabular-nums" aria-hidden>
            {markers.map((m) => (
              <span key={m} className="absolute -translate-x-1/2" style={{ left: pct(m - view.startMs, span) }}>
                {m / 1000} s
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="m-0 min-h-[4.25rem] text-sm text-ink sm:min-h-[2.75rem]" aria-label={`${lane.label}, latest decision`}>
        {latest ? (
          <>
            <span aria-hidden className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-baseline ${latest.allowed ? "bg-admitted" : "bg-rejected"}`} />
            <span className="font-mono text-xs text-ink-secondary tabular-nums">{seconds(latest.tMs)}</span> {latest.why}
          </>
        ) : (
          <span className="text-ink-secondary">No request yet.</span>
        )}
      </p>

      <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {lane.summary.map((item) => (
          <div key={item.label} className="flex gap-2">
            <dt className="text-ink-secondary">{item.label}</dt>
            <dd className="m-0 font-mono text-ink tabular-nums">{item.value}</dd>
          </div>
        ))}
        <div className="flex gap-2">
          <dt className="text-ink-secondary">Area</dt>
          <dd className="m-0 text-ink">{lane.state.label}</dd>
        </div>
      </dl>
    </figure>
  );
}
