import { describe, expect, it } from "vitest";

import { connect, type HostClient } from "../sdk/index.js";
import type { AgentTabChangedPayload } from "../protocol/index.js";
import { createFakeHost, type FakeHostOptions } from "./index.js";

const MANIFEST = {
  id: "pomade-agents",
  name: "Agents",
  version: "0.1.0",
  hostApi: 0,
  capabilities: ["agentTabs.read", "agentTabs.write", "tabs.open"],
  events: { subscribe: ["agentTab.changed"] },
};

const NOW = Date.parse("2026-11-11T10:00:00.000Z");

async function client(options: FakeHostOptions = {}, manifest: unknown = MANIFEST) {
  const fake = createFakeHost({
    manifest,
    now: () => NOW,
    files: { "Projects/alpha/README.md": "# A\n", "Projects/beta/README.md": "# B\n" },
    projects: [
      { id: "p-alpha", name: "Alpha", root: "Projects/alpha" },
      { id: "p-beta", name: "Beta", root: "Projects/beta" },
    ],
    activeProject: "p-alpha",
    ...options,
  });
  const r = await connect({ transport: fake.transport, keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  return { host: r.host, fake };
}

async function changes(host: HostClient): Promise<AgentTabChangedPayload[]> {
  const heard: AgentTabChangedPayload[] = [];
  await host.events.subscribe("agentTab.changed", (p) => heard.push(p));
  return heard;
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "resolved";
  } catch (err) {
    return (err as { code: string }).code;
  }
}

describe("agent tabs in the fake host", () => {
  it("lists seeded tabs, whole or per project, with fresh-tab defaults", async () => {
    const { host } = await client({
      agentTabs: [
        { tabId: "t1", projectId: "p-alpha", agentId: "claude", sessionId: "s1", state: "working" },
        { tabId: "t2", projectId: "p-beta", agentId: "codex" },
      ],
    });
    const all = await host.agentTabs.list();
    expect(all.map((t) => t.tabId)).toEqual(["t1", "t2"]);
    expect(all[1]).toEqual({
      tabId: "t2",
      projectId: "p-beta",
      agentId: "codex",
      cwd: null,
      launchedAt: "2026-11-11T10:00:00.000Z",
      sessionId: null,
      title: "Codex",
      titleSource: "default",
      unnamed: false,
      state: "idle",
    });
    expect((await host.agentTabs.list({ projectId: "p-alpha" })).map((t) => t.tabId)).toEqual(["t1"]);
    expect(await codeOf(host.agentTabs.list({ projectId: "nope" }))).toBe("not-found");
  });

  it("setTitle names a tab or marks it unnamed; a user rename is heard as titleSource user", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-alpha", agentId: "claude" }] });
    const heard = await changes(host);
    await host.agentTabs.setTitle("t1", "G4 tickets");
    expect(fake.agentTabs[0]).toMatchObject({ title: "G4 tickets", titleSource: "app", unnamed: false });
    await host.agentTabs.setTitle("t1", null);
    expect(fake.agentTabs[0]).toMatchObject({ title: "Claude", titleSource: "default", unnamed: true });
    fake.renameAgentTab("t1", "Mine");
    await tick();
    expect(heard.map((h) => [h.changes, h.tab.title, h.tab.titleSource, h.tab.unnamed])).toEqual([
      [["title"], "G4 tickets", "app", false],
      [["title"], "Claude", "default", true],
      [["title"], "Mine", "user", false],
    ]);
    expect(await codeOf(host.agentTabs.setTitle("nope", "x"))).toBe("not-found");
  });

  it("launch opens a tab in the project (switching to it) with the mode and prompt; checks agent, mode, folder", async () => {
    const { host, fake } = await client();
    const heard = await changes(host);
    const { tabId } = await host.agentTabs.launch({ agentId: "claude", projectId: "p-beta", mode: "full-autonomy", prompt: "Go" });
    expect(fake.activeProject.id).toBe("p-beta");
    expect(fake.openedAgentTabs).toEqual([{ kind: "agent", tabId, projectId: "p-beta", agentId: "claude", cwd: "Projects/beta", mode: "full-autonomy", prompt: "Go" }]);
    expect(fake.agentTabs[0]).toMatchObject({ tabId, cwd: "/fake/workspace/Projects/beta", state: "idle", sessionId: null });
    await tick();
    expect(heard.map((h) => h.changes)).toEqual([["opened"]]);
    expect(await codeOf(host.agentTabs.launch({ agentId: "ghost" }))).toBe("not-found");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", mode: "turbo" }))).toBe("invalid-params");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", cwd: "Projects/missing" }))).toBe("not-found");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", cwd: "Projects/alpha/README.md" }))).toBe("io-error");
  });

  it("launch records the model the app named, trimmed, for Claude and Codex alike; refuses a malformed one", async () => {
    const { host, fake } = await client();
    const a = await host.agentTabs.launch({ agentId: "claude", model: " opus " });
    const b = await host.agentTabs.launch({ agentId: "codex", model: "gpt-5.5", mode: "full-autonomy" });
    const c = await host.agentTabs.launch({ agentId: "claude" });
    expect(fake.openedAgentTabs.map((t) => [t.tabId, t.model])).toEqual([
      [a.tabId, "opus"],
      [b.tabId, "gpt-5.5"],
      [c.tabId, undefined],
    ]);
    expect(fake.openedAgentTabs[2]).not.toHaveProperty("model");
    for (const model of ["", "a\nb", "-m"]) expect(await codeOf(host.agentTabs.launch({ agentId: "claude", model }))).toBe("invalid-params");
    expect(fake.openedAgentTabs).toHaveLength(3);
  });

  it("launch records a crewmate the app marked; anything but a boolean is refused", async () => {
    const { host, fake } = await client();
    const a = await host.agentTabs.launch({ agentId: "claude", crewmate: true, background: true });
    const b = await host.agentTabs.launch({ agentId: "claude", crewmate: false });
    expect(fake.openedAgentTabs.map((t) => [t.tabId, t.crewmate])).toEqual([
      [a.tabId, true],
      [b.tabId, undefined],
    ]);
    expect(fake.openedAgentTabs[1]).not.toHaveProperty("crewmate");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", crewmate: "yes" as unknown as boolean }))).toBe("invalid-params");
    expect(fake.openedAgentTabs).toHaveLength(2);
  });

  it("resume records a crewmate the app marked on the tab it opens; a bound tab is returned as it is", async () => {
    const { host, fake } = await client({
      sessions: [{ agentId: "claude", sessionId: "s-a" }, { agentId: "claude", sessionId: "s-b" }],
      agentTabs: [{ tabId: "bound", projectId: "p-alpha", agentId: "claude", sessionId: "s-b" }],
    });
    const a = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-a", crewmate: true, background: true });
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s-b", crewmate: true, background: true })).toEqual({ tabId: "bound" });
    expect(fake.openedAgentTabs.map((t) => [t.tabId, t.crewmate])).toEqual([[a.tabId, true]]);
    expect(await codeOf(host.agentTabs.resume({ agentId: "claude", sessionId: "s-a", crewmate: 1 as unknown as boolean }))).toBe("invalid-params");
  });

  it("launch and resume with groupId: a group's session — the Workspace project's, no project brought forward, focus refused", async () => {
    const { host, fake } = await client({
      groups: [{ id: "g-top", name: "Pomade" }, { id: "g-sub", name: "Apps", parent: "g-top" }],
      projects: [{ id: "p-alpha", name: "Alpha", root: "Projects/alpha", visibleAgents: [] }],
      files: { "Projects/alpha/README.md": "# A\n", "Apps/crew/groups/g-top/GROUP.md": "# G\n" },
      sessions: [{ agentId: "claude", sessionId: "s-old" }],
    });
    const heard = await changes(host);
    const { tabId } = await host.agentTabs.launch({ agentId: "claude", groupId: "g-top", cwd: "Apps/crew/groups/g-top", prompt: "Hello" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ tabId, projectId: "__workspace__", groupId: "g-top", cwd: "Apps/crew/groups/g-top", prompt: "Hello" });
    expect(fake.activeProject.id).toBe("p-alpha");
    const listed = await host.agentTabs.list();
    expect(listed).toEqual([expect.objectContaining({ tabId, projectId: "__workspace__", groupId: "g-top", cwd: "/fake/workspace/Apps/crew/groups/g-top" })]);
    await tick();
    expect(heard.at(-1)).toMatchObject({ tab: { tabId, groupId: "g-top" }, changes: ["opened"] });
    // The workspace root by default; resumed into the group too.
    const resumed = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-old", groupId: "g-top" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ tabId: resumed.tabId, projectId: "__workspace__", groupId: "g-top", cwd: "", sessionId: "s-old" });
    expect(fake.activeProject.id).toBe("p-alpha");
    expect(await codeOf(host.agentTabs.focus(tabId))).toBe("invalid-params");
    expect(fake.focusedAgentTabs).toEqual([]);
    // A sub-group or an unknown group has none; the group's session is no crewmate.
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", groupId: "g-sub" }))).toBe("invalid-params");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", groupId: "g-gone" }))).toBe("not-found");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", groupId: "g-top", crewmate: true }))).toBe("invalid-params");
    expect(await codeOf(host.agentTabs.resume({ agentId: "claude", sessionId: "s-old", groupId: "g-top", crewmate: true }))).toBe("invalid-params");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", groupId: "g-top", projectId: "p-alpha" }))).toBe("invalid-params");
    expect(fake.openedAgentTabs).toHaveLength(2);
    // The app may close its group's session like any tab it opened.
    expect(await host.agentTabs.close(tabId)).toEqual({ closed: true });
  });

  it.each(["backend", "screen"] as const)("a %s, in no project, launches and resumes a group's session by groupId alone", async (surface) => {
    const fake = createFakeHost({
      manifest: { ...MANIFEST, screens: { "first-mate": { title: "First mate" } } },
      now: () => NOW,
      groups: [{ id: "g-top", name: "Pomade" }],
      projects: [{ id: "p-alpha", name: "Alpha", root: "Projects/alpha" }],
      files: { "Projects/alpha/README.md": "# A\n" },
      sessions: [{ agentId: "claude", sessionId: "s-old" }],
    });
    const r = await connect({ transport: fake.createTransport({ surface }), keySource: null });
    if (r.status !== "connected") throw new Error(r.status);
    const { tabId } = await r.host.agentTabs.launch({ agentId: "claude", groupId: "g-top" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ tabId, projectId: "__workspace__", groupId: "g-top" });
    const resumed = await r.host.agentTabs.resume({ agentId: "claude", sessionId: "s-old", groupId: "g-top" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ tabId: resumed.tabId, projectId: "__workspace__", groupId: "g-top" });
    // Naming no group still defaults to the Workspace project.
    await r.host.agentTabs.launch({ agentId: "claude" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ projectId: "__workspace__" });
    expect(fake.openedAgentTabs.at(-1)).not.toHaveProperty("groupId");
  });

  it("launch records the effort the app named, trimmed, beside the model", async () => {
    const { host, fake } = await client();
    await host.agentTabs.launch({ agentId: "claude", model: "opus", effort: " max " });
    await host.agentTabs.launch({ agentId: "codex", effort: "high" });
    await host.agentTabs.launch({ agentId: "claude" });
    expect(fake.openedAgentTabs.map((t) => [t.model, t.effort])).toEqual([
      ["opus", "max"],
      [undefined, "high"],
      [undefined, undefined],
    ]);
    expect(fake.openedAgentTabs[2]).not.toHaveProperty("effort");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", effort: "very high" }))).toBe("invalid-params");
  });

  it("an app's launch and resume refuse an agent the project does not offer, a live tab's too (pomade:T-397); the Workspace project offers every agent", async () => {
    const { host, fake } = await client(
      {
        sessions: [{ agentId: "codex", sessionId: "s-b" }],
        agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "codex", sessionId: "s-live", state: "idle" }],
      },
      { ...MANIFEST, id: "crew" },
    );
    fake.updateProject("p-beta", { visibleAgents: ["claude"] });
    const refused = host.agentTabs.launch({ agentId: "codex", projectId: "p-beta" });
    await expect(refused).rejects.toMatchObject({ code: "capability-denied" });
    await expect(refused).rejects.toThrow('The project "Beta" does not offer the agent "codex"');
    expect(await codeOf(host.agentTabs.resume({ agentId: "codex", sessionId: "s-b", projectId: "p-beta" }))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.resume({ agentId: "codex", sessionId: "s-live", projectId: "p-beta" }))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.launch({ agentId: "ghost", projectId: "p-beta" }))).toBe("not-found");
    expect(fake.openedAgentTabs).toEqual([]);
    await host.agentTabs.launch({ agentId: "claude", projectId: "p-beta" });
    await host.agentTabs.launch({ agentId: "codex", projectId: "__workspace__" });
    fake.updateProject("p-beta", { visibleAgents: [] });
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", projectId: "p-beta" }))).toBe("capability-denied");
    fake.updateProject("p-beta", { visibleAgents: ["*"] });
    await host.agentTabs.resume({ agentId: "codex", sessionId: "s-b", projectId: "p-beta" });
    expect(fake.openedAgentTabs.map((t) => [t.agentId, t.projectId])).toEqual([
      ["claude", "p-beta"],
      ["codex", "__workspace__"],
      ["codex", "p-beta"],
    ]);
  });

  it("the roster app's starts are the person's: it launches and resumes any agent in any project (pomade:T-397)", async () => {
    const { host, fake } = await client({ sessions: [{ agentId: "codex", sessionId: "s-b" }] });
    fake.updateProject("p-beta", { visibleAgents: [] });
    await host.agentTabs.launch({ agentId: "codex", projectId: "p-beta" });
    await host.agentTabs.resume({ agentId: "codex", sessionId: "s-b", projectId: "p-beta" });
    expect(fake.openedAgentTabs.map((t) => [t.agentId, t.projectId])).toEqual([
      ["codex", "p-beta"],
      ["codex", "p-beta"],
    ]);
  });

  it("resume opens a session in the mode the app names; an unknown mode is refused; a bound tab is returned as it runs", async () => {
    const { host, fake } = await client({
      sessions: [
        { agentId: "claude", sessionId: "s-a" },
        { agentId: "codex", sessionId: "s-b" },
      ],
      agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s-live", state: "idle" }],
    });
    const a = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-a", mode: "full-autonomy" });
    const b = await host.agentTabs.resume({ agentId: "codex", sessionId: "s-b" });
    expect(fake.openedAgentTabs.map((t) => [t.tabId, t.sessionId, t.mode])).toEqual([
      [a.tabId, "s-a", "full-autonomy"],
      [b.tabId, "s-b", "normal"],
    ]);
    expect(await codeOf(host.agentTabs.resume({ agentId: "codex", sessionId: "s-b", mode: "turbo" }))).toBe("invalid-params");
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s-live", mode: "full-autonomy" })).toEqual({ tabId: "t1" });
    expect(fake.openedAgentTabs).toHaveLength(2);
  });

  it("resume records the model and effort the app named, trimmed; refuses a malformed one; a bound tab is returned as it runs", async () => {
    const { host, fake } = await client({
      sessions: [
        { agentId: "claude", sessionId: "s-a" },
        { agentId: "codex", sessionId: "s-b" },
        { agentId: "claude", sessionId: "s-c" },
      ],
      agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s-live", state: "idle" }],
    });
    await host.agentTabs.resume({ agentId: "claude", sessionId: "s-a", model: " opus ", effort: "max" });
    await host.agentTabs.resume({ agentId: "codex", sessionId: "s-b", mode: "full-autonomy", effort: "high" });
    await host.agentTabs.resume({ agentId: "claude", sessionId: "s-c" });
    expect(fake.openedAgentTabs.map((t) => [t.sessionId, t.mode, t.model, t.effort])).toEqual([
      ["s-a", "normal", "opus", "max"],
      ["s-b", "full-autonomy", undefined, "high"],
      ["s-c", "normal", undefined, undefined],
    ]);
    expect(fake.openedAgentTabs[2]).not.toHaveProperty("model");
    expect(fake.openedAgentTabs[2]).not.toHaveProperty("effort");
    for (const bad of [{ model: "a b" }, { effort: "-x" }, { model: "" }]) {
      expect(await codeOf(host.agentTabs.resume({ agentId: "claude", sessionId: "s-a", ...bad }))).toBe("invalid-params");
    }
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s-live", model: "sonnet" })).toEqual({ tabId: "t1" });
    expect(fake.openedAgentTabs).toHaveLength(3);
  });

  it("resume opens a known session, focuses the tab already bound to it, refuses an unknown one", async () => {
    const { host, fake } = await client({
      sessions: [{ agentId: "claude", sessionId: "s-old", cwd: "Projects/alpha" }],
      agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s-live", state: "idle" }],
    });
    const { tabId } = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-old" });
    expect(fake.openedAgentTabs.at(-1)).toMatchObject({ tabId, sessionId: "s-old", cwd: "Projects/alpha" });
    expect(fake.agentTabs.find((t) => t.tabId === tabId)?.sessionId).toBe("s-old");
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s-live" })).toEqual({ tabId: "t1" });
    expect(fake.focusedAgentTabs).toEqual(["t1"]);
    expect(fake.activeProject.id).toBe("p-beta");
    expect(await codeOf(host.agentTabs.resume({ agentId: "claude", sessionId: "s-none" }))).toBe("not-found");
  });

  it("background: launch and resume open the tab, or return the bound one, and nothing comes to the front", async () => {
    const { host, fake } = await client({
      sessions: [{ agentId: "claude", sessionId: "s-old" }],
      agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s-live", state: "idle" }],
    });
    const front = fake.activeProject.id;
    const heard = await changes(host);
    const a = await host.agentTabs.launch({ agentId: "claude", projectId: "p-beta", prompt: "Go", background: true });
    const b = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-old", projectId: "p-beta", background: true });
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s-live", background: true })).toEqual({ tabId: "t1" });
    await tick();
    expect(front).not.toBe("p-beta");
    expect(fake.activeProject.id).toBe(front);
    expect(fake.focusedAgentTabs).toEqual([]);
    expect(fake.openedAgentTabs).toEqual([
      { kind: "agent", tabId: a.tabId, projectId: "p-beta", agentId: "claude", cwd: "Projects/beta", mode: "normal", prompt: "Go", background: true },
      { kind: "agent", tabId: b.tabId, projectId: "p-beta", agentId: "claude", cwd: "Projects/beta", mode: "normal", sessionId: "s-old", background: true },
    ]);
    expect(heard.map((h) => [h.tab.tabId, h.changes])).toEqual([
      [a.tabId, ["opened"]],
      [b.tabId, ["opened"]],
    ]);
  });

  it("cwd may be a worktree under .pomade: a folder there without a .git file is refused, a missing one is not found", async () => {
    const { host, fake } = await client();
    fake.writeFile(".pomade/worktrees/quizlab/new-quiz/.git", "gitdir: /fake/workspace/quizlab/.git/worktrees/new-quiz");
    fake.writeFile(".pomade/worktrees/quizlab/new-quiz/src/main.ts", "");
    fake.writeFile(".pomade/worktrees/quizlab/plain/notes.md", "");
    for (const cwd of [".pomade/worktrees/quizlab/new-quiz", ".pomade/worktrees/quizlab/new-quiz/src"]) {
      await host.agentTabs.launch({ agentId: "claude", cwd });
      expect(fake.openedAgentTabs.at(-1)?.cwd).toBe(cwd);
    }
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", cwd: ".pomade/worktrees/quizlab/plain" }))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", cwd: ".pomade/worktrees/quizlab/gone" }))).toBe("not-found");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude", cwd: ".pomade/state" }))).toBe("capability-denied");
  });

  it("focus switches to the tab's project; updates and closes are heard with what changed", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude" }] });
    const heard = await changes(host);
    await host.agentTabs.focus("t1");
    expect(fake.activeProject.id).toBe("p-beta");
    fake.updateAgentTab("t1", { sessionId: "s1", state: "working" });
    fake.updateAgentTab("t1", { state: "working" });
    fake.closeAgentTab("t1");
    await tick();
    expect(heard.map((h) => [h.changes, h.tab.state])).toEqual([
      [["session", "state"], "working"],
      [["closed"], "exited"],
    ]);
    expect(fake.agentTabs).toEqual([]);
  });

  it("focus brings back a tab waiting to come back after a restart: its project active, the tab idle, heard; sendText does not", async () => {
    const { host, fake } = await client({
      agentTabs: [
        { tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", state: "working" },
        { tabId: "t2", projectId: "p-beta", agentId: "codex", sessionId: "s2", waitingToComeBack: true },
      ],
    });
    const heard = await changes(host);
    fake.setAgentWaitingToComeBack("t1", true);
    expect(fake.agentTabs.map((t) => t.state)).toEqual(["exited", "exited"]);
    expect(await host.agentTabs.sendText({ tabId: "t1", text: "Go" })).toEqual({ sent: false, reason: "exited" });
    expect(fake.agentTabs[0]!.state).toBe("exited");
    expect(fake.activeProject.id).toBe("p-alpha");
    await host.agentTabs.focus("t1");
    await host.agentTabs.focus("t2");
    await tick();
    expect(fake.activeProject.id).toBe("p-beta");
    expect(fake.agentTabs.map((t) => [t.state, t.sessionId])).toEqual([["idle", "s1"], ["idle", "s2"]]);
    expect(heard.map((h) => [h.tab.tabId, h.changes, h.tab.state])).toEqual([
      ["t1", ["state"], "exited"],
      ["t1", ["state"], "idle"],
      ["t2", ["state"], "idle"],
    ]);
    expect(fake.sentAgentTexts).toEqual([]);
  });

  it("resume of the session a waiting tab holds brings that tab back, no second tab: in front, or left where it is with background", async () => {
    const { host, fake } = await client({
      sessions: [{ agentId: "claude", sessionId: "s1" }, { agentId: "claude", sessionId: "s2" }],
      agentTabs: [
        { tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", waitingToComeBack: true },
        { tabId: "t2", projectId: "p-beta", agentId: "claude", sessionId: "s2", waitingToComeBack: true },
      ],
    });
    const heard = await changes(host);
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s2", background: true })).toEqual({ tabId: "t2" });
    await tick();
    expect(fake.activeProject.id).toBe("p-alpha");
    expect(fake.focusedAgentTabs).toEqual([]);
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s1" })).toEqual({ tabId: "t1" });
    await tick();
    expect(fake.activeProject.id).toBe("p-beta");
    expect(fake.focusedAgentTabs).toEqual(["t1"]);
    expect(fake.openedAgentTabs).toEqual([]);
    expect(fake.agentTabs.map((t) => [t.tabId, t.state])).toEqual([["t1", "idle"], ["t2", "idle"]]);
    expect(heard.map((h) => [h.tab.tabId, h.changes, h.tab.state])).toEqual([
      ["t2", ["state"], "idle"],
      ["t1", ["state"], "idle"],
    ]);
  });

  it("resume of the session of a tab whose session ended opens a new tab", async () => {
    const { host, fake } = await client({
      sessions: [{ agentId: "claude", sessionId: "s1" }],
      agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", waitingToComeBack: true }],
    });
    fake.setAgentWaitingToComeBack("t1", false);
    const { tabId } = await host.agentTabs.resume({ agentId: "claude", sessionId: "s1", projectId: "p-beta" });
    expect(tabId).not.toBe("t1");
    expect(fake.openedAgentTabs.map((t) => t.tabId)).toEqual([tabId]);
    expect(fake.agentTabs.map((t) => [t.tabId, t.state])).toEqual([["t1", "exited"], [tabId, "idle"]]);
  });

  it("focus leaves a tab whose session ended exited", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", waitingToComeBack: true }] });
    fake.setAgentWaitingToComeBack("t1", false);
    fake.updateAgentTab("t1", { state: "exited" });
    const heard = await changes(host);
    await host.agentTabs.focus("t1");
    await tick();
    expect(fake.activeProject.id).toBe("p-beta");
    expect(fake.agentTabs[0]!.state).toBe("exited");
    expect(heard).toEqual([]);
  });

  it("a background launch's dropped prompt is heard with the tab; the tab stays", async () => {
    const manifest = { ...MANIFEST, events: { subscribe: ["agentTab.changed", "agentTab.promptDropped"] } };
    const { host, fake } = await client({}, manifest);
    const heard: unknown[] = [];
    await host.events.subscribe("agentTab.promptDropped", (p) => heard.push(p));
    const { tabId } = await host.agentTabs.launch({ agentId: "claude", projectId: "p-beta", prompt: "Plan the beds.", background: true });
    fake.dropAgentPrompt(tabId);
    await tick();
    expect(heard).toEqual([{ tabId, projectId: "p-beta", agentId: "claude" }]);
    expect(fake.agentTabs.map((t) => t.tabId)).toEqual([tabId]);
    expect(() => fake.dropAgentPrompt("gone")).toThrow(/no agent tab "gone"/);
  });

  it("a session change says why and what the tab was bound to before", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude" }] });
    const heard = await changes(host);
    fake.updateAgentTab("t1", { sessionId: "s1" });
    fake.updateAgentTab("t1", { sessionId: "s2" }, "fork");
    fake.updateAgentTab("t1", { sessionId: null }, "clear");
    fake.updateAgentTab("t1", { sessionId: "s3" }, "clear");
    fake.updateAgentTab("t1", { sessionId: "s4" });
    fake.updateAgentTab("t1", { state: "working" }, "resume");
    await tick();
    expect(heard.map((h) => [h.changes, h.session])).toEqual([
      [["session"], { cause: "first", previousSessionId: null }],
      [["session"], { cause: "fork", previousSessionId: "s1" }],
      [["session"], { cause: "unknown", previousSessionId: "s2" }],
      [["session"], { cause: "clear", previousSessionId: null }],
      [["session"], { cause: "unknown", previousSessionId: "s3" }],
      [["state"], undefined],
    ]);
  });

  it("the end of a turn not seen is an event of its own after the state's; focus shows the tab, so it is seen", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", state: "working", seen: true }] });
    const heard = await changes(host);
    fake.updateAgentTab("t1", { state: "idle", seen: false });
    fake.updateAgentTab("t1", { seen: false });
    await host.agentTabs.resume({ agentId: "claude", sessionId: "s1", projectId: "p-beta", background: true });
    await host.agentTabs.focus("t1");
    await host.agentTabs.focus("t1");
    fake.updateAgentTab("t1", { seen: false });
    await host.agentTabs.resume({ agentId: "claude", sessionId: "s1", projectId: "p-beta" });
    await tick();
    expect(heard.map((h) => [h.changes, h.tab.state, h.tab.seen])).toEqual([
      [["state"], "idle", false],
      [["seen"], "idle", false],
      [["seen"], "idle", true],
      [["seen"], "idle", false],
      [["seen"], "idle", true],
    ]);
  });

  it("a tab whose seen mark no test set says nothing of it, as with a Pomade that does not", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude" }] });
    const heard = await changes(host);
    await host.agentTabs.focus("t1");
    fake.updateAgentTab("t1", { state: "working" });
    await tick();
    expect(heard.map((h) => h.changes)).toEqual([["state"]]);
    expect((await host.agentTabs.list())[0]).not.toHaveProperty("seen");
  });

  it("sendText records the message; the tab in front and the active project stay", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude", sessionId: "s1", state: "working" }] });
    expect(await host.agentTabs.sendText({ tabId: "t1", text: "One\nTwo" })).toEqual({ sent: true });
    expect(await host.agentTabs.sendText({ tabId: "t1", text: "Three", sessionId: "s1" })).toEqual({ sent: true });
    expect(fake.sentAgentTexts).toEqual([{ tabId: "t1", text: "One\nTwo" }, { tabId: "t1", text: "Three" }]);
    expect(fake.focusedAgentTabs).toEqual([]);
    expect(fake.activeProject.id).toBe("p-alpha");
  });

  it("sendText says why nothing was sent: exited, other-session (also when the session is not known), needs-you, draft; a closed tab is not-found", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-beta", agentId: "claude" }] });
    const send = (sessionId?: string) => host.agentTabs.sendText({ tabId: "t1", text: "Go", ...(sessionId ? { sessionId } : {}) });
    expect(await send("s1")).toEqual({ sent: false, reason: "other-session" });
    fake.updateAgentTab("t1", { sessionId: "s2", state: "needs-you" });
    expect(await send("s1")).toEqual({ sent: false, reason: "other-session" });
    expect(await send("s2")).toEqual({ sent: false, reason: "needs-you" });
    fake.updateAgentTab("t1", { state: "idle" });
    fake.setAgentDraft("t1", true);
    expect(await send()).toEqual({ sent: false, reason: "draft" });
    fake.setAgentDraft("t1", false);
    fake.updateAgentTab("t1", { state: "exited" });
    expect(await send("s1")).toEqual({ sent: false, reason: "exited" });
    fake.closeAgentTab("t1");
    expect(await codeOf(send())).toBe("not-found");
    expect(await codeOf(host.agentTabs.sendText({ tabId: "t1", text: " " }))).toBe("invalid-params");
    expect(fake.sentAgentTexts).toEqual([]);
  });

  it("close ends a tab the app launched or resumed into a new tab: it leaves the list with a closed change", async () => {
    const { host, fake } = await client({ sessions: [{ agentId: "claude", sessionId: "s-old" }] });
    const heard = await changes(host);
    const { tabId: launched } = await host.agentTabs.launch({ agentId: "claude", background: true });
    const { tabId: resumed } = await host.agentTabs.resume({ agentId: "claude", sessionId: "s-old", background: true });
    fake.updateAgentTab(resumed, { state: "exited" });
    expect(await host.agentTabs.close(launched)).toEqual({ closed: true });
    expect(await host.agentTabs.close(resumed)).toEqual({ closed: true });
    expect(fake.agentTabs).toEqual([]);
    expect(fake.closedAgentTabs).toEqual([launched, resumed]);
    expect(heard.filter((c) => c.changes.includes("closed")).map((c) => [c.tab.tabId, c.tab.state])).toEqual([
      [launched, "exited"],
      [resumed, "exited"],
    ]);
    expect(await host.agentTabs.close(launched)).toEqual({ closed: false, reason: "unknown-tab" });
  });

  it("close refuses the person's tab, a seeded tab the app did not open, and an agent that works, waits or holds a draft", async () => {
    const { host, fake } = await client({
      agentTabs: [
        { tabId: "theirs", projectId: "p-alpha", agentId: "claude" },
        { tabId: "mine", projectId: "p-beta", agentId: "claude", state: "working", openedByApp: true },
      ],
    });
    expect(await host.agentTabs.close("theirs")).toEqual({ closed: false, reason: "not-yours" });
    expect(await host.agentTabs.close("nope")).toEqual({ closed: false, reason: "unknown-tab" });
    expect(await host.agentTabs.close("mine")).toEqual({ closed: false, reason: "working" });
    fake.updateAgentTab("mine", { state: "needs-you" });
    expect(await host.agentTabs.close("mine")).toEqual({ closed: false, reason: "needs-you" });
    fake.updateAgentTab("mine", { state: "idle" });
    fake.setAgentDraft("mine", true);
    expect(await host.agentTabs.close("mine")).toEqual({ closed: false, reason: "draft" });
    expect(fake.agentTabs.map((t) => t.tabId)).toEqual(["theirs", "mine"]);
    expect(fake.closedAgentTabs).toEqual([]);
    fake.setAgentDraft("mine", false);
    expect(await host.agentTabs.close("mine")).toEqual({ closed: true });
    expect(fake.activeProject.id).toBe("p-alpha");
  });

  it("close with endBackgroundWork ends an idle agent whose background work still goes; without it, or on a turn, a wait or a draft, it is refused", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "mine", projectId: "p-alpha", agentId: "claude", openedByApp: true }] });
    fake.setAgentBackgroundWork("mine", true);
    expect(await host.agentTabs.close("mine")).toEqual({ closed: false, reason: "working" });
    expect(await host.agentTabs.close("mine", { endBackgroundWork: false })).toEqual({ closed: false, reason: "working" });
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: false, reason: "idle" });
    fake.updateAgentTab("mine", { state: "working" });
    expect(await host.agentTabs.close("mine", { endBackgroundWork: true })).toEqual({ closed: false, reason: "working" });
    fake.updateAgentTab("mine", { state: "needs-you" });
    expect(await host.agentTabs.close("mine", { endBackgroundWork: true })).toEqual({ closed: false, reason: "needs-you" });
    fake.updateAgentTab("mine", { state: "idle" });
    fake.setAgentDraft("mine", true);
    expect(await host.agentTabs.close("mine", { endBackgroundWork: true })).toEqual({ closed: false, reason: "draft" });
    expect(fake.closedAgentTabs).toEqual([]);
    fake.setAgentDraft("mine", false);
    expect(await host.agentTabs.close("mine", { endBackgroundWork: true })).toEqual({ closed: true });
    expect(fake.closedAgentTabs).toEqual(["mine"]);
  });

  it("background work that has ended no longer holds a close; endBackgroundWork on an agent without any closes it as a plain close does", async () => {
    const { host, fake } = await client({});
    const { tabId: a } = await host.agentTabs.launch({ agentId: "claude", background: true });
    const { tabId: b } = await host.agentTabs.launch({ agentId: "claude", background: true });
    fake.setAgentBackgroundWork(a, true);
    fake.setAgentBackgroundWork(a, false);
    expect(await host.agentTabs.close(a)).toEqual({ closed: true });
    expect(await host.agentTabs.close(b, { endBackgroundWork: true })).toEqual({ closed: true });
    expect(await codeOf(host.agentTabs.close("x", { endBackgroundWork: "yes" as unknown as boolean }))).toBe("invalid-params");
  });

  it("close of a bound session's tab that resume only returned stays not-yours", async () => {
    const { host } = await client({ agentTabs: [{ tabId: "t1", projectId: "p-alpha", agentId: "claude", sessionId: "s1" }] });
    expect(await host.agentTabs.resume({ agentId: "claude", sessionId: "s1", background: true })).toEqual({ tabId: "t1" });
    expect(await host.agentTabs.close("t1")).toEqual({ closed: false, reason: "not-yours" });
  });

  it("interrupt ends the turn of a tab the app opened: a working agent rests, one at a permission or question prompt too", async () => {
    const { host, fake } = await client({});
    const heard = await changes(host);
    const { tabId: a } = await host.agentTabs.launch({ agentId: "claude", background: true });
    const { tabId: b } = await host.agentTabs.launch({ agentId: "codex", background: true });
    fake.updateAgentTab(a, { state: "working" });
    fake.updateAgentTab(b, { state: "needs-you" });
    expect(await host.agentTabs.interrupt(a)).toEqual({ interrupted: true });
    expect(await host.agentTabs.interrupt(b)).toEqual({ interrupted: true });
    expect(fake.agentTabs.map((t) => [t.tabId, t.state])).toEqual([
      [a, "idle"],
      [b, "idle"],
    ]);
    expect(fake.interruptedAgentTabs).toEqual([a, b]);
    expect(heard.filter((c) => c.changes.includes("state")).map((c) => [c.tab.tabId, c.tab.state])).toEqual([
      [a, "working"],
      [b, "needs-you"],
      [a, "idle"],
      [b, "idle"],
    ]);
    expect(await host.agentTabs.close(a)).toEqual({ closed: true });
  });

  it("interrupt with text the person typed in the input box: the turn ends, the agent is idle, and close refuses the text as a draft", async () => {
    const { host, fake } = await client({ agentTabs: [{ tabId: "mine", projectId: "p-alpha", agentId: "claude", state: "working", openedByApp: true }] });
    fake.setAgentDraft("mine", true);
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: true });
    expect(fake.agentTabs[0]?.state).toBe("idle");
    expect(await host.agentTabs.close("mine")).toEqual({ closed: false, reason: "draft" });
  });

  it("interrupt refuses another's tab, an unknown one, an idle or exited agent, and a set refusal; nothing changes", async () => {
    const { host, fake } = await client({
      agentTabs: [
        { tabId: "theirs", projectId: "p-alpha", agentId: "claude", state: "working" },
        { tabId: "mine", projectId: "p-beta", agentId: "claude", openedByApp: true },
      ],
    });
    expect(await host.agentTabs.interrupt("theirs")).toEqual({ interrupted: false, reason: "not-yours" });
    expect(await host.agentTabs.interrupt("nope")).toEqual({ interrupted: false, reason: "unknown-tab" });
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: false, reason: "idle" });
    fake.updateAgentTab("mine", { state: "needs-you" });
    fake.refuseAgentInterrupt("mine", "needs-you");
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: false, reason: "needs-you" });
    fake.updateAgentTab("mine", { state: "working" });
    fake.refuseAgentInterrupt("mine", "working");
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: false, reason: "working" });
    expect(fake.agentTabs.map((t) => [t.tabId, t.state])).toEqual([
      ["theirs", "working"],
      ["mine", "working"],
    ]);
    fake.refuseAgentInterrupt("mine", null);
    fake.updateAgentTab("mine", { state: "exited" });
    expect(await host.agentTabs.interrupt("mine")).toEqual({ interrupted: false, reason: "exited" });
    expect(fake.interruptedAgentTabs).toEqual([]);
  });

  it("needs its capabilities", async () => {
    const { host } = await client({}, { ...MANIFEST, capabilities: [] });
    expect(await codeOf(host.agentTabs.list())).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.setTitle("t", "x"))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.sendText({ tabId: "t", text: "x" }))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.close("t"))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.interrupt("t"))).toBe("capability-denied");
    expect(await codeOf(host.agentTabs.launch({ agentId: "claude" }))).toBe("capability-denied");
  });
});
