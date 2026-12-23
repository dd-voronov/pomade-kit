import { describe, expect, it } from "vitest";

import type { AppPage, HostToAppMessage } from "../protocol/index.js";
import { connect, type HostClient } from "../sdk/index.js";
import { createFakeHost, type FakeHost, type FakeHostOptions, type FrameOptions } from "./index.js";

const MANIFEST = {
  id: "live-now",
  name: "Live now",
  version: "0.1.0",
  hostApi: 0,
  capabilities: ["tabs.open"],
  calls: ["crew-app", "broken-app"],
  tabKinds: { log: { title: "Log" } },
  screens: { wall: { title: "Wall" } },
};

const OPTIONS: FakeHostOptions = {
  manifest: MANIFEST,
  projects: [
    { id: "alpha", name: "Alpha", root: "Projects/alpha" },
    { id: "beta", name: "Beta", root: "Projects/beta" },
  ],
  activeProject: "alpha",
  apps: {
    "crew-app": {
      api: { cards: () => [1, 2] },
      tabKinds: { card: { title: "Card" } },
      screens: { "first-mate": { title: "First mate" }, settings: { title: "Settings" } },
    },
    "api-app": { today: () => "x" },
    "mute-app": "not-responding",
    "broken-app": { api: { cards: () => [] }, screens: { main: { title: "Main" } }, unavailable: 'The entry file "index.html" is missing' },
  },
};

const make = (options: FakeHostOptions = {}): FakeHost => createFakeHost({ ...OPTIONS, ...options });

async function client(fake: FakeHost, open?: FrameOptions): Promise<HostClient> {
  const r = await connect({ transport: fake.createTransport(open), keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  return r.host;
}

const activeId = async (host: HostClient): Promise<string> => (await host.project.getActive()).id;

describe("apps.open in the fake host", () => {
  it("another app's screen: recorded with the screen resolved; the caller's own screens are behind it", async () => {
    const fake = make();
    const tab = await client(fake);
    const wall = await client(fake, { surface: "screen" });
    await tab.apps.open("crew-app", { screen: { key: "_group7" } });
    fake.setActiveProject("alpha");
    await tab.apps.open("crew-app", { screen: { screen: "settings", route: "agents" } });
    expect(fake.openedPages).toEqual([
      { app: "crew-app", page: { screen: { screen: "first-mate", key: "_group7" } } },
      { app: "crew-app", page: { screen: { screen: "settings", route: "agents" } } },
    ]);
    expect(fake.screenOpens).toEqual([]);
    await expect(wall.screen.open()).rejects.toMatchObject({ code: "invalid-params" });
  });

  it("another app's tab: recorded with the project it opened in, which becomes active", async () => {
    const fake = make({ manifest: { ...MANIFEST, capabilities: ["tabs.open", "project.read"] } });
    const tab = await client(fake);
    await tab.apps.open("crew-app", { tab: { route: "board" } });
    await tab.apps.open("crew-app", { tab: { key: "c7", kind: "card", title: " Seven ", route: "card/7", projectId: "beta" } });
    expect(fake.openedPages).toEqual([
      { app: "crew-app", page: { tab: { route: "board", projectId: "alpha" } } },
      { app: "crew-app", page: { tab: { route: "card/7", projectId: "beta", key: "c7", kind: "card", title: "Seven" } } },
    ]);
    expect(await activeId(tab)).toBe("beta");
    // The caller's own tabs are untouched: the tab is the other app's.
    expect(fake.appTabs).toEqual([]);
    expect(fake.openedTabs).toEqual([]);
  });

  it("from a screen frame, a tab without a project opens in the Workspace scope", async () => {
    const fake = make();
    const wall = await client(fake, { surface: "screen" });
    await wall.apps.open("crew-app", { tab: {} });
    expect(fake.openedPages).toEqual([{ app: "crew-app", page: { tab: { route: "", projectId: "__workspace__" } } }]);
  });

  it("an app given by its API alone is installed: its default tab opens, it declares no screen", async () => {
    const fake = make();
    const tab = await client(fake);
    await tab.apps.open("api-app", { tab: {} });
    await tab.apps.open("mute-app", { tab: {} });
    expect(fake.openedPages.map((p) => p.app)).toEqual(["api-app", "mute-app"]);
    await expect(tab.apps.open("api-app", { screen: {} })).rejects.toMatchObject({ code: "not-found" });
  });

  it("the caller's own id opens what its own calls open", async () => {
    const fake = make();
    const tab = await client(fake);
    await tab.apps.open("live-now", { tab: { key: "l1", kind: "log", route: "log/1", projectId: "beta" } });
    await tab.apps.open("live-now", { screen: { key: "g1" } });
    expect(fake.openedTabs).toEqual([{ kind: "app", projectId: "beta", route: "log/1", key: "l1", tabKind: "log" }]);
    expect(fake.appTabs).toMatchObject([{ projectId: "beta", key: "l1", kind: "log", title: "Log", route: "log/1" }]);
    expect(fake.screenOpens).toEqual([{ screen: "wall", key: "g1" }]);
    expect(fake.openedPages).toHaveLength(2);
  });

  it.each<[string, string, AppPage, string, string]>([
    ["an app that is not installed", "nope-app", { tab: {} }, "app-absent", 'The app "nope-app" is not installed'],
    ["an unavailable app", "broken-app", { screen: {} }, "app-absent", 'The app "broken-app" is not available: The entry file "index.html" is missing'],
    ["a screen it does not declare", "crew-app", { screen: { screen: "nope" } }, "not-found", 'The app "crew-app": No screen "nope" in the manifest\'s "screens"'],
    ["a tab kind it does not declare", "crew-app", { tab: { key: "a", kind: "log", projectId: "beta" } }, "invalid-params", 'The app "crew-app": No tab kind "log" in the manifest\'s "tabKinds"'],
    ["an unknown project", "crew-app", { tab: { projectId: "gone" } }, "not-found", 'No project "gone"'],
    ["the own app's unknown project", "live-now", { tab: { projectId: "gone" } }, "not-found", 'No project "gone"'],
    ["a malformed page", "crew-app", {} as AppPage, "invalid-params", '"page": a page must have exactly one of "tab" and "screen"'],
  ])("%s is refused and nothing moves", async (_label, app, page, code, message) => {
    const fake = make({ manifest: { ...MANIFEST, capabilities: ["tabs.open", "project.read"] } });
    const tab = await client(fake);
    const wall = await client(fake, { surface: "screen" });
    await expect(tab.apps.open(app, page)).rejects.toMatchObject({ code, message });
    expect(fake.openedPages).toEqual([]);
    expect(fake.openedTabs).toEqual([]);
    expect(fake.screenOpens).toEqual([]);
    expect(await activeId(tab)).toBe("alpha");
    await expect(wall.screen.open()).resolves.toBeUndefined();
  });

  it("only from a visible frame, with tabs.open, never over the socket", async () => {
    const fake = make();
    const hidden = await client(fake, { hidden: true });
    for (const page of [{ tab: {} }, { screen: {} }]) {
      await expect(hidden.apps.open("crew-app", page)).rejects.toMatchObject({ code: "invalid-params" });
    }
    const got: HostToAppMessage[] = [];
    const backend = fake.attach((m) => got.push(m), { surface: "backend" });
    backend.receive({ channel: "pomade", type: "hello", hostApi: 0 });
    backend.receive({ channel: "pomade", type: "call", id: "1", method: "apps.open", params: { app: "crew-app", page: { tab: {} } } });
    expect(got.at(-1)).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(fake.openedPages).toEqual([]);
    const bare = await client(make({ manifest: { ...MANIFEST, capabilities: [] } }));
    await expect(bare.apps.open("crew-app", { tab: {} })).rejects.toMatchObject({ code: "capability-denied" });
  });

  it("needs no entry in the manifest's calls", async () => {
    const fake = make({ manifest: { ...MANIFEST, calls: undefined } });
    await expect((await client(fake)).apps.open("crew-app", { screen: {} })).resolves.toBeUndefined();
  });

  it("apps.call reaches a FakeApp's api; an unavailable app is app-absent", async () => {
    const tab = await client(make());
    await expect(tab.apps.call("crew-app", "cards")).resolves.toEqual([1, 2]);
    await expect(tab.apps.call("crew-app", "nope")).rejects.toMatchObject({ code: "unknown-method" });
    await expect(tab.apps.call("broken-app", "cards")).rejects.toMatchObject({ code: "app-absent" });
  });
});
