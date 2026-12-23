import { describe, expect, it } from "vitest";

import { checkAppPage, checkAppPageOf, parseAppOpen, type AppPageTarget, type CheckedAppPage } from "./app-page.js";
import { APP_TAB_KEY_RE } from "./app-tabs.js";
import { SCREEN_KEY_RE } from "./screen.js";
import { FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, type AppPage, type ErrorPayload } from "./types.js";

const ONE_KEY = 'a page must have exactly one of "tab" and "screen"';

describe("checkAppPage: a page's shape alone", () => {
  it.each<[string, unknown, AppPage]>([
    ["an empty tab page: the app's default view", { tab: {} }, { tab: { route: "" } }],
    ["a tab at a route in a project", { tab: { route: "board", projectId: "p1" } }, { tab: { route: "board", projectId: "p1" } }],
    [
      "a keyed tab, its title trimmed, a kind nobody checked",
      { tab: { key: "output:run-1", title: " Scraper · output ", kind: "any-kind", route: "output/run-1" } },
      { tab: { key: "output:run-1", title: "Scraper · output", kind: "any-kind", route: "output/run-1" } },
    ],
    ["an empty screen page: the app's first screen, left unnamed", { screen: {} }, { screen: {} }],
    [
      "a screen nobody checked, at a key and a route",
      { screen: { screen: "any-screen", key: "_group7", route: "card/3" } },
      { screen: { screen: "any-screen", key: "_group7", route: "card/3" } },
    ],
    ["an empty screen route is kept", { screen: { route: "" } }, { screen: { route: "" } }],
    ["unknown keys dropped, beside the page and inside it", { tab: { route: "a", x: 1 }, y: 2 }, { tab: { route: "a" } }],
    ["unknown keys dropped inside a screen", { screen: { key: "g1", x: 1 } }, { screen: { key: "g1" } }],
    ["the other key undefined is absent (tab)", { tab: {}, screen: undefined }, { tab: { route: "" } }],
    ["the other key undefined is absent (screen)", { tab: undefined, screen: { key: "g1" } }, { screen: { key: "g1" } }],
  ])("%s", (_label, page, value) => {
    expect(checkAppPage(page)).toEqual({ ok: true, value });
  });

  it("a checked page passes again unchanged", () => {
    for (const page of [{ tab: { key: "a", title: " A ", kind: "k" } }, { screen: { screen: "s", key: "g", route: "r" } }]) {
      const once = checkAppPage(page);
      if (!once.ok) throw new Error(once.message);
      expect(checkAppPage(once.value)).toEqual(once);
    }
  });

  it.each<[string, unknown, string]>([
    ["undefined", undefined, "a page must be an object"],
    ["null", null, "a page must be an object"],
    ["a string", "board", "a page must be an object"],
    ["an array", [{ tab: {} }], "a page must be an object"],
    ["neither key", {}, ONE_KEY],
    ["neither key, another one", { panel: {} }, ONE_KEY],
    ["both keys", { tab: {}, screen: {} }, ONE_KEY],
    ["both keys, one null", { tab: null, screen: {} }, ONE_KEY],
    ["both undefined", { tab: undefined, screen: undefined }, ONE_KEY],
    ["tab null", { tab: null }, '"tab": params must be an object'],
    ["tab a string", { tab: "board" }, '"tab": params must be an object'],
    ["tab an array", { tab: [] }, '"tab": params must be an object'],
    ["tab route", { tab: { route: 1 } }, '"tab": "route" must be a string'],
    ["tab projectId", { tab: { projectId: 1 } }, '"tab": "projectId" must be a project id'],
    ["tab key", { tab: { key: "a/b" } }, `"tab": "key" must match ${APP_TAB_KEY_RE.source}`],
    ["tab title without key", { tab: { title: "A" } }, '"tab": "title" needs "key": only a keyed tab takes an app title'],
    ["tab blank title", { tab: { key: "a", title: " " } }, '"tab": "title" must be a non-empty string'],
    ["tab kind without key", { tab: { kind: "k" } }, '"tab": "kind" needs "key": only a keyed tab has a kind'],
    ["tab kind not a string", { tab: { key: "a", kind: 1 } }, '"tab": "kind" must be a tab kind id'],
    ["screen null", { screen: null }, '"screen": params must be an object'],
    ["screen a string", { screen: "first-mate" }, '"screen": params must be an object'],
    ["screen an array", { screen: [] }, '"screen": params must be an object'],
    ["screen id not a string", { screen: { screen: 1 } }, '"screen": "screen" must be a screen id'],
    ["screen key", { screen: { key: "" } }, `"screen": "key" must match ${SCREEN_KEY_RE.source}`],
    ["screen route", { screen: { route: 3 } }, '"screen": "route" must be a string'],
  ])("%s → malformed", (_label, page, message) => {
    expect(checkAppPage(page)).toEqual({ ok: false, message });
  });
});

describe("checkAppPageOf: a page against its app's manifest", () => {
  const CREW: AppPageTarget = {
    id: "crew-app",
    tabKinds: { card: { title: "Card" } },
    screens: { "first-mate": { title: "First mate" }, settings: { title: "Settings" } },
  };

  it.each<[string, unknown, CheckedAppPage]>([
    ["a tab at a route", { tab: { route: "board", projectId: "p1" } }, { tab: { route: "board", projectId: "p1" } }],
    ["a keyed tab of a declared kind", { tab: { key: "c7", kind: "card", title: " Seven " } }, { tab: { route: "", key: "c7", kind: "card", title: "Seven" } }],
    ["a declared screen", { screen: { screen: "settings", route: "agents" } }, { screen: { screen: "settings", route: "agents" } }],
    ["no screen named: the first declared", { screen: { key: "_g1" } }, { screen: { screen: "first-mate", key: "_g1" } }],
  ])("%s", (_label, page, value) => {
    expect(checkAppPageOf(page, CREW)).toEqual({ ok: true, value });
  });

  it.each<[string, unknown, AppPageTarget, ErrorPayload]>([
    ["a malformed page", { tab: { route: 1 } }, CREW, { code: "invalid-params", message: '"tab": "route" must be a string' }],
    ["a malformed screen", { screen: { key: "" } }, CREW, { code: "invalid-params", message: `"screen": "key" must match ${SCREEN_KEY_RE.source}` }],
    ["no page", undefined, CREW, { code: "invalid-params", message: "a page must be an object" }],
    ["an undeclared kind", { tab: { key: "a", kind: "log" } }, CREW, { code: "invalid-params", message: 'The app "crew-app": No tab kind "log" in the manifest\'s "tabKinds"' }],
    ["a kind of an app without kinds", { tab: { key: "a", kind: "card" } }, { id: "bare" }, { code: "invalid-params", message: 'The app "bare": No tab kind "card" in the manifest\'s "tabKinds"' }],
    ["an undeclared screen", { screen: { screen: "nope" } }, CREW, { code: "not-found", message: 'The app "crew-app": No screen "nope" in the manifest\'s "screens"' }],
    ["an inherited name as screen", { screen: { screen: "toString" } }, CREW, { code: "not-found", message: 'The app "crew-app": No screen "toString" in the manifest\'s "screens"' }],
    ["a screen of an app without screens", { screen: {} }, { id: "bare" }, { code: "not-found", message: 'The app "bare": The app declares no screen (manifest "screens")' }],
  ])("%s → refused", (_label, page, target, error) => {
    expect(checkAppPageOf(page, target)).toEqual({ ok: false, error });
  });
});

describe("apps.open params", () => {
  it("an app and a page, the page normalized; unknown keys dropped", () => {
    expect(parseAppOpen({ app: "crew-app", page: { screen: { key: "g1", x: 1 } }, y: 2 })).toEqual({ ok: true, app: "crew-app", page: { screen: { key: "g1" } } });
    expect(parseAppOpen({ app: "crew-app", page: { tab: {} } })).toEqual({ ok: true, app: "crew-app", page: { tab: { route: "" } } });
  });

  it.each<[string, unknown, string]>([
    ["no params", undefined, "params must be an object"],
    ["null", null, "params must be an object"],
    ["an array", [], "params must be an object"],
    ["no app", { page: { tab: {} } }, '"app" must be an app id'],
    ["an empty app", { app: "", page: { tab: {} } }, '"app" must be an app id'],
    ["an app that is no string", { app: 1, page: { tab: {} } }, '"app" must be an app id'],
    ["no page", { app: "a1" }, '"page": a page must be an object'],
    ["a page with both keys", { app: "a1", page: { tab: {}, screen: {} } }, `"page": ${ONE_KEY}`],
    ["a malformed tab", { app: "a1", page: { tab: { route: 1 } } }, '"page": "tab": "route" must be a string'],
  ])("%s → invalid-params", (_label, raw, message) => {
    expect(parseAppOpen(raw)).toEqual({ ok: false, error: { code: "invalid-params", message } });
  });

  it("needs tabs.open and an app frame", () => {
    expect(METHOD_CAPABILITY["apps.open"]).toBe("tabs.open");
    expect(FRAME_ONLY_METHODS).toContain("apps.open");
  });
});
