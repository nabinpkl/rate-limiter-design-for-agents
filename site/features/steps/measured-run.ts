// A step's measured run, read from reference/loadtest/results/<step-slug>.json,
// the file the step's justfile recipe writes and the step file quotes.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface MeasuredMode {
  mode: string;
  appCpuSeconds: number;
  edgeCpuSeconds: number;
  floodSent: number;
  floodAdmitted: number;
  probeAnswered: number;
  probeOk: number;
}

const RESULTS_DIR = path.join(process.cwd(), "..", "reference", "loadtest", "results");

interface RawRun {
  mode: string;
  api_cpu_seconds: number;
  edge_cpu_seconds: number;
  flood: { sent: number; statuses: Record<string, number> } | null;
  probe: { sent: number; statuses: Record<string, number> };
}

export function readMeasuredRun(stepSlug: string): MeasuredMode[] | null {
  const file = path.join(RESULTS_DIR, `${stepSlug}.json`);
  if (!existsSync(file)) return null;
  const runs = (JSON.parse(readFileSync(file, "utf-8")) as { runs: RawRun[] }).runs;
  return runs.map((r) => ({
    mode: r.mode,
    appCpuSeconds: r.api_cpu_seconds,
    edgeCpuSeconds: r.edge_cpu_seconds,
    floodSent: r.flood?.sent ?? 0,
    floodAdmitted: r.flood?.statuses["200"] ?? 0,
    probeAnswered: r.probe.sent,
    probeOk: r.probe.statuses["200"] ?? 0,
  }));
}
