/**
 * Design review screenshots, not assertions. Run with:
 *   SCREENSHOTS=1 npx playwright test e2e/screenshots.spec.ts --project=desktop
 * Writes .screens/<page>-<width>[-dark].png (gitignored).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type Page } from "@playwright/test";

const OUT = process.env.SCREENS_DIR ?? join(__dirname, "..", ".screens");
const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as { order: number[] };
const a = Array(50).fill("0");
// A profile with some clear highs and lows.
const pattern = [5, 4, 2, 5, 1, 4, 5, 2, 4, 3];
model.order.slice(0, 20).forEach((idx, j) => (a[idx] = String(pattern[(idx + j) % pattern.length])));
const code = a.join("").replace(/0+$/, "");

const PAGES: [string, string, ((p: Page) => Promise<void>)?][] = [
  ["landing", "/"],
  ["chooser", "/test"],
  [
    "question",
    "/test#length=quick",
    async (p) => {
      for (const k of ["4", "2", "5", "3"]) {
        await p.keyboard.press(k);
        await p.waitForTimeout(450);
      }
      await p.locator('button[data-value="4"]').hover();
    },
  ],
  ["results", `/results#a=${code}`],
  ["method", "/method"],
];

test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to capture design screenshots");

for (const width of [1440, 375]) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [name, path, prep] of PAGES) {
      test(`${name} @${width} ${scheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width > 800 ? 900 : 812 });
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        if (prep) await prep(page);
        await page.waitForTimeout(400);
        const suffix = scheme === "dark" ? "-dark" : "";
        await page.screenshot({ path: join(OUT, `${name}-${width}${suffix}.png`), fullPage: name !== "question" });
        if (name !== "question") {
          await page.screenshot({ path: join(OUT, `${name}-${width}${suffix}-fold.png`) });
        }
      });
    }
  }
}
