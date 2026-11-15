import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogArticle } from "@/features/catalog/catalog-article";
import { listSteps, readStep } from "@/features/catalog/catalog";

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
    <Suspense fallback={<div className="min-h-screen" />}>
      <StepContent params={params} />
    </Suspense>
  );
}

async function StepContent({ params }: { params: PageProps<"/steps/[slug]">["params"] }) {
  const { slug } = await params;
  const markdown = readStep(slug);
  if (markdown === null) notFound();
  return <CatalogArticle markdown={markdown} />;
}
