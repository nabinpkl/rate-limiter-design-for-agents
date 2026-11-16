import Link from "next/link";

import { listPath } from "@/features/catalog/catalog";
import { FlowSimulator } from "@/features/flow/flow-simulator";
import { PathChain } from "@/features/home/path-chain";

const readLinks = [
  { href: "/catalog/overview", label: "Guide", note: "What the kit is and how to use it" },
  { href: "/catalog/algorithms", label: "Algorithms", note: "Five limiters, side by side" },
  { href: "/catalog/coverage-map", label: "Coverage map", note: "Every situation and how far it is covered" },
  { href: "/catalog/common-checks", label: "Common checks", note: "What every limiter must get right" },
];

export default function HomePage() {
  return (
    <div className="flex flex-col gap-12">
      <header className="flex max-w-2xl flex-col gap-2">
        <h1 className="m-0 text-3xl font-semibold text-balance text-ink sm:text-4xl">Watch a rate limiter decide</h1>
        <p className="m-0 text-base text-ink-secondary">
          Four clients call one API through a limit per IP at the edge and a limit per caller in the app. Change the algorithm and the
          limits; select a client to see why its last request was served or got a 429.
        </p>
      </header>

      <FlowSimulator />

      <section aria-labelledby="path-heading" className="flex flex-col gap-4">
        <h2 id="path-heading" className="m-0 text-xl font-semibold text-ink">
          The path
        </h2>
        <PathChain steps={listPath()} />
      </section>

      <nav aria-label="Read" className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-semibold text-ink">Read</h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-x-8 p-0 sm:grid-cols-2">
          {readLinks.map((link) => (
            <li key={link.href} className="border-t border-rule">
              <Link href={link.href} className="group flex items-baseline justify-between gap-4 py-3 focus-visible:outline-2 focus-visible:outline-accent">
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold text-ink group-hover:text-accent">{link.label}</span>
                  <span className="text-sm text-ink-secondary">{link.note}</span>
                </span>
                <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-ink-secondary group-hover:text-accent">
                  <path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
