import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const model = JSON.parse(readFileSync(join(__dirname, "..", "src", "data", "model.json"), "utf8")) as {
  order: number[];
  evaluation: { ks: number[] };
};

/** Share code answering the first k questions of the model's order. */
function codeFor(k: number, pick: (j: number) => number = (j) => ((j + Math.floor(j / 5)) % 5) + 1) {
  const a = Array(50).fill("0");
  model.order.slice(0, k).forEach((idx, j) => (a[idx] = String(pick(j))));
  return a.join("").replace(/0+$/, "");
}

async function counter(page: Page) {
  return page.locator("header p[aria-live]");
}

/** Matches the counter for question n exactly ("Question 07 / 20"). */
function q(n: number) {
  return new RegExp(`Question ${String(n).padStart(2, "0")} /`);
}

async function answerByKeyboard(page: Page, n: number, from = 1, key = (i: number) => String((i % 5) + 1)) {
  for (let i = from; i < from + n; i++) {
    await expect(await counter(page)).toHaveText(q(i));
    await page.keyboard.press(key(i));
  }
}

async function noHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, "page should not scroll horizontally").toBeLessThanOrEqual(client);
}

test.describe("desktop flows", () => {
  test.skip(({ isMobile }) => isMobile, "keyboard flows run on desktop");

  test("completes the Quick test with the keyboard and lands on results", async ({ page }) => {
    await page.goto("/test#length=quick");
    await expect(await counter(page)).toHaveText(q(1));
    await expect(await counter(page)).toContainText("/ 20");
    const precisionBefore = await page.getByTestId("precision").innerText();

    await answerByKeyboard(page, 3);
    await expect(await counter(page)).toHaveText(q(4));
    // back with ←, the earlier answer is kept and shown as pressed
    await page.keyboard.press("ArrowLeft");
    await expect(await counter(page)).toHaveText(q(3));
    await page.keyboard.press("ArrowLeft");
    await expect(await counter(page)).toHaveText(q(2));
    await expect(page.locator('[role="radio"][aria-checked="true"]')).toHaveAttribute("data-value", "3");
    await page.keyboard.press("ArrowRight");
    await expect(await counter(page)).toHaveText(q(3));
    expect(await page.getByTestId("precision").innerText()).not.toEqual(precisionBefore);

    await answerByKeyboard(page, 18, 3);
    await page.waitForURL(/\/results#a=[0-5]+$/);
    await expect(page.getByTestId("result-meta")).toContainText("20 of 50");
    for (const key of ["extraversion", "neuroticism", "agreeableness", "conscientiousness", "openness"]) {
      await expect(page.getByTestId(`trait-${key}`)).toBeVisible();
    }
  });

  test("finish early becomes available after 10 answers", async ({ page }) => {
    await page.goto("/test#length=standard");
    await answerByKeyboard(page, 9);
    await expect(page.getByRole("button", { name: /Finish now/ })).toHaveCount(0);
    await answerByKeyboard(page, 1, 10);
    const finish = page.getByRole("button", { name: "Finish now with 10" });
    await expect(finish).toBeVisible();
    await finish.click();
    await page.waitForURL(/\/results#a=/);
    await expect(page.getByTestId("result-meta")).toContainText("10 of 50");
  });

  test("length chooser starts the chosen test", async ({ page }) => {
    await page.goto("/test");
    await page.locator('[data-length="full"]').click();
    await expect(await counter(page)).toContainText("/ 50");
    await page.getByRole("radio", { name: /Strongly agree/ }).click();
    await expect(await counter(page)).toHaveText(q(2));
  });
});

test("results render from a link: percentiles, bands, radar and explanations", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(20)}`);
  await expect(page.getByTestId("result-meta")).toContainText("20 of 50");
  const markers = page.getByTestId("marker");
  await expect(markers).toHaveCount(5);
  for (const p of await markers.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-percentile"))))) {
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(100);
  }
  await expect(page.locator('svg[role="img"]').first()).toBeVisible();
  const details = page.locator("details").first();
  await details.getByText("What drove this").click();
  await expect(details.locator("ol li").first()).toBeVisible();
  await expect(details.locator("ol li").first()).toContainText("You said");
});

test("share link round-trips to identical results", async ({ page, context }) => {
  await page.goto(`/results#a=${codeFor(30, (j) => ((j * 7) % 5) + 1)}`);
  const shareUrl = await page.getByTestId("share-url").inputValue();
  expect(shareUrl).toMatch(/\/results#a=[0-5]+$/);
  const before = await page.getByTestId("marker").evaluateAll((els) => els.map((e) => e.getAttribute("data-percentile")));

  const other = await context.newPage();
  await other.goto(shareUrl);
  await expect(other.getByTestId("result-meta")).toContainText("30 of 50");
  const after = await other.getByTestId("marker").evaluateAll((els) => els.map((e) => e.getAttribute("data-percentile")));
  expect(after).toEqual(before);
});

test("an empty results page offers to start", async ({ page }) => {
  await page.goto("/results");
  await expect(page.getByRole("heading", { name: /Nothing here/ })).toBeVisible();
});

test("too few answers in a results link asks to continue the test", async ({ page }) => {
  await page.goto("/results#a=005");
  await expect(page.getByTestId("result-meta")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Not enough answers");
  const k = model.order[0] === 2 ? 1 : 0;
  if (k === 1) await expect(page.getByText(/You answered 1 of the 10 needed/)).toBeVisible();
  const cont = page.getByRole("link", { name: /Continue the test/ });
  if (k === 1) {
    await expect(cont).toHaveAttribute("href", "/test#length=quick&a=005");
    await cont.click();
    await expect(page.locator("header p[aria-live]")).toHaveText(/Question 02 \/ 20/);
  }
});

test("a damaged results link says so instead of 'nothing here'", async ({ page }) => {
  await page.goto("/results#a=zz!!9x");
  await expect(page.getByTestId("results-state")).toHaveText("Link problem");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("incomplete");
  // answers that skip the first question in the order are also a damaged link
  const a = Array(50).fill("3");
  a[model.order[0]] = "0";
  await page.goto(`/results#a=${a.join("")}`);
  await expect(page.getByTestId("results-state")).toHaveText("Link problem");
});

test("identical answers are flagged instead of shown as a confident profile", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(20, () => 3)}`);
  await expect(page.getByTestId("result-meta")).toContainText("20 of 50");
  await expect(page.getByTestId("validity-invalid")).toContainText("same answer to every statement");
  await expect(page.getByTestId("hero-title")).toHaveCount(0);
  await expect(page.getByText("Most distinctive trait:")).toHaveCount(0);
});

test("agreeing with nearly everything shows a dismissible caution and a softened headline", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(20, (j) => [5, 5, 3][j % 3])}`);
  const notice = page.getByTestId("validity-notice");
  await expect(notice).toContainText("agreed with far more statements");
  await expect(page.getByTestId("hero-title")).toContainText(/^Leaning/);
  await notice.getByRole("button", { name: /Dismiss/ }).click();
  await expect(notice).toHaveCount(0);
});

test("exact scoring at 50 drops the uncertainty wording", async ({ page }) => {
  await page.goto(`/results#a=${codeFor(50)}`);
  await expect(page.getByTestId("result-meta")).toContainText("exact scoring");
  await expect(page.getByText("Scored exactly from all 50 statements.", { exact: false })).toBeVisible();
  await expect(page.getByText(/shaded ring/)).toHaveCount(0);
  await expect(page.getByTestId("pick-agreement")).toHaveCount(0);
});

test("unknown URLs get the site's own 404 page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nothing at");
  await expect(page.getByRole("link", { name: /Take the test/ }).first()).toBeVisible();
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe("rgb(255, 255, 255)");
});

test("the focused statement heading has no outline box", async ({ page }) => {
  await page.goto("/test#length=quick");
  await expect(page.locator("#statement")).toBeFocused();
  const outline = await page.locator("#statement").evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe("none");
});

test("method page renders the model card from model.json", async ({ page }) => {
  await page.goto("/method");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("How it works");
  await expect(page.locator("#bug")).toContainText("softmax");
  await expect(page.locator("#accuracy table").first().locator("tbody tr")).toHaveCount(model.evaluation.ks.length);
  await expect(page.locator("#accuracy svg")).toBeVisible();
});

test.describe("mobile 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ["/", "/method", "/test", "/test#length=quick", `/results#a=${codeFor(20)}`, "/no-such-page"]) {
    test(`no horizontal overflow on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await noHorizontalOverflow(page);
    });
  }

  test("method tables fit the screen without sideways scrolling", async ({ page }) => {
    await page.goto("/method");
    const overflowing = await page.evaluate(() =>
      [...document.querySelectorAll("#main table, #main ul")]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .filter((el) => el.scrollWidth > (el.parentElement?.clientWidth ?? 0) + 1)
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(overflowing).toEqual([]);
  });

  test("answer options are at least 44px tall and tappable", async ({ page }) => {
    await page.goto("/test#length=quick");
    const options = page.locator("button[data-value]");
    await expect(options).toHaveCount(5);
    for (const box of await options.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    await options.nth(3).click();
    await expect(await counter(page)).toHaveText(q(2));
  });
});
