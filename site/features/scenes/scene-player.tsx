"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { RangeField } from "@/components/ui/range-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { LaneChart, type TimeView } from "@/features/scenes/lane-chart";
import { findScene } from "@/sim/scenes/index.ts";
import { defaultValues, type SceneDefinition, type SceneParamValues } from "@/sim/scenes/scene.ts";

const ZOOM_MS = 2000;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ScenePlayer({ slug, showSceneLink = true, showTitle = true }: { slug: string; showSceneLink?: boolean; showTitle?: boolean }) {
  const scene = findScene(slug);
  if (!scene) throw new Error(`Unknown scene "${slug}" in a step file`);
  return <ScenePlayerFor scene={scene} showSceneLink={showSceneLink} showTitle={showTitle} />;
}

function ScenePlayerFor({ scene, showSceneLink, showTitle }: { scene: SceneDefinition; showSceneLink: boolean; showTitle: boolean }) {
  const [values, setValues] = useState<SceneParamValues>(() => defaultValues(scene));
  const run = useMemo(() => scene.run(values), [scene, values]);
  const [playheadMs, setPlayheadMs] = useState(run.durationMs);
  const [playing, setPlaying] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const frame = useRef<number | null>(null);

  // Where the playhead was when play was pressed; written only by event handlers.
  const startFromMs = useRef(0);

  useEffect(() => {
    if (!playing) return;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const next = startFromMs.current + (now - startedAt);
      if (next >= run.durationMs) {
        setPlayheadMs(run.durationMs);
        setPlaying(false);
        return;
      }
      setPlayheadMs(next);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [playing, run.durationMs]);

  const play = () => {
    if (prefersReducedMotion()) {
      setPlayheadMs(run.durationMs);
      return;
    }
    startFromMs.current = playheadMs >= run.durationMs ? 0 : playheadMs;
    setPlayheadMs(startFromMs.current);
    setPlaying(true);
  };

  const setValue = (id: string, value: number | string) => {
    setValues((current) => ({ ...current, [id]: value }));
    setPlaying(false);
    setPlayheadMs(Number.MAX_SAFE_INTEGER);
  };
  const shownPlayhead = Math.min(playheadMs, run.durationMs);
  // Zoomed, the view is 2 s around the playhead, so single requests and the state between them are visible.
  const view: TimeView = zoomed
    ? (() => {
        const startMs = Math.max(0, Math.min(shownPlayhead - ZOOM_MS / 2, run.durationMs - ZOOM_MS));
        return { startMs, endMs: startMs + ZOOM_MS };
      })()
    : { startMs: 0, endMs: run.durationMs };

  return (
    <section aria-label={`${scene.title} simulation`} className="not-prose flex flex-col gap-4 rounded-md border border-rule bg-surface p-4">
      {(showTitle || showSceneLink) && (
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        {showTitle && <h3 className="m-0 text-base font-semibold text-ink">{scene.title}</h3>}
        {showSceneLink && (
          <Link href={`/scenes/${scene.slug}`} className="text-sm text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent">
            Open on its own page
          </Link>
        )}
      </header>
      )}

      <div className="flex flex-wrap items-end gap-3">
        {playing ? (
          <Button aria-label="Pause" title="Pause" onClick={() => setPlaying(false)}>
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 fill-current"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
          </Button>
        ) : (
          <Button aria-label="Play" title="Play" onClick={play}>
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 fill-current"><path d="M4 2.5v11l9-5.5z" /></svg>
          </Button>
        )}
        <RangeField
          label="Time"
          value={Math.round(shownPlayhead)}
          min={0}
          max={run.durationMs}
          step={10}
          format={(v) => `${(v / 1000).toFixed(2)} s`}
          onChange={(v) => {
            setPlaying(false);
            setPlayheadMs(v);
          }}
        />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm text-ink" aria-label="Legend">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-1.5 bg-admitted" />Admitted, above the line</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-1.5 bg-rejected" />Rejected, below it</li>
        {run.groups.length > 1 &&
          run.groups.map((g, i) => (
            <li key={g.id} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-1" style={{ background: `var(--group-${g.id})` }} />
              Row {i + 1}: {g.label}
            </li>
          ))}
      </ul>
        <div className="flex flex-col gap-1">
          <span className="text-sm text-ink-secondary">View</span>
          <SegmentedControl
            label="View"
            value={zoomed ? "zoom" : "whole"}
            options={[
              { value: "whole", label: "Whole run" },
              { value: "zoom", label: "2 s around the time" },
            ]}
            onChange={(v) => setZoomed(v === "zoom")}
          />
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {run.lanes.map((lane) => (
          <LaneChart key={lane.id} lane={lane} run={run} playheadMs={shownPlayhead} view={view} />
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-rule pt-4" role="group" aria-label="Settings">
        {scene.params.map((param) =>
          param.kind === "choice" ? (
            <div key={param.id} className="flex flex-col gap-1">
              <span className="text-sm text-ink-secondary">{param.label}</span>
              <SegmentedControl label={param.label} value={String(values[param.id])} options={param.options} onChange={(v) => setValue(param.id, v)} />
            </div>
          ) : (
            <RangeField key={param.id} label={param.label} value={Number(values[param.id])} min={param.min} max={param.max} step={param.step} onChange={(v) => setValue(param.id, v)} />
          ),
        )}
      </div>
    </section>
  );
}
