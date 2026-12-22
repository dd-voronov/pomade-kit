// Comment mode of pomade-kit/page-comments in a real browser: what reaches the page, what is picked, and where the
// outlines are.

import { expect, test, type Frame, type Page } from "@playwright/test";
import {
  pageCommentsPost,
  pageCommentsScript,
  pictureBox,
  readPageMessages,
  type MarkLook,
  type PagePick,
} from "../src/page-comments/index.js";
import { Host, inject, load, shot } from "./harness/page-host.js";

type Block = Extract<PagePick, { kind: "block" }>;
type Area = Extract<PagePick, { kind: "area" }>;

const REPORT = `<!doctype html><title>Report</title>
<style>
  * { box-sizing: border-box } body { margin: 0; color: #222; font: 15px/1.55 Georgia, serif }
  header { display: flex; align-items: center; gap: 20px; padding: 16px 28px; background: #24573f; color: #fff }
  nav { margin-left: auto; display: flex; gap: 14px } main { padding: 8px 28px 40px } h2 { font-size: 19px }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 14px }
  .two section { border: 1px solid #d8d2c4; border-radius: 6px; padding: 4px 16px 12px }
  svg { display: block; margin: 12px 0 } h3 i { display: inline-block; font-style: normal }
  table { border-collapse: collapse; margin-top: 20px } td { padding: 6px 12px; border: 1px solid #ddd }
</style>
<header id="top-7f3a9b1"><b>Spring yield</b><nav><span>Beds</span><span>Weather</span></nav></header>
<main>
  <p>Beds 3 and 7 are <b>behind</b> the others by a third.</p>
  <svg viewBox="0 0 600 150" width="600" height="150" aria-label="Yield per bed"><g fill="#d9822b">
    <rect x="20" y="40" width="110" height="105"/><rect x="170" y="15" width="110" height="130"/>
    <rect x="320" y="90" width="110" height="55"/></g></svg>
  <button id="show">Show as table</button>
  <div class="two">
    <section><h2>What to do</h2><p>Check the drip lines, then replant bed 7.</p></section>
    <section><div class="css-1x2y3z"><h2>What it costs</h2><p>Seeds 40 euros, two hours of work.</p></div></section>
  </div>
  <h3><i>F</i><i>r</i><i>o</i><i>s</i><i>t</i></h3>
  <table><tr><td>Alpha</td><td>10 kg</td></tr><tr id="b"><td>Beta</td><td>10 kg</td></tr><tr><td>Gamma</td><td>10 kg</td></tr></table>
</main>`;

const picks = (host: Host): PagePick[] => host.all("pick").map(({ pick }) => pick);

async function enter(host: Host): Promise<void> {
  await host.send({ type: "mode", on: true });
  await expect.poll(() => host.all("mode").at(-1)).toEqual({ type: "mode", on: true });
}
async function leave(host: Host): Promise<void> {
  await host.send({ type: "mode", on: false });
  await expect.poll(() => host.all("mode").at(-1)).toEqual({ type: "mode", on: false });
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("There is none");
  return value;
}

/** The box of the first element, read at once: a page may draw its elements anew all the time. */
const boxOf = (page: Page | Frame, selector: string): Promise<{ x: number; y: number; width: number; height: number }> =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    if (!box) throw new Error(`No ${selector}`);
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }, selector);

/** The middle of an element, or a point so far from its top left. */
async function pointOf(page: Page, selector: string, at?: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const box = await boxOf(page, selector);
  return { x: box.x + (at?.x ?? box.width / 2), y: box.y + (at?.y ?? box.height / 2) };
}

async function pick(page: Page, host: Host, selector: string, at?: { x: number; y: number }): Promise<Block> {
  const { x, y } = await pointOf(page, selector, at);
  const before = picks(host).length;
  await page.mouse.click(x, y);
  await expect.poll(() => picks(host).length).toBe(before + 1);
  const picked = picks(host).at(-1);
  if (picked?.kind !== "block") throw new Error("No block");
  return picked;
}

async function draw(page: Page, host: Host, from: { x: number; y: number }, to: { x: number; y: number }): Promise<Area> {
  const before = picks(host).length;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => picks(host).length).toBe(before + 1);
  const picked = picks(host).at(-1);
  if (picked?.kind !== "area") throw new Error("No area");
  return picked;
}

const show = (host: Host, marks: Record<string, PagePick>, look: MarkLook = "comment"): Promise<unknown> =>
  host.mark(Object.fromEntries(Object.entries(marks).map(([id, { anchor }]) => [id, anchor])), look);

interface Outline {
  look: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The boxes of the outlines, in the view. */
async function outlines(page: Page, kind?: string): Promise<Outline[]> {
  // They may be drawn anew while they are read.
  for (;;) {
    const read = await readOutlines(page, kind).catch(() => null);
    if (read) return read;
  }
}

/** The shadow root is closed to the page, not to the browser's tools. */
async function readOutlines(page: Page, kind = "marks"): Promise<Outline[]> {
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  const { nodes } = await session.send("DOM.getFlattenedDocument", { depth: -1, pierce: true });
  const found = [];
  for (const node of nodes) {
    const look = node.attributes?.[1] ?? "";
    const parent = nodes.find(({ nodeId }) => nodeId === node.parentId)?.attributes?.join(" ") ?? "";
    if (node.localName !== "div" || !look.startsWith("box ") || !parent.includes(kind)) continue;
    const { model } = await session.send("DOM.getBoxModel", { nodeId: node.nodeId });
    const [x = 0, y = 0] = model.border;
    found.push({ look: look.slice(4), x, y, width: model.width, height: model.height });
  }
  await session.detach();
  return found;
}
const hovered = async (page: Page) => (await outlines(page, "shield"))[0] ?? null;

/** Where the outline of the only mark is, by the element it is on: 0 for right on it. */
async function outlineOff(page: Page, selector: string): Promise<number> {
  const [[outline], box] = [await outlines(page), await boxOf(page, selector)];
  if (!outline) return NaN;
  const off = [outline.x - box.x, outline.y - box.y, outline.width - box.width, outline.height - box.height];
  return Math.round(Math.max(...off.map(Math.abs)));
}

/** Whether the mark on an element is to be seen, not only there. It is drawn anew. */
async function isPainted(page: Page, host: Host, selector: string, picked: PagePick): Promise<boolean> {
  // The outline under the pointer is the same in both pictures.
  await page.mouse.move(2, 700);
  const clip = await boxOf(page, selector);
  await show(host, {});
  await expect.poll(() => outlines(page)).toEqual([]);
  const bare = await page.screenshot({ clip });
  await show(host, { picked });
  await expect.poll(() => outlines(page)).toHaveLength(1);
  return !(await page.screenshot({ clip })).equals(bare);
}

/** Everything a page can hear of the pointer and the keys, heard on its window before the script comes. */
const LISTENING = `<script>
  window.heard = [];
  for (const type of ["pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "click", "dblclick",
    "auxclick", "contextmenu", "wheel", "keydown", "keypress", "keyup", "dragstart", "touchstart"])
    for (const capture of [true, false]) addEventListener(type, (event) => heard.push(type), { capture });
  for (const type of ["pointerover", "mouseover", "mouseenter"])
    addEventListener(type, (event) => { if (event.target.localName !== "pomade-comments") heard.push(type) }, true);
</script>`;
const heard = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { heard: string[] }).heard.splice(0));

test.describe("the page in comment mode", () => {
  const BUSY = `<!doctype html>${LISTENING}<style>#b:hover { background: red }</style>
    <button id="b" style="width:200px;height:80px" onclick="this.textContent = 'Clicked'">Click me</button>
    <a id="a" href="#gone">A link</a> <input id="i" value="abc"><input id="c" type="checkbox">
    <p draggable="true">Drag me</p><div style="height:3000px"></div>`;

  test("hears no pointer and no key, scrolls by the wheel, and is as before when the mode is off", async ({ page }) => {
    await page.setContent(BUSY);
    await page.locator("#i").evaluate((field: HTMLInputElement) => {
      field.focus();
      field.setSelectionRange(3, 3);
    });
    const host = await inject(page);
    const html = await page.content();
    const button = await pointOf(page, "#b");
    const link = await pointOf(page, "#a");
    await enter(host);
    await heard(page);

    await page.mouse.move(button.x, button.y);
    await page.mouse.click(button.x, button.y);
    await page.mouse.dblclick(button.x, button.y);
    await page.mouse.click(button.x, button.y, { button: "right" });
    await page.mouse.click(link.x, link.y, { button: "middle" });
    await page.mouse.click(link.x, link.y);
    const drag = await pointOf(page, "p");
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    await page.mouse.move(drag.x + 60, drag.y + 40, { steps: 3 });
    await page.mouse.up();
    for (const key of ["x", "Tab", "Enter", " ", "ArrowDown", "Meta+a", "Backspace"]) await page.keyboard.press(key);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(300);
    expect(await heard(page)).toEqual([]);
    await expect(page.locator("#b")).toHaveText("Click me");
    expect(await page.evaluate(() => location.hash)).toBe("");
    expect(await page.locator("#b").evaluate((element) => element.matches(":hover"))).toBe(false);

    await page.evaluate(() => scrollTo(0, 0));
    await leave(host);
    expect(await page.content()).toBe(html);
    // The caret is where it was.
    await page.keyboard.type("d");
    await expect(page.locator("#i")).toHaveValue("abcd");
    await page.mouse.move(button.x, button.y);
    await expect.poll(() => page.locator("#b").evaluate((element) => element.matches(":hover"))).toBe(true);
    await page.mouse.click(button.x, button.y);
    await expect(page.locator("#b")).toHaveText("Clicked");
    await page.mouse.click(link.x, link.y);
    expect(await page.evaluate(() => location.hash)).toBe("#gone");
    expect(await heard(page)).toEqual(expect.arrayContaining(["keydown", "keyup", "pointermove", "mouseover", "click"]));
  });

  test("Esc in the page leaves the mode, and the page hears nothing of it; a new document starts without it", async ({ page }) => {
    await load(page, BUSY);
    const host = await inject(page);
    await enter(host);
    await heard(page);
    await page.keyboard.press("Escape");
    await expect.poll(() => host.all("mode").map(({ on }) => on)).toEqual([true, false]);
    expect(await heard(page)).toEqual([]);
    await page.keyboard.press("Escape");
    expect(await heard(page)).toContain("keydown");
    expect(host.all("mode")).toHaveLength(2);

    await enter(host);
    // A host that comes later learns that it is on.
    await host.run(pageCommentsScript({ host: "pull" }));
    await expect.poll(() => host.got.slice(-2)).toEqual([{ type: "ready" }, { type: "mode", on: true }]);
    await load(page, BUSY);
    const next = await inject(page);
    await page.locator("#b").click();
    await expect(page.locator("#b")).toHaveText("Clicked");
    expect(next.all("mode")).toEqual([]);
  });

  test("Esc while an area is drawn drops the area alone", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    await enter(host);
    await page.mouse.move(100, 100);
    await page.mouse.down();
    await page.mouse.move(300, 300, { steps: 3 });
    await expect.poll(async () => (await hovered(page))?.look).toBe("hover area");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect.poll(async () => (await hovered(page))?.look).not.toBe("hover area");
    expect(picks(host)).toEqual([]);
    expect(host.all("mode")).toHaveLength(1);
  });

  test("a part of the page that scrolls does so under the pointer, and the page when it cannot", async ({ page }) => {
    await page.setContent(`${LISTENING}<div id="pane" style="height:200px;overflow:auto"><div style="height:600px">Long</div></div><div style="height:3000px"></div>`);
    const host = await inject(page);
    await enter(host);
    await page.mouse.move(100, 100);
    await heard(page);
    await page.mouse.wheel(0, 150);
    await expect.poll(() => page.locator("#pane").evaluate((pane) => pane.scrollTop)).toBe(150);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.mouse.move(100, 400);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- a scroll stays with its part for so long
    await page.waitForTimeout(300);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(100);
    expect(await heard(page)).toEqual([]);
  });

  test("a page that keeps the focus or takes the overlay out does not get the keys", async ({ page }) => {
    await page.setContent(`<input id="i">${LISTENING}<script>
      const trap = () => { if (document.activeElement !== i) i.focus() };
      document.addEventListener("focusin", trap); document.addEventListener("focusout", () => setTimeout(trap));
    </script>`);
    await page.locator("#i").focus();
    const host = await inject(page);
    await enter(host);
    await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe("pomade-comments");
    await heard(page);
    await page.keyboard.type("abc");
    expect(await heard(page)).toEqual([]);
    await expect(page.locator("#i")).toHaveValue("");

    await page.evaluate(() => document.querySelector("pomade-comments")?.remove());
    await expect(page.locator("pomade-comments")).toBeAttached();
    await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe("pomade-comments");
    await page.keyboard.press("Escape");
    await expect.poll(() => host.all("mode").at(-1)?.on).toBe(false);
  });

  test("a page whose own document gets the focus back does not get a key that comes before its next frame", async ({ page }) => {
    await page.setContent(`${LISTENING}<p>Text</p><script>
      window.focused = 0; addEventListener("focus", (event) => { if (event.target === window) focused++ }, true);
    </script>`);
    const host = await inject(page);
    await enter(host);
    await expect.poll(() => page.evaluate(() => document.activeElement?.localName)).toBe("pomade-comments");
    // The script's frames stop, as a page's do when it is out of sight or its window is busy: the key comes first.
    await host.run("globalThis.heldFrame = requestAnimationFrame; requestAnimationFrame = () => 0");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await heard(page);
    // As Chromium does at times when a host hands the focus back: the page's document has it, not the mode's frame.
    expect(await page.evaluate(() => (window.focus(), document.activeElement?.localName))).toBe("body");
    await page.keyboard.press("x");
    expect(await heard(page)).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { focused: number }).focused)).toBe(1);
    expect(await page.evaluate(() => document.activeElement?.localName)).toBe("pomade-comments");

    await host.run("requestAnimationFrame = globalThis.heldFrame");
    await page.keyboard.press("Escape");
    await expect.poll(() => host.all("mode").at(-1)?.on).toBe(false);
  });
});

test.describe("a block", () => {
  test("is what a person means: its path, role, label, text and place", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    await enter(host);
    const costs = await pick(page, host, ".two section:nth-of-type(2)", { x: 300, y: 8 });
    expect(costs).toMatchObject({
      address: "about:blank",
      path: "main > div.two > section:nth-of-type(2)",
      role: "section",
      label: "What it costs",
      text: "What it costs\n\nSeeds 40 euros, two hours of work.",
    });
    expect(costs.place).toEqual({ box: await page.locator(".two section").nth(1).boundingBox(), view: page.viewportSize() });

    const named = async (selector: string, at?: { x: number; y: number }): Promise<string> => {
      const { path, role, label } = await pick(page, host, selector, at);
      await expect(page.locator(path)).toHaveCount(1);
      return `${path} | ${role} | ${label}`;
    };
    // Words in a line are part of the line, bars of their chart, cells of their row, letters of their heading.
    expect(await named("header", { x: 400, y: 5 })).toBe("header | header | Spring yield Beds Weather");
    expect(await named("p b")).toBe("main > p | paragraph | Beds 3 and 7 are behind the others by a third.");
    expect(await named("rect")).toBe("main > svg | chart | Yield per bed");
    expect(await named("#show")).toBe("button#show | button | Show as table");
    expect(await named("h2")).toBe("div.two > section:nth-of-type(1) > h2 | heading | What to do");
    expect(await named("h3 i")).toBe("main > h3 | heading | Frost");
    expect(await named("#b td")).toBe("tr#b | row | Beta");
    expect(await named("nav span")).toBe("header > nav > span:nth-of-type(1) | text | Beds");
    // The page itself is no block.
    const before = picks(host).length;
    await page.mouse.click(640, 700);
    await page.mouse.click(5, 5);
    await expect.poll(() => picks(host).length).toBe(before + 1);
    expect(picks(host).at(-1)).toMatchObject({ role: "header" });
  });

  test("pictures, canvases, fields, cards and wrappers", async ({ page }) => {
    await page.setContent(`<style>body{margin:0} div,img,canvas{display:block}</style>
      <div id="w1"><div class="w2" style="padding:1px"><img id="photo" alt="Bed 7 in May" width="300" height="80" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div></div>
      <a href="#x"><canvas id="canvas" width="300" height="90" style="pointer-events:none"></canvas></a>
      <label>Your name <input id="field" value="secret" style="display:block;height:30px"></label>
      <a id="card" href="#y" style="display:block;width:300px;padding:20px;border:1px solid"><h4 style="margin:0">Card title</h4><p style="margin:0">Body</p></a>
      <button id="icon" aria-label="Close" style="display:block;width:40px;height:40px"><svg width="20" height="20"><path d="M0 0h20v20z"/></svg></button>
      <section id="tight"><div style="padding:20px">Tight words</div></section>
      <p id="link">See <a href="#z">the plan</a> for more.</p>`);
    const host = await inject(page);
    await enter(host);
    const named = async (selector: string, at?: { x: number; y: number }): Promise<string> => {
      const { path, role, label } = await pick(page, host, selector, at);
      return `${path} | ${role} | ${label}`;
    };
    expect(await named("#photo")).toBe("img#photo | picture | Bed 7 in May");
    expect(await named("#canvas")).toBe("canvas#canvas | chart | ");
    expect(await named("#field")).toBe("input#field | field | Your name");
    expect(JSON.stringify(picks(host).at(-1))).not.toContain("secret");
    expect(await named("#card", { x: 5, y: 5 })).toBe("a#card | link | Card title");
    expect(await named("#card p")).toBe("a#card > p | paragraph | Body");
    expect(await named("#icon svg")).toBe("button#icon | button | Close");
    expect(await named("#tight div")).toBe("section#tight | section | Tight words");
    expect(await named("#link a")).toBe("p#link | paragraph | See the plan for more.");
  });

  test("is outlined with its name under the pointer, and picked by a click that moves a little", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    await enter(host);
    const at = await pointOf(page, ".two section:nth-of-type(2)", { x: 300, y: 8 });
    await page.mouse.move(at.x, at.y);
    const box = await page.locator(".two section").nth(1).boundingBox();
    await expect.poll(async () => (await hovered(page))?.y).toBeCloseTo(box?.y ?? NaN, 0);
    expect((await hovered(page))?.look).toBe("hover");
    await shot(page, "t-391-hover");
    await page.mouse.down();
    await page.mouse.move(at.x + 3, at.y - 4);
    await page.mouse.up();
    await expect.poll(() => picks(host).map(({ kind }) => kind)).toEqual(["block"]);

    // The page moves under a pointer that rests, and nothing is outlined while a comment is written.
    await page.evaluate(() => document.querySelector("main")?.setAttribute("style", "padding-top: 60px"));
    await expect.poll(async () => (await hovered(page))?.y).not.toBe(box?.y);
    const picked = must(picks(host)[0]);
    await expect.poll(() => host.all("pick-moved").at(-1)?.place.box?.y).toBe((await page.locator(".two section").nth(1).boundingBox())?.y);
    await show(host, { 1: picked }, "draft");
    await expect.poll(() => hovered(page)).toBeNull();
    expect((await outlines(page)).map(({ look }) => look)).toEqual(["draft"]);
  });
});

test.describe("an area", () => {
  test("names its blocks, and a picture shows exactly it, without outlines", async ({ page }) => {
    await page.setContent(REPORT);
    const bare = await page.screenshot();
    const host = await inject(page);
    await enter(host);
    const chart = await boxOf(page, "svg");
    const button = await boxOf(page, "#show");
    const from = { x: chart.x - 4, y: chart.y - 4 };
    const to = { x: chart.x + chart.width + 10, y: button.y + button.height + 4 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 3 });
    await expect.poll(async () => (await hovered(page))?.look).toBe("hover area");
    await shot(page, "t-391-drawing");
    await page.mouse.up();
    await expect.poll(() => picks(host)).toHaveLength(1);
    const area = must(picks(host)[0]);
    expect("blocks" in area && area.blocks).toEqual([
      { path: "main > svg", role: "chart", label: "Yield per bed" },
      { path: "button#show", role: "button", label: "Show as table" },
    ]);
    const { box } = area.place;
    for (const [is, was] of [[box?.x, from.x], [box?.y, from.y], [box?.width, to.x - from.x], [box?.height, to.y - from.y]])
      expect(Math.abs((is ?? NaN) - (was ?? NaN))).toBeLessThan(1);

    const paragraph = await pick(page, host, "p");
    await show(host, { 1: area, 2: paragraph });
    await expect.poll(async () => (await outlines(page)).map(({ look }) => look)).toEqual(["comment area", "comment"]);
    await shot(page, "t-391-marks");
    expect((await page.screenshot()).equals(bare)).toBe(false);
    await host.send({ type: "outlines", shown: false });
    await expect.poll(() => host.all("outlines").at(-1)).toMatchObject({ shown: false, place: paragraph.place });
    expect((await page.screenshot()).equals(bare)).toBe(true);
    await host.send({ type: "outlines", shown: true });
    await expect.poll(() => host.all("outlines").at(-1)?.shown).toBe(true);
    expect((await page.screenshot()).equals(bare)).toBe(false);
  });

  test("takes whole cards and rows, and ends at the edge of the view", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    await enter(host);
    const two = await boxOf(page, ".two");
    const cards = await draw(page, host, { x: two.x - 5, y: two.y - 5 }, { x: two.x + two.width + 5, y: two.y + two.height + 5 });
    expect(cards.blocks.map(({ path }) => path)).toEqual(["main > div.two > section:nth-of-type(1)", "main > div.two > section:nth-of-type(2)"]);
    const rows = await boxOf(page, "tr");
    const some = await draw(page, host, { x: rows.x + 5, y: rows.y + 5 }, { x: rows.x + 60, y: rows.y + rows.height * 1.5 });
    expect(some.blocks.map(({ label }) => label)).toEqual(["Alpha", "Beta"]);

    const edge = await draw(page, host, { x: 1200, y: 650 }, { x: 1500, y: 900 });
    expect(edge.place.box).toEqual({ x: 1200, y: 650, width: 80, height: 70 });
    // Too thin to show anything.
    await page.mouse.move(100, 100);
    await page.mouse.down();
    await page.mouse.move(300, 103, { steps: 3 });
    await page.mouse.up();
    await pick(page, host, "p");
    expect(picks(host)).toHaveLength(4);
  });

  test("ends at the edge of the view on a page without a doctype too", async ({ page }) => {
    await page.setContent(`<p>One</p><div style="height:3000px"></div>`);
    const host = await inject(page);
    await enter(host);
    const edge = await draw(page, host, { x: 1200, y: 650 }, { x: 1500, y: 900 });
    expect(edge).toMatchObject({ blocks: [], place: { box: { x: 1200, y: 650, width: 80, height: 70 } } });
    await show(host, { edge });
    await expect.poll(() => outlines(page)).toEqual([{ look: "comment area", x: 1200, y: 650, width: 80, height: 70 }]);
  });

  test("of a zoomed and scrolled page is cut out of the picture where it was drawn", async ({ page }) => {
    await page.setContent(`<style>html { zoom: 1.5 } body { margin: 0; height: 3000px }</style><div style="height:500px"></div>
      <canvas id="red" style="display:block;width:200px;height:100px;background:rgb(200,0,0)"></canvas>`);
    const host = await inject(page);
    await page.evaluate(() => scrollTo(0, 500));
    await enter(host);
    const red = await boxOf(page, "#red");
    const at = { x: red.x + 40, y: red.y + 40 };
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => hovered(page)).toEqual({ look: "hover", ...red });
    const area = await draw(page, host, at, { x: red.x + red.width - 20, y: red.y + red.height - 20 });
    await show(host, { 1: area });
    await expect.poll(async () => (await outlines(page))[0]).toMatchObject({ x: at.x, y: at.y });
    await host.send({ type: "outlines", shown: false });
    await expect.poll(() => host.all("outlines").at(-1)?.shown).toBe(false);
    const clip = must(pictureBox(must(host.all("outlines").at(-1)?.place), must(page.viewportSize())));
    const cut = await page.screenshot({ clip });
    const colors = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      context?.drawImage(bitmap, 0, 0);
      const { data: bytes } = context?.getImageData(0, 0, bitmap.width, bitmap.height) ?? { data: [] };
      const colors = new Set<string>();
      for (let i = 0; i < bytes.length; i += 4) colors.add([...bytes.slice(i, i + 3)].join());
      return [...colors];
    }, cut.toString("base64"));
    expect(colors).toEqual(["200,0,0"]);
  });
});

test.describe("marks of blocks and areas", () => {
  test("after a reload: the same block, none when it is not certain, and no area", async ({ page }) => {
    await load(page, REPORT);
    const before = await inject(page);
    await enter(before);
    const costs = await pick(page, before, ".two section:nth-of-type(2)", { x: 300, y: 8 });
    const chart = await pick(page, before, "rect");
    const beta = await pick(page, before, "tr:nth-of-type(2) td:nth-of-type(2)");
    const words = await pick(page, before, "p");
    const area = await draw(page, before, { x: 40, y: 80 }, { x: 400, y: 300 });
    const marks = { costs, chart, beta, words, area };
    await show(before, marks);
    await expect.poll(() => before.found).toEqual({ costs: true, chart: true, beta: true, words: true, area: true });

    // The agent put the costs first and changed them, gave the chart other bars, took Beta out, and rewrote a sentence.
    await load(
      page,
      REPORT.replace(/<section><h2>What to do.*\\n/, "")
        .replace("Seeds 40 euros, two hours of work.", "Seeds 55 euros.")
        .replace('height="105"', 'height="20"')
        .replace(/<tr id="b">.*?<\/tr>/, "")
        .replace("Beds 3 and 7 are <b>behind</b> the others by a third.", "All beds do well."),
    );
    const host = await inject(page);
    await show(host, marks);
    await expect.poll(() => host.found).toEqual({ costs: true, chart: true, beta: false, words: false, area: false });
    await show(host, { costs });
    await expect.poll(() => outlineOff(page, "section:has(.css-1x2y3z)")).toBe(0);
  });

  test("a click on one is reported and reaches the page, but not on a button in it; revealing scrolls to it", async ({ page }) => {
    await page.setContent(`${LISTENING}<div style="height:2000px"></div><div id="pane" style="height:300px;overflow:auto"><div style="height:900px"></div>
      <section id="s" style="padding:30px;border:1px solid"><h2>Costs</h2><p id="p">Seeds and hours.</p><button id="b">Pay</button></section><div style="height:900px"></div></div><div style="height:2000px"></div>`);
    const host = await inject(page);
    await page.locator("#s").scrollIntoViewIfNeeded();
    await enter(host);
    const section = await pick(page, host, "#s", { x: 5, y: 5 });
    const words = await pick(page, host, "#p");
    const box = await boxOf(page, "#s");
    const area = await draw(page, host, { x: box.x + 300, y: box.y + 5 }, { x: box.x + 400, y: box.y + 60 });
    await show(host, { section, words, area });
    await expect.poll(() => host.found).toEqual({ section: true, words: true, area: true });
    await leave(host);
    await heard(page);
    const click = async (selector: string, at?: { x: number; y: number }): Promise<void> => {
      const point = await pointOf(page, selector, at);
      await page.mouse.click(point.x, point.y);
    };
    await click("#b");
    await click("#p", { x: 20, y: 8 });
    await expect.poll(() => host.all("click").map(({ id }) => id)).toEqual(["words"]);
    await click("#s", { x: 5, y: 5 });
    await expect.poll(() => host.all("click").map(({ id }) => id)).toEqual(["words", "section"]);
    await click("#s", { x: 350, y: 20 });
    await expect.poll(() => host.all("click").map(({ id }) => id)).toEqual(["words", "section", "area"]);
    expect((await heard(page)).filter((type) => type === "click")).toHaveLength(8);

    await page.evaluate(() => {
      scrollTo(0, 0);
      document.querySelector("#pane")?.scrollTo(0, 0);
    });
    await host.send({ type: "reveal", id: "section" });
    await expect(page.locator("#s")).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await outlines(page)).some(({ y }) => y > 0 && y < 720)).toBe(true);
  });

  test("follow their block through scrolling, a scrolled part, a new size and styles", async ({ page }) => {
    await page.setContent(`<style>* { overflow-anchor: none } body { margin: 0 }</style><div id="space"></div>
      <div id="pane" style="height:300px;overflow:auto"><p id="p" style="margin:100px 20px 900px">Beds are behind.</p></div><div style="height:3000px"></div>`);
    const host = await inject(page);
    await enter(host);
    const picked = await pick(page, host, "#p");
    await leave(host);
    await show(host, { 1: picked });
    const isOn = () => expect.poll(() => outlineOff(page, "#p")).toBe(0);
    await isOn();
    await page.evaluate(() => scrollTo(0, 20));
    await isOn();
    await page.evaluate(() => document.querySelector("#pane")?.scrollTo(0, 30));
    await isOn();
    // Right away, and not only when the script looks after the page once a second.
    const began = Date.now();
    for (let top = 31; top < 39; top++) {
      await page.evaluate((top) => document.querySelector("#pane")?.scrollTo(0, top), top);
      await expect.poll(() => outlineOff(page, "#p"), { intervals: [20] }).toBe(0);
    }
    expect(Date.now() - began).toBeLessThan(4000);
    await page.setViewportSize({ width: 700, height: 500 });
    await isOn();
    await page.evaluate(() => document.querySelector("#space")?.setAttribute("style", "height:100px;transition:height .2s"));
    await isOn();
    await page.evaluate(() => document.querySelector("#space")?.setAttribute("style", "height:10px;transition:height .2s"));
    await isOn();
    // Scrolled out of its part, it has no outline over what is beside that.
    await page.evaluate(() => document.querySelector("#pane")?.scrollTo(0, 600));
    await expect.poll(() => outlines(page)).toEqual([]);
    expect(host.found).toEqual({ 1: true });
  });

  test("stay on their block while the page draws it again and again, and never go to its neighbor", async ({ page }) => {
    await page.setContent(`<main id="app"></main><script>
      let rows = ["Alpha", "Beta", "Gamma"], n = 0;
      const draw = () => {
        app.innerHTML = "<p>Tick " + n++ + "</p>" + rows.map((row) => '<section id="' + row + '-1"><h2>' + row + '</h2><canvas width="200" height="40"></canvas></section>').join("");
        requestAnimationFrame(draw);
      };
      window.set = (next) => { rows = next }; draw();
    </script>`);
    const host = await inject(page);
    await enter(host);
    const canvas = await pick(page, host, "#Beta-1 canvas");
    const clock = await pick(page, host, "p");
    const area = await draw(page, host, await pointOf(page, "#Beta-1 canvas", { x: 20, y: 5 }), await pointOf(page, "#Beta-1 canvas", { x: 120, y: 30 }));
    await leave(host);
    await show(host, { canvas, clock });
    await expect.poll(() => host.found).toMatchObject({ canvas: true });
    const set = (rows: string[]): Promise<void> => page.evaluate((rows) => (window as unknown as { set: (rows: string[]) => void }).set(rows), rows);
    await show(host, { canvas });
    await expect.poll(() => outlineOff(page, "#Beta-1 canvas")).toBe(0);
    await show(host, { area });
    await expect.poll(() => host.found).toEqual({ area: true });
    await show(host, { canvas });
    await set(["Alpha", "Gamma"]);
    await expect.poll(() => host.found).toEqual({ canvas: false });
    await expect.poll(() => outlines(page)).toEqual([]);
    await set(["Alpha", "Beta", "Gamma"]);
    await expect.poll(() => host.found).toEqual({ canvas: true });
    await expect.poll(() => outlineOff(page, "#Beta-1 canvas")).toBe(0);
  });

  test("a route changes without a load: the block of the other page is not one of this", async ({ page }) => {
    await page.route("http://localhost:4323/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<nav><a href="/beds">Beds</a> <a href="/stock">Stock</a></nav><main></main><script>
          const pages = { "/beds": "<section><h2>Beds</h2><p>Water them.</p></section>", "/stock": "<section><h2>Stock</h2><p>Count it.</p></section>" };
          const show = () => { document.querySelector("main").innerHTML = pages[location.pathname] };
          document.querySelector("nav").addEventListener("click", (event) => { event.preventDefault(); history.pushState(null, "", event.target.href); show() });
          show();
        </script>`,
      }),
    );
    await page.goto("http://localhost:4323/beds");
    const host = await inject(page);
    await enter(host);
    const beds = await pick(page, host, "section h2");
    const section = await draw(page, host, await pointOf(page, "section", { x: 200, y: 2 }), await pointOf(page, "section", { x: 500, y: 60 }));
    expect(beds.address).toBe("http://localhost:4323/beds");
    await leave(host);
    await show(host, { beds, section });
    await expect.poll(() => host.found).toEqual({ beds: true, section: true });
    await page.getByRole("link", { name: "Stock" }).click();
    await expect.poll(() => host.all("marks").at(-1)).toEqual({
      type: "marks",
      address: "http://localhost:4323/stock",
      marks: [{ id: "beds", found: false }, { id: "section", found: false }],
    });
    await expect.poll(() => outlines(page)).toEqual([]);
    await page.getByRole("link", { name: "Beds" }).click();
    await expect.poll(() => host.found).toEqual({ beds: true, section: true });
  });
});

test.describe("a page that is in the way", () => {
  test("its z-index, its dialog and its fullscreen element are under the mode, and blocks in them are picked", async ({ page }) => {
    await page.setContent(`${LISTENING}<style>body { margin: 0 } #high { position: fixed; inset: 0 0 auto; height: 100px; z-index: 2147483647; background: #fff }</style>
      <section id="high"><h2>High</h2></section><p id="p" style="margin-top:150px">Under it</p>
      <dialog id="d"><h2>Really?</h2><p id="in">There is no way back.</p><button id="ok">OK</button></dialog>
      <section id="full"><h2>Full</h2><p id="deep">Deep in it</p></section>`);
    const host = await inject(page);
    await enter(host);
    expect(await pick(page, host, "#high", { x: 600, y: 90 })).toMatchObject({ path: "section#high" });
    const words = await pick(page, host, "#p");
    await show(host, { words });
    await expect.poll(() => outlines(page)).toHaveLength(1);

    // Opened while the mode is on.
    await heard(page);
    await page.evaluate(() => document.querySelector<HTMLDialogElement>("#d")?.showModal());
    await expect.poll(() => outlines(page)).toEqual([]);
    // It lay over the shield for a moment, right under the pointer.
    await heard(page);
    const inDialog = await pick(page, host, "#in");
    expect(inDialog).toMatchObject({ path: "p#in", role: "paragraph" });
    expect(await pick(page, host, "#ok")).toMatchObject({ role: "button" });
    expect(await heard(page)).toEqual([]);
    await show(host, { words, inDialog });
    await expect.poll(() => outlineOff(page, "#in")).toBe(0);
    expect(await isPainted(page, host, "#in", inDialog)).toBe(true);
    await show(host, { words, inDialog });
    await shot(page, "t-391-dialog");
    await page.keyboard.press("Escape");
    await expect.poll(() => host.all("mode").at(-1)?.on).toBe(false);
    // The page's dialog is as it was, and hears of the next Esc.
    await expect(page.locator("#d")).toBeVisible();
    // And opened before it.
    await enter(host);
    expect(await pick(page, host, "#in")).toMatchObject({ path: "p#in" });
    await leave(host);
    await page.locator("#ok").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#d")).toBeHidden();
    await expect.poll(() => outlineOff(page, "#p")).toBe(0);

    await page.locator("#p").click();
    await page.evaluate(() => document.querySelector("#full")?.requestFullscreen());
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe("full");
    await enter(host);
    const deep = await pick(page, host, "#deep");
    expect(deep).toMatchObject({ path: "p#deep" });
    await show(host, { words, deep });
    await expect.poll(() => outlineOff(page, "#deep")).toBe(0);
    expect(await isPainted(page, host, "#deep", deep)).toBe(true);
    await show(host, { words, deep });
    await leave(host);
    await expect.poll(() => outlines(page)).toHaveLength(1);
  });

  test("a strict policy, rules for every element and broken built-ins do not stop it", async ({ page }) => {
    await page.route("http://localhost:4324/", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": "default-src 'none'; style-src 'sha256-none' 'unsafe-inline'; frame-src 'none'; script-src 'nonce-a'; require-trusted-types-for 'script'" },
        body: `<style>:root { color-scheme: dark } * { display: block !important; opacity: .5 !important; transform: scale(.5) !important; pointer-events: none !important }
          head, style, script { display: none !important } p { height: 100px; pointer-events: auto !important }</style>
          <p id="p">Some words</p><script nonce="a">
          const broken = () => { throw new Error("broken") };
          Object.assign(Element.prototype, { attachShadow: broken, matches: broken, closest: broken });
          Object.assign(Document.prototype, { createElement: broken, elementsFromPoint: broken });
          HTMLElement.prototype.showPopover = broken; HTMLElement.prototype.focus = broken;</script>`,
      }),
    );
    await page.goto("http://localhost:4324/");
    const bare = await page.screenshot();
    const host = await inject(page);
    await enter(host);
    // A transparent shield, on a dark page too.
    expect((await page.screenshot()).equals(bare)).toBe(true);
    const words = await pick(page, host, "#p");
    expect(words).toMatchObject({ path: "p#p", text: "Some words" });
    await show(host, { words }, "active");
    await expect.poll(() => outlines(page)).toMatchObject([{ look: "active", ...words.place.box }]);
    await host.send({ type: "stop" });
    await expect.poll(async () => (await page.screenshot()).equals(bare)).toBe(true);
  });

  test("sees one element without content while something is drawn, and nothing after `stop`", async ({ page }) => {
    await page.setContent(`${REPORT}<script>window.seen = []; new MutationObserver((records) => {
      for (const { type, target, addedNodes, removedNodes } of records) seen.push([type, target.localName, addedNodes.length, removedNodes.length].join(" "));
    }).observe(document, { attributes: true, childList: true, characterData: true, subtree: true })</script>`);
    const seen = (): Promise<string[]> => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));
    const boxes = (): Promise<string> =>
      page.evaluate(() => JSON.stringify([...document.querySelectorAll("body, body *")].map((element) => element.getBoundingClientRect())));
    const [html, layout, height] = [await page.content(), await boxes(), await page.evaluate(() => document.documentElement.scrollHeight)];
    const host = await inject(page);
    await enter(host);
    expect(await seen()).toEqual(["childList html 1 0"]);
    const chart = await pick(page, host, "rect");
    const area = await draw(page, host, { x: 900, y: 500 }, { x: 1400, y: 900 });
    await show(host, { chart, area });
    await expect.poll(() => host.found).toEqual({ chart: true, area: true });
    await leave(host);
    expect(await boxes()).toBe(layout);
    expect(await page.evaluate(() => [document.documentElement.scrollHeight, window.length])).toEqual([height, 0]);
    expect(await page.evaluate(() => document.querySelector("pomade-comments")?.shadowRoot)).toBeNull();
    expect(await seen()).toEqual([]);
    await enter(host);
    await host.send({ type: "stop" });
    expect(await page.content()).toBe(html);
    expect(await seen()).toEqual(["childList html 0 1"]);
    await page.locator("#show").click();
  });
});

test("in a sandboxed frame: the mode, a pick, an area, a scrolled part and Esc", async ({ page }) => {
  const got: unknown[] = [];
  await page.exposeFunction("fromFrame", (data: unknown) => got.push(data));
  await page.setContent(`<input id="outside"><iframe id="card" sandbox="allow-scripts" width="700" height="500" style="display:block;border:0"></iframe>`);
  await page.evaluate(
    ({ html }) => {
      const frame = document.querySelector<HTMLIFrameElement>("#card");
      if (!frame) throw new Error("No frame");
      addEventListener("message", (event) => {
        if (event.source === frame.contentWindow)
          void (window as unknown as { fromFrame: (data: unknown) => Promise<void> }).fromFrame(event.data);
      });
      frame.srcdoc = html;
    },
    {
      html: `<script>${pageCommentsScript({ host: "parent" })}</script>${LISTENING}${REPORT}
        <div id="pane" style="height:60px;overflow:auto"><div style="height:400px">Long</div></div><div style="height:2000px"></div>`,
    },
  );
  const host = new Host((message) =>
    page.evaluate(
      (message) => document.querySelector<HTMLIFrameElement>("#card")?.contentWindow?.postMessage(message, "*"),
      pageCommentsPost(message),
    ),
  );
  /** Reads after taking in what has come. */
  const now =
    <T>(read: () => T) =>
    (): T => {
      host.got.push(...got.splice(0).flatMap(readPageMessages));
      return read();
    };
  await expect.poll(now(() => host.all("ready").length)).toBe(1);
  const inside = must(page.frames().find((one) => one.parentFrame() !== null));
  const insideHeard = (): Promise<string[]> => inside.evaluate(() => (window as unknown as { heard: string[] }).heard.splice(0));

  // The host keeps the focus it has, until the frame is clicked.
  await page.locator("#outside").focus();
  await host.send({ type: "mode", on: true });
  await expect.poll(now(() => host.all("mode").at(-1)?.on)).toBe(true);
  await page.keyboard.type("a");
  await expect(page.locator("#outside")).toHaveValue("a");
  await insideHeard();

  const around = await boxOf(page, "#card");
  const inCard = async (selector: string) => {
    const box = await boxOf(inside, selector);
    return { ...box, x: box.x + around.x, y: box.y + around.y };
  };
  const chart = await inCard("svg");
  await page.mouse.move(chart.x + 100, chart.y + 80);
  await page.mouse.click(chart.x + 100, chart.y + 80);
  await expect.poll(now(() => picks(host))).toMatchObject([{ kind: "block", role: "chart", label: "Yield per bed", place: { view: { width: 700, height: 500 } } }]);
  await page.mouse.down();
  await page.mouse.move(chart.x + 300, 900, { steps: 4 });
  await page.mouse.up();
  await expect.poll(now(() => picks(host).at(-1)?.kind)).toBe("area");
  await page.keyboard.type("x");
  await page.mouse.move(chart.x + 100, chart.y + 80);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => inside.evaluate(() => scrollY)).toBe(120);
  await inside.evaluate(() => document.querySelector("#pane")?.scrollIntoView({ block: "center" }));
  const pane = await inCard("#pane");
  await page.mouse.move(pane.x + 50, pane.y + 30);
  // eslint-disable-next-line playwright/no-wait-for-timeout -- a scroll stays with its part for so long
  await page.waitForTimeout(300);
  const scrolled = await inside.evaluate(() => scrollY);
  await page.mouse.wheel(0, 50);
  await expect.poll(() => inside.evaluate(() => document.querySelector("#pane")?.scrollTop)).toBe(50);
  expect(await inside.evaluate(() => scrollY)).toBe(scrolled);
  expect(await insideHeard()).toEqual([]);

  await page.keyboard.press("Escape");
  await expect.poll(now(() => host.all("mode").at(-1)?.on)).toBe(false);
  // The pointer is over the page again; the key was the mode's.
  expect((await insideHeard()).filter((type) => type.startsWith("key"))).toEqual([]);
  await page.mouse.click(pane.x + 50, pane.y + 30);
  expect(await insideHeard()).toContain("click");
  await expect(inside.locator("pomade-comments")).toHaveCount(0);
});
