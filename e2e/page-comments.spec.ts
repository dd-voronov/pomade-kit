// The page script of pomade-kit/page-comments in a real browser, with both of its hosts: one that runs code in an
// isolated world of the page, as Pomade's browser tab does, and a page around a sandboxed frame, as a card has it.

import { expect, test, type Page } from "@playwright/test";
import {
  PAGE_COMMENTS_NEXT,
  pageCommentsCall,
  pageCommentsPost,
  pageCommentsScript,
  readPageMessages,
  type HostMessage,
  type MarkLook,
  type PageAnchor,
  type PageMessage,
  type PageSelection,
} from "../src/page-comments/index.js";

type Of<T extends PageMessage["type"]> = Extract<PageMessage, { type: T }>;

/** What a host keeps: the messages it got, and the marks it asked for. */
class Host {
  readonly got: PageMessage[] = [];
  constructor(private readonly tell: (message: HostMessage) => Promise<unknown>) {}

  all<T extends PageMessage["type"]>(type: T): Of<T>[] {
    return this.got.filter((message): message is Of<T> => message.type === type);
  }
  send(message: HostMessage): Promise<unknown> {
    return this.tell(message);
  }
  mark(marks: Record<string, PageAnchor>, look: MarkLook = "comment"): Promise<unknown> {
    return this.send({ type: "marks", marks: Object.entries(marks).map(([id, anchor]) => ({ id, anchor, look })) });
  }
  get selection(): PageSelection | null | undefined {
    return this.all("selection").at(-1)?.selection;
  }
  /** Which marks were found, by the last word of the page. */
  get found(): Record<string, boolean> {
    return Object.fromEntries((this.all("marks").at(-1)?.marks ?? []).map(({ id, found }) => [id, found]));
  }
}

/** Pomade's way: an isolated world, code run in it, and a long wait for the next messages. */
async function inject(page: Page): Promise<Host & { run: (code: string) => Promise<unknown> }> {
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send("Page.getFrameTree");
  const { executionContextId: contextId } = await session.send("Page.createIsolatedWorld", {
    frameId: frameTree.frame.id,
    worldName: "pomade",
  });
  const run = async (expression: string): Promise<unknown> => {
    const { result, exceptionDetails } = await session.send("Runtime.evaluate", {
      contextId,
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value as unknown;
  };
  const host = Object.assign(new Host((message) => run(pageCommentsCall(message))), { run });
  await run(pageCommentsScript({ host: "pull" }));
  void (async () => {
    for (;;) {
      const next = await run(PAGE_COMMENTS_NEXT).catch(() => null); // the page is gone
      if (next === null) return;
      host.got.push(...readPageMessages(next));
    }
  })();
  await expect.poll(() => host.all("ready").length).toBe(1);
  return host;
}

/** Loads a page as a reload does: a new document, with nothing left of the one before. */
async function load(page: Page, html: string): Promise<void> {
  await page.route("http://localhost:4320/report", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://localhost:4320/report");
}

/** Selects from the start of one text to the end of another, as a page script or the keyboard does. */
async function select(page: Page, from: string, to = from, within = "body"): Promise<void> {
  await page.evaluate(
    ([from, to, within]) => {
      const texts: Text[] = [];
      const root = document.querySelector(within);
      if (!root) throw new Error(within);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts.push(walker.currentNode as Text);
      const first = texts.find((node) => node.data.includes(from));
      const last = texts.find((node) => node.data.includes(to));
      if (!first || !last) throw new Error(`No ${from} … ${to}`);
      getSelection()?.setBaseAndExtent(first, first.data.indexOf(from), last, last.data.indexOf(to) + to.length);
    },
    [from, to, within] as const,
  );
}

const unselect = (page: Page): Promise<void> => page.evaluate(() => getSelection()?.removeAllRanges());

/** The anchor of what is selected now. */
function selectedAnchor(host: Host): PageAnchor {
  if (!host.selection) throw new Error("Nothing is selected");
  return host.selection.anchor;
}

async function anchorOf(page: Page, host: Host, from: string, to = from, within = "body"): Promise<PageAnchor> {
  await unselect(page);
  await expect.poll(() => host.selection ?? null).toBeNull();
  await select(page, from, to, within);
  await expect.poll(() => host.selection ?? null).not.toBeNull();
  const anchor = selectedAnchor(host);
  await unselect(page);
  await expect.poll(() => host.selection ?? null).toBeNull();
  return anchor;
}

/** The words each mark is drawn on, and the id of the element they start in. */
const drawn = (page: Page, look = "pomade-comment"): Promise<string[]> =>
  page.evaluate((look) => {
    const words: string[] = [];
    for (const { startContainer, startOffset, endContainer, endOffset } of CSS.highlights.get(look) ?? []) {
      const range = document.createRange();
      range.setStart(startContainer, startOffset);
      range.setEnd(endContainer, endOffset);
      const id = startContainer.parentElement?.closest("[id]")?.id ?? "";
      words.push(`${id}: ${range.toString().replace(/\s+/g, " ")}`);
    }
    return words;
  }, look);

/** Whether the page still has the marks as the script drew them. */
const intact = (page: Page): Promise<boolean> =>
  page.evaluate(() => CSS.highlights.get("pomade-comment")?.size === 1 && document.adoptedStyleSheets.length === 1);

/** Tries to move every range the page can reach. */
const moveRanges = (): void => {
  for (const range of CSS.highlights.get("pomade-comment") ?? [])
    if ("setStart" in range) (range as Range).setStart(document.body, 0);
};

const middleOf = (page: Page, text: string): Promise<{ x: number; y: number }> =>
  page.evaluate((text) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const at = node.data.indexOf(text);
      if (at === -1) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }
    throw new Error(`No ${text}`);
  }, text);

/** A screenshot into `PAGE_COMMENTS_SHOTS`, when it names a folder. */
async function shot(page: Page, name: string): Promise<void> {
  if (process.env.PAGE_COMMENTS_SHOTS) await page.screenshot({ path: `${process.env.PAGE_COMMENTS_SHOTS}/${name}.png` });
}

const REPORT = `<!doctype html><title>Report</title>
<style>body { font: 16px/24px sans-serif; margin: 20px } table { border-collapse: collapse }</style>
<nav><h2>Menu</h2></nav>
<h1 id="title">Spring yield</h1>
<p id="first">Beds 3 and 7 are <b>behind the plan</b> this week.</p>
<p id="second">Check the <a id="link" href="#checked">drip lines</a> twice.</p>
<h2 id="stock">Stock</h2>
<table>
  <tr id="a"><td>Alpha</td><td>10 kg</td><td>Details</td></tr>
  <tr id="b"><td>Beta</td><td>10 kg</td><td>Details</td></tr>
  <tr id="c"><td>Gamma</td><td>10 kg</td><td>Details</td></tr>
</table>
<script>document.title = "Details"</script>`;

test.describe("a selection", () => {
  test("across elements: its text, heading, place and address, and when it goes away", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    await select(page, "7 are", "drip");
    await expect.poll(() => host.selection?.text).toBe("7 are behind the plan this week.\n\nCheck the drip");
    expect(host.selection?.heading).toBe("Spring yield");
    expect(host.selection?.address).toBe("about:blank");
    const first = await page.locator("#first").boundingBox();
    const second = await page.locator("#second").boundingBox();
    const box = host.selection?.place.box;
    expect(box?.y).toBeGreaterThanOrEqual(first?.y ?? NaN);
    expect((box?.y ?? NaN) + (box?.height ?? NaN)).toBeLessThanOrEqual((second?.y ?? NaN) + (second?.height ?? NaN));
    expect(host.selection?.place.view).toEqual(page.viewportSize());

    await unselect(page);
    await expect.poll(() => host.selection).toBeNull();
  });

  test("made with the mouse is reported at the release, not on the way", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    const from = await middleOf(page, "Beds");
    const to = await middleOf(page, "plan");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- longer than a selection without the mouse rests
    await page.waitForTimeout(400);
    expect(host.all("selection")).toEqual([]);
    await page.mouse.up();
    await expect.poll(() => host.selection?.text).toContain("3 and 7 are behind");
    expect(host.all("selection")).toHaveLength(1);
  });

  test("a triple click takes the paragraph alone; a field's text and a picture are none", async ({ page }) => {
    await page.setContent(`<p id="p">One paragraph.</p><p id="q">Another.</p><textarea id="t">typed words</textarea><img id="i" alt="x">`);
    const host = await inject(page);
    await page.locator("#p").click({ clickCount: 3 });
    await expect.poll(() => host.selection?.anchor.head).toBe("Oneparagraph.");
    const paragraph = await page.locator("#p").boundingBox();
    expect(host.selection?.place.box?.height).toBeLessThanOrEqual(paragraph?.height ?? NaN);

    await page.locator("#t").click({ clickCount: 3 });
    await expect.poll(() => host.selection).toBeNull();
    await page.evaluate(() => {
      getSelection()?.setBaseAndExtent(document.body, 3, document.body, 4);
    });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- nothing is to come
    await page.waitForTimeout(400);
    expect(host.selection).toBeNull();
  });

  test("the word the system selects as a menu opens is nobody's selection", async ({ page }) => {
    await page.setContent(REPORT);
    // macOS does so by itself; here on every system.
    await page.evaluate(() =>
      addEventListener("contextmenu", () => getSelection()?.selectAllChildren(document.querySelector("#link") ?? document.body)),
    );
    const host = await inject(page);
    await page.locator("#link").click({ button: "right" });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- nothing is to come
    await page.waitForTimeout(500);
    expect(host.all("selection")).toEqual([]);
    await select(page, "Check");
    await expect.poll(() => host.selection?.text).toBe("Check");
  });

  test("its place follows scrolling, a scrolled part, a new size and a page that moves it", async ({ page }) => {
    await page.setContent(`<style>* { overflow-anchor: none }</style><body style="margin:0"><div id="space"></div>
      <div id="pane" style="height:200px;overflow:auto"><p style="margin:50px 0 900px">Beds are behind.</p></div><div style="height:3000px"></div>`);
    const host = await inject(page);
    await select(page, "Beds");
    await expect.poll(() => host.selection?.text).toBe("Beds");
    const y = (): number | undefined => (host.all("moved").at(-1)?.place ?? host.selection?.place)?.box?.y;
    const start = y() ?? NaN;
    await page.evaluate(() => scrollTo(0, 20));
    await expect.poll(y).toBe(start - 20);
    await page.evaluate(() => document.querySelector("#pane")?.scrollTo(0, 10));
    await expect.poll(y).toBe(start - 30);
    await page.evaluate(() => document.querySelector("#space")?.setAttribute("style", "height:100px"));
    await expect.poll(y).toBe(start + 70);
    await page.evaluate(() => document.querySelector("#pane")?.scrollTo(0, 500));
    await expect.poll(() => host.all("moved").at(-1)?.place.box).toBeNull();
    await page.setViewportSize({ width: 500, height: 400 });
    await expect.poll(() => host.all("moved").at(-1)?.place.view).toEqual({ width: 500, height: 400 });
  });
});

test.describe("marks", () => {
  test("come back on a page that changed: the right one of the same words, and none for changed text", async ({ page }) => {
    await load(page, REPORT);
    const before = await inject(page);
    const across = await anchorOf(page, before, "7 are", "drip");
    const beta = await anchorOf(page, before, "Details", "Details", "#b");
    const alpha = await anchorOf(page, before, "Details", "Details", "#a");
    const plan = await anchorOf(page, before, "behind the plan");

    // The agent's change: a new part, a row gone, a sentence in other elements, other words.
    await load(
      page,
      REPORT.replace("<h2 id=", "<p>A new part, with Details of its own.</p><h2 id=")
        .replace(/<tr id="a">.*<\/tr>/, "")
        .replace("7 are <b>behind the plan</b>", "7 <i>are\n   behind</i> the plan"),
    );
    const host = await inject(page);
    await host.mark({ across, alpha, beta, plan });
    await expect.poll(() => host.found).toEqual({ across: true, alpha: false, beta: true, plan: true });
    expect(await drawn(page)).toEqual([
      "first: 7 are behind the plan this week. Check the drip",
      "b: Details",
      "first: behind the plan",
    ]);
    await load(page, REPORT.replace("behind the plan", "ahead of the plan"));
    const next = await inject(page);
    await next.mark({ plan, beta });
    await expect.poll(() => next.found).toEqual({ plan: false, beta: true });
  });

  test("are painted in their looks, and change nothing in the page's html or layout", async ({ page }) => {
    await page.setContent(REPORT);
    const state = () =>
      page.evaluate(() => ({
        html: document.documentElement.outerHTML,
        boxes: [...document.querySelectorAll("*")].map((element) => JSON.stringify(element.getBoundingClientRect())),
        highlights: CSS.highlights.size,
        sheets: document.adoptedStyleSheets.length,
        globals: Object.keys(globalThis).length,
      }));
    const clean = await state();
    const bare = await page.screenshot();
    const host = await inject(page);
    const plan = await anchorOf(page, host, "behind the plan");
    const beta = await anchorOf(page, host, "Details", "Details", "#b");
    const title = await anchorOf(page, host, "Spring");
    await host.send({
      type: "marks",
      marks: [
        { id: "1", anchor: plan, look: "comment" },
        { id: "2", anchor: beta, look: "active" },
        { id: "3", anchor: title, look: "draft" },
      ],
    });
    await expect.poll(() => host.found).toEqual({ 1: true, 2: true, 3: true });
    expect(await drawn(page, "pomade-comment")).toEqual(["first: behind the plan"]);
    expect(await drawn(page, "pomade-comment-active")).toEqual(["b: Details"]);
    expect(await drawn(page, "pomade-comment-draft")).toEqual(["title: Spring"]);
    const marked = await page.screenshot();
    await shot(page, "marks");
    expect(marked.equals(bare)).toBe(false);
    expect(await state()).toEqual({ ...clean, highlights: 3, sheets: 1 });

    await host.send({ type: "stop" });
    expect(await state()).toEqual(clean);
    expect((await page.screenshot()).equals(bare)).toBe(true);
    await select(page, "Check");
    const count = host.got.length;
    // eslint-disable-next-line playwright/no-wait-for-timeout -- nothing is to come
    await page.waitForTimeout(400);
    expect(host.got).toHaveLength(count);
    // It can be put in again.
    await inject(page);
  });

  test("a click on one is reported and reaches the page; the shortest of several counts", async ({ page }) => {
    await page.setContent(`${REPORT}<div id="cover" style="display:none;position:fixed;inset:0;background:#fff"></div>`);
    const host = await inject(page);
    const outer = await anchorOf(page, host, "Check", "twice");
    const inner = await anchorOf(page, host, "drip lines");
    await host.mark({ outer, inner });
    await expect.poll(() => host.found).toEqual({ outer: true, inner: true });

    await page.locator("#link").click();
    await expect.poll(() => host.all("click").map(({ id }) => id)).toEqual(["inner"]);
    expect(await page.evaluate(() => location.hash)).toBe("#checked");
    const at = await middleOf(page, "Check");
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => host.all("click").map(({ id }) => id)).toEqual(["inner", "outer"]);

    // Beside a mark, over a mark, or made by the page: no click on it.
    const title = await middleOf(page, "Spring");
    await page.mouse.click(title.x, title.y);
    await page.evaluate(() => document.querySelector<HTMLElement>("#link")?.click());
    await page.evaluate(() => document.querySelector("#cover")?.setAttribute("style", "position:fixed;inset:0"));
    await page.mouse.click(at.x, at.y);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- nothing is to come
    await page.waitForTimeout(300);
    expect(host.all("click")).toHaveLength(2);
  });

  test("revealing one scrolls the page and the part it is in", async ({ page }) => {
    await page.setContent(`<style>html { scroll-behavior: smooth }</style><p>Top line</p><div style="height:3000px"></div>
      <div id="pane" style="height:200px;overflow:auto"><div style="height:1500px"></div><p id="far">Far away words</p><div style="height:900px"></div></div>
      <div style="height:3000px"></div>`);
    const host = await inject(page);
    const far = await anchorOf(page, host, "away");
    const top = await anchorOf(page, host, "Top line");
    await host.mark({ far, top });
    await host.send({ type: "reveal", id: "far" });
    await expect(page.locator("#far")).toBeInViewport();
    const scrolled = await page.evaluate(() => scrollY);
    expect(scrolled).toBeGreaterThan(2000);
    // What is in sight stays where it is.
    await host.send({ type: "reveal", id: "far" });
    await host.send({ type: "reveal", id: "nobody's" });
    expect(await page.evaluate(() => scrollY)).toBe(scrolled);
    await host.send({ type: "reveal", id: "top" });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
});

test.describe("a live page", () => {
  /** A list drawn anew from data, every node replaced, as a framework does without keys or a hot reload does. */
  const APP = `<h1>Beds</h1><main id="app"></main><script>
    const view = (rows) => rows.map((row) => '<p id="' + row + '">' + row + ' needs water today</p>').join("");
    window.render = (rows) => { document.querySelector("#app").innerHTML = view(rows) };
    render(["Alpha", "Beta", "Gamma"]);
  </script>`;

  test("marks stay on their text while a framework draws it again, and come back with it", async ({ page }) => {
    await page.setContent(APP);
    const host = await inject(page);
    const beta = await anchorOf(page, host, "Beta needs");
    const water = await anchorOf(page, host, "water", "water", "#Beta");
    await host.mark({ beta, water });
    await expect.poll(() => host.found).toEqual({ beta: true, water: true });
    const render = (rows: string[]): Promise<void> =>
      page.evaluate((rows) => (window as unknown as { render: (rows: string[]) => void }).render(rows), rows);

    await render(["Delta", "Alpha", "Beta", "Gamma"]);
    await expect.poll(() => drawn(page)).toEqual(["Beta: Beta needs", "Beta: water"]);
    await render([]);
    await expect.poll(() => host.found).toEqual({ beta: false, water: false });
    expect(await page.evaluate(() => CSS.highlights.size + document.adoptedStyleSheets.length)).toBe(0);
    await render(["Alpha", "Beta", "Gamma"]);
    await expect.poll(() => host.found).toEqual({ beta: true, water: true });
    expect(await drawn(page)).toEqual(["Beta: Beta needs", "Beta: water"]);
    // The words are there, their row is not.
    await render(["Alpha", "Gamma"]);
    await expect.poll(() => host.found).toEqual({ beta: false, water: false });
  });

  test("a route changes without a load: the host swaps the marks, and each report says its address", async ({ page }) => {
    await page.route("http://localhost:4321/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<nav><a href="/beds">Beds</a> <a href="/stock">Stock</a></nav><main></main><script>
          const pages = { "/beds": "<h1>Beds</h1><p id=bed>Beta needs water today.</p>", "/stock": "<h1>Stock</h1><p id=seed>Seeds need water too.</p>" };
          // The content comes late, as from a server.
          const show = () => { document.querySelector("main").innerHTML = "Loading"; setTimeout(() => { document.querySelector("main").innerHTML = pages[location.pathname] }, 100) };
          document.querySelector("nav").addEventListener("click", (event) => { event.preventDefault(); history.pushState(null, "", event.target.href); show() });
          show();
        </script>`,
      }),
    );
    await page.goto("http://localhost:4321/beds");
    const host = await inject(page);
    await expect(page.locator("#bed")).toBeVisible();
    const bed = await anchorOf(page, host, "water");
    await host.mark({ bed });
    await expect.poll(() => host.all("marks").at(-1)).toEqual({
      type: "marks",
      address: "http://localhost:4321/beds",
      marks: [{ id: "bed", found: true }],
    });

    await page.getByRole("link", { name: "Stock" }).click();
    await expect(page.locator("#seed")).toBeVisible();
    // The other page has the same word, and it is not the one.
    await expect.poll(() => host.all("marks").at(-1)).toEqual({
      type: "marks",
      address: "http://localhost:4321/stock",
      marks: [{ id: "bed", found: false }],
    });
    const seed = await anchorOf(page, host, "Seeds");
    await host.mark({ seed });
    await expect.poll(() => host.found).toEqual({ seed: true });
    expect(await drawn(page)).toEqual(["seed: Seeds"]);

    await page.getByRole("link", { name: "Beds" }).click();
    await host.mark({ bed });
    await expect.poll(() => host.found).toEqual({ bed: true });
    expect(await drawn(page)).toEqual(["bed: water"]);
  });

  test("a mark does not blink when its text is drawn again", async ({ page }) => {
    await page.setContent(APP);
    const host = await inject(page);
    const beta = await anchorOf(page, host, "Beta needs");
    await host.mark({ beta });
    await expect.poll(() => host.found).toEqual({ beta: true });
    // At the end of each frame, after everything that runs before it is painted: is the mark on a node of the page?
    const blinks = await page.evaluate(async () => {
      const { render } = window as unknown as { render: (rows: string[]) => void };
      let blinks = 0;
      const seen = new ResizeObserver(() => {
        const [range] = CSS.highlights.get("pomade-comment") ?? [];
        if (!range?.startContainer.isConnected) blinks++;
      });
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        render(["Alpha", "Beta", "Gamma"]);
        seen.disconnect();
        seen.observe(document.body);
      }
      return blinks;
    });
    expect(blinks).toBe(0);
  });

  test("a page that never rests keeps its marks and its speed", async ({ page }) => {
    // Long to read and quick to draw: most of it is folded away.
    const rows = Array.from({ length: 60_000 }, (_, i) => `<p>Row ${i} of a long page with words</p>`).join("");
    await page.setContent(`<p id="clock"></p><p id="mark">The words to mark</p><div hidden>${rows}</div>`);
    const host = await inject(page);
    const anchor = await anchorOf(page, host, "words to");
    await page.evaluate(() => {
      let n = 0;
      const tick = (): void => {
        const clock = document.querySelector("#clock");
        if (clock) clock.textContent = `Frame ${n++}`;
        requestAnimationFrame(tick);
      };
      tick();
    });
    const frames = (): Promise<number> =>
      page.evaluate(async () => {
        const began = performance.now();
        let n = 0;
        while (performance.now() - began < 2000) {
          await new Promise(requestAnimationFrame);
          n++;
        }
        return n;
      });
    const without = await frames();
    const told = host.all("marks").length;
    await host.mark({ anchor });
    expect(await frames()).toBeGreaterThan(without * 0.6);
    expect(await drawn(page)).toEqual(["mark: words to"]);
    // It is told once, not at every reading.
    expect(host.all("marks")).toHaveLength(told + 1);
    expect(host.found).toEqual({ anchor: true });
  });

  test("a page written anew with document.write keeps the script", async ({ page }) => {
    await page.setContent(REPORT);
    const host = await inject(page);
    const plan = await anchorOf(page, host, "behind the plan");
    await host.mark({ plan });
    await expect.poll(() => host.found).toEqual({ plan: true });
    await page.evaluate(() => {
      document.open();
      document.write(`<p id="new">We are still behind the plan this week. Check the drip lines.</p>`);
      document.close();
    });
    await expect.poll(() => drawn(page)).toEqual(["new: behind the plan"]);
    await expect(async () => {
      await unselect(page);
      await select(page, "still");
      await expect.poll(() => host.selection?.text, { timeout: 1000 }).toBe("still");
    }).toPass();
  });
});

test.describe("a page that looks for the script or breaks it", () => {
  test("sees no comment and no script, only where marks are drawn", async ({ page }) => {
    await page.setContent(REPORT);
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      addEventListener("message", (event) => seen.push(JSON.stringify(event.data)));
      new MutationObserver((records) => seen.push(`${records.length} changes`)).observe(document, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    const host = await inject(page);
    const plan = await anchorOf(page, host, "behind the plan");
    await host.mark({ "private-id": plan });
    await expect.poll(() => host.found).toEqual({ "private-id": true });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
    expect(await page.evaluate(() => "pomadeComments" in window)).toBe(false);
  });

  test("built-ins it replaced do not reach the script, and marks it cleared are drawn again", async ({ page }) => {
    await page.setContent(REPORT);
    await page.evaluate(() => {
      const broken = (): never => {
        throw new Error("broken");
      };
      Object.assign(window, { getSelection: broken, Highlight: broken, StaticRange: broken, CSSStyleSheet: broken, setTimeout: broken });
      Object.assign(Document.prototype, { createTreeWalker: broken, createRange: broken, querySelectorAll: broken });
      Object.assign(Range.prototype, { comparePoint: broken, getClientRects: broken });
      Object.assign(Array.prototype, { map: broken, filter: broken, flatMap: broken });
      Object.assign(JSON, { stringify: broken });
    });
    const host = await inject(page);
    const at = await page.locator("#second").boundingBox();
    await page.mouse.click((at?.x ?? 0) + 10, (at?.y ?? 0) + 10, { clickCount: 3 });
    await expect.poll(() => host.selection?.text).toBe("Check the drip lines twice.");
    const anchor = selectedAnchor(host);
    await host.mark({ anchor });
    await expect.poll(() => host.found).toEqual({ anchor: true });

    for (const wreck of [
      () => CSS.highlights.clear(),
      () => CSS.highlights.get("pomade-comment")?.clear(),
      () => void (document.adoptedStyleSheets = []),
      moveRanges,
    ]) {
      await page.evaluate(wreck);
      await expect.poll(() => intact(page)).toBe(true);
    }
  });

  test("a policy that forbids styles and scripts does not stop it", async ({ page }) => {
    await page.route("http://localhost:4322/", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": "default-src 'none'; require-trusted-types-for 'script'" },
        body: REPORT,
      }),
    );
    await page.goto("http://localhost:4322/");
    const bare = await page.screenshot();
    const host = await inject(page);
    const plan = await anchorOf(page, host, "behind the plan");
    await host.mark({ plan });
    await expect.poll(() => host.found).toEqual({ plan: true });
    expect((await page.screenshot()).equals(bare)).toBe(false);
  });
});

test("a host that comes later is told what is selected, and one script runs", async ({ page }) => {
  await page.setContent(REPORT);
  const host = await inject(page);
  await select(page, "Beds");
  await expect.poll(() => host.selection?.text).toBe("Beds");
  await host.run(pageCommentsScript({ host: "pull" }));
  await expect.poll(() => host.got.map(({ type }) => type)).toEqual(["ready", "selection", "ready", "selection"]);
});

test("in a sandboxed frame: the page around it is the host, and only it", async ({ page }) => {
  const got: unknown[] = [];
  await page.exposeFunction("fromFrame", (data: unknown) => got.push(data));
  await page.setContent(`<p>Around</p><iframe id="card" sandbox="allow-scripts" width="600" height="400"></iframe>`);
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
    { html: `<script>${pageCommentsScript({ host: "parent" })}</script>${REPORT}` },
  );
  const host = new Host((message) =>
    page.evaluate(
      (message) => document.querySelector<HTMLIFrameElement>("#card")?.contentWindow?.postMessage(message, "*"),
      pageCommentsPost(message),
    ),
  );
  const poll = () => {
    host.got.push(...got.splice(0).flatMap(readPageMessages));
    return host;
  };
  await expect.poll(() => poll().all("ready").length).toBe(1);

  const frame = page.frameLocator("#card");
  await frame.locator("#second").click({ clickCount: 3 });
  await expect.poll(() => poll().selection?.text).toBe("Check the drip lines twice.");
  expect(host.selection?.heading).toBe("Spring yield");
  expect(host.selection?.place.view).toEqual({ width: 600, height: 400 });
  const anchor = selectedAnchor(host);

  // A script in the frame that plays the host is not heard.
  const inside = page.frames().find((one) => one.parentFrame() !== null);
  await inside?.evaluate((message) => {
    postMessage(message, "*");
    dispatchEvent(new MessageEvent("message", { data: message, source: parent }));
  }, pageCommentsPost({ type: "marks", marks: [{ id: "forged", anchor, look: "comment" }] }));
  await host.mark({ real: anchor });
  await expect.poll(() => poll().found).toEqual({ real: true });
  await shot(page, "frame");
  expect(host.all("marks")).toHaveLength(1);

  await frame.locator("#title").click();
  await expect.poll(() => poll().selection).toBeNull();
  await frame.locator("#second").click({ position: { x: 5, y: 10 } });
  await expect.poll(() => poll().all("click")).toEqual([{ type: "click", id: "real" }]);
  await host.send({ type: "stop" });
  await expect.poll(() => inside?.evaluate(() => CSS.highlights.size)).toBe(0);
});
