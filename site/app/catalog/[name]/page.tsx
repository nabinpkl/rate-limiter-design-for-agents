import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CatalogArticle } from "@/features/catalog/catalog-article";
import { listCatalogPages, readCatalogPage } from "@/features/catalog/catalog";

export function generateStaticParams() {
  return listCatalogPages().map((name) => ({ name }));
}

export async function generateMetadata({ params }: PageProps<"/catalog/[name]">): Promise<Metadata> {
  const { name } = await params;
  return { title: name.replace(/-/g, " ") };
}

export default function CatalogPage({ params }: PageProps<"/catalog/[name]">) {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <CatalogContent params={params} />
    </Suspense>
  );
}

async function CatalogContent({ params }: { params: PageProps<"/catalog/[name]">["params"] }) {
  const { name } = await params;
  const markdown = readCatalogPage(name);
  if (markdown === null) notFound();
  return <CatalogArticle markdown={markdown} />;
}
