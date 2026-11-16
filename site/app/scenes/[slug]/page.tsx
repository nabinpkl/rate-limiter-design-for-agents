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
  const linkClass = "font-mono text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent";
  return (
    <div className="flex flex-col gap-6">
      <header className="flex max-w-3xl flex-col gap-2">
        <h1 className="m-0 text-3xl font-semibold text-balance text-ink sm:text-4xl">{scene.title}</h1>
        <p className="m-0 text-base text-ink-secondary">{scene.takeaway}</p>
      </header>
      <ScenePlayer slug={scene.slug} showSceneLink={false} showTitle={false} />
      <p className="m-0 text-sm text-ink-secondary">
        {home.kind === "catalog" ? (
          <>
            Explained in{" "}
            <Link href={`/catalog/${home.name}`} className={linkClass}>
              {home.name}
            </Link>
          </>
        ) : stepBuilt ? (
          <>
            From the step{" "}
            <Link href={`/steps/${home.slug}`} className={linkClass}>
              {home.slug}
            </Link>
          </>
        ) : (
          <>
            From the step <span className="font-mono text-ink">{home.slug}</span>, not built yet
          </>
        )}
      </p>
    </div>
  );
}