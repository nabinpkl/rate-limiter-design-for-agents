import Link from "next/link";

import type { PathStep } from "@/features/catalog/catalog";

// The five steps as a chain: filled nodes are built and open their step page.
export function PathChain({ steps }: { steps: PathStep[] }) {
  return (
    <ol className="m-0 grid list-none grid-cols-1 gap-0 p-0 sm:grid-cols-5" aria-label="The path">
      {steps.map((step, i) => {
        const node = (
          <span className="flex items-start gap-3 sm:flex-col sm:items-stretch sm:gap-2">
            <span className="relative flex shrink-0 items-center sm:w-full" aria-hidden>
              <svg viewBox="0 0 24 24" className="relative z-10 h-6 w-6">
                <circle cx="12" cy="12" r="8" fill={step.built ? "var(--accent)" : "var(--paper)"} stroke={step.built ? "var(--accent)" : "var(--threshold)"} strokeWidth={2} />
              </svg>
              {i < steps.length - 1 && <span className="absolute top-1/2 left-6 hidden h-px w-[calc(100%-1.5rem)] bg-rule sm:block" />}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 pb-4 sm:pr-3">
              <span className={`font-mono text-sm break-words ${step.built ? "text-accent" : "text-ink"}`}>{step.slug}</span>
              <span className="text-xs text-ink-secondary">{step.built ? "Built" : "Designed, not built yet"}</span>
            </span>
          </span>
        );
        return (
          <li key={step.slug} className="min-w-0">
            {step.built ? (
              <Link href={`/steps/${step.slug}`} className="block rounded-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent">
                {node}
              </Link>
            ) : (
              node
            )}
          </li>
        );
      })}
    </ol>
  );
}
