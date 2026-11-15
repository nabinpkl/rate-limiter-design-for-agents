import Link from "next/link";

import { CatalogArticle } from "@/features/catalog/catalog-article";
import { listSteps, readCatalogPage } from "@/features/catalog/catalog";
import { ScenePlayer } from "@/features/scenes/scene-player";

export default function HomePage() {
  const overview = readCatalogPage("overview");
  if (overview === null) throw new Error("skills/rate-limiter-design/overview.md is missing");
  const steps = listSteps();
  return (
    <div className="flex flex-col gap-10">
      <CatalogArticle markdown={overview} />
      <section aria-labelledby="path-heading" className="max-w-3xl">
        <h2 id="path-heading" className="mb-3 text-xl font-semibold">The path</h2>
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {steps.map((step) => (
            <li key={step.slug} className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-mono text-sm text-ink-secondary tabular-nums">{step.order}</span>
              <Link href={`/steps/${step.slug}`} className="text-ink underline-offset-2 hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                {step.title}
              </Link>
            </li>
          ))}
        </ol>
      </section>
      <div className="max-w-3xl">
        <ScenePlayer slug="token-bucket" />
      </div>
    </div>
  );
}
