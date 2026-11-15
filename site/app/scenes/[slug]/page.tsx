import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { listSteps } from "@/features/catalog/catalog";
import { ScenePlayer } from "@/features/scenes/scene-player";
import { findScene, scenes } from "@/sim/scenes/index.ts";

export function generateStaticParams() {
  return scenes.map((scene) => ({ slug: scene.slug }));
}

export async function generateMetadata({ params }: PageProps<"/scenes/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: findScene(slug)?.title ?? slug };
}

export default function ScenePage({ params }: PageProps<"/scenes/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <SceneContent params={params} />
    </Suspense>
  );
}

async function SceneContent({ params }: { params: PageProps<"/scenes/[slug]">["params"] }) {
  const { slug } = await params;
  const scene = findScene(slug);
  if (!scene) notFound();
  const home = scene.home;
  const stepBuilt = home.kind === "step" && listSteps().some((step) => step.slug === home.slug);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-ink-secondary">
        {home.kind === "catalog" ? (
          <>
            Scene from{" "}
            <Link href={`/catalog/${home.name}`} className="font-mono text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
              {home.name}
            </Link>
          </>
        ) : (
          <>
            Scene from the step{" "}
            {stepBuilt ? (
              <Link href={`/steps/${home.slug}`} className="font-mono text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                {home.slug}
              </Link>
            ) : (
              <span className="font-mono text-ink">{home.slug} (not built yet)</span>
            )}
          </>
        )}
      </p>
      <ScenePlayer slug={scene.slug} showSceneLink={false} />
    </div>
  );
}
