import { renderInline, type FailureClass, type MustHave } from "@/features/catalog/catalog";

// A color ramp by rank: the most severe class in the rejected color, fading to neutral.
function rankColor(index: number, count: number): string {
  const share = Math.round(100 - (index / Math.max(1, count - 1)) * 100);
  return `color-mix(in oklch, var(--rejected) ${share}%, var(--threshold))`;
}

// Each must-have placed under its failure class, classes from most to least severe
// as failure-classes.md orders them.
// A must-have opens to show when it is met and how an audit checks it.
export function MustHaveMap({ stepSlug, classes, mustHaves }: { stepSlug: string; classes: FailureClass[]; mustHaves: MustHave[] }) {
  return (
    <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {classes.map((cls, index) => {
        const items = mustHaves.filter((m) => m.failureClass === cls.slug);
        return (
          <li key={cls.slug} className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-3">
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2">
                <svg aria-hidden viewBox="0 0 12 12" className="h-3 w-3 shrink-0">
                  <circle cx="6" cy="6" r="5" fill={rankColor(index, classes.length)} />
                </svg>
                <span className="font-mono text-sm font-semibold text-ink">{cls.slug}</span>
              </span>
              <span className="text-xs text-ink-secondary">
                {cls.whenMissed}. Repairs itself: {cls.repairsItself.toLowerCase()}.
              </span>
            </div>
            {items.length === 0 ? (
              <span className="text-sm text-ink-secondary">None in this step.</span>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {items.map((m) => (
                  <li key={m.slug}>
                    <details className="group rounded-sm border border-rule bg-paper">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent sm:min-h-9 [&::-webkit-details-marker]:hidden">
                        <span className="font-mono text-sm break-words text-ink">{m.slug}</span>
                        <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-ink-secondary transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none">
                          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </summary>
                      <dl className="prose-catalog m-0 flex flex-col gap-2 border-t border-rule px-2.5 py-2 text-sm">
                        <div>
                          <dt className="text-xs font-semibold text-ink-secondary">Met when</dt>
                          <dd className="m-0 text-ink" dangerouslySetInnerHTML={{ __html: renderInline(m.metWhen) }} />
                        </div>
                        <div>
                          <dt className="text-xs font-semibold text-ink-secondary">How an audit checks it</dt>
                          <dd className="m-0 text-ink" dangerouslySetInnerHTML={{ __html: renderInline(m.howAuditChecks) }} />
                        </div>
                        <div className="font-mono text-xs text-ink-secondary">
                          {stepSlug}/{m.slug}
                        </div>
                      </dl>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
