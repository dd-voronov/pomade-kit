import { describe, expect, it } from "vitest";

import { checkAppPage } from "./app-page.js";
import { APP_TAB_KEY_RE } from "./app-tabs.js";
import { SCREEN_KEY_RE } from "./screen.js";
import type { AppPage } from "./types.js";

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

  const ONE = 'a page must have exactly one of "tab" and "screen"';
  it.each<[string, unknown, string]>([
    ["undefined", undefined, "a page must be an object"],
    ["null", null, "a page must be an object"],
    ["a string", "board", "a page must be an object"],
    ["an array", [{ tab: {} }], "a page must be an object"],
    ["neither key", {}, ONE],
    ["neither key, another one", { panel: {} }, ONE],
    ["both keys", { tab: {}, screen: {} }, ONE],
    ["both keys, one null", { tab: null, screen: {} }, ONE],
    ["both undefined", { tab: undefined, screen: undefined }, ONE],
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
