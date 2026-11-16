import type { MeasuredMode } from "@/features/steps/measured-run";

const modeLabels: Record<string, string> = {
  baseline: "No flood",
  edge: "Flood rejected at the edge",
  app: "Flood rejected in the app",
};

const BAR_H = 14;

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  const width = Math.max(0.5, (value / max) * 100);
  return (
    <div className="grid grid-cols-[4.5rem_1fr_3.5rem] items-center gap-2 text-xs sm:grid-cols-[5.5rem_1fr_4rem] sm:text-sm">
      <span className="text-ink-secondary">{label}</span>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="block w-full" style={{ height: BAR_H }} aria-hidden>
        <rect x={0} y={0} width={100} height={10} fill="var(--surface)" />
        <rect x={0} y={0} width={width} height={10} fill={color} />
      </svg>
      <span className="text-right font-mono text-ink tabular-nums">{value.toFixed(1)} s</span>
    </div>
  );
}

// CPU each side spent while one client flooded, per placement of the limit.
export function MeasuredRunFigure({ modes, recipe }: { modes: MeasuredMode[]; recipe: string }) {
  const max = Math.max(...modes.flatMap((m) => [m.appCpuSeconds, m.edgeCpuSeconds]));
  return (
    <figure className="m-0 flex flex-col gap-4">
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm text-ink" aria-label="Legend">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-accent" />App CPU</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: "var(--threshold)" }} />Edge CPU</li>
      </ul>
      <div className="flex flex-col gap-5">
        {modes.map((m) => (
          <div key={m.mode} className="flex flex-col gap-1.5" role="group" aria-label={modeLabels[m.mode] ?? m.mode}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="text-sm font-semibold text-ink">{modeLabels[m.mode] ?? m.mode}</span>
              {m.floodSent > 0 && (
                <span className="font-mono text-xs text-ink-secondary tabular-nums">
                  {m.floodAdmitted.toLocaleString("en-US")} of {m.floodSent.toLocaleString("en-US")} flood requests admitted
                </span>
              )}
            </div>
            <Bar value={m.appCpuSeconds} max={max} color="var(--accent)" label="App CPU" />
            <Bar value={m.edgeCpuSeconds} max={max} color="var(--threshold)" label="Edge CPU" />
          </div>
        ))}
      </div>
      <figcaption className="text-sm text-ink-secondary">
        Measured with <code className="font-mono text-xs text-ink">{recipe}</code>.
        {modes.every((m) => m.probeOk === m.probeAnswered) && " Every request from the legitimate probe client got a 200 in each run."}
      </figcaption>
    </figure>
  );
}
