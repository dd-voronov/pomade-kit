// An app's own view in a popup and in a tab, against the fake host: the test app draws its views only
// where the popups say, and its tab shows a state like a terminal's.

import { describe, expect, it, vi } from "vitest";

import type { PopupRect, PopupsState } from "../protocol/index.js";
import { connect, type HostClient, type Transport } from "../sdk/index.js";
import { createFakeHost, type FakeHost, type FakeHostOptions, type FrameOptions } from "./index.js";

const OPTIONS: FakeHostOptions = {
  manifest: {
    id: "quiz-lab",
    name: "QuizLab",
    version: "0.1.0",
    hostApi: 0,
    capabilities: ["tabs.open"],
    tabKinds: { session: { title: "Session" } },
    screens: { bridge: { title: "Bridge" }, wall: { title: "Wall" } },
  },
  projects: [
    { id: "alpha", name: "Alpha", root: "Projects/alpha" },
    { id: "beta", name: "Beta", root: "Projects/beta" },
  ],
  activeProject: "alpha",
  files: { "Projects/alpha/notes.md": "x" },
};

async function connected(transport: Transport): Promise<HostClient> {
  const r = await connect({ transport, keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  return r.host;
}
const client = (fake: FakeHost, open?: FrameOptions): Promise<HostClient> => connected(fake.createTransport(open));
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("a view in a popup", () => {
  it("stands beside a card, swaps, expands, rolls up and comes back, drawn where Pomade says", async () => {
    const fake = createFakeHost(OPTIONS);
    fake.popupFrameSize = { width: 1014, height: 600 };
    const app = await client(fake, { surface: "screen" });
    // The test app: a card and its views, each drawn where the last state put it.
    let drawn: { card: PopupRect | null; views: Record<string, PopupRect> } = { card: null, views: {} };
    app.popups.onChange((s: PopupsState) => {
      drawn = { card: s.card, views: Object.fromEntries(s.views.map((v) => [v.key, v.rect])) };
    });
    const card = { kind: "card", key: "card-7" } as const;
    const session = { kind: "view", key: "s1", title: "Nora's session" } as const;

    const opened = await app.popups.open({ main: card, beside: session });
    await vi.waitFor(() => expect(drawn).toEqual({ card: { left: 0, top: 0, width: 500, height: 600 }, views: { s1: { left: 515, top: 41, width: 498, height: 558 } } }));
    expect(opened.views).toEqual([{ key: "s1", rect: drawn.views.s1 }]);

    await app.popups.arrange({ swapped: true });
    await vi.waitFor(() => expect(drawn).toEqual({ card: { left: 514, top: 0, width: 500, height: 600 }, views: { s1: { left: 1, top: 41, width: 498, height: 558 } } }));

    await app.popups.arrange({ expanded: "beside" });
    await vi.waitFor(() => expect(drawn).toEqual({ card: null, views: { s1: { left: 1, top: 41, width: 1012, height: 558 } } }));

    await app.popups.arrange({ expanded: "main" });
    await vi.waitFor(() => expect(drawn).toEqual({ card: { left: 0, top: 0, width: 1014, height: 600 }, views: {} }));

    // A file beside it rolls the view up; opening the view again rolls the file up below it.
    await app.popups.open({ beside: { kind: "file", path: "Projects/alpha/notes.md" } });
    await vi.waitFor(() => expect(drawn.views).toEqual({}));
    await app.popups.open({ beside: session });
    await vi.waitFor(() => expect(drawn.views).toEqual({ s1: { left: 1, top: 41, width: 498, height: 518 } }));

    fake.closePopup(session);
    await vi.waitFor(() => expect(drawn.views).toEqual({}));
    expect(fake.screenPopups().beside).toEqual([{ kind: "file", path: "Projects/alpha/notes.md" }]);
  });
});

describe("a view's label and page", () => {
  it("are heard with the view; Open in project opens the page", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake, { surface: "screen" });
    const view = { kind: "view", key: "s1", title: "Nora", label: "Session", page: { tab: { route: "s/1", key: "s1", kind: "session", projectId: "beta" } } } as const;
    expect((await app.popups.open({ main: view })).main).toEqual(view);
    fake.openPopupPage("s1");
    expect(fake.appTabs).toMatchObject([{ projectId: "beta", key: "s1", kind: "session", route: "s/1" }]);
    expect(fake.activeProject.id).toBe("beta");

    await app.popups.open({ main: { ...view, title: "Nora 2", page: { tab: { key: "s2" } } } });
    expect(fake.screenPopups().main).toMatchObject({ title: "Nora 2", label: "Session" });
    fake.openPopupPage("s1");
    expect(fake.appTabs[1]).toMatchObject({ projectId: "__workspace__", key: "s2" });

    await app.popups.open({ main: { ...view, page: { screen: { screen: "attic" } } } });
    expect(() => fake.openPopupPage("s1")).toThrow("attic");
    await app.popups.open({ main: { kind: "view", key: "s1", title: "Nora" } });
    expect(() => fake.openPopupPage("s1")).toThrow("no page");
    expect(() => fake.openPopupPage("s9")).toThrow("s9");
    await expect(app.popups.open({ main: { ...view, label: "x".repeat(25) } })).rejects.toMatchObject({ code: "invalid-params" });
  });
});

describe("an app's tab in the background", () => {
  it("opens and is updated without coming in front; the project in front stays", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    await app.tabs.openApp({ key: "s1", kind: "session", projectId: "beta", background: true });
    await app.tabs.openApp({ key: "s1", projectId: "beta", route: "s/1", title: "Nora", background: true });
    await app.tabs.openApp({ route: "today", projectId: "beta", background: true });
    expect(fake.activeProject.id).toBe("alpha");
    expect(fake.appTabChanges.map((c) => c.change)).toEqual(["open", "route", "title", "open"]);
    expect(fake.openedTabs[0]).toEqual({ kind: "app", projectId: "beta", route: "", key: "s1", tabKind: "session", background: true });
    await app.tabs.openApp({ key: "s1", projectId: "beta", route: "s/1" });
    expect(fake.activeProject.id).toBe("beta");
    expect(fake.appTabChanges.at(-1)?.change).toBe("focus");
  });
});

describe("tabs.update", () => {
  it("changes what is given and leaves the rest; the same again is no change", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    await app.tabs.openApp({ key: "s1", projectId: "beta", title: "Nora", background: true });
    await app.tabs.update({ key: "s1", projectId: "beta", state: "working", unread: true, quiet: true });
    const tab = { tabId: "app-tab-1", projectId: "beta", route: "", key: "s1", title: "Nora" };
    expect(fake.appTabs).toEqual([{ ...tab, state: "working", unread: true, quiet: true }]);
    await app.tabs.update({ key: "s1", projectId: "beta", state: "working" });
    await app.tabs.update({ key: "s1", projectId: "beta", title: "Nora 2" });
    expect(fake.appTabs).toEqual([{ ...tab, title: "Nora 2", state: "working", unread: true, quiet: true }]);
    await app.tabs.update({ key: "s1", projectId: "beta", state: null, unread: false, quiet: false });
    expect(fake.appTabs).toEqual([{ ...tab, title: "Nora 2" }]);
    expect(fake.appTabChanges.map((c) => c.change)).toEqual(["open", "update", "title", "update"]);
    expect(fake.activeProject.id).toBe("alpha");
  });

  it("the project is the active one for a tab frame, the Workspace for a backend; a tab that is not open is not-found", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    const backend = await client(fake, { surface: "backend" });
    await app.tabs.openApp({ key: "s1", background: true });
    await app.tabs.update({ key: "s1", state: "idle" });
    await expect(backend.tabs.update({ key: "s1", state: "working" })).rejects.toMatchObject({ code: "not-found" });
    await backend.tabs.update({ key: "s1", projectId: "alpha", state: "needs-you" });
    expect(fake.appTabs[0]?.state).toBe("needs-you");
    await expect(app.tabs.update({ key: "gone" })).rejects.toMatchObject({ code: "not-found" });
    await expect(app.tabs.update({ key: "s1", projectId: "nope" })).rejects.toMatchObject({ code: "not-found" });
    await expect(app.tabs.update({ key: "a/b" })).rejects.toMatchObject({ code: "invalid-params" });
  });

  it("a tab frame acts in its own tab's project, also while another project is in front", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    for (const projectId of ["alpha", "beta"]) await app.tabs.openApp({ key: "s1", projectId });
    const inAlpha = await client(fake, { tabId: fake.appTabs[0]!.tabId, hidden: true });
    const panel = await client(fake, { surface: "panel" });
    const states = () => fake.appTabs.map((t) => t.state);
    expect(fake.activeProject.id).toBe("beta");
    await inAlpha.tabs.update({ key: "s1", state: "working" });
    expect(states()).toEqual(["working", undefined]);
    await panel.tabs.update({ key: "s1", state: "idle" });
    expect(states()).toEqual(["working", "idle"]);

    // openApp too: in its own project, which does not come in front for it — unless the call names it.
    await inAlpha.tabs.update({ key: "s1", unread: true });
    await inAlpha.tabs.openApp({ key: "s2" });
    await inAlpha.tabs.openApp({ key: "s1" });
    await inAlpha.tabs.openApp({ route: "today" });
    expect(fake.appTabs.map((t) => t.projectId)).toEqual(["alpha", "beta", "alpha", "alpha"]);
    expect(fake.appTabs[0]?.unread).toBe(true);
    expect(fake.activeProject.id).toBe("beta");
    await inAlpha.tabs.openApp({ key: "s1", projectId: "alpha" });
    expect(fake.activeProject.id).toBe("alpha");
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
  });

  it("a title the user gave stays; a tab in front is never unread, and coming in front clears it", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    await app.tabs.openApp({ key: "s1", background: true });
    const tabId = fake.appTabs[0]!.tabId;
    fake.renameAppTab(tabId, "Mine");
    await app.tabs.update({ key: "s1", title: "Theirs", unread: true });
    expect(fake.appTabs[0]).toMatchObject({ title: "Mine", unread: true });
    // A frame that shows the tab does not bring it in front.
    fake.attach(() => {}, { tabId });
    expect(fake.appTabs[0]?.unread).toBe(true);
    fake.focusAppTab(tabId);
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
    expect(fake.appTabChanges.at(-1)?.change).toBe("focus");
  });

  it("which tab is in front goes by the tab, its project and a screen over it, with or without a frame", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake, { surface: "panel" });
    const mark = async (): Promise<boolean> => {
      await app.tabs.update({ key: "s1", projectId: "alpha", unread: false });
      await app.tabs.update({ key: "s1", projectId: "alpha", unread: true });
      return fake.appTabs[0]?.unread === true;
    };
    await app.tabs.openApp({ key: "s1" });
    expect(fake.appTabInFront?.key).toBe("s1");
    expect(await mark()).toBe(false);
    // Another tab of the project, and back: the tab is read.
    await app.tabs.openApp({ key: "s2" });
    expect(await mark()).toBe(true);
    fake.closeAppTab(fake.appTabInFront!.tabId);
    expect(fake.appTabs).toMatchObject([{ key: "s1" }]);
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
    // Another project.
    fake.setActiveProject("beta");
    expect(fake.appTabInFront).toBeNull();
    expect(await mark()).toBe(true);
    fake.setActiveProject("alpha");
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
    // A screen over it, left by a click on the active project.
    await app.screen.open({ screen: "wall" });
    expect(await mark()).toBe(true);
    fake.setActiveProject("alpha");
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
    expect(await mark()).toBe(false);
  });

  it("a window that cannot be seen hides the frame, and leaves its tab in front", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    await app.tabs.openApp({ key: "s1" });
    const frame = fake.attach(() => {}, { tabId: fake.appTabs[0]!.tabId });
    frame.setHidden(true);
    await app.tabs.update({ key: "s1", unread: true });
    expect(fake.appTabs[0]).not.toHaveProperty("unread");
  });
});

describe("a notice that opens a page", () => {
  it("opens the app's keyed tab in the notice's project, or its screen", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    const wall = await client(fake, { surface: "screen", screen: "wall", hidden: true });
    await app.notices.post({ title: "Nora waits for you", action: { kind: "openPage", page: { tab: { key: "s1", kind: "session" } } } });
    await app.notices.post({ title: "Look", action: { kind: "openPage", page: { screen: { screen: "wall", route: "today" } } } });
    fake.setActiveProject("beta");
    fake.clickNotice(0);
    expect(fake.appTabs).toMatchObject([{ projectId: "alpha", key: "s1", kind: "session" }]);
    expect(fake.activeProject.id).toBe("alpha");
    fake.clickNotice(1);
    expect(fake.screenOpens).toEqual([{ screen: "wall", route: "today" }]);
    expect((await wall.info()).visible).toBe(true);
  });

  it("a page the manifest does not declare is posted, and fails at the click", async () => {
    const fake = createFakeHost(OPTIONS);
    const app = await client(fake);
    await app.notices.post({ title: "Look", action: { kind: "openPage", page: { screen: { screen: "attic" } } } });
    expect(() => fake.clickNotice()).toThrow("attic");
    expect(fake.screenOpens).toEqual([]);
  });
});

describe("whether a frame is in front", () => {
  it("host.info says it, and the frame alone hears each change once, without subscribing", async () => {
    const fake = createFakeHost(OPTIONS);
    const bridge = await client(fake, { surface: "screen", screen: "bridge" });
    const wall = await client(fake, { surface: "screen", screen: "wall", hidden: true });
    const heard: string[] = [];
    bridge.onVisibilityChange((v) => heard.push(`bridge ${v}`));
    const off = wall.onVisibilityChange((v) => heard.push(`wall ${v}`));
    expect([(await bridge.info()).visible, (await wall.info()).visible]).toEqual([true, false]);
    await bridge.screen.open({ screen: "wall" });
    await flush();
    expect(heard).toEqual(["bridge false", "wall true"]);
    await wall.screen.open({ screen: "wall" });
    off();
    await wall.screen.open({ screen: "bridge" });
    await flush();
    expect(heard).toEqual(["bridge false", "wall true", "bridge true"]);
    expect([(await bridge.info()).visible, (await wall.info()).visible]).toEqual([true, false]);
  });

  it("a tab's frame is seen while its tab is in front, a panel's while no screen is over it", async () => {
    const fake = createFakeHost(OPTIONS);
    const panel = await client(fake, { surface: "panel" });
    await panel.tabs.openApp({ key: "s1", background: true });
    await panel.tabs.openApp({ key: "s2" });
    const [s1, s2] = await Promise.all(fake.appTabs.map((t) => client(fake, { tabId: t.tabId })));
    const wall = await client(fake, { surface: "screen", screen: "wall", hidden: true });
    const seen = async (): Promise<(boolean | undefined)[]> => Promise.all([s1!, s2!, panel, wall].map(async (c) => (await c.info()).visible));
    const heard: string[] = [];
    s1!.onVisibilityChange((v) => heard.push(`s1 ${v}`));
    s2!.onVisibilityChange((v) => heard.push(`s2 ${v}`));
    expect(await seen()).toEqual([false, true, true, false]);
    fake.focusAppTab(fake.appTabs[0]!.tabId);
    expect(await seen()).toEqual([true, false, true, false]);
    fake.setActiveProject("beta");
    expect(await seen()).toEqual([false, false, true, false]);
    fake.setActiveProject("alpha");
    await s1!.screen.open({ screen: "wall" });
    expect(await seen()).toEqual([false, false, false, true]);
    await expect(s1!.screen.open({ screen: "wall" })).rejects.toMatchObject({ code: "invalid-params" });
    await wall.screen.close();
    await flush();
    expect(await seen()).toEqual([true, false, true, false]);
    expect(heard).toEqual(["s1 true", "s2 false", "s1 false", "s1 true", "s1 false", "s1 true"]);
  });

  it("a backend is no frame: host.info does not say", async () => {
    expect(await (await client(createFakeHost(OPTIONS), { surface: "backend" })).info()).not.toHaveProperty("visible");
  });
});
