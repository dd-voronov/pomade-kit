import { describe, expect, it } from "vitest";

import {
  BROWSER_QUEUE_MS,
  BROWSER_REQUEST_MAX,
  BROWSER_STEP_MS,
  bareBrowserAddress,
  browserRequestTextProblem,
  browserSiteOf,
  checkBrowserFolder,
  checkBrowserKey,
  checkBrowsersHeard,
  checkBrowsersRequest,
  checkBrowsersRun,
  checkBrowsersTake,
  checkBrowsersTurn,
  checkBrowsersUseSignIn,
  checkOpenBrowserTab,
  isBrowserUpload,
  parseBrowserFact,
  type BrowserFact,
  type BrowserFolderScope,
} from "./browsers.js";
import { parseHostMessage } from "./guards.js";
import { parseManifest } from "./manifest.js";
import { BACKEND_ONLY_METHODS, FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, METHOD_NAMES, needsBrowsers } from "./types.js";

const run = (op: string, input: unknown, more: object = {}) =>
  checkBrowsersRun({ key: "task-1", title: " Discount code ", saveTo: "/w/Apps/quiz-lab/t1", op, input, ...more });

describe("who may call", () => {
  it("the backend drives, a frame hands over, anyone reads; the manifest's key gates them all", () => {
    const mine = METHOD_NAMES.filter(needsBrowsers);
    const only = (list: readonly string[]) => mine.filter((m) => list.includes(m)).sort();
    expect(only(BACKEND_ONLY_METHODS)).toEqual(["browsers.close", "browsers.heard", "browsers.request", "browsers.run", "browsers.stop", "browsers.turn"]);
    expect(only(FRAME_ONLY_METHODS)).toEqual(["browsers.take", "browsers.useSignIn"]);
    expect(mine).toHaveLength(11);
    for (const m of mine) expect(METHOD_CAPABILITY[m]).toBe(m === "tabs.openBrowser" ? "tabs.open" : null);
  });

  it("a step and its wait fit into an app command's minute", () => {
    expect(BROWSER_STEP_MS + BROWSER_QUEUE_MS).toBe(55_000);
  });
});

describe("manifest browsers", () => {
  const parse = (browsers: unknown, more: object = {}) =>
    parseManifest({ id: "quiz-lab", name: "QuizLab", version: "0.1.0", hostApi: 0, capabilities: [], browsers, ...more });

  it("takes any command name, whether or not `commands` has it", () => {
    const r = parse({ command: "quiz-browser", later: 1 });
    expect(r.ok && r.manifest.browsers).toEqual({ command: "quiz-browser" });
    expect(r.ok && r.unsupportedKeys).toEqual([]);
  });

  it.each([[true, "browsers"], [{}, "browsers.command"], [{ command: "" }, "browsers.command"], [{ command: "a b" }, "browsers.command"], [{ command: "a`b" }, "browsers.command"]])(
    "refuses %j",
    (browsers, field) => {
      expect(parse(browsers)).toMatchObject({ ok: false, field });
    },
  );
});

describe("browsers.run params", () => {
  it("keeps the known fields and trims the title", () => {
    expect(run("navigate", { url: "https://example.com/", x: 1 }, { projectId: "p1", uploadFrom: "/w/Projects/shop", y: 2 })).toStrictEqual({
      ok: true,
      value: {
        key: "task-1",
        title: "Discount code",
        projectId: "p1",
        saveTo: "/w/Apps/quiz-lab/t1",
        uploadFrom: "/w/Projects/shop",
        op: "navigate",
        input: { url: "https://example.com/" },
      },
    });
    expect(run("close", { withdraw: false })).toMatchObject({ ok: true, value: { input: {} } });
    expect(run("pages", {})).toMatchObject({ ok: true, value: { op: "pages", input: {} } });
  });

  it.each<[string, unknown, object]>([
    ["paint", {}, {}],
    ["navigate", null, {}],
    ["navigate", { url: 1 }, {}],
    ["navigate", { page: 0 }, {}],
    ["navigate", { go: "up" }, {}],
    ["inspect", { from: 1.5 }, {}],
    ["inspect", { show: "cookies" }, {}],
    ["act", {}, {}],
    ["act", { action: "evaluate" }, {}],
    ["act", { action: "fill", fields: [{ ref: "g1:e1" }] }, {}],
    ["act", { action: "upload", files: "a" }, {}],
    ["capture", { fullPage: 1 }, {}],
    ["close", { withdraw: "yes" }, {}],
    ["pages", {}, { key: "-x" }],
    ["pages", {}, { title: " " }],
    ["pages", {}, { saveTo: "Apps/quiz-lab" }],
    ["pages", {}, { uploadFrom: "x" }],
    ["pages", {}, { projectId: "" }],
  ])("%s %j %j is the app's mistake", (op, input, more) => {
    expect(run(op, input, more).ok).toBe(false);
  });

  it.each<[string, object]>([
    ["navigate", {}],
    ["navigate", { url: "https://example.com/", go: "back" }],
    ["navigate", { url: "http://localhost:5173/", start: "npm run dev" }],
    ["inspect", { show: "console", find: "x" }],
    ["inspect", { show: "network", full: true }],
    ["inspect", { full: true, ref: "g1:e1" }],
    ["act", { action: "click" }],
    ["act", { action: "drag", ref: "g1:e1" }],
    ["act", { action: "set", ref: "g1:e1" }],
    ["act", { action: "press" }],
    ["act", { action: "scroll" }],
    ["act", { action: "scroll", ref: "g1:e1", direction: "up" }],
    ["act", { action: "upload", files: [] }],
    ["act", { action: "fill", fields: [] }],
    ["act", { action: "fill", fields: Array.from({ length: 51 }, () => ({ ref: "g1:e1", text: "" })) }],
    ["capture", { ref: "g1:e1", fullPage: true }],
    ["close", { page: 2, withdraw: true }],
  ])("%s %j is the agent's, told in words", (op, input) => {
    const r = run(op, input);
    expect(r.ok && r.invalid).toMatch(/\.$/);
  });

  it.each<[string, object]>([
    ["navigate", { page: 2 }],
    ["inspect", { full: true, from: 3 }],
    ["inspect", { find: "x", from: 3 }],
    ["act", { action: "set", ref: "g1:e1", text: "" }],
    ["act", { action: "scroll", direction: "bottom" }],
    ["close", { withdraw: true }],
  ])("%s %j goes", (op, input) => {
    expect(run(op, input)).toStrictEqual({ ok: true, value: expect.objectContaining({ op, input }) as unknown });
  });
});

describe("the other calls' params", () => {
  const ask = { key: "t", site: "example.com", reason: " Sign in ", after: "Read the order" };
  const handle = { session: "s", generation: 1 };

  it("a request: texts trimmed, at most 200 characters, flags only when true", () => {
    expect(checkBrowsersRequest({ ...ask, signIn: true, signInFailed: false, x: 1 })).toStrictEqual({ ok: true, value: { ...ask, reason: "Sign in", signIn: true } });
    const long = "ж".repeat(BROWSER_REQUEST_MAX);
    expect(checkBrowsersRequest({ ...ask, after: ` ${long} ` }).ok).toBe(true);
    expect(checkBrowsersRequest({ ...ask, after: `${long}.` })).toEqual({ ok: false, message: '"after" must be at most 200 characters' });
    expect(browserRequestTextProblem(`${long}.`)).toBe("must be at most 200 characters");
    expect(browserRequestTextProblem(" ")).toBe("must be a non-empty string");
    expect(browserRequestTextProblem("👍".repeat(200))).toBeNull();
    for (const bad of [{ site: "" }, { reason: undefined }, { signIn: 1 }, { key: 1 }]) expect(checkBrowsersRequest({ ...ask, ...bad }).ok).toBe(false);
  });

  it("turn, key, heard, take, useSignIn, openBrowser", () => {
    expect(checkBrowsersTurn({ key: "t", running: true })).toEqual({ ok: true, value: { key: "t", running: true } });
    expect(checkBrowsersTurn({ key: "t" }).ok).toBe(false);
    expect(checkBrowserKey({ key: "t", x: 1 })).toStrictEqual({ ok: true, value: { key: "t" } });
    expect(checkBrowserKey(undefined).ok).toBe(false);
    expect(checkBrowsersHeard({ ids: ["a"] })).toEqual({ ok: true, value: { ids: ["a"] } });
    expect(checkBrowsersHeard({ ids: [1] }).ok).toBe(false);
    expect(checkBrowsersTake({ key: "t", handle: { ...handle, x: 1 } })).toStrictEqual({ ok: true, value: { key: "t", handle } });
    expect(checkBrowsersTake({ key: "t", handle: { session: "s" } }).ok).toBe(false);
    expect(checkBrowsersTake({ key: "t" }).ok).toBe(false);
    expect(checkBrowsersUseSignIn({ key: "t", handle, site: "example.com" }).ok).toBe(true);
    expect(checkBrowsersUseSignIn({ key: "t", handle }).ok).toBe(false);
    expect(checkOpenBrowserTab({ key: "t", background: false })).toStrictEqual({ ok: true, value: { key: "t" } });
    expect(checkOpenBrowserTab({ key: "t", background: 1 }).ok).toBe(false);
  });

  it("sites and bare addresses", () => {
    expect(["https://Example.com:443/a?b", "example.com", "http://localhost:5173/x", "localhost:5173"].map(browserSiteOf)).toEqual([
      "example.com",
      "example.com",
      "localhost:5173",
      "localhost:5173",
    ]);
    expect(browserSiteOf("a b")).toBeNull();
    expect(bareBrowserAddress("https://example.com/a?b=1#c")).toBe("https://example.com/a");
  });
});

describe("folders", () => {
  const scope: BrowserFolderScope = { workspaceRoot: "/w", appId: "quiz-lab", appState: "/state/quiz-lab", filesRead: true };
  const code = (name: "saveTo" | "uploadFrom", path: string, more: Partial<BrowserFolderScope> = {}) => checkBrowserFolder(name, path, { ...scope, ...more })?.code ?? null;

  it.each([
    ["/w/Apps/quiz-lab", null],
    ["/w/Apps/quiz-lab/engine/g1/.pomade/data/crewmates/t1/evidence", null],
    ["/state/quiz-lab/t1", null],
    ["/w/Apps/quiz-lab-2", "capability-denied"],
    ["/w/Apps/quiz-lab/../other", "capability-denied"],
    ["/w/.pomade/state", "capability-denied"],
    ["/w/Projects/shop", "capability-denied"],
    ["/tmp/x", "capability-denied"],
  ])("pictures to %s: %s", (path, expected) => {
    expect(code("saveTo", path)).toBe(expected);
    expect(code("saveTo", path, { filesRead: false })).toBe(expected);
  });

  it.each([
    ["/w/Projects/shop", null],
    ["/w", null],
    ["/w/Projects/shop/.pomade/worktrees/shop/fix", null],
    ["/w/.pomade/worktrees/shop/fix", null],
    ["/w/.pomade/worktrees/shop", "capability-denied"],
    ["/w/.pomade", "capability-denied"],
    ["/w/.POMADE/state", "capability-denied"],
    ["/w/Apps/quiz-lab/engine/g1/.pomade/worktrees/tasks/shop", null],
    ["/state/quiz-lab/copy", null],
    ["/elsewhere", "outside-workspace"],
  ])("uploads from %s: %s", (path, expected) => {
    expect(code("uploadFrom", path)).toBe(expected);
  });

  it("without files.read only the app's own folder", () => {
    expect(code("uploadFrom", "/w/Projects/shop", { filesRead: false })).toBe("capability-denied");
    expect(code("uploadFrom", "/w/Apps/quiz-lab/copy", { filesRead: false })).toBeNull();
  });

  it("a file: below the working copy, in no .git, not in the workspace's own .pomade", () => {
    const from = "/w/Apps/quiz-lab/engine/g1/.pomade/worktrees/tasks/shop";
    expect(isBrowserUpload(`${from}/img/a.png`, from, scope)).toBe(true);
    expect(isBrowserUpload(`${from}/.git/config`, from, scope)).toBe(false);
    expect(isBrowserUpload(`${from}/../other/a.png`, from, scope)).toBe(false);
    expect(isBrowserUpload(from, from, scope)).toBe(false);
    expect(isBrowserUpload("/w/a.png", "/w", scope)).toBe(true);
    expect(isBrowserUpload("/w/.pomade/state/x", "/w", scope)).toBe(false);
    expect(isBrowserUpload("/w/.pomade/worktrees/shop/fix/a.png", "/w/.pomade/worktrees/shop/fix", scope)).toBe(true);
  });
});

describe("events", () => {
  const handle = { session: "s", generation: 1 };
  const open: BrowserFact = {
    state: "open",
    key: "t1",
    handle,
    site: "example.com",
    url: "https://example.com/",
    title: "Shop",
    pages: [{ site: "example.com", title: "Shop" }, { site: "pay.example.com", title: "Pay" }],
    page: 2,
    did: 'typed into "Email"',
    control: "waiting",
    request: { reason: "Sign in", after: "Read the order", signIn: true },
    watched: true,
    offer: { site: "example.com", failed: true },
  };
  const stopped: BrowserFact = { state: "stopped", key: "t1", handle, site: "example.com", url: "https://example.com/", stopped: "gone", at: "2026-01-01T00:00:00.000Z", quit: true };
  const event = (name: string, payload: unknown) => parseHostMessage({ channel: "pomade", type: "event", name, payload });

  it("carry the known fields alone", () => {
    for (const browser of [open, stopped, null]) {
      const sent = browser && { ...browser, password: "x" };
      expect(event("browsers.changed", { key: "t1", browser: sent, x: 1 })).toStrictEqual({ channel: "pomade", type: "event", name: "browsers.changed", payload: { key: "t1", browser } });
    }
    const wake = { id: "s:1", key: "t1" };
    const returned = { ...wake, handle, site: "example.com", after: "Go on", saved: true, kept: "example.org" };
    expect(event("browsers.returned", { ...returned, x: 1 })).toMatchObject({ payload: returned });
    expect(event("browsers.returned", { ...wake, handle, site: "example.com", cancelled: true })).toMatchObject({ payload: { cancelled: true } });
    expect(event("browsers.slotFree", { ...wake, x: 1 })).toStrictEqual({ channel: "pomade", type: "event", name: "browsers.slotFree", payload: wake });
    const unanswered = { ...wake, handle, site: "localhost:5173", url: "http://localhost:5173/" };
    expect(event("browsers.unanswered", unanswered)).toMatchObject({ payload: unanswered });
  });

  it("malformed ones are ignored", () => {
    for (const bad of [{ handle: {} }, { control: "me" }, { watched: undefined }, { pages: [1] }, { request: {} }, { offer: {} }, { state: "new" }, { title: 1 }]) {
      expect(parseBrowserFact({ ...open, ...bad })).toBeNull();
    }
    expect(parseBrowserFact({ ...stopped, stopped: "bored" })).toBeNull();
    expect(event("browsers.changed", { key: "t2", browser: open })).toBeNull();
    expect(event("browsers.changed", { key: "t1" })).toBeNull();
    expect(event("browsers.returned", { key: "t1", handle, site: "x" })).toBeNull();
    expect(event("browsers.slotFree", { id: "", key: "t1" })).toBeNull();
    expect(event("browsers.unanswered", { id: "a", key: "t1", handle, site: "x" })).toBeNull();
  });
});
