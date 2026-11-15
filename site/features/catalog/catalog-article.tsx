import { ScenePlayer } from "@/features/scenes/scene-player";
import { renderSegments } from "@/features/catalog/catalog";

export function CatalogArticle({ markdown }: { markdown: string }) {
  return (
    <article className="prose-catalog max-w-3xl">
      {renderSegments(markdown).map((segment, index) =>
        segment.kind === "html" ? (
          <div key={index} dangerouslySetInnerHTML={{ __html: segment.html }} />
        ) : (
          <div key={index} className="my-8">
            <ScenePlayer slug={segment.slug} />
          </div>
        ),
      )}
    </article>
  );
}
