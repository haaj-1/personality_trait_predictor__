/**
 * Review round 3: regression tests for bugs found in review.
 * Each test describes the expected behaviour; they FAIL until the bug is fixed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as { order: number[] };

const counter = (page: Page) => page.locator("header p[aria-live]");
const q = (n: number) => new RegExp(`Question ${String(n).padStart(2, "0")} /`);

async function answer(page: Page, n: number, from = 1) {
  for (let i = from; i < from + n; i++) {
    await expect(counter(page)).toHaveText(q(i));
    await page.waitForTimeout(120); // let the new question's key handler bind
    await page.keyboard.press(String(((i * 3) % 5) + 1));
  }
}

test.describe("test flow (desktop keyboard)", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard flows run on desktop");

  // BUG: lib/test-session keeps ONE session per tab. Starting another test in the same tab
  // (here: "Sharpen this result") overwrites it. Going back through history to the earlier test
  // re-initialises it with base = current question, so the in-app Back no longer calls
  // history.back() but replaces the entry; afterwards browser Back moves FORWARD a question
  // (observed: q20 -> in-app Back q19 -> q18 -> browser Back q19 -> q18 ...).
  test("after returning to an earlier test via history, browser Back after in-app Back still goes earlier", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/test#length=quick");
    await answer(page, 20);
    await page.waitForURL(/\/results#a=/);
    await page.getByRole("link", { name: /Sharpen this result/ }).click();
    await expect(counter(page)).toHaveText(q(21));
    await page.waitForTimeout(300);
    await page.goBack(); // -> results
    await expect(page.getByTestId("result-meta")).toBeVisible();
    await page.goBack(); // -> the Quick test, last question
    await expect(counter(page)).toHaveText(q(20));
    await page.waitForTimeout(300);
    await page.keyboard.press("ArrowLeft");
    await expect(counter(page)).toHaveText(q(19));
    await page.waitForTimeout(300);
    await page.keyboard.press("ArrowLeft");
    await expect(counter(page)).toHaveText(q(18));
    await page.waitForTimeout(300);
    await page.goBack();
    await page.waitForTimeout(500);
    await expect(counter(page), "browser Back should move to an earlier question, not back to 19").toHaveText(q(17));
  });

  // BUG: the window keydown handler ignores KeyboardEvent.repeat. Holding an answer key a little
  // too long (OS auto-repeat) answers the next question(s) too once the 300 ms confirm ends.
  // Observed: holding "4" for ~1 s answered questions 1, 2 and 3.
  test("holding an answer key answers only the current question", async ({ page }) => {
    await page.goto("/test#length=quick");
    await expect(counter(page)).toHaveText(q(1));
    const cdp = await page.context().newCDPSession(page);
    const key = { key: "4", code: "Digit4", text: "4", windowsVirtualKeyCode: 52 };
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
    for (let t = 0; t < 30; t++) {
      await page.waitForTimeout(33);
      if (t > 14) await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, autoRepeat: true });
    }
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "4", code: "Digit4", windowsVirtualKeyCode: 52 });
    await page.waitForTimeout(800);
    await expect(counter(page)).toHaveText(q(2));
    const a = new URLSearchParams(new URL(page.url()).hash.slice(1)).get("a") ?? "";
    expect(a.replace(/0/g, "").length, "only one answer should be recorded").toBe(1);
  });
});

// BUG (a11y, WCAG 1.4.3): in the "invalid" view the numbers behind "Show the numbers anyway" are
// drawn with opacity-60 + grayscale over text-ink-3, so the pole labels ("← Reserved", "median",
// "Outgoing →") render at 2.38:1 (light) / 3.04:1 (dark). axe-core: color-contrast, 15 nodes.
// The trait names are also h3s with no h2 above them in that section (axe: heading-order).
test("the muted numbers in an invalid result keep AA contrast and heading order", async ({ page }) => {
  const a = Array(50).fill("0");
  model.order.slice(0, 20).forEach((idx) => (a[idx] = "3"));
  await page.goto(`/results#a=${a.join("").replace(/0+$/, "")}`);
  await page.getByText("Show the numbers anyway").click();
  const label = page.getByTestId("trait-extraversion").locator('[role="img"] .uppercase > span').first();
  await expect(label).toBeVisible();
  const ratio = await label.evaluate((el) => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    let opacity = 1;
    for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    const [r, g, b] = parse(getComputedStyle(el).color);
    const [br, bg, bb] = parse(getComputedStyle(document.body).backgroundColor);
    const mix = [r * opacity + br * (1 - opacity), g * opacity + bg * (1 - opacity), b * opacity + bb * (1 - opacity)];
    const lum = ([x, y, z]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(x) + 0.7152 * f(y) + 0.0722 * f(z);
    };
    const [l1, l2] = [lum(mix), lum([br, bg, bb])].sort((p, q2) => q2 - p);
    return (l1 + 0.05) / (l2 + 0.05);
  });
  expect(ratio, `pole label contrast is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  await expect(
    page.locator('section[aria-label="Your five dimensions"] h2'),
    "the h3 trait names need an h2 above them",
  ).toHaveCount(1);
});

// BUG (performance): layout.tsx loads Newsreader as a variable font (weights 200-800 plus the opsz
// axis) and next/font preloads it on EVERY page: a 131,848-byte woff2, larger than the whole
// gzipped model (~58 KB). /test never uses `.num`, yet downloads it (215,584 font bytes in total).
test("the test page does not download the 132 KB numerals font it never uses", async ({ page }) => {
  const fonts: { url: string; bytes: number }[] = [];
  page.on("response", async (r) => {
    if (!r.url().endsWith(".woff2")) return;
    fonts.push({ url: r.url(), bytes: (await r.body().catch(() => Buffer.alloc(0))).length });
  });
  await page.goto("/test#length=quick");
  await expect(page.locator("#statement")).toBeVisible();
  await page.waitForTimeout(1000);
  const big = fonts.filter((f) => f.bytes > 100_000);
  expect(big, `font files over 100 KB: ${big.map((f) => `${f.url} (${f.bytes})`).join(", ")}`).toEqual([]);
});

// BUG (SEO): /method sets its own title/description for Open Graph, but twitter:title and
// twitter:description still come from the layout, so X/Twitter cards for /method show the
// home page's title ("Fivefold — A Big Five personality test that shows its work").
test("/method has its own Twitter card title", async ({ page }) => {
  await page.goto("/method");
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", /Method/);
});

// BUG (SEO): /test and /results carry <meta name="robots" content="noindex">, but robots.txt also
// Disallows them, so crawlers never fetch the pages and never see the noindex. /test is linked from
// the home page, so its URL can still be indexed (as a bare, description-less result).
test("pages marked noindex are not also blocked in robots.txt", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  for (const path of ["/test", "/results"]) {
    const html = await (await request.get(path)).text();
    const noindex = /<meta name="robots" content="[^"]*noindex/.test(html);
    expect(noindex).toBe(true);
    expect(robots, `${path} is noindex, so robots.txt must let crawlers fetch it`).not.toMatch(
      new RegExp(`^Disallow: ${path}$`, "m"),
    );
  }
});
