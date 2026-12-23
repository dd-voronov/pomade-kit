// Browser pages against the fake host: the backend over the real socket, frames in memory.

import { mkdtempSync, rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { connectSocket } from "../node/socket.js";
import type { BrowserAnswer, BrowserFact, BrowserOp, BrowserOpInput, BrowsersRunParams, BrowserWake, OpenBrowserFact } from "../protocol/index.js";
import { connect, type HostClient } from "../sdk/index.js";
import { createFakeHost, type FakeHost, type FakeHostOptions, type FrameOptions } from "./index.js";
import { serveFakeHost, type FakeSocket } from "./node/index.js";

const EVENTS = ["browsers.changed", "browsers.returned", "browsers.slotFree", "browsers.unanswered"] as const;
const MANIFEST = {
  id: "quiz-lab",
  name: "QuizLab",
  version: "0.1.0",
  hostApi: 0,
  capabilities: ["files.read", "tabs.open"],
  events: { subscribe: [...EVENTS] },
  screens: { main: { title: "Main" } },
  backend: { entry: "backend/main.mjs", mode: "with-pomade" },
  commands: [{ name: "quiz-lab", entry: "cli/main.mjs" }],
  browsers: { command: "quiz-browser" },
};
const ROOT = "/fake/workspace";
const TASK = "Apps/quiz-lab/engine/g1/.pomade";
const COPY = `${ROOT}/${TASK}/worktrees/tasks/shop`;
const EVIDENCE = `${ROOT}/${TASK}/data/crewmates/t1/evidence`;
const SHOP = "https://shop.example.com/cart?user=nora#top";
const LOCAL = "http://localhost:5173/";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function host(options: FakeHostOptions = {}): FakeHost {
  return createFakeHost({
    manifest: MANIFEST,
    files: {
      [`${TASK}/worktrees/tasks/shop/img/logo.png`]: "logo",
      [`${TASK}/worktrees/tasks/shop/.git/config`]: "secret",
      ".pomade/state/x.json": "{}",
      ".pomade/worktrees/shop/fix/a.png": "a",
      "Projects/shop/readme.md": "shop",
    },
    projects: [{ id: "shop", name: "Candle shop", root: "Projects/shop" }],
    ...options,
  });
}

async function frame(fake: FakeHost, open: FrameOptions = { surface: "screen" }): Promise<HostClient> {
  const r = await connect({ transport: fake.createTransport(open), keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  return r.host;
}

interface Backend {
  host: HostClient;
  /** Every event, in order, with the call answers a test adds. */
  heard: unknown[];
  run<Op extends BrowserOp>(op: Op, input: BrowserOpInput[Op], more?: Partial<BrowsersRunParams>): Promise<BrowserAnswer>;
}

async function listen(client: HostClient): Promise<Backend> {
  const heard: unknown[] = [];
  for (const name of EVENTS) await client.events.subscribe(name, (payload) => heard.push([name, payload]));
  return {
    host: client,
    heard,
    run: (op, input, more) => client.browsers.run({ key: "t1", title: "Discount code", projectId: "shop", saveTo: EVIDENCE, uploadFrom: COPY, op, input, ...more } as BrowsersRunParams),
  };
}

/** A backend in memory. */
const backend = async (fake: FakeHost): Promise<Backend> => listen(await frame(fake, { surface: "backend" }));

async function serve(fake: FakeHost): Promise<FakeSocket> {
  const userData = mkdtempSync("/tmp/pk-pages-");
  cleanups.push(() => rmSync(userData, { recursive: true, force: true }));
  const server = await serveFakeHost(fake, { userData });
  cleanups.push(() => server.close());
  return server;
}

async function socket(server: FakeSocket, role: "backend" | "command" = "backend"): Promise<HostClient> {
  const r = await connectSocket({ env: server.env(role), timeoutMs: 2000 });
  if (r.status !== "connected") throw new Error(r.status);
  cleanups.push(() => r.host.close());
  return r.host;
}

const openFact = (fake: FakeHost, key = "t1"): OpenBrowserFact => {
  const fact = fake.browsers.facts.find((f) => f.key === key);
  if (fact?.state !== "open") throw new Error(`${key} is ${fact?.state ?? "unknown"}`);
  return fact;
};
const HELP = { key: "t1", site: "shop.example.com", reason: "Sign in to see the order", after: "Read the order's number" };
const refOf = (answer: BrowserAnswer, name: string): string => new RegExp(`"${name}" \\[(g\\d+:e\\d+)\\]`).exec(answer.text)![1]!;
const wakesOf = (b: Backend, name: string): unknown[] => b.heard.filter((h) => (h as [string])[0] === name).map((h) => (h as [string, unknown])[1]);

describe("permission and older sides", () => {
  it("without the manifest's key every call, the tab and the popup item are capability-denied", async () => {
    const { browsers: _browsers, ...manifest } = MANIFEST;
    const fake = host({ manifest });
    const b = await backend(fake);
    await expect(b.host.browsers.list()).rejects.toMatchObject({ code: "capability-denied" });
    await expect(b.run("navigate", { url: SHOP })).rejects.toMatchObject({ code: "capability-denied" });
    await expect(b.host.tabs.openBrowser({ key: "t1" })).rejects.toMatchObject({ code: "capability-denied" });
    const screen = await frame(fake);
    await expect(screen.popups.open({ main: { kind: "browser", key: "t1" } })).rejects.toMatchObject({ code: "capability-denied" });
  });

  it("an older Pomade: list is unknown-method, the events subscribe and stay silent, the popup item is invalid-params", async () => {
    const fake = host({ browsers: false });
    const b = await backend(fake);
    await expect(b.host.browsers.list()).rejects.toMatchObject({ code: "unknown-method" });
    await expect(b.host.tabs.openBrowser({ key: "t1" })).rejects.toMatchObject({ code: "unknown-method" });
    const screen = await frame(fake);
    await expect(screen.popups.open({ main: { kind: "browser", key: "t1" } })).rejects.toMatchObject({ code: "invalid-params" });
    await screen.popups.open({ main: { kind: "card", key: "t1" } });
    expect(b.heard).toEqual([]);
  });

  it("the backend drives, a frame hands over, a command only reads", async () => {
    const fake = host();
    const b = await listen(await socket(await serve(fake)));
    await b.run("navigate", { url: SHOP });
    const { handle } = openFact(fake);
    const screen = await frame(fake);
    const params: BrowsersRunParams = { key: "t1", title: "x", saveTo: EVIDENCE, op: "pages", input: {} };
    const denied = { code: "capability-denied" };
    await expect(screen.browsers.run(params)).rejects.toMatchObject(denied);
    await expect(screen.browsers.request(HELP)).rejects.toMatchObject(denied);
    await expect(screen.browsers.turn("t1", true)).rejects.toMatchObject(denied);
    await expect(screen.browsers.stop("t1")).rejects.toMatchObject(denied);
    await expect(screen.browsers.close("t1")).rejects.toMatchObject(denied);
    await expect(screen.browsers.heard([])).rejects.toMatchObject(denied);
    await expect(b.host.browsers.take("t1", handle)).rejects.toMatchObject(denied);
    await expect(b.host.browsers.useSignIn({ key: "t1", handle, site: "example.com" })).rejects.toMatchObject(denied);
    expect((await screen.browsers.list()).browsers).toHaveLength(1);
    expect(await screen.browsers.get("t1")).toEqual(openFact(fake));
    expect(await screen.browsers.get("t2")).toBeNull();
    const hidden = await frame(fake, { surface: "panel", hidden: true });
    await expect(hidden.browsers.take("t1", handle)).rejects.toMatchObject({ code: "invalid-params" });
    await expect(hidden.browsers.useSignIn({ key: "t1", handle, site: "example.com" })).rejects.toMatchObject({ code: "invalid-params" });
  });
});

describe("browsers.run", () => {
  it("opens, reads, acts and answers in words with the manifest's command, never with typed text in the fact", async () => {
    const fake = host();
    const b = await backend(fake);
    const opened = await b.run("navigate", { url: SHOP });
    expect(opened).toMatchObject({ page: { title: "shop.example.com", url: SHOP, refs: "g1", controls: 4, errors: 0 } });
    expect(opened.refused).toBeUndefined();
    const set = await b.run("act", { action: "set", ref: refOf(opened, "Email"), text: "nora@example.com" });
    expect(set.text).toContain('"nora@example.com"');
    expect(openFact(fake)).toMatchObject({ did: 'typed into "Email"', site: "shop.example.com", url: SHOP, watched: false });
    expect(JSON.stringify(fake.browsers.facts)).not.toContain("nora@");
    expect(fake.browsers.headerOf("t1")).toEqual({ project: "Candle shop", title: "Discount code" });
    await b.run("inspect", {}, { title: "Free shipping" });
    expect(fake.browsers.headerOf("t1").title).toBe("Free shipping");
    expect(fake.browsers.turns).toEqual(["t1"]);
    await b.host.browsers.turn("t1", false);
    expect(fake.browsers.turns).toEqual([]);
  });

  it("two pages, the history, the lists", async () => {
    const fake = host({
      browsers: {
        pages: {
          [LOCAL]: {
            title: "Shop",
            controls: [{ role: "link", name: "Help", opensPage: "https://help.example.com/" }],
            console: [{ level: "error", text: "x".repeat(400) }, { level: "log", text: "ready" }],
            network: [{ method: "GET", url: "/api", type: "fetch", result: "404" }],
          },
        },
      },
    });
    const b = await backend(fake);
    const opened = await b.run("navigate", { url: LOCAL });
    expect(opened.page?.errors).toBe(1);
    expect((await b.run("inspect", { show: "console" })).diagnostics).toMatchObject({ total: 2, counts: { error: 1, log: 1 }, rows: [{ level: "error", text: "x".repeat(300) }, { text: "ready" }] });
    expect((await b.run("inspect", { show: "network" })).diagnostics).toMatchObject({ show: "network", total: 1 });
    const second = await b.run("act", { action: "click", ref: refOf(opened, "Help") });
    expect(second.page).toMatchObject({ title: "help.example.com", page: { place: 2, of: 2 } });
    expect(openFact(fake)).toMatchObject({ page: 2, pages: [{ site: "localhost:5173" }, { site: "help.example.com" }] });
    expect((await b.run("pages", {})).pages).toEqual([
      { place: 1, title: "Shop", url: LOCAL, current: false },
      { place: 2, title: "help.example.com", url: "https://help.example.com/", current: true },
    ]);
    expect(await b.run("close", { page: 1 })).toMatchObject({ refused: "refused", reason: "other" });
    expect(await b.run("close", { page: 2 })).toMatchObject({ page: { title: "Shop" } });
    expect(openFact(fake).pages).toBeUndefined();
    await b.run("navigate", { url: SHOP });
    expect((await b.run("navigate", { go: "back" })).page?.url).toBe(LOCAL);
    expect((await b.run("navigate", { go: "forward" })).page?.url).toBe(SHOP);
  });

  it("a long page comes in windows; a full read ends below the socket's limit", async () => {
    const text = Array.from({ length: 30_000 }, (_, i) => `line ${i + 1} ${"x".repeat(60)}`);
    const fake = host({ browsers: { pages: { [SHOP]: { title: "Long", text } } } });
    const b = await listen(await socket(await serve(fake)));
    const top = await b.run("navigate", { url: SHOP });
    expect(top.body!.length).toBeLessThanOrEqual(20_000);
    const from = Number(/--from (\d+)/.exec(top.next![0]!)![1]);
    expect(top.next).toEqual([`\`quiz-browser snapshot --from ${from}\``]);
    expect((await b.run("inspect", { from })).body).toMatch(new RegExp(`^line ${from} `));
    expect((await b.run("inspect", { find: "line 12" })).body!.length).toBeLessThanOrEqual(6_000);
    const full = await b.run("inspect", { full: true });
    expect(full.text.length).toBeLessThanOrEqual(1_000_000);
    expect(full.body!.length).toBeGreaterThan(900_000);
    expect(full.next).toHaveLength(1);
  });

  it("a page that does not load is an answer; a private, plain or odd address is refused", async () => {
    const b = await backend(host());
    for (const url of ["http://example.com/", "https://192.168.1.4/", "https://nas.local/", "file:///etc/hosts", "nonsense"]) {
      expect(await b.run("navigate", { url })).toMatchObject({ refused: "refused", reason: "address" });
    }
    const fake = host();
    fake.browsers.silence("localhost:5173", true);
    const answer = await (await backend(fake)).run("navigate", { url: LOCAL });
    expect(answer.refused).toBeUndefined();
    expect(answer.text).toContain("did not load");
  });

  it("a wrong ask is `invalid`, a wrong call rejects", async () => {
    const fake = host();
    const b = await backend(fake);
    expect(await b.run("navigate", { url: LOCAL, start: "npm run dev" } as never)).toEqual({ refused: "invalid", text: expect.stringContaining("starts no server") as string });
    expect(fake.browsers.facts).toEqual([]);
    await expect(b.run("navigate", { url: 1 } as never)).rejects.toMatchObject({ code: "invalid-params" });
    await expect(b.run("pages", {}, { projectId: "nope" })).rejects.toMatchObject({ code: "not-found" });
  });

  it("without a browser, and after a stop, the words say why", async () => {
    const fake = host();
    const b = await backend(fake);
    expect(await b.run("inspect", {})).toMatchObject({ refused: "refused", reason: "no-browser", text: expect.stringContaining("`quiz-browser open <url>`") as string });
    await b.run("navigate", { url: SHOP });
    expect((await b.run("close", {})).refused).toBeUndefined();
    expect(fake.browsers.facts).toMatchObject([{ state: "stopped", stopped: "agent", site: "shop.example.com" }]);
    await b.run("navigate", { url: SHOP });
    fake.browsers.idle("t1");
    expect((await b.run("pages", {})).text).toContain("not used for half an hour");
  });

  it("stale refs: after a move, a return and in a later browser", async () => {
    const fake = host();
    const b = await backend(fake);
    const click = (ref: string) => b.run("act", { action: "click", ref });
    const first = refOf(await b.run("navigate", { url: SHOP }), "More");
    const second = refOf(await click(first), "More");
    expect(await click(first)).toMatchObject({ reason: "stale-ref", text: expect.stringContaining("moved on") as string });
    await fake.browsers.takeControl("t1");
    fake.browsers.returnControl("t1");
    expect(await click(second)).toMatchObject({ reason: "stale-ref", text: expect.stringContaining("the user had the page") as string });
    const third = refOf(await b.run("inspect", {}), "More");
    await b.host.browsers.stop("t1");
    await b.run("navigate", { url: SHOP });
    expect(await click(third)).toMatchObject({ reason: "stale-ref", text: expect.stringContaining("earlier browser") as string });
    expect(await click("g99:e1")).toMatchObject({ reason: "stale-ref" });
  });
});

describe("time", () => {
  it("one step at a time per key, in order; other keys go on", async () => {
    const fake = host();
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const release = fake.browsers.holdSteps("t1");
    const order: string[] = [];
    const first = b.run("inspect", {}).then(() => order.push("first"));
    const second = b.run("pages", {}).then(() => order.push("second"));
    await b.run("navigate", { url: LOCAL }, { key: "t2" }).then(() => order.push("other"));
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["other", "first", "second"]);
  });

  it("a step past its time is `timeout`, one behind it `busy`", async () => {
    const fake = host({ browsers: { times: { step: 120, queue: 40 } } });
    const b = await backend(fake);
    fake.browsers.holdSteps("t1");
    const step = b.run("navigate", { url: SHOP });
    expect(await b.run("inspect", {})).toMatchObject({ refused: "refused", reason: "busy" });
    expect(await step).toMatchObject({ refused: "refused", reason: "timeout" });
    // The step took effect all the same.
    expect(openFact(fake).site).toBe("shop.example.com");
  });

  it("a waiting step ends with its connection, and is not done later", async () => {
    const fake = host();
    const server = await serve(fake);
    const b = await listen(await socket(server));
    await b.run("navigate", { url: SHOP });
    const release = fake.browsers.holdSteps("t1");
    const lost = [b.run("inspect", {}), b.run("navigate", { url: LOCAL })].map((p) => expect(p).rejects.toThrow("closed"));
    await expect.poll(() => openFact(fake).did).toBe("read the page");
    b.host.close();
    await Promise.all(lost);
    await expect.poll(() => server.clients().length).toBe(0);
    release();
    const again = await listen(await socket(server));
    expect((await again.run("pages", {})).pages).toMatchObject([{ url: SHOP }]);
  });
});

describe("places", () => {
  it("full, then every waiting key is woken once at a stop; the wake goes when the key opens", async () => {
    const fake = host({ browsers: { places: 1 } });
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    for (const key of ["t2", "t3", "t2"]) expect(await b.run("navigate", { url: SHOP }, { key })).toMatchObject({ refused: "refused", reason: "full" });
    expect(fake.browsers.facts).toHaveLength(1);
    await b.host.browsers.stop("t1");
    expect(wakesOf(b, "browsers.slotFree")).toMatchObject([{ key: "t2" }, { key: "t3" }]);
    await b.run("navigate", { url: SHOP }, { key: "t2" });
    expect((await b.host.browsers.list()).wakes).toMatchObject([{ event: "slotFree", key: "t3" }]);
    // Refused again: it waits for the next stop, and the wake it acted on is gone.
    expect((await b.run("navigate", { url: SHOP }, { key: "t3" })).reason).toBe("full");
    expect(fake.browsers.wakes).toEqual([]);
    await b.host.browsers.close("t2");
    expect(fake.browsers.wakes).toMatchObject([{ event: "slotFree", key: "t3" }]);
    await b.host.browsers.close("t3");
    expect(fake.browsers.wakes).toEqual([]);
  });
});

describe("folders", () => {
  it("pictures go below `.pomade` folders of the app's own folder, and into its state folder", async () => {
    const fake = host();
    const server = await serve(fake);
    const b = await listen(await socket(server));
    await b.run("navigate", { url: SHOP });
    const shot = await b.run("capture", { name: "The cart.png" });
    expect(shot.picture).toEqual({ path: `${EVIDENCE}/the-cart.png`, width: 1280, height: 800, what: "the visible page" });
    expect(fake.readFile(`${TASK}/data/crewmates/t1/evidence/the-cart.png`)).toBe("a picture");
    fake.browsers.download("t1", "order.pdf");
    expect((await b.run("inspect", {})).body).toContain(`${EVIDENCE}/downloads/order.pdf`);
    expect((await b.run("inspect", {})).body).not.toContain("order.pdf");
    const state = await b.run("capture", { fullPage: true }, { saveTo: `${server.appState}/t1` });
    expect(state.picture?.path.startsWith(`${server.appState}/t1/`)).toBe(true);
  });

  it("refuses folders the app may not use, links that lead there included", async () => {
    const fake = host();
    fake.symlink("Apps/quiz-lab/out", "Projects/shop");
    fake.symlink("Projects/state", ".pomade/state");
    const b = await backend(fake);
    const saveTo = (path: string) => b.run("pages", {}, { saveTo: path });
    const uploadFrom = (path: string) => b.run("pages", {}, { uploadFrom: path });
    for (const path of [`${ROOT}/Projects/shop`, `${ROOT}/.pomade/x`, "/tmp/x", `${ROOT}/Apps/quiz-lab/out/pictures`]) {
      await expect(saveTo(path)).rejects.toMatchObject({ code: "capability-denied" });
    }
    await expect(uploadFrom(`${ROOT}/.pomade/state`)).rejects.toMatchObject({ code: "capability-denied" });
    await expect(uploadFrom(`${ROOT}/Projects/state`)).rejects.toMatchObject({ code: "capability-denied" });
    await expect(uploadFrom("/tmp/x")).rejects.toMatchObject({ code: "outside-workspace" });
    await expect(uploadFrom(`${ROOT}/Projects/none`)).rejects.toMatchObject({ code: "not-found" });
    await expect(uploadFrom(`${ROOT}/Projects/shop/readme.md`)).rejects.toMatchObject({ code: "io-error" });
    expect((await uploadFrom(`${ROOT}/.pomade/worktrees/shop/fix`)).reason).toBe("no-browser");
    const noRead = await backend(host({ manifest: { ...MANIFEST, capabilities: [] } }));
    await expect(noRead.run("pages", {}, { uploadFrom: `${ROOT}/Projects/shop` })).rejects.toMatchObject({ code: "capability-denied" });
    expect((await noRead.run("pages", {})).reason).toBe("no-browser");
  });

  it("uploads only from the working copy, and only after the page asked", async () => {
    const fake = host();
    fake.symlink(`${TASK}/worktrees/tasks/shop/out.md`, "Projects/shop/readme.md");
    const b = await backend(fake);
    const upload = (files: string[], more?: Partial<BrowsersRunParams>) => b.run("act", { action: "upload", files }, more);
    const page = await b.run("navigate", { url: SHOP });
    expect(await upload(["img/logo.png"])).toMatchObject({ refused: "refused", reason: "other", text: expect.stringContaining("has not asked") as string });
    await b.run("act", { action: "click", ref: refOf(page, "Choose file") });
    for (const file of [".git/config", "out.md", "../../../data", "none.png", `${ROOT}/Projects/shop/readme.md`]) {
      expect(await upload([file])).toMatchObject({ refused: "refused", reason: "other" });
    }
    expect(await upload(["img/logo.png", "img/logo.png"])).toMatchObject({ refused: "invalid" });
    const { uploads } = fake.browsers;
    expect(uploads).toEqual([]);
    await upload(["img/logo.png"]);
    expect(uploads).toEqual([`${COPY}/img/logo.png`]);
  });
});

describe("asking for help", () => {
  it("pauses after the running step, holds the agent, and is withdrawn by `close`", async () => {
    const fake = host();
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const release = fake.browsers.holdSteps("t1");
    const step = b.run("inspect", {});
    let answered = false;
    const asked = b.host.browsers.request(HELP).then((r) => ((answered = true), r));
    await expect.poll(() => openFact(fake).control).toBe("waiting");
    expect(answered).toBe(false);
    release();
    await step;
    expect(await asked).toEqual({ paused: true, handle: openFact(fake).handle });
    expect(openFact(fake).request).toEqual({ reason: HELP.reason, after: HELP.after });
    expect(await b.run("inspect", {})).toMatchObject({ refused: "refused", reason: "held", held: "waiting" });
    // A second request replaces the words.
    await b.host.browsers.request({ ...HELP, reason: "Pay", signIn: true });
    expect(openFact(fake).request).toEqual({ reason: "Pay", after: HELP.after, signIn: true });
    expect((await b.run("close", { withdraw: true })).refused).toBeUndefined();
    expect(openFact(fake).control).toBeUndefined();
    expect(await b.run("close", { withdraw: true })).toMatchObject({ reason: "other" });
    expect(wakesOf(b, "browsers.returned")).toEqual([]);
  });

  it("is refused without a browser, on another site and while the user has the page; over 200 characters it rejects", async () => {
    const fake = host();
    const b = await backend(fake);
    expect(await b.host.browsers.request(HELP)).toMatchObject({ paused: false, reason: "no-browser" });
    await b.run("navigate", { url: SHOP });
    expect(await b.host.browsers.request({ ...HELP, site: "example.org" })).toMatchObject({ paused: false, reason: "site", text: expect.stringContaining("shop.example.com") as string });
    expect(openFact(fake).control).toBeUndefined();
    await expect(b.host.browsers.request({ ...HELP, reason: "x".repeat(201) })).rejects.toMatchObject({ code: "invalid-params" });
    await fake.browsers.takeControl("t1");
    expect(await b.host.browsers.request(HELP)).toMatchObject({ paused: false, reason: "held" });
  });
});

describe("control", () => {
  it("a card's take shows the page beside it, waits for the step, and the fact stands still until the return", async () => {
    const fake = host({ browsers: { signIns: ["example.com"] } });
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const asked = await b.host.browsers.request(HELP);
    if (!asked.paused) throw new Error(asked.text);
    const screen = await frame(fake);
    await screen.popups.open({ main: { kind: "card", key: "t1" } });
    const before = openFact(fake);
    expect(before.offer).toEqual({ site: "example.com" });
    expect(await screen.browsers.take("t1", asked.handle)).toEqual({ taken: true });
    expect(fake.screenPopups()).toMatchObject({ main: { kind: "card" }, beside: [{ kind: "browser", key: "t1" }] });
    const { offer: _offer, ...still } = before;
    const held = { ...still, control: "user", watched: true };
    expect(openFact(fake)).toEqual(held);
    fake.browsers.userGoes("t1", "https://shop.example.com/search?q=private");
    expect(openFact(fake)).toEqual(held);
    expect(await screen.browsers.take("t1", asked.handle)).toEqual({ taken: true });
    expect(await b.run("close", {})).toMatchObject({ reason: "held", held: "user" });
    fake.browsers.returnControl("t1");
    await expect.poll(() => wakesOf(b, "browsers.returned")).toEqual([{ id: expect.any(String) as string, key: "t1", handle: asked.handle, site: "shop.example.com", after: HELP.after }]);
    expect(openFact(fake)).toMatchObject({ url: "https://shop.example.com/search", offer: { site: "example.com" } });
    expect(openFact(fake).control).toBeUndefined();
    expect(JSON.stringify(b.heard)).not.toContain("private");
    expect(await b.run("capture", {})).toMatchObject({ refused: "refused", reason: "other" });
    expect((await b.run("capture", { reason: "The report" })).picture).toBeDefined();
  });

  it("take needs no request, only the handle; `taking` shows while a step ends", async () => {
    const fake = host();
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const release = fake.browsers.holdSteps("t1");
    const step = b.run("inspect", {});
    const tab = await frame(fake, { surface: "panel" });
    const taken = tab.browsers.take("t1", openFact(fake).handle);
    await expect.poll(() => openFact(fake).control).toBe("taking");
    expect(await Promise.race([taken, new Promise((r) => setTimeout(() => r("waits"), 20))])).toBe("waits");
    release();
    expect(await taken).toEqual({ taken: true });
    expect((await step).refused).toBeUndefined();
    expect(fake.browsers.tabs).toEqual([{ key: "t1", projectId: "shop" }]);
    expect(fake.activeProject.id).toBe("shop");
    fake.browsers.returnControl("t1");
    expect(fake.browsers.wakes).toMatchObject([{ event: "returned", key: "t1" }]);
    expect(fake.browsers.wakes[0]).not.toHaveProperty("after");
  });

  it("a browser that is gone is never replaced by the key's newer one", async () => {
    const fake = host();
    const b = await backend(fake);
    const screen = await frame(fake);
    await b.run("navigate", { url: SHOP });
    const { handle } = openFact(fake);
    await b.host.browsers.stop("t1");
    expect(await screen.browsers.take("t1", handle)).toEqual({ taken: false, reason: "stopped" });
    await b.run("navigate", { url: SHOP });
    expect(await screen.browsers.take("t1", handle)).toEqual({ taken: false, reason: "stopped" });
    expect(await screen.browsers.useSignIn({ key: "t1", handle, site: "example.com" })).toMatchObject({ used: false, reason: "stopped" });
    expect(openFact(fake).control).toBeUndefined();
    expect(fake.screenPopups().main).toBeNull();
    await b.host.browsers.close("t1");
    await b.run("navigate", { url: SHOP });
    expect(await screen.browsers.take("t1", handle)).toEqual({ taken: false, reason: "stopped" });
  });

  it("the browser ends while the agent waits or the user has it: `returned` with `cancelled`; the app's own stop says nothing", async () => {
    const fake = host();
    const b = await backend(fake);
    const wait = async (): Promise<void> => {
      await b.run("navigate", { url: SHOP });
      await b.host.browsers.request(HELP);
    };
    await wait();
    fake.browsers.stopPage("t1");
    await wait();
    await fake.browsers.takeControl("t1");
    fake.browsers.crash("t1");
    await wait();
    await b.host.browsers.stop("t1");
    await wait();
    await b.run("close", {});
    expect(fake.browsers.wakes).toMatchObject([{ event: "returned", cancelled: true, after: HELP.after }, { event: "returned", cancelled: true }]);
    expect(fake.browsers.wakes).toHaveLength(2);
  });
});

describe("kept sign-ins", () => {
  const asked = async (b: Backend, more = {}) => {
    const r = await b.host.browsers.request({ ...HELP, ...more });
    if (!r.paused) throw new Error(r.text);
    return { key: HELP.key, handle: r.handle, site: "example.com" };
  };

  it("the user lets the waiting browser use one: `returned` with `saved`; a failure shows on a later browser's offer", async () => {
    const fake = host({ browsers: { signIns: ["example.com"] } });
    const b = await backend(fake);
    const screen = await frame(fake);
    await b.run("navigate", { url: SHOP });
    expect(await screen.browsers.useSignIn({ key: "t1", handle: openFact(fake).handle, site: "example.com" })).toMatchObject({ used: false, reason: "not-waiting" });
    const press = await asked(b, { signInFailed: true });
    expect(await b.host.browsers.request({ ...HELP, signInFailed: true })).toMatchObject({ paused: true, marked: false });
    expect(await screen.browsers.useSignIn({ ...press, site: "example.org" })).toMatchObject({ used: false, reason: "no-sign-in" });
    fake.browsers.silence("shop.example.com", true);
    expect(await screen.browsers.useSignIn(press)).toMatchObject({ used: false, reason: "failed" });
    expect(openFact(fake).control).toBe("waiting");
    fake.browsers.silence("shop.example.com", false);
    expect(await screen.browsers.useSignIn(press)).toEqual({ used: true });
    expect(fake.browsers.wakes).toMatchObject([{ event: "returned", saved: true, kept: "example.com", site: "shop.example.com", after: HELP.after }]);
    expect(openFact(fake)).toMatchObject({ url: "https://shop.example.com/cart", watched: true });
    expect(openFact(fake).offer).toBeUndefined();
    expect((await b.run("inspect", {})).page?.signedIn).toBe(true);

    expect(await b.host.browsers.request({ ...HELP, signInFailed: true })).toMatchObject({ paused: true, marked: true });
    // This browser may use it already, so nothing is offered here; another browser's offer says that it failed.
    expect(openFact(fake).offer).toBeUndefined();
    await b.run("navigate", { url: SHOP }, { key: "t2" });
    expect(openFact(fake, "t2").offer).toEqual({ site: "example.com", failed: true });
    fake.browsers.keepSignIn("example.com");
    expect(openFact(fake, "t2").offer).toEqual({ site: "example.com" });
    // What the agent hears never names a kept site.
    expect(JSON.stringify(await b.run("inspect", {}, { key: "t2" }))).not.toContain('"offer"');
  });
});

describe("events", () => {
  it("`changed` comes before the answer that caused it and before a wake of its key, whatever the rate", async () => {
    const fake = host({ browsers: { times: { changed: 60_000 }, signIns: ["example.com"] } });
    const b = await backend(fake);
    const screen = await frame(fake);
    const facts = (): (BrowserFact | null)[] => wakesOf(b, "browsers.changed").map((p) => (p as { browser: BrowserFact | null }).browser);
    const upToDate = (): void => expect(facts().at(-1)).toEqual(fake.browsers.facts[0] ?? null);
    await b.run("navigate", { url: SHOP });
    upToDate();
    await b.run("inspect", {});
    upToDate();
    const r = await b.host.browsers.request(HELP);
    upToDate();
    expect(facts().at(-1)).toMatchObject({ control: "waiting" });
    if (!r.paused) throw new Error(r.text);
    // Frame calls answer on another connection: the events are out before it.
    await screen.browsers.useSignIn({ key: "t1", handle: r.handle, site: "example.com" });
    await expect.poll(() => wakesOf(b, "browsers.returned")).toHaveLength(1);
    expect(b.heard.slice(-2)).toMatchObject([["browsers.changed", { browser: { watched: true } }], ["browsers.returned", { saved: true }]]);
    await screen.browsers.take("t1", r.handle);
    await expect.poll(() => (facts().at(-1) as OpenBrowserFact).control).toBe("user");
    fake.browsers.returnControl("t1");
    await expect.poll(() => wakesOf(b, "browsers.returned")).toHaveLength(2);
    expect(b.heard.at(-2)).toMatchObject(["browsers.changed", { browser: { state: "open" } }]);
    expect((b.heard.at(-2) as [string, { browser: object }])[1].browser).not.toHaveProperty("control");
    await b.host.browsers.stop("t1");
    upToDate();
    await b.host.browsers.close("t1");
    expect(facts().at(-1)).toBeNull();
  });

  it("between calls `changed` keeps its distance, and the last state always comes", async () => {
    const fake = host({ browsers: { times: { changed: 80 } } });
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const before = wakesOf(b, "browsers.changed").length;
    for (const on of [true, false, true, false, true]) fake.browsers.watch("t1", on);
    await expect.poll(() => (wakesOf(b, "browsers.changed").at(-1) as { browser: OpenBrowserFact }).browser.watched).toBe(true);
    expect(wakesOf(b, "browsers.changed").length - before).toBeLessThanOrEqual(2);
  });

  it("`unanswered` once per outage, when the user looks; gone once it answers", async () => {
    const fake = host();
    const b = await backend(fake);
    await b.run("navigate", { url: `${LOCAL}cart?a=1` });
    fake.browsers.silence("localhost:5173", true);
    expect(fake.browsers.wakes).toEqual([]);
    for (const on of [true, false, true]) fake.browsers.watch("t1", on);
    await expect.poll(() => wakesOf(b, "browsers.unanswered")).toMatchObject([{ key: "t1", site: "localhost:5173", url: `${LOCAL}cart` }]);
    expect(fake.browsers.wakes).toHaveLength(1);
    fake.browsers.silence("localhost:5173", false);
    expect(fake.browsers.wakes).toEqual([]);
    // Open again on a page whose server is gone.
    await b.host.browsers.stop("t1");
    fake.browsers.silence("localhost:5173", true);
    fake.browsers.openAgain("t1");
    expect(fake.browsers.wakes).toMatchObject([{ event: "unanswered" }]);
    await b.host.browsers.stop("t1");
    expect(fake.browsers.wakes).toEqual([]);
  });
});

describe("neither lost nor doubled", () => {
  it.each<[BrowserWake["event"], (fake: FakeHost) => void]>([
    ["returned", (fake) => fake.browsers.returnControl("t1")],
    ["slotFree", (fake) => fake.browsers.stopPage("t2")],
    ["unanswered", (fake) => fake.browsers.watch("t3", true)],
  ])("%s while the backend is away waits in `list` until it is heard", async (event, happens) => {
    const fake = host({ browsers: { places: 3 } });
    const server = await serve(fake);
    const b = await listen(await socket(server));
    await b.run("navigate", { url: SHOP });
    await b.run("navigate", { url: SHOP }, { key: "t2" });
    await b.run("navigate", { url: LOCAL }, { key: "t3" });
    await b.run("navigate", { url: SHOP }, { key: "t4" });
    fake.browsers.silence("localhost:5173", true);
    await fake.browsers.takeControl("t1");
    b.host.close();
    await expect.poll(() => server.clients().length).toBe(0);
    happens(fake);

    const again = await listen(await socket(server));
    const { browsers, wakes } = await again.host.browsers.list();
    expect(browsers.map((f) => f.key)).toEqual(["t1", "t2", "t3"]);
    expect(wakes.map((w) => w.event)).toEqual([event]);
    // The app died before `heard`: the same wake once more, with the same id; as an event it never comes again.
    again.host.close();
    const third = await listen(await socket(server));
    expect((await third.host.browsers.list()).wakes).toEqual(wakes);
    await third.host.browsers.heard([wakes[0]!.id, "unknown"]);
    expect((await third.host.browsers.list()).wakes).toEqual([]);
    expect([...again.heard, ...third.heard].filter((h) => (h as [string])[0] !== "browsers.changed")).toEqual([]);
  });
});

describe("life", () => {
  it("a backend that comes back in time finds its browsers; one that stays away loses them, but not a page the user has", async () => {
    const fake = host({ browsers: { times: { grace: 150 } } });
    const server = await serve(fake);
    let b = await listen(await socket(server));
    for (const key of ["t1", "t2", "t3"]) await b.run("navigate", { url: SHOP }, { key });
    await b.host.browsers.request({ ...HELP, key: "t2" });
    await fake.browsers.takeControl("t3");
    const before = fake.browsers.facts;
    b.host.close();
    await expect.poll(() => server.clients().length).toBe(0);
    expect(fake.browsers.turns).toEqual([]);
    b = await listen(await socket(server));
    expect((await b.host.browsers.list()).browsers).toEqual(before);
    await new Promise((r) => setTimeout(r, 200));
    expect(fake.browsers.facts.map((f) => f.state)).toEqual(["open", "open", "open"]);

    b.host.close();
    await expect.poll(() => fake.browsers.facts).toMatchObject([{ stopped: "app" }, { stopped: "app" }, { state: "open", control: "user" }]);
    expect(fake.browsers.wakes).toMatchObject([{ event: "returned", key: "t2", cancelled: true }]);
    fake.browsers.returnControl("t3");
    expect(fake.browsers.facts[2]).toMatchObject({ state: "stopped", stopped: "app" });
    expect(fake.browsers.wakes.at(-1)).toMatchObject({ event: "returned", key: "t3" });
    expect(fake.browsers.wakes.at(-1)).not.toHaveProperty("cancelled");
  });

  it("Pomade quits: `quit` with the old handle, no wake even while held, and take says `quit`", async () => {
    const fake = host();
    const server = await serve(fake);
    let b = await listen(await socket(server));
    await b.run("navigate", { url: SHOP });
    await b.run("navigate", { url: SHOP }, { key: "t2" });
    await fake.browsers.takeControl("t2");
    fake.browsers.returnControl("t2");
    await b.host.browsers.request(HELP);
    const { handle } = openFact(fake);
    b.host.close();
    await expect.poll(() => server.clients().length).toBe(0);
    fake.browsers.restartPomade();
    b = await listen(await socket(server));
    const { browsers, wakes } = await b.host.browsers.list();
    expect(browsers[0]).toMatchObject({ state: "stopped", stopped: "gone", quit: true, handle });
    expect(wakes).toMatchObject([{ event: "returned", key: "t2" }]);
    expect(wakes[0]).not.toHaveProperty("cancelled");
    const screen = await frame(fake);
    expect(await screen.browsers.take("t1", handle)).toEqual({ taken: false, reason: "quit" });
    await b.run("navigate", { url: SHOP });
    expect(openFact(fake).handle.session).not.toBe(handle.session);
    expect(await screen.browsers.take("t1", handle)).toEqual({ taken: false, reason: "quit" });
    expect(await screen.browsers.useSignIn({ key: "t1", handle, site: "example.com" })).toMatchObject({ used: false, reason: "quit" });
  });

  it("the user opens a stopped browser again: the same address, a new handle", async () => {
    const fake = host();
    const b = await backend(fake);
    await b.run("navigate", { url: SHOP });
    const { handle } = openFact(fake);
    fake.browsers.stopPage("t1");
    expect(fake.browsers.facts[0]).toMatchObject({ stopped: "user", url: SHOP, handle });
    fake.browsers.openAgain("t1");
    expect(openFact(fake)).toMatchObject({ url: SHOP, handle: { session: handle.session } });
    expect(openFact(fake).handle.generation).toBeGreaterThan(handle.generation);
  });
});

describe("the page as a popup and a tab", () => {
  it("a popup by key, with or without a browser; it counts as watched while it shows; close takes it away", async () => {
    const fake = host();
    const b = await backend(fake);
    const screen = await frame(fake);
    const page = { kind: "browser", key: "t1" } as const;
    const state = await screen.popups.open({ main: { kind: "card", key: "t1" }, beside: page });
    expect(state).toMatchObject({ beside: [page], open: 0, views: [] });
    await b.run("navigate", { url: SHOP });
    expect(openFact(fake).watched).toBe(true);
    await screen.popups.arrange({ expanded: "main" });
    expect(openFact(fake).watched).toBe(false);
    await screen.popups.arrange({ expanded: null });
    await screen.popups.open({ beside: { kind: "file", path: "Projects/shop/readme.md" } });
    expect(openFact(fake).watched).toBe(false);
    await screen.popups.close({ item: { kind: "file", path: "Projects/shop/readme.md" } });
    expect(openFact(fake).watched).toBe(true);
    expect(() => fake.browsers.idle("t1")).toThrow("watched");
    await screen.popups.close({ item: page });
    expect(openFact(fake)).toMatchObject({ state: "open", watched: false });
    await screen.popups.open({ beside: page });
    await b.host.browsers.close("t1");
    expect(fake.screenPopups()).toMatchObject({ main: { kind: "card" }, beside: [] });
    expect(fake.browsers.facts).toEqual([]);
  });

  it("tabs.openBrowser opens the tab in the browser's project; in the background nothing moves", async () => {
    const fake = host();
    const b = await backend(fake);
    await expect(b.host.tabs.openBrowser({ key: "t1" })).rejects.toMatchObject({ code: "not-found" });
    await b.run("navigate", { url: SHOP });
    await b.host.tabs.openBrowser({ key: "t1", background: true });
    expect([fake.browsers.tabs, fake.activeProject.id, openFact(fake).watched]).toEqual([[{ key: "t1", projectId: "shop" }], "__workspace__", false]);
    await b.host.tabs.openBrowser({ key: "t1" });
    expect([fake.browsers.tabs.length, fake.activeProject.id, openFact(fake).watched]).toEqual([1, "shop", true]);
    fake.setActiveProject(null);
    expect(openFact(fake).watched).toBe(false);
    await b.host.browsers.close("t1");
    expect(fake.browsers.tabs).toEqual([]);
    const noTabs = await backend(host({ manifest: { ...MANIFEST, capabilities: ["files.read"] } }));
    await noTabs.run("navigate", { url: SHOP });
    await expect(noTabs.host.tabs.openBrowser({ key: "t1" })).rejects.toMatchObject({ code: "capability-denied" });
  });
});
