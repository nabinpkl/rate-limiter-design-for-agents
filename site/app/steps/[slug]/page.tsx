import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogArticle } from "@/features/catalog/catalog-article";
import { listFailureClasses, listSteps, readStep, renderInline, stepParts } from "@/features/catalog/catalog";
import { ScenePlayer } from "@/features/scenes/scene-player";
import { readMeasuredRun } from "@/features/steps/measured-run";
import { MeasuredRunFigure } from "@/features/steps/measured-run-figure";
import { MustHaveMap } from "@/features/steps/must-have-map";

export function generateStaticParams() {
  return listSteps().map((step) => ({ slug: step.slug }));
}

export async function generateMetadata({ params }: PageProps<"/steps/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: listSteps().find((s) => s.slug === slug)?.title ?? slug };
}

// The page reads its slug behind Suspense, so the shell renders before the URL data resolves.
export default function StepPage({ params }: PageProps<"/steps/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <StepContent params={params} />
    </Suspense>
  );
}

const SCENE_MARKER = /<!--\s*scene:\s*[a-z0-9-]+\s*-->\n?/g;

async function StepContent({ params }: { params: PageProps<"/steps/[slug]">["params"] }) {
  const { slug } = await params;
  const markdown = readStep(slug);
  if (markdown === null) notFound();
  const parts = stepParts(markdown);
  const measured = readMeasuredRun(slug);
  const recipe = /Recipe: `([^`]+)`/.exec(markdown)?.[1] ?? null;

  return (
    <div className="flex flex-col gap-12">
      <header className="flex max-w-3xl flex-col gap-3">
        <span className="w-fit rounded-sm bg-surface px-2 py-0.5 font-mono text-sm text-ink">{slug}</span>
        <h1 className="m-0 text-3xl font-semibold text-balance text-ink sm:text-4xl">{parts.title}</h1>
        <p className="prose-catalog m-0 text-base text-ink-secondary" dangerouslySetInnerHTML={{ __html: renderInline(parts.situation) }} />
        <a href="#step-in-full" className="w-fit text-sm text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent">
          Read the step in full
        </a>
      </header>

      {parts.scenes.length > 0 && (
        <section aria-labelledby="see-it" className="flex flex-col gap-4">
          <h2 id="see-it" className="m-0 text-xl font-semibold text-ink">See it</h2>
          <div className="flex flex-col gap-8">
            {parts.scenes.map((scene) => (
              <ScenePlayer key={scene} slug={scene} />
            ))}
          </div>
        </section>
      )}

      {measured && recipe && (
        <section aria-labelledby="measured" className="flex max-w-3xl flex-col gap-4">
          <h2 id="measured" className="m-0 text-xl font-semibold text-ink">Where the flood was rejected</h2>
          <MeasuredRunFigure modes={measured} recipe={recipe} />
        </section>
      )}

      {parts.mustHaves.length > 0 && (
        <section aria-labelledby="must-haves-map" className="flex flex-col gap-4">
          <h2 id="must-haves-map" className="m-0 text-xl font-semibold text-ink">Must-haves by failure class</h2>
          <MustHaveMap stepSlug={slug} classes={listFailureClasses()} mustHaves={parts.mustHaves} />
        </section>
      )}

      <section id="step-in-full" aria-label="The step in full" className="flex flex-col gap-4 border-t border-rule pt-8">
        <CatalogArticle markdown={markdown.replace(SCENE_MARKER, "").replace(/^#\s+.+\n/, "")} />
      </section>
    </div>
  );
}
