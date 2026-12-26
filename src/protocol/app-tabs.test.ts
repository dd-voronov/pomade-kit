import { describe, expect, it } from "vitest";

import { APP_TAB_KEY_RE, checkOpenAppParams, checkTabRoute, checkTabTitle, checkUpdateAppTab, ownTabForRoute } from "./app-tabs.js";

const KINDS = { output: { title: "Output", icon: "output.svg" } };

describe("ownTabForRoute", () => {
  const board = { id: "board", title: "Board", route: "board", tab: { key: "board", kind: "output" } };

  it("the own tab of the view at exactly that route", () => {
    expect(ownTabForRoute([{ id: "week", title: "Week", route: "week" }, board], "board")).toEqual({ key: "board", kind: "output" });
    expect(ownTabForRoute([board], "board/T-1")).toBeUndefined();
    expect(ownTabForRoute([{ ...board, route: "" }], "")).toEqual({ key: "board", kind: "output" });
  });

  it("none for a view without one, or without views; of several at the route, the first that has one", () => {
    expect(ownTabForRoute([{ id: "week", title: "Week", route: "week" }], "week")).toBeUndefined();
    expect(ownTabForRoute(undefined, "board")).toBeUndefined();
    const second = { ...board, id: "again", tab: { key: "again" } };
    expect(ownTabForRoute([{ id: "plain", title: "Plain", route: "board" }, second, board], "board")).toEqual({ key: "again" });
  });
});

describe("tabs.openApp params", () => {
  it("without key: route defaulted, projectId kept, unknown keys dropped", () => {
    expect(checkOpenAppParams(undefined, KINDS)).toEqual({ ok: true, value: { route: "" } });
    expect(checkOpenAppParams({ route: "board", projectId: "p1", extra: 1 }, undefined)).toEqual({
      ok: true,
      value: { route: "board", projectId: "p1" },
    });
  });

  it("a keyed tab: key, trimmed title and a declared kind", () => {
    expect(checkOpenAppParams({ key: "output:run-1", title: "  Scraper · output ", kind: "output", route: "output/run-1" }, KINDS)).toEqual({
      ok: true,
      value: { route: "output/run-1", key: "output:run-1", title: "Scraper · output", kind: "output" },
    });
  });

  it.each<[string, unknown, string]>([
    ["route not a string", { route: 1 }, '"route" must be a string'],
    ["background not a flag", { background: "yes" }, '"background" must be true or false'],
    ["projectId not a string", { projectId: 1 }, '"projectId" must be a project id'],
    ["params not an object", "x", "params must be an object"],
    ["params an array", [], "params must be an object"],
    ["key not a string", { key: 1 }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    ["empty key", { key: "" }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    ["key starting with a dot", { key: ".a" }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    ["key with a slash", { key: "a/b" }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    ["key of 129 characters", { key: "a".repeat(129) }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    ["blank title", { key: "a", title: "  " }, '"title" must be a non-empty string'],
    ["title not a string", { key: "a", title: 3 }, '"title" must be a non-empty string'],
    ["title without key", { title: "A" }, '"title" needs "key": only a keyed tab takes an app title'],
    ["kind without key", { kind: "output" }, '"kind" needs "key": only a keyed tab has a kind'],
    ["kind not a string", { key: "a", kind: 1 }, '"kind" must be a tab kind id'],
    ["unknown kind", { key: "a", kind: "log" }, 'No tab kind "log" in the manifest\'s "tabKinds"'],
    ["inherited name as kind", { key: "a", kind: "toString" }, 'No tab kind "toString" in the manifest\'s "tabKinds"'],
  ])("%s → invalid", (_label, params, message) => {
    expect(checkOpenAppParams(params, KINDS)).toEqual({ ok: false, message });
  });

  it("a kind needs a manifest that declares tab kinds", () => {
    expect(checkOpenAppParams({ key: "a", kind: "output" }, undefined)).toEqual({
      ok: false,
      message: 'No tab kind "output" in the manifest\'s "tabKinds"',
    });
  });

  it("keys: letters, digits, then . _ : - up to 128 characters", () => {
    for (const ok of ["a", "A", "0", "output:run-1", "a.b_c-d:e", "a".repeat(128)]) expect(APP_TAB_KEY_RE.test(ok)).toBe(true);
    for (const bad of ["", "-a", ":a", "a b", "a/b", "é", "a".repeat(129)]) expect(APP_TAB_KEY_RE.test(bad)).toBe(false);
  });
});

describe("tabs.openApp background", () => {
  it("is kept only when true, with a key or without", () => {
    expect(checkOpenAppParams({ background: true }, undefined)).toStrictEqual({ ok: true, value: { route: "", background: true } });
    expect(checkOpenAppParams({ key: "a", background: false }, undefined)).toStrictEqual({ ok: true, value: { route: "", key: "a" } });
  });
});

describe("tabs.update params", () => {
  it("keeps what is given, null as none; absent and undefined fields are left out", () => {
    const all = { key: "s1", projectId: "p1", title: "Session", state: "needs-you", unread: true, quiet: false };
    expect(checkUpdateAppTab({ ...all, title: " Session ", extra: 1 })).toStrictEqual({ ok: true, value: all });
    expect(checkUpdateAppTab({ key: "s1", state: null })).toStrictEqual({ ok: true, value: { key: "s1", state: null } });
    for (const state of ["working", "needs-you", "idle"]) expect(checkUpdateAppTab({ key: "s1", state })).toMatchObject({ ok: true, value: { state } });
    expect(checkUpdateAppTab({ key: "s1", title: undefined, state: undefined, unread: undefined, quiet: undefined })).toStrictEqual({ ok: true, value: { key: "s1" } });
  });

  it.each<[unknown, string]>([
    [undefined, "params must be an object"],
    [[], "params must be an object"],
    [{}, `"key" must match ${APP_TAB_KEY_RE.source}`],
    [{ key: "a/b" }, `"key" must match ${APP_TAB_KEY_RE.source}`],
    [{ key: "a", projectId: 1 }, '"projectId" must be a project id'],
    [{ key: "a", title: " " }, '"title" must be a non-empty string'],
    [{ key: "a", state: "closed" }, '"state" must be one of working, needs-you, idle, or null'],
    [{ key: "a", unread: 1 }, '"unread" must be true or false'],
    [{ key: "a", quiet: null }, '"quiet" must be true or false'],
  ])("refuses %j", (params, message) => {
    expect(checkUpdateAppTab(params)).toEqual({ ok: false, message });
  });
});

describe("tabs.setTitle title", () => {
  it("a string that is not blank", () => {
    expect(checkTabTitle("A")).toBeNull();
    expect(checkTabTitle(" A ")).toBeNull();
    for (const bad of ["", "  ", 1, null, undefined]) expect(checkTabTitle(bad)).toBe('"title" must be a non-empty string');
  });
});

describe("tabs.setRoute route", () => {
  it("any string, the empty default view included", () => {
    for (const ok of ["", "card/1", " a b "]) expect(checkTabRoute(ok)).toBeNull();
    for (const bad of [1, null, undefined, {}]) expect(checkTabRoute(bad)).toBe('"route" must be a string');
  });
});
