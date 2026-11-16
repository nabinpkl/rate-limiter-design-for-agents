import Link from "next/link";

import { ThemeSwitch } from "@/components/layout/theme-switch";

const links = [
  { href: "/", label: "Simulator" },
  { href: "/catalog/overview", label: "Guide" },
  { href: "/catalog/algorithms", label: "Algorithms" },
  { href: "/catalog/coverage-map", label: "Coverage map" },
  { href: "/catalog/common-checks", label: "Common checks" },
];

export function SiteHeader() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3">
        <Link href="/" className="font-mono text-sm font-semibold text-ink hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">
          rate-limiter-design-for-agents
        </Link>
        <nav aria-label="Site" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="text-ink hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent">
              {link.label}
            </Link>
          ))}
          <ThemeSwitch />
        </nav>
      </div>
    </header>
  );
}
