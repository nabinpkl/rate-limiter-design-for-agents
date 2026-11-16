// The shape every scene produces: requests on a shared time axis, and one lane per
// limiter showing which requests it admitted and how its state moved.

export interface SceneRequest {
  tMs: number;
  client: string;
  group: string;
  cost: number;
}

export interface LaneDecision {
  tMs: number;
  group: string;
  allowed: boolean;
  // Why the limiter decided this, with the numbers it compared.
  why: string;
}

export interface LaneSummaryItem {
  label: string;
  value: string;
}

// One point of a limiter's state over time. `carried` is the part of `value`
// that comes from an earlier window (the sliding window counter's weighted
// previous count); the rest is new.
export interface StateSample {
  tMs: number;
  value: number;
  carried?: number;
}

export interface LaneState {
  // What the area shows, for example "Count in this window" or "Tokens in the bucket".
  label: string;
  max: number;
  // A reference line: the limit or burst a count is compared with, or a bucket's capacity.
  threshold: { value: number; label: string };
  samples: StateSample[];
}

export interface Lane {
  id: string;
  label: string;
  // One line on how the limiter decides, shown under its name.
  rule: string;
  decisions: LaneDecision[];
  state: LaneState;
  summary: LaneSummaryItem[];
}

export interface SceneRun {
  durationMs: number;
  markersMs: number[];
  groups: { id: string; label: string }[];
  lanes: Lane[];
}

export interface NumberParam {
  kind: "number";
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export interface ChoiceParam {
  kind: "choice";
  id: string;
  label: string;
  options: { value: string; label: string }[];
  defaultValue: string;
}

export type SceneParam = NumberParam | ChoiceParam;
export type SceneParamValues = Record<string, number | string>;

export interface SceneDefinition {
  slug: string;
  title: string;
  // The page the scene belongs to: a path step, or a catalog page such as "algorithms".
  home: { kind: "step"; slug: string } | { kind: "catalog"; name: string };
  // What the scene shows, in one sentence, for the top of its own page.
  takeaway: string;
  params: SceneParam[];
  run(values: SceneParamValues): SceneRun;
}

export function defaultValues(scene: SceneDefinition): SceneParamValues {
  return Object.fromEntries(scene.params.map((p) => [p.id, p.defaultValue]));
}

// The most requests admitted inside any span of `spanMs`, a lane's real burst.
export function maxAdmittedInSpan(decisions: LaneDecision[], spanMs: number): number {
  const times = decisions.filter((d) => d.allowed).map((d) => d.tMs);
  let best = 0;
  let start = 0;
  for (let end = 0; end < times.length; end++) {
    while (times[end] - times[start] >= spanMs) start++;
    best = Math.max(best, end - start + 1);
  }
  return best;
}
