/**
 * Review round 2: regression tests for bugs found in review.
 * Each test describes the expected behaviour; they FAIL until the bug is fixed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as { order: number[] };

const counter = (page: Page) => page.locator("header p[aria-live]");
const q = (n: number) => new RegExp(`Question ${String(n).padStart(2, "0")} /`);
const answersInUrl = (page: Page) =>
  (new URLSearchParams(new URL(page.url()).hash.slice(1)).get("a") ?? "").replace(/0/g, "").length;

async function answer(page: Page, n: number, from = 1) {
  for (let i = from; i < from + n; i++) {
    await expect(counter(page)).toHaveText(q(i));
    await page.keyboard.press(String((i % 5) + 1));
  }
}

test.describe("test flow history (desktop)", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard flows run on desktop");

  // BUG: TestRunner's popstate handler is meant to merge every answer given so far into the
  // older history entry ("answers are never lost by going back"). In the built app the merge
  // never lands: Next's app router handles the same popstate (ACTION_RESTORE) and the entry
  // keeps only the answers it had when it was pushed. Answer 5, press browser Back twice ->
  // URL holds 4 answers; press → and the runner stops at question 5, which must be re-answered.
  test("browser Back does not discard answers given after that question", async ({ page }) => {
    await page.goto("/test#length=quick");
    await answer(page, 5);
    await expect(counter(page)).toHaveText(q(6));
    await page.waitForTimeout(500);
    await page.goBack();
    await expect(counter(page)).toHaveText(q(5));
    await page.waitForTimeout(500);
    await page.goBack();
    await expect(counter(page)).toHaveText(q(4));
    await page.waitForTimeout(500);
    expect(answersInUrl(page), "all 5 answers should still be in the link").toBe(5);
    await page.keyboard.press("ArrowRight");
    await expect(counter(page)).toHaveText(q(5));
    await page.keyboard.press("ArrowRight");
    await expect(counter(page), "→ should reach question 6 without re-answering 5").toHaveText(q(6));
  });

  // BUG: choose() starts a 300 ms auto-advance timer that is only cancelled by the in-app Back.
  // A browser/OS Back inside that window is overridden: the timer fires with the stale cursor
  // and pushHash()es cursor+1, so the user lands one question AHEAD of where they were.
  test("browser Back during the answer confirmation is not overridden by auto-advance", async ({ page }) => {
    await page.goto("/test#length=quick");
    await answer(page, 3);
    await expect(counter(page)).toHaveText(q(4));
    await page.waitForTimeout(500);
    await page.keyboard.press("2"); // starts the 300 ms confirm on question 4
    await page.goBack();
    await page.waitForTimeout(800);
    await expect(counter(page)).toHaveText(q(3));
  });

  // BUG: the in-app Back button uses replaceHash (no history.back()), so the entry for the
  // question you left now shows the previous question, duplicating the one below it. The next
  // browser Back shows the SAME question again and appears to do nothing.
  test("browser Back after the in-app Back button moves to an earlier question", async ({ page }) => {
    await page.goto("/test#length=quick");
    await answer(page, 4);
    await expect(counter(page)).toHaveText(q(5));
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(counter(page)).toHaveText(q(4));
    await page.waitForTimeout(400);
    await page.goBack();
    await page.waitForTimeout(500);
    await expect(counter(page)).toHaveText(q(3));
  });
});

// BUG (hydration): HeroPortrait renders the pause button only when `!useReducedMotion()`.
// On the server the hook returns null (button rendered); on a reduced-motion client the first
// render returns true (no button), so hydration of "/" fails with React error #418 and the
// page is re-rendered on the client.
test("home page hydrates without errors under prefers-reduced-motion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

// BUG (WCAG 2.4.1): every page has <main id="main"> but no skip link, so keyboard users must
// tab through the header on every page.
test("first Tab reaches a skip-to-content link", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard");
  await page.goto("/method");
  await page.keyboard.press("Tab");
  const href = await page.evaluate(() => document.activeElement?.getAttribute("href"));
  expect(href).toBe("#main");
});

// Review round 2 (major): ↑/↓ roving focus inside the answer group showed no focus ring, because a
// global `[tabindex="-1"]:focus { outline: none }` also matched the roving radios.
test("arrow keys in the answer group move a visible focus ring and the tab stop", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard");
  await page.goto("/test#length=quick");
  await expect(counter(page)).toHaveText(q(1));
  await page.keyboard.press("Tab"); // onto the group's tab stop (option 1)
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    return { value: el.dataset.value, outline: cs.outlineStyle, width: cs.outlineWidth, tabIndex: el.tabIndex };
  });
  expect(focused.value).toBe("3");
  expect(focused.outline).not.toBe("none");
  expect(focused.width).not.toBe("0px");
  expect(focused.tabIndex, "the focused option is the group's tab stop").toBe(0);
  await expect(page.locator('[role="radio"][tabindex="0"]')).toHaveCount(1);
});

// Review round 2 (major): an invalid (straight-lined) run still showed confident trait copy and the share card.
test("an invalid run hides trait descriptions and the share card", async ({ page }) => {
  const a = Array(50).fill("0");
  model.order.slice(0, 20).forEach((idx) => (a[idx] = "3"));
  await page.goto(`/results#a=${a.join("").replace(/0+$/, "")}`);
  await expect(page.getByTestId("validity-invalid")).toBeVisible();
  await expect(page.getByText("You would rather be frank")).toHaveCount(0);
  await expect(page.getByText("You might notice", { exact: false })).toHaveCount(0);
  await expect(page.getByTestId("copy-link")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Take the test again/ })).toBeVisible();
  // the numbers are still there behind a toggle, without descriptions
  await page.getByText("Show the numbers anyway").click();
  await expect(page.getByTestId("trait-agreeableness")).toBeVisible();
  await expect(page.getByText("You would rather be frank")).toHaveCount(0);
});

// Review round 2 (major): with 10 answers the hero gave a point percentile with full confidence.
test("a 10-answer result states the likely range in the hero", async ({ page }) => {
  const a = Array(50).fill("0");
  model.order.slice(0, 10).forEach((idx, j) => (a[idx] = String([1, 5, 2, 4, 1][j % 5])));
  await page.goto(`/results#a=${a.join("").replace(/0+$/, "")}`);
  await expect(page.getByTestId("hero-percentile-text")).toContainText("likely somewhere between the");
});
