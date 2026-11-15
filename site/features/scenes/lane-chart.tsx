import type { Lane, SceneRun } from "@/sim/scenes/scene.ts";

const WIDTH = 1000;
const ROW = 16;
const LEVEL_HEIGHT = 44;
const GAP = 8;

interface LaneChartProps {
  lane: Lane;
  run: SceneRun;
  playheadMs: number;
}

export function LaneChart({ lane, run, playheadMs }: LaneChartProps) {
  const rows = run.groups.length;
  const levelTop = rows * ROW + GAP;
  const height = levelTop + LEVEL_HEIGHT + 2;
  const x = (t: number) => (t / run.durationMs) * WIDTH;
  const levelY = (level: number) => levelTop + LEVEL_HEIGHT - (Math.max(0, Math.min(level, lane.levelMax)) / lane.levelMax) * LEVEL_HEIGHT;
  const visible = lane.decisions.filter((d) => d.tMs <= playheadMs);

  let levelPath = "";
  let lastY = levelY(lane.levelMax);
  levelPath = `M0 ${lastY}`;
  for (const d of visible) {
    const y = levelY(d.level);
    levelPath += ` H${x(d.tMs)} V${y}`;
    lastY = y;
  }
  levelPath += ` H${x(Math.min(playheadMs, run.durationMs))}`;

  const rowOf = (group: string) => Math.max(0, run.groups.findIndex((g) => g.id === group));
  const admitted = visible.filter((d) => d.allowed).length;

  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm font-semibold text-ink">{lane.label}</span>
        <span className="font-mono text-xs text-ink-secondary tabular-nums">
          {admitted} admitted, {visible.length - admitted} rejected so far
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio="none"
        className="block h-auto w-full rounded border border-rule bg-paper"
        style={{ aspectRatio: `${WIDTH} / ${height * 1.6}` }}
        role="img"
        aria-label={`${lane.label}: ${admitted} requests admitted and ${visible.length - admitted} rejected; line shows ${lane.levelLabel}`}
      >
        {run.markersMs.map((m) => (
          <line key={m} x1={x(m)} x2={x(m)} y1={0} y2={height} stroke="var(--marker)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {run.groups.length > 1 &&
          run.groups.map((g, i) => (
            <rect key={g.id} x={0} y={i * ROW} width={4} height={ROW - 4} fill={`var(--group-${g.id})`} />
          ))}
        {visible.map((d, i) => (
          <rect
            key={i}
            x={x(d.tMs)}
            y={rowOf(d.group) * ROW + 2}
            width={2.5}
            height={ROW - 6}
            fill={d.allowed ? "var(--admitted)" : "var(--rejected)"}
          />
        ))}
        <line x1={0} x2={WIDTH} y1={levelTop + LEVEL_HEIGHT} y2={levelTop + LEVEL_HEIGHT} stroke="var(--rule)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <path d={levelPath} fill="none" stroke="var(--level)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <line x1={x(playheadMs)} x2={x(playheadMs)} y1={0} y2={height} stroke="var(--playhead)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {lane.summary.map((item) => (
          <div key={item.label} className="flex gap-2">
            <dt className="text-ink-secondary">{item.label}</dt>
            <dd className="font-mono text-ink tabular-nums">{item.value}</dd>
          </div>
        ))}
        <div className="flex gap-2">
          <dt className="text-ink-secondary">Line</dt>
          <dd className="text-ink">{lane.levelLabel}</dd>
        </div>
      </dl>
    </figure>
  );
}
