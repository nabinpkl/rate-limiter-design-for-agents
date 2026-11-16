// Reads the skill folder's Markdown, the single source the site renders (ADR 0005).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { Marked, type Tokens } from "marked";

export const SKILL_DIR = path.join(process.cwd(), "..", "skills", "rate-limiter-design");
const STEPS_DIR = path.join(SKILL_DIR, "steps");
const SCENE_MARKER = /<!--\s*scene:\s*([a-z0-9-]+)\s*-->/g;

export interface StepFile {
  slug: string;
  order: number;
  title: string;
  fileName: string;
}

export type CatalogSegment = { kind: "html"; html: string } | { kind: "scene"; slug: string };

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[`*]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Links between skill files point at .md paths; on the site they become routes.
function siteHref(href: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#")) return href;
  const [file, anchor] = href.split("#");
  const name = path.basename(file, ".md");
  const step = /^\d+-(.+)$/.exec(name);
  const route = step ? `/steps/${step[1]}` : file.endsWith(".md") ? `/catalog/${name}` : href;
  return anchor ? `${route}#${anchor}` : route;
}

const marked = new Marked({
  gfm: true,
  renderer: {
    heading({ tokens, depth }: Tokens.Heading) {
      const html = this.parser.parseInline(tokens);
      return `<h${depth} id="${slugify(html)}">${html}</h${depth}>\n`;
    },
    table(token: Tokens.Table) {
      const head = token.header.map((cell) => `<th>${this.parser.parseInline(cell.tokens)}</th>`).join("");
      const rows = token.rows.map((row) => `<tr>${row.map((cell) => `<td>${this.parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`).join("");
      return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
    },
    link({ href, tokens }: Tokens.Link) {
      return `<a href="${siteHref(href)}">${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

export function renderSegments(markdown: string): CatalogSegment[] {
  const segments: CatalogSegment[] = [];
  let last = 0;
  for (const match of markdown.matchAll(SCENE_MARKER)) {
    segments.push({ kind: "html", html: marked.parse(markdown.slice(last, match.index)) as string });
    segments.push({ kind: "scene", slug: match[1] });
    last = match.index + match[0].length;
  }
  segments.push({ kind: "html", html: marked.parse(markdown.slice(last)) as string });
  return segments;
}

export function listSteps(): StepFile[] {
  return readdirSync(STEPS_DIR)
    .filter((name) => /^\d+-.+\.md$/.test(name))
    .map((fileName) => {
      const [, order, slug] = /^(\d+)-(.+)\.md$/.exec(fileName)!;
      const firstHeading = /^#\s+(.+)$/m.exec(readFileSync(path.join(STEPS_DIR, fileName), "utf-8"));
      return { slug, order: Number(order), title: firstHeading ? firstHeading[1].replace(/`/g, "") : slug, fileName };
    })
    .sort((a, b) => a.order - b.order);
}

export function readStep(slug: string): string | null {
  const step = listSteps().find((s) => s.slug === slug);
  return step ? readFileSync(path.join(STEPS_DIR, step.fileName), "utf-8") : null;
}

const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;

export function listCatalogPages(): string[] {
  return readdirSync(SKILL_DIR)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.basename(name, ".md"));
}

// SKILL.md opens with the agent-facing frontmatter (name, description), which the site does not show.
export function readCatalogPage(name: string): string | null {
  if (!listCatalogPages().includes(name)) return null;
  return readFileSync(path.join(SKILL_DIR, `${name}.md`), "utf-8").replace(FRONTMATTER, "");
}

export interface PathStep {
  slug: string;
  built: boolean;
  situation: string;
}

// The path in order, read from the coverage map's "The path" table, so the site
// shows the same steps and statuses the skill does.
export function listPath(): PathStep[] {
  const map = readFileSync(path.join(SKILL_DIR, "coverage-map.md"), "utf-8");
  const section = map.slice(map.indexOf("## 1. The path"), map.indexOf("\n## 2."));
  return section
    .split("\n")
    .filter((line) => /^\| \[?`[a-z0-9-]+`/.test(line))
    .map((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      return { slug: /`([a-z0-9-]+)`/.exec(cells[1])![1], built: cells[2] === "Built", situation: cells[3] };
    });
}

// The rows of the first table under a heading, as raw Markdown cells, header row excluded.
function tableUnder(markdown: string, heading: string): string[][] {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return [];
  const rest = markdown.slice(start + heading.length + 2);
  const end = rest.search(/\n#{1,3} /);
  const lines = (end < 0 ? rest : rest.slice(0, end)).split("\n").filter((line) => line.startsWith("|"));
  return lines.slice(2).map((line) =>
    line
      .slice(1, line.endsWith("|") ? -1 : undefined)
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim()),
  );
}

const unticked = (cell: string) => cell.replace(/^`|`$/g, "");

export function renderInline(markdown: string): string {
  return marked.parseInline(markdown) as string;
}

export interface FailureClass {
  slug: string;
  whenMissed: string;
  repairsItself: string;
}

// The failure classes from most to least severe, as failure-classes.md lists them.
export function listFailureClasses(): FailureClass[] {
  const file = readFileSync(path.join(SKILL_DIR, "failure-classes.md"), "utf-8");
  return tableUnder(file, "## Classes").map(([slug, whenMissed, repairsItself]) => ({ slug: unticked(slug), whenMissed, repairsItself }));
}

export interface MustHave {
  slug: string;
  failureClass: string;
  metWhen: string;
  howAuditChecks: string;
}

export interface StepParts {
  title: string;
  situation: string;
  scenes: string[];
  mustHaves: MustHave[];
}

// The parts of a step file the step page shows as visuals before the full text.
export function stepParts(markdown: string): StepParts {
  const title = /^#\s+(.+)$/m.exec(markdown)?.[1] ?? "";
  const situationBlock = markdown.split("\n## Situation\n")[1] ?? "";
  const situation = situationBlock.trim().split(/\n\s*\n/)[0]?.replace(/\n/g, " ") ?? "";
  const scenes = [...markdown.matchAll(SCENE_MARKER)].map((m) => m[1]);
  const mustHaves = tableUnder(markdown, "## Must-haves").map(([slug, failureClass, metWhen, howAuditChecks]) => ({
    slug: unticked(slug),
    failureClass: unticked(failureClass),
    metWhen,
    howAuditChecks,
  }));
  return { title, situation, scenes, mustHaves };
}
