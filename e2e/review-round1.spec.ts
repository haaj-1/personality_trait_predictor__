/**
 * Review round 1: regression tests for bugs found in review.
 * Each test describes the expected behaviour; they FAIL until the bug is fixed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as {
  order: number[];
  items: { text: string }[];
};

const counter = (page: Page) => page.locator("header p[aria-live]");
const q = (n: number) => new RegExp(`Question ${String(n).padStart(2, "0")} /`);

async function answer(page: Page, n: number, from = 1) {
  for (let i = from; i < from + n; i++) {
    await expect(counter(page)).toHaveText(q(i));
    await page.keyboard.press(String((i % 5) + 1));
  }
}

test.describe("test flow (desktop)", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard flows run on desktop");

  // BUG: TestRunner focuses headingRef in an effect on [cursor], but AnimatePresence mode="wait"
  // still renders the OLD statement at that point. The old <h1> gets focus, is then unmounted,
  // and focus falls to <body>. Screen-reader users never hear the new statement; keyboard users
  // lose their place (Tab restarts from the top of the page).
  test("focus moves to the new statement after answering", async ({ page }) => {
    await page.goto("/test#length=quick");
    await expect(page.locator("#statement")).toBeFocused();
    await page.keyboard.press("3");
    await expect(counter(page)).toHaveText(q(2));
    await expect(page.locator("#statement")).toHaveText(model.items[model.order[1]].text);
    await expect(page.locator("#statement")).toBeFocused();
  });

  test("focus moves to the previous statement after the Back button", async ({ page }) => {
    await page.goto("/test#length=quick");
    await answer(page, 2);
    await expect(counter(page)).toHaveText(q(3));
    await expect(page.locator("#statement")).toHaveText(model.items[model.order[2]].text);
    await page.waitForTimeout(600); // statement 3 fully mounted
    await page.getByRole("button", { name: "Back" }).focus();
    await page.keyboard.press("Enter");
    await expect(counter(page)).toHaveText(q(2));
    await page.waitForTimeout(600); // let the exit/enter animation finish
    const active = await page.evaluate(() => document.activeElement?.tagName);
    expect(active, "focus should not be dropped to <body>").not.toBe("BODY");
  });

  // BUG: replaceHash() never adds history entries, so the browser/OS Back gesture mid-test
  // leaves the test entirely (to "/") instead of going to the previous question.
  test("browser Back mid-test stays in the test", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: /Start the quick test/ }).click();
    await answer(page, 5);
    await expect(counter(page)).toHaveText(q(6));
    await page.goBack();
    await expect(page).toHaveURL(/\/test#/);
  });

  // BUG: after finishing and pressing browser Back, the runner shows "20 / 20" with every
  // question answered, but canFinish is false (answered === target) and → is disabled, so the
  // only way back to results is to re-click an answer.
  test("after browser Back from results, the last question offers a way to see results", async ({ page }) => {
    await page.goto("/test#length=quick");
    await answer(page, 20);
    await page.waitForURL(/\/results#a=/);
    await expect(page.getByTestId("result-meta")).toContainText("20 of 50");
    await page.goBack();
    await expect(counter(page)).toHaveText(q(20));
    await expect(page.getByRole("button", { name: /Finish|See (your )?results/i })).toBeVisible();
  });
});

// BUG (a11y): the five answers are toggle buttons (aria-pressed) inside role="group",
// not a single-choice radio group, so AT does not announce "1 of 5" / checked state semantics.
test("answer options are exposed as a radio group", async ({ page }) => {
  await page.goto("/test#length=quick");
  await expect(page.getByRole("radiogroup")).toHaveCount(1);
  await expect(page.getByRole("radio")).toHaveCount(5);
});

// BUG: /results renders a full, confident result from any prefix >= 1, although the test
// itself only allows finishing from MIN_ANSWERS (10). A truncated or hand-edited share link
// with 1 answer shows e.g. "Clearly outgoing." with the k=1 model.
test("a results link with fewer than 10 answered questions does not show a result", async ({ page }) => {
  const a = Array(50).fill("0");
  a[model.order[0]] = "5";
  await page.goto(`/results#a=${a.join("").replace(/0+$/, "")}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("result-meta")).toHaveCount(0);
});

// BUG (WCAG 1.4.3): in dark mode the home-page caption under the old-vs-new chart uses
// text-paper/55 on bg-ink, which renders #77746d on #f2ecdf = 3.96:1 at 12px (< 4.5:1).
test("dark mode: home caption under the bias chart meets AA contrast", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const ratio = await page.evaluate(() => {
    const el = [...document.querySelectorAll("p")].find((p) => p.textContent?.includes("as shown on your results"))!;
    let bgEl: HTMLElement | null = el;
    let bg = "";
    while (bgEl) {
      const b = getComputedStyle(bgEl).backgroundColor;
      if (b && b !== "rgba(0, 0, 0, 0)") {
        bg = b;
        break;
      }
      bgEl = bgEl.parentElement;
    }
    const cv = document.createElement("canvas");
    cv.width = cv.height = 1;
    const ctx = cv.getContext("2d")!;
    const px = (fill: string[]) => {
      for (const f of fill) {
        ctx.fillStyle = f;
        ctx.fillRect(0, 0, 1, 1);
      }
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const fg = px([bg, getComputedStyle(el).color]);
    const back = px([bg]);
    const L = (rgb: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    };
    const a = L(fg);
    const b = L(back);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

// BUG (WCAG 2.2.2): the home hero radar auto-animates to a new profile every 3.8 s forever
// (HeroPortrait setInterval) with no pause/stop control for users who have not set
// prefers-reduced-motion.
test("home hero animation can be paused", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /pause|stop/i })).toBeVisible();
});
