import type { StateSample } from "@/sim/scenes/scene.ts";

interface TankProps {
  reading: StateSample | null;
  max: number;
  threshold: number;
  // A rejection at this limiter just now: the outline turns to the rejected color.
  rejecting: boolean;
  label: string;
  width?: number;
  height?: number;
}

// A limiter's state as a tank: the fill is the state (tokens, count, excess), the
// dashed line is the limit, capacity or burst it is compared with.
export function Tank({ reading, max, threshold, rejecting, label, width = 22, height = 52 }: TankProps) {
  const value = reading?.value ?? 0;
  const carried = reading?.carried ?? 0;
  const inner = height - 4;
  const h = (v: number) => (Math.max(0, Math.min(v, max)) / max) * inner;
  const thresholdY = 2 + inner - h(threshold);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`${label}: ${value.toFixed(1)} of ${max}`}
      className="block shrink-0 overflow-visible"
    >
      <rect x={1} y={1} width={width - 2} height={height - 2} rx={3} fill="var(--paper)" stroke={rejecting ? "var(--rejected)" : "var(--rule)"} strokeWidth={rejecting ? 2 : 1} />
      <rect x={2.5} y={2 + inner - h(value)} width={width - 5} height={h(value)} rx={1.5} fill="var(--tank-fill)" />
      {carried > 0 && <rect x={2.5} y={2 + inner - h(carried)} width={width - 5} height={h(carried)} rx={1.5} fill="var(--state-carried)" />}
      <line x1={0} x2={width} y1={thresholdY} y2={thresholdY} stroke="var(--threshold)" strokeWidth={1} strokeDasharray="3 2" />
    </svg>
  );
}
