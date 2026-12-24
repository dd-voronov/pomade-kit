import { describe, expect, it } from "vitest";

import {
  AGENT_PROMPT_MAX,
  AGENT_TAB_CLOSE_REFUSALS,
  AGENT_TAB_INTERRUPT_REFUSALS,
  AGENT_TAB_SESSION_CAUSES,
  checkAgentTabTitle,
  checkRosterList,
  groupSessionProblem,
  isAgentTabChanged,
  parseAgentTabsParams,
  pickAgentTabInfo,
  providerModes,
  splitAgentTabChanges,
  type AgentTabInfo,
} from "./agent-tabs.js";
import { parseHostMessage } from "./guards.js";
import { METHOD_CAPABILITY } from "./types.js";

const TAB: AgentTabInfo = {
  tabId: "t1",
  projectId: "p1",
  agentId: "claude",
  cwd: "/ws/Projects/alpha",
  launchedAt: "2026-11-11T10:00:00.000Z",
  sessionId: null,
  title: "Claude",
  titleSource: "default",
  unnamed: false,
  state: "idle",
};

describe("agentTabs params", () => {
  it("list: projectId optional; unknown keys dropped", () => {
    expect(parseAgentTabsParams("agentTabs.list", undefined)).toEqual({ ok: true, params: {} });
    expect(parseAgentTabsParams("agentTabs.list", { projectId: "p1", x: 1 })).toEqual({ ok: true, params: { projectId: "p1" } });
    expect(parseAgentTabsParams("agentTabs.list", { projectId: 3 })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(parseAgentTabsParams("agentTabs.list", [1])).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("setTitle: a trimmed one-line title, or null for unnamed; title is required", () => {
    expect(parseAgentTabsParams("agentTabs.setTitle", { tabId: "t1", title: "  G4 tickets " })).toEqual({
      ok: true,
      params: { tabId: "t1", title: "G4 tickets" },
    });
    expect(parseAgentTabsParams("agentTabs.setTitle", { tabId: "t1", title: null })).toEqual({ ok: true, params: { tabId: "t1", title: null } });
    for (const bad of [{ tabId: "t1" }, { tabId: "t1", title: "" }, { tabId: "t1", title: "a\nb" }, { tabId: "t1", title: 5 }, { title: "x" }]) {
      expect(parseAgentTabsParams("agentTabs.setTitle", bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("titles: at most 200 characters", () => {
    expect(checkAgentTabTitle("x".repeat(200))).toEqual({ ok: true, title: "x".repeat(200) });
    expect(checkAgentTabTitle("x".repeat(201))).toMatchObject({ ok: false });
  });

  it("launch: agent id, optional project, cwd by the path rule, mode id, non-empty prompt", () => {
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude-pm", projectId: "p1", cwd: "Projects/alpha/", mode: "full-autonomy", prompt: "Hi" })).toEqual({
      ok: true,
      params: { agentId: "claude-pm", projectId: "p1", cwd: "Projects/alpha", mode: "full-autonomy", prompt: "Hi" },
    });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude" })).toEqual({ ok: true, params: { agentId: "claude" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", cwd: "../x" })).toMatchObject({ ok: false, error: { code: "outside-workspace" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", cwd: "/abs" })).toMatchObject({ ok: false, error: { code: "outside-workspace" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", cwd: ".pomade/x" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    for (const bad of [{}, { agentId: "a/b" }, { agentId: " a" }, { agentId: "claude", mode: "" }, { agentId: "claude", prompt: "  " }, { agentId: "claude", prompt: "x".repeat(16385) }]) {
      expect(parseAgentTabsParams("agentTabs.launch", bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("launch model: trimmed, kept as named; anything but one word not starting with - is refused", () => {
    for (const [given, kept] of [
      ["opus", "opus"],
      ["claude-opus-5-5", "claude-opus-5-5"],
      ["gpt-5.5", "gpt-5.5"],
      ["  sonnet\t", "sonnet"],
      ["provider/model:v2", "provider/model:v2"],
      ["it's$(odd)", "it's$(odd)"],
      ["é-modèle", "é-modèle"],
    ]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", model: given })).toEqual({ ok: true, params: { agentId: "claude", model: kept } });
    }
    for (const model of ["", "   ", "a b", "x --resume y", "a\u00a0b", "a\nb", "a\rb", "a\u0000b", "a\u001bb", "a\u007fb", "-x", "--dangerously-skip-permissions", " -x", 5, null, true, ["opus"], {}]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", model })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", model: undefined })).toEqual({ ok: true, params: { agentId: "claude" } });
  });

  it("background: true is kept, false is the default and dropped, anything else is refused — on launch and resume", () => {
    const resume = { agentId: "claude", sessionId: "s1" };
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", background: true })).toEqual({ ok: true, params: { agentId: "claude", background: true } });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, background: true })).toEqual({ ok: true, params: { ...resume, background: true } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", background: false })).toEqual({ ok: true, params: { agentId: "claude" } });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, background: false })).toEqual({ ok: true, params: resume });
    for (const background of ["true", 1, null, {}]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", background })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
      expect(parseAgentTabsParams("agentTabs.resume", { ...resume, background })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("crewmate: true is kept on launch, false is the default and dropped, anything else is refused", () => {
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", crewmate: true })).toEqual({ ok: true, params: { agentId: "claude", crewmate: true } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", crewmate: false })).toEqual({ ok: true, params: { agentId: "claude" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", crewmate: undefined })).toEqual({ ok: true, params: { agentId: "claude" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", background: true, crewmate: true, prompt: "Go" })).toEqual({
      ok: true,
      params: { agentId: "claude", prompt: "Go", background: true, crewmate: true },
    });
    for (const crewmate of ["true", 1, 0, null, {}, []]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", crewmate })).toMatchObject({ ok: false, error: { code: "invalid-params", message: '"crewmate" must be a boolean' } });
    }
  });

  it("crewmate: true is kept on resume too, false dropped, anything else refused", () => {
    const resume = { agentId: "claude", sessionId: "s1" };
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, crewmate: true })).toEqual({ ok: true, params: { ...resume, crewmate: true } });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, crewmate: false })).toEqual({ ok: true, params: resume });
    for (const crewmate of ["true", 1, null]) {
      expect(parseAgentTabsParams("agentTabs.resume", { ...resume, crewmate })).toMatchObject({ ok: false, error: { code: "invalid-params", message: '"crewmate" must be a boolean' } });
    }
  });

  it("endBackgroundWork: true is kept on close, false is the default and dropped, anything else is refused; interrupt takes none", () => {
    expect(parseAgentTabsParams("agentTabs.close", { tabId: "t1", endBackgroundWork: true })).toEqual({ ok: true, params: { tabId: "t1", endBackgroundWork: true } });
    expect(parseAgentTabsParams("agentTabs.close", { tabId: "t1", endBackgroundWork: false })).toEqual({ ok: true, params: { tabId: "t1" } });
    expect(parseAgentTabsParams("agentTabs.close", { tabId: "t1" })).toEqual({ ok: true, params: { tabId: "t1" } });
    for (const endBackgroundWork of ["true", 1, 0, null, {}, []]) {
      expect(parseAgentTabsParams("agentTabs.close", { tabId: "t1", endBackgroundWork })).toMatchObject({
        ok: false,
        error: { code: "invalid-params", message: '"endBackgroundWork" must be a boolean' },
      });
    }
    expect(parseAgentTabsParams("agentTabs.interrupt", { tabId: "t1", endBackgroundWork: true })).toEqual({ ok: true, params: { tabId: "t1" } });
  });

  it("groupId: a group's session on launch and resume; never beside projectId, nor a crewmate", () => {
    const resume = { agentId: "claude", sessionId: "s1" };
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", groupId: "_g1", cwd: "Apps/crew/groups/g1", prompt: "Hi" })).toEqual({
      ok: true,
      params: { agentId: "claude", cwd: "Apps/crew/groups/g1", prompt: "Hi", groupId: "_g1" },
    });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, groupId: "g1", background: true })).toEqual({ ok: true, params: { ...resume, background: true, groupId: "g1" } });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", groupId: "g1", crewmate: false })).toEqual({ ok: true, params: { agentId: "claude", groupId: "g1" } });
    for (const groupId of ["", 1, null, true, {}, ["g1"]]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", groupId })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
      expect(parseAgentTabsParams("agentTabs.resume", { ...resume, groupId })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
    const both = { code: "invalid-params", message: 'A session takes "groupId" or "projectId", not both' };
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", groupId: "g1", projectId: "p1" })).toMatchObject({ ok: false, error: both });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, groupId: "g1", projectId: "p1" })).toMatchObject({ ok: false, error: both });
    const crew = { code: "invalid-params", message: 'A group\'s session is no crewmate: "crewmate" goes with a project' };
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", groupId: "g1", crewmate: true })).toMatchObject({ ok: false, error: crew });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, groupId: "g1", crewmate: true })).toMatchObject({ ok: false, error: crew });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, groupId: "g1", crewmate: false })).toEqual({ ok: true, params: { ...resume, groupId: "g1" } });
  });

  it("groupSessionProblem: a top-level group has a session of its own; an unknown one is not found, a sub-group refused", () => {
    const parents: Record<string, string | null> = { top: null, sub: "top" };
    const parentOf = (id: string) => parents[id];
    expect(groupSessionProblem("top", parentOf)).toBeNull();
    expect(groupSessionProblem("sub", parentOf)).toEqual({ code: "invalid-params", message: 'Group "sub" is a sub-group: only a top-level group has a session of its own' });
    expect(groupSessionProblem("gone", parentOf)).toEqual({ code: "not-found", message: 'No group "gone"' });
  });

  it("cwd: a worktree folder under .pomade is accepted, any other path there is refused", () => {
    const calls = (cwd: string) => [
      parseAgentTabsParams("agentTabs.launch", { agentId: "claude", cwd }),
      parseAgentTabsParams("agentTabs.resume", { agentId: "claude", sessionId: "s1", cwd }),
    ];
    for (const { cwd, path } of [
      { cwd: ".pomade/worktrees/quizlab/new-quiz", path: ".pomade/worktrees/quizlab/new-quiz" },
      { cwd: "./.pomade/worktrees/libs/core/new-quiz/src/", path: ".pomade/worktrees/libs/core/new-quiz/src" },
      { cwd: "Projects/quizlab/.pomade/worktrees/quizlab/new-quiz", path: "Projects/quizlab/.pomade/worktrees/quizlab/new-quiz" },
    ]) {
      for (const r of calls(cwd)) expect(r).toMatchObject({ ok: true, params: { cwd: path } });
    }
    for (const cwd of [".pomade", ".pomade/state", ".pomade/worktrees", ".pomade/worktrees/quizlab", ".pomade/worktrees/a/../../state/x", ".pomade/worktrees-old/a/b", ".POMADE/worktrees/a/b"]) {
      for (const r of calls(cwd)) expect(r).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    }
  });

  it("resume: agent and session ids", () => {
    expect(parseAgentTabsParams("agentTabs.resume", { agentId: "claude", sessionId: "1111-aa", cwd: "" })).toEqual({
      ok: true,
      params: { agentId: "claude", sessionId: "1111-aa", cwd: "" },
    });
    for (const bad of [{ agentId: "claude" }, { agentId: "claude", sessionId: "a b" }, { agentId: "claude", sessionId: "../x" }, { sessionId: "s" }]) {
      expect(parseAgentTabsParams("agentTabs.resume", bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("launch effort: the same form as model", () => {
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", model: "opus", effort: " xhigh " })).toEqual({
      ok: true,
      params: { agentId: "claude", model: "opus", effort: "xhigh" },
    });
    expect(parseAgentTabsParams("agentTabs.launch", { agentId: "codex", effort: "minimal" })).toEqual({ ok: true, params: { agentId: "codex", effort: "minimal" } });
    for (const effort of ["", "  ", "very high", "a\nb", "a\u0000b", "-max", "--resume", 3, null, ["high"]]) {
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", effort })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("resume model and effort: the same form as on launch; anything else is refused", () => {
    const resume = { agentId: "claude", sessionId: "s1" };
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, model: " opus ", effort: "xhigh\t" })).toEqual({
      ok: true,
      params: { ...resume, model: "opus", effort: "xhigh" },
    });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, mode: "full-autonomy", model: "gpt-5.5" })).toEqual({
      ok: true,
      params: { ...resume, mode: "full-autonomy", model: "gpt-5.5" },
    });
    expect(parseAgentTabsParams("agentTabs.resume", { ...resume, effort: "high" })).toEqual({ ok: true, params: { ...resume, effort: "high" } });
    for (const key of ["model", "effort"]) {
      for (const bad of ["", "  ", "a b", "x --resume y", "a\nb", "a\u0000b", "-x", "--dangerously-skip-permissions", 5, null, ["opus"]]) {
        expect(parseAgentTabsParams("agentTabs.resume", { ...resume, [key]: bad })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
      }
    }
  });

  it("resume mode: a mode id, as on launch; anything else is refused", () => {
    expect(parseAgentTabsParams("agentTabs.resume", { agentId: "claude", sessionId: "s1", mode: "full-autonomy" })).toEqual({
      ok: true,
      params: { agentId: "claude", sessionId: "s1", mode: "full-autonomy" },
    });
    expect(parseAgentTabsParams("agentTabs.resume", { agentId: "claude", sessionId: "s1" })).toEqual({ ok: true, params: { agentId: "claude", sessionId: "s1" } });
    for (const mode of ["", " plan", "a/b", "a\nb", 5, null, true]) {
      expect(parseAgentTabsParams("agentTabs.resume", { agentId: "claude", sessionId: "s1", mode })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
      expect(parseAgentTabsParams("agentTabs.launch", { agentId: "claude", mode })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("capabilities: read and write for the list and titles, tabs.open for opening and focusing", () => {
    expect(METHOD_CAPABILITY["agentTabs.list"]).toBe("agentTabs.read");
    expect(METHOD_CAPABILITY["agentTabs.setTitle"]).toBe("agentTabs.write");
    expect(METHOD_CAPABILITY["agentTabs.focus"]).toBe("tabs.open");
    expect(METHOD_CAPABILITY["agentTabs.launch"]).toBe("tabs.open");
    expect(METHOD_CAPABILITY["agentTabs.resume"]).toBe("tabs.open");
    expect(METHOD_CAPABILITY["agentTabs.sendText"]).toBe("agentTabs.write");
    expect(METHOD_CAPABILITY["agentTabs.close"]).toBe("agentTabs.write");
    expect(METHOD_CAPABILITY["agentTabs.interrupt"]).toBe("agentTabs.write");
  });
});

describe("agentTabs.interrupt params", () => {
  const parse = (params: unknown) => parseAgentTabsParams("agentTabs.interrupt", params);

  it("takes the tab id; unknown keys are dropped", () => {
    expect(parse({ tabId: "t1", key: "Escape" })).toEqual({ ok: true, params: { tabId: "t1" } });
  });

  it("refuses a missing or non-string tab id, and params that are not an object", () => {
    for (const bad of [undefined, null, {}, { tabId: 1 }, { tabId: null }, [], "t1"]) {
      expect(parse(bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("names every refusal once", () => {
    expect([...AGENT_TAB_INTERRUPT_REFUSALS].sort()).toEqual(["exited", "idle", "needs-you", "not-yours", "unknown-tab", "working"]);
  });
});

describe("agentTabs.close params", () => {
  const parse = (params: unknown) => parseAgentTabsParams("agentTabs.close", params);

  it("takes the tab id; unknown keys are dropped", () => {
    expect(parse({ tabId: "t1", force: true })).toEqual({ ok: true, params: { tabId: "t1" } });
  });

  it("refuses a missing or non-string tab id, and params that are not an object", () => {
    for (const bad of [undefined, null, {}, { tabId: 1 }, { tabId: null }, []]) {
      expect(parse(bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    }
  });

  it("names every refusal once", () => {
    expect([...AGENT_TAB_CLOSE_REFUSALS].sort()).toEqual(["draft", "needs-you", "not-yours", "unknown-tab", "working"]);
  });
});

describe("agentTabs.sendText params", () => {
  const parse = (params: unknown) => parseAgentTabsParams("agentTabs.sendText", params);

  it("keeps the text exactly as given; the session is optional; unknown keys are dropped", () => {
    const text = "  First line\n\nlast line \n";
    expect(parse({ tabId: "t1", text, x: 1 })).toEqual({ ok: true, params: { tabId: "t1", text } });
    expect(parse({ tabId: "t1", text: "Go", sessionId: "1111-aa" })).toEqual({ ok: true, params: { tabId: "t1", text: "Go", sessionId: "1111-aa" } });
  });

  it("takes up to AGENT_PROMPT_MAX characters", () => {
    expect(parse({ tabId: "t1", text: "x".repeat(AGENT_PROMPT_MAX) }).ok).toBe(true);
    expect(parse({ tabId: "t1", text: "x".repeat(AGENT_PROMPT_MAX + 1) })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("refuses a missing tab, a blank text (control characters do not count) and a malformed session", () => {
    const bads = [undefined, {}, { text: "Go" }, { tabId: "t1" }, { tabId: 1, text: "Go" }, { tabId: "t1", text: 3 }, { tabId: "t1", text: " \n\t " }, { tabId: "t1", text: "\x1b\r\x07" }, { tabId: "t1", text: "Go", sessionId: "" }, { tabId: "t1", text: "Go", sessionId: null }, { tabId: "t1", text: "Go", sessionId: "a b" }];
    for (const bad of bads) expect(parse(bad)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });
});

describe("agentTab.changed", () => {
  it("is parsed by shape: a well-formed tab and known changes", () => {
    expect(isAgentTabChanged({ tab: TAB, changes: ["opened"] })).toBe(true);
    expect(isAgentTabChanged({ tab: TAB, changes: [] })).toBe(false);
    expect(isAgentTabChanged({ tab: TAB, changes: ["renamed"] })).toBe(false);
    expect(isAgentTabChanged({ tab: { ...TAB, state: "busy" }, changes: ["state"] })).toBe(false);
    expect(isAgentTabChanged({ tab: { ...TAB, launchedAt: "yesterday" }, changes: ["state"] })).toBe(false);
    expect(isAgentTabChanged({ tab: { ...TAB, projectId: "__workspace__", groupId: "g1" }, changes: ["opened"] })).toBe(true);
    expect(isAgentTabChanged({ tab: { ...TAB, groupId: 7 }, changes: ["opened"] })).toBe(false);
    expect(pickAgentTabInfo({ ...TAB, groupId: "g1", extra: 1 } as AgentTabInfo)).toEqual({ ...TAB, groupId: "g1" });
    expect(pickAgentTabInfo(TAB)).not.toHaveProperty("groupId");
    expect(isAgentTabChanged({ tab: { ...TAB, titleSource: "agent" }, changes: ["title"] })).toBe(false);
  });

  it("reaches the app with only the documented fields", () => {
    const msg = parseHostMessage({ channel: "pomade", type: "event", name: "agentTab.changed", payload: { tab: { ...TAB, extra: 1 }, changes: ["title", "session"] } });
    expect(msg).toEqual({ channel: "pomade", type: "event", name: "agentTab.changed", payload: { tab: TAB, changes: ["title", "session"] } });
  });

  it("a session change may say why: a known cause and the previous session, only with a session change", () => {
    const bound = { ...TAB, sessionId: "s2" };
    expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause: "fork", previousSessionId: "s1" } })).toBe(true);
    expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause: "first", previousSessionId: null } })).toBe(true);
    for (const cause of AGENT_TAB_SESSION_CAUSES) {
      expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause, previousSessionId: null } })).toBe(true);
    }
    expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause: "branch", previousSessionId: "s1" } })).toBe(false);
    expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause: "fork" } })).toBe(false);
    expect(isAgentTabChanged({ tab: bound, changes: ["session"], session: { cause: "fork", previousSessionId: 7 } })).toBe(false);
    expect(isAgentTabChanged({ tab: bound, changes: ["title"], session: { cause: "fork", previousSessionId: "s1" } })).toBe(false);
  });

  it("`seen` is optional: true, false or absent, and passed on as it came", () => {
    for (const seen of [true, false]) {
      expect(isAgentTabChanged({ tab: { ...TAB, seen }, changes: ["seen"] })).toBe(true);
      expect(pickAgentTabInfo({ ...TAB, seen })).toEqual({ ...TAB, seen });
    }
    expect(isAgentTabChanged({ tab: { ...TAB, seen: "no" }, changes: ["state"] })).toBe(false);
    expect(pickAgentTabInfo(TAB)).not.toHaveProperty("seen");
  });

  it("a change of `seen` goes out in an event of its own, after the others", () => {
    expect(splitAgentTabChanges([])).toEqual([]);
    expect(splitAgentTabChanges(["state"])).toEqual([["state"]]);
    expect(splitAgentTabChanges(["seen"])).toEqual([["seen"]]);
    expect(splitAgentTabChanges(["seen", "session", "state"])).toEqual([["session", "state"], ["seen"]]);
  });

  it("the session change reaches the app with only its documented fields", () => {
    const payload = { tab: { ...TAB, sessionId: "s2" }, changes: ["session"], session: { cause: "clear", previousSessionId: "s1", extra: 1 } };
    const msg = parseHostMessage({ channel: "pomade", type: "event", name: "agentTab.changed", payload });
    expect(msg).toEqual({
      channel: "pomade",
      type: "event",
      name: "agentTab.changed",
      payload: { tab: { ...TAB, sessionId: "s2" }, changes: ["session"], session: { cause: "clear", previousSessionId: "s1" } },
    });
  });
});

describe("roster.list answers", () => {
  it("accepts agents with providers, config folders and modes; trims names", () => {
    expect(
      checkRosterList({
        agents: [
          { id: "claude-pm", name: " PM ", command: "claude-pm", provider: "claude", configDir: "/ws/Agents/claude-pm", modes: [{ id: "normal", name: "Normal", args: [] }] },
          { id: "codex", name: "Codex", command: "codex", provider: "codex", extra: true },
        ],
      }),
    ).toEqual({
      ok: true,
      agents: [
        { id: "claude-pm", name: "PM", command: "claude-pm", provider: "claude", configDir: "/ws/Agents/claude-pm", modes: [{ id: "normal", name: "Normal", args: [] }] },
        { id: "codex", name: "Codex", command: "codex", provider: "codex" },
      ],
    });
  });

  it.each([
    [null],
    [{ agents: {} }],
    [{ agents: [{ id: "a", name: "A", command: "a", provider: "gemini" }] }],
    [{ agents: [{ id: "a", name: "A", command: "", provider: "claude" }] }],
    [{ agents: [{ id: "a", name: "A", command: "a", provider: "claude", configDir: "rel" }] }],
    [{ agents: [{ id: "a", name: "A", command: "a", provider: "claude", modes: [{ id: "n", name: "N", args: ["a\nb"] }] }] }],
    [{ agents: [{ id: "a", name: "A", command: "a", provider: "claude" }, { id: "a", name: "B", command: "b", provider: "claude" }] }],
  ])("refuses a malformed answer whole: %j", (answer) => {
    expect(checkRosterList(answer)).toMatchObject({ ok: false });
  });

  it("provider modes: Normal, and Full autonomy with the provider's flag", () => {
    expect(providerModes("claude")).toEqual([
      { id: "normal", name: "Normal", args: [] },
      { id: "full-autonomy", name: "Full autonomy", args: ["--dangerously-skip-permissions"] },
    ]);
    expect(providerModes("codex")[1]?.args).toEqual(["--dangerously-bypass-approvals-and-sandbox"]);
  });
});
