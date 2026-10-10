/**
 * Review round 3 (UI findings): regression tests for the fixes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as {
  order: number[];
};

/** Answer code for the first k statements of the order (answer(j) for the j-th). */
function codeFor(k: number, answer: (j: number) => number = (j) => ((j * 3) % 5) + 1) {
  const a = Array(50).fill("0");
  model.order.slice(0, k).forEach((idx, j) => (a[idx] = String(answer(j))));
  return a.join("").replace(/0+$/, "");
}

test("the hero has its own synthesis, not a copy of a trait row's description", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(20)}`);
  const hero = page.getByTestId("hero-synthesis");
  await expect(hero).toBeVisible();
  const heroText = (await hero.textContent())!.trim();
  expect(heroText).toMatch(/percentile|middle/);
  for (const row of await page.locator('[data-testid^="trait-"] p.leading-relaxed').allTextContents()) {
    expect(row.trim()).not.toBe(heroText);
  }
});

test("radar labels stay legible on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/results#a=${codeFor(20)}`);
  const sizes = await page
    .locator("figure .radar-name")
    .evaluateAll((els) => els.map((e) => [parseFloat(getComputedStyle(e).fontSize), e.getBoundingClientRect().height]));
  expect(sizes).toHaveLength(5);
  for (const [font, height] of sizes) {
    expect(font).toBeGreaterThanOrEqual(11);
    expect(height).toBeGreaterThanOrEqual(12);
  }
  // nothing pokes out past the viewport
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a link with answers off the test's order says how many it holds", async ({ page }) => {
  // four answers, but only the first statement of the order (item 2) is among them
  const a = Array(13).fill("0");
  a[2] = "4";
  a[0] = a[1] = a[3] = "3";
  await page.goto(`/results#a=${a.join("")}`);
  await expect(page.getByText(/Your link has 4 answers/)).toBeVisible();
  await expect(page.getByTestId("short-progress")).toContainText("1 / 10");
});

test("the accuracy note names the bucket it describes", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(11)}`);
  await expect(page.getByTestId("pick-agreement")).toContainText(/With 10–14 statements/);
  await page.goto(`/results#a=${codeFor(20)}`);
  await expect(page.getByTestId("pick-agreement")).toContainText(/At 20 statements/);
});

test("copying the share link is announced and its label reset is not cut short", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/results#a=${codeFor(20)}`);
  const button = page.getByTestId("copy-link");
  await button.click();
  await expect(page.getByTestId("copy-status")).toHaveText(/copied|failed/i);
  await page.waitForTimeout(1500);
  await button.click(); // restarts the 2.4 s timer
  await page.waitForTimeout(1500); // 3 s after the first click: the first timer must not have reset it
  await expect(button).toContainText(/Link copied|Copy failed/);
});

test("/method cleaning table never runs Removed and Remaining together", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/method");
  const rows = page.getByTestId("cleaning-table").locator("tbody tr");
  await expect(rows.first()).toContainText("—");
  const gaps = await rows.evaluateAll((trs) =>
    trs.map((tr) => {
      const [, removed, remaining] = [...tr.querySelectorAll("td")];
      const r = document.createRange();
      r.selectNodeContents(removed);
      const a = r.getBoundingClientRect();
      r.selectNodeContents(remaining);
      const b = r.getBoundingClientRect();
      return b.left - a.right;
    }),
  );
  for (const g of gaps) expect(g).toBeGreaterThanOrEqual(16);
});
