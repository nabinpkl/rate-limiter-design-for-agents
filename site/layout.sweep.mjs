// Layout sweep scenario for the site (taste:frontend-layout-sweep).
// Run against a production server: `pnpm build && pnpm start -p 3100`.
const BASE = process.env.SWEEP_BASE ?? "http://localhost:3100";

export default async function siteLayoutScenario({ page, sweep }) {
  const ready = `document.querySelector('main') && document.fonts.status === 'loaded'`;

  await sweep("home, token bucket scene", { setup: async () => { await page.goto(`${BASE}/`); await page.waitFor(ready); } });
  await sweep("step ip-limit-at-the-edge, both scenes", { setup: async () => { await page.goto(`${BASE}/steps/ip-limit-at-the-edge`); await page.waitFor(ready); } });
  await sweep("step page, dark theme", {
    widths: [320, 414, 768, 1024, 1440],
    setup: async () => { await page.goto(`${BASE}/steps/ip-limit-at-the-edge`); await page.waitFor(ready); await page.click("text=Dark"); },
  });
  await sweep("scene window-edge, random bursts, mid-play", {
    setup: async () => {
      await page.goto(`${BASE}/scenes/window-edge`);
      await page.waitFor(ready);
      await page.click("text=Random bursts");
      await page.click("text=Play");
      await page.sleep(1500);
      await page.click("text=Pause");
    },
  });
  await sweep("scene shared-ip", { setup: async () => { await page.goto(`${BASE}/scenes/shared-ip`); await page.waitFor(ready); } });
  await sweep("scene token-bucket, step not built", { setup: async () => { await page.goto(`${BASE}/scenes/token-bucket`); await page.waitFor(ready); } });
  await sweep("catalog algorithms, comparison scene", { setup: async () => { await page.goto(`${BASE}/catalog/algorithms`); await page.waitFor(ready); } });
  await sweep("scene algorithm-comparison, zoomed, steady", {
    setup: async () => {
      await page.goto(`${BASE}/scenes/algorithm-comparison`);
      await page.waitFor(ready);
      await page.click("text=Steady, 1.5 times the limit");
      await page.click("text=2 s around the time");
    },
  });
  await sweep("catalog SKILL", { setup: async () => { await page.goto(`${BASE}/catalog/SKILL`); await page.waitFor(ready); } });
  await sweep("catalog coverage-map, long tables", { setup: async () => { await page.goto(`${BASE}/catalog/coverage-map`); await page.waitFor(ready); } });
  await sweep("catalog common-checks", { setup: async () => { await page.goto(`${BASE}/catalog/common-checks`); await page.waitFor(ready); } });
  await sweep("catalog blueprint-template, code blocks", { setup: async () => { await page.goto(`${BASE}/catalog/blueprint-template`); await page.waitFor(ready); } });
}
