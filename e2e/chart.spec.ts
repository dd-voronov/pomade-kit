// The risk chart in a real browser, in each React version the kit supports, inside a card whose body
// scrolls (e2e/chart/). A console error or warning, React's own included, fails a test.

import { expect, test, type Page } from "@playwright/test";
import { CHART_ORIGIN } from "./ports.js";

const DIMENSIONS = ["blast", "behavior", "undo", "evidence", "sensitivity", "novelty", "deps"];
const LEVELS = ["medium", "high", "low", "medium", "low", "medium", "low"];
/** The dots' colors by level, as the light theme's accent, warning and danger compute. */
const COLORS: Record<string, string> = { low: "rgb(79, 184, 216)", medium: "rgb(217, 138, 31)", high: "rgb(209, 73, 91)" };

const dot = (page: Page, dimension: string) => page.locator(`[data-risk-dot="${dimension}"]`);
const note = (page: Page) => page.locator("[data-risk-note]");
const body = (page: Page) => page.locator("[data-card-body]");
const card = (page: Page) => page.locator("[data-response-card]");

/** A screenshot into `CHART_SHOTS`, when it names a folder. */
async function shot(page: Page, name: string) {
  if (process.env.CHART_SHOTS) await card(page).screenshot({ path: `${process.env.CHART_SHOTS}/${name}.png` });
}

for (const major of ["18", "19"]) {
  test.describe(`in React ${major}`, () => {
    const url = `${CHART_ORIGIN}react-${major}/index.html`;
    let said: string[];

    test.beforeEach(async ({ page }) => {
      said = [];
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") said.push(message.text());
      });
      page.on("pageerror", (error) => said.push(String(error)));
      await page.goto(url);
      await expect(card(page)).toHaveAttribute("data-react", new RegExp(`^${major}\\.`));
      // StrictMode is on, in React's development build: an effect mounts twice.
      await expect(card(page)).toHaveAttribute("data-mounts", "2");
    });

    test.afterEach(() => expect(said).toEqual([]));

    test("draws seven dots, each at its level and in its level's color, with no note", async ({ page }) => {
      const dots = page.locator("[data-risk-dot]");
      expect(await dots.evaluateAll((all) => all.map((one) => one.getAttribute("data-risk-dot")))).toEqual(DIMENSIONS);
      expect(await dots.evaluateAll((all) => all.map((one) => one.getAttribute("data-risk-level")))).toEqual(LEVELS);
      expect(await page.locator("[data-risk-chart] circle").evaluateAll((all) => all.map((one) => getComputedStyle(one).fill))).toEqual(
        LEVELS.map((level) => COLORS[level]),
      );
      const chart = await page.locator("[data-risk-chart]").boundingBox();
      expect({ width: chart?.width, height: chart?.height }).toEqual({ width: 216, height: 128 });
      await expect(note(page)).toHaveCount(0);
      await shot(page, `react-${major}-light-rest`);
      await page.goto(`${url}?ratings=high`);
      await expect(page.locator('[data-risk-level="high"]')).toHaveCount(7);
      await shot(page, `react-${major}-light-high`);
    });

    test("opens a dot's note and label while the pointer rests on it", async ({ page }) => {
      await dot(page, "behavior").hover();
      await expect(note(page)).toHaveText("Behavior · changes what happens by defaultJars open sorted by date, not by name, for everyone");
      await expect(page.locator("[data-lit]")).toHaveText("Behavior");
      await expect(page.locator("[data-lit]")).toHaveCSS("opacity", "1");
      const [noteBox, chartBox] = [await note(page).boundingBox(), await page.locator("[data-risk-chart]").boundingBox()];
      expect(chartBox!.x - (noteBox!.x + noteBox!.width)).toBe(10);
      await shot(page, `react-${major}-light-note`);
      await page.mouse.move(5, 5);
      await expect(note(page)).toHaveCount(0);
    });

    test("opens it on the keyboard's focus; Esc closes it and goes no further", async ({ page }) => {
      await page.keyboard.press("Tab");
      // A body that scrolls is a stop of its own before the dots.
      await expect(body(page)).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dot(page, "blast")).toBeFocused();
      await expect(note(page)).toHaveAttribute("data-risk-note", "blast");
      await expect(dot(page, "blast")).toHaveAccessibleDescription(/^Blast radius · /);
      await page.keyboard.press("Tab");
      await expect(note(page)).toHaveAttribute("data-risk-note", "behavior");
      await shot(page, `react-${major}-light-focus`);
      await page.keyboard.press("Escape");
      await expect(note(page)).toHaveCount(0);
      await expect(dot(page, "behavior")).toBeFocused();
      await expect(card(page)).toHaveAttribute("data-escapes", "0");
      // With no note open, Esc is the card's.
      await page.keyboard.press("Escape");
      await expect(card(page)).toHaveAttribute("data-escapes", "1");
    });

    test("scrolls away with the body, which closes a note; the keyboard brings it back", async ({ page }) => {
      const top = async () => (await dot(page, "blast").boundingBox())!.y;
      const start = await top();
      await dot(page, "blast").hover();
      await expect(note(page)).toHaveCount(1);
      await body(page).evaluate((element) => element.scrollTo(0, 60));
      await expect(note(page)).toHaveCount(0);
      expect(await top()).toBe(start - 60);
      await page.mouse.move(5, 5);
      await dot(page, "undo").focus();
      await expect(note(page)).toHaveAttribute("data-risk-note", "undo");
      await expect.poll(() => body(page).evaluate((element) => element.scrollTop)).toBe(0);
      await expect.poll(top).toBe(start);
      await expect(note(page)).toHaveCount(1);
    });
  });
}
