import { describe, expect, it } from "vitest";
import { agentStartRefusal, jsonProblem, mergeProjectSettings, normalizeVisibleAgents, projectOffersAgent, scopeFolderPath, settingsSizeProblem } from "./project-data.js";
import { ROSTER_APP_ID } from "./agent-tabs.js";
import { PROJECT_SETTINGS_MAX_BYTES } from "./types.js";

describe("jsonProblem", () => {
  it.each([null, "", "x", 0, -1.5, true, [], {}, { a: [1, { b: null }] }, Object.create(null) as object])("accepts %j", (v) => {
    expect(jsonProblem(v)).toBeNull();
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["NaN", NaN],
    ["Infinity", { a: Infinity }],
    ["a function", () => 1],
    ["a Date", new Date(0)],
    ["a Map", new Map()],
    ["a bigint", 1n],
    ["undefined in a list", [undefined]],
  ])("refuses %s", (_label, v) => {
    expect(jsonProblem(v)).toEqual(expect.any(String));
  });

  it("refuses nesting deeper than 32 levels", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 33; i++) deep = [deep];
    expect(jsonProblem(deep)).toMatch(/deeper/);
    let ok: unknown = 1;
    for (let i = 0; i < 32; i++) ok = [ok];
    expect(jsonProblem(ok)).toBeNull();
  });
});

describe("mergeProjectSettings", () => {
  it("adds and replaces keys; null removes one; the input is not changed", () => {
    const current = { backlog: "docs/roadmap", view: { cols: 3 } };
    expect(mergeProjectSettings(current, { view: { cols: 4 }, extra: [1], backlog: null })).toEqual({ view: { cols: 4 }, extra: [1] });
    expect(current).toEqual({ backlog: "docs/roadmap", view: { cols: 3 } });
    expect(mergeProjectSettings({}, { gone: null })).toEqual({});
  });
});

describe("settingsSizeProblem", () => {
  it("allows the limit and refuses past it, counting UTF-8 bytes", () => {
    const pad = (n: number) => ({ k: "x".repeat(n) });
    const overhead = JSON.stringify(pad(0)).length;
    expect(settingsSizeProblem(pad(PROJECT_SETTINGS_MAX_BYTES - overhead))).toBeNull();
    expect(settingsSizeProblem(pad(PROJECT_SETTINGS_MAX_BYTES - overhead + 1))).toMatch(/limit/);
    expect(settingsSizeProblem({ k: "é".repeat(PROJECT_SETTINGS_MAX_BYTES / 2) })).toMatch(/limit/);
  });
});

describe("normalizeVisibleAgents", () => {
  it("trims, dedupes, keeps order; [] and ['*'] are valid", () => {
    expect(normalizeVisibleAgents([" claude", "codex", "claude"])).toEqual(["claude", "codex"]);
    expect(normalizeVisibleAgents([])).toEqual([]);
    expect(normalizeVisibleAgents(["*"])).toEqual(["*"]);
  });

  it.each<[string, unknown]>([
    ["not an array", "claude"],
    ["an empty id", [""]],
    ["a non-string", [3]],
    ["a path", ["a/b"]],
    ["a line break", ["a\nb"]],
    ["* with ids", ["*", "claude"]],
  ])("refuses %s", (_label, v) => {
    expect(typeof normalizeVisibleAgents(v)).toBe("string");
  });
});

describe("scopeFolderPath", () => {
  const ws = "/Users/me/git-base";

  it.each<[string, string]>([
    ["Pomade-Notes/alpha", "Pomade-Notes/alpha"],
    ["./Pomade-Notes//alpha/", "Pomade-Notes/alpha"],
    ["Projects/x/../../Pomade-Notes/alpha", "Pomade-Notes/alpha"],
    ["/Users/me/git-base/Pomade-Notes/alpha", "Pomade-Notes/alpha"],
    ["/Users/me/git-base/./Pomade-Notes/alpha/", "Pomade-Notes/alpha"],
    ["/Users/me/notes", "/Users/me/notes"],
    ["/Users/me/notes/", "/Users/me/notes"],
    ["/Users/me/git-base-other/x", "/Users/me/git-base-other/x"],
    ["/Users/me/git-base/../notes", "/Users/me/notes"],
    ["/../tmp/x", "/tmp/x"],
    [".pomadeish/x", ".pomadeish/x"],
  ])("%j is stored as %j", (raw, path) => {
    expect(scopeFolderPath(raw, ws)).toEqual({ ok: true, path });
  });

  it("takes the workspace root with a trailing slash", () => {
    expect(scopeFolderPath("/Users/me/git-base/a", `${ws}/`)).toEqual({ ok: true, path: "a" });
  });

  it.each<[string, unknown]>([
    ["not a string", 3],
    ["empty", ""],
    ["blank", "  "],
    ["NUL", "a\0b"],
    ["a ~ path", "~/notes"],
    ["a relative escape", "../notes"],
    ["the workspace root (relative)", "."],
    ["the workspace root (absolute)", "/Users/me/git-base/"],
    ["/", "/"],
    ["/ in disguise", "/tmp/.."],
    ["an ancestor of the workspace", "/Users/me"],
    ["an ancestor of the workspace (trailing slash)", "/Users/"],
    ["an ancestor of the workspace in another case", "/users/ME"],
    ["the workspace root in another case", "/USERS/me/Git-Base"],
  ])("refuses %s", (_label, raw) => {
    const r = scopeFolderPath(raw, ws);
    expect(r.ok ? null : r.error.code).toBe("invalid-params");
  });

  it.each([".pomade", ".Pomade/state", "/Users/me/git-base/.pomade"])("refuses the .pomade folder %j", (raw) => {
    const r = scopeFolderPath(raw, ws);
    expect(r.ok ? null : r.error.code).toBe("capability-denied");
  });

  describe("on a case-insensitive volume (the default)", () => {
    it.each<[string, string]>([
      ["/users/me/git-base/Pomade-Notes/alpha", "Pomade-Notes/alpha"],
      ["/USERS/ME/GIT-BASE/notes", "notes"],
      ["/Users/me/Git-Base/./Notes/", "Notes"],
      // A name composed in another Unicode form (NFD) is the same folder.
      ["/Users/me/git-base/Cafe\u0301/x", "Cafe\u0301/x"],
      ["/Users/me/git-basement/x", "/Users/me/git-basement/x"],
    ])("%j is stored as %j", (raw, path) => {
      expect(scopeFolderPath(raw, ws)).toEqual({ ok: true, path });
    });

    it("matches a workspace whose name has a composed letter against its decomposed form", () => {
      expect(scopeFolderPath("/Users/me/Cafe\u0301/notes", "/Users/me/Caf\u00e9")).toEqual({ ok: true, path: "notes" });
    });

    it("refuses the .pomade folder given in another case", () => {
      const r = scopeFolderPath("/users/me/GIT-BASE/.pomade/state", ws);
      expect(r.ok ? null : r.error.code).toBe("capability-denied");
    });
  });

  describe("on a case-sensitive volume", () => {
    it.each<[string, string]>([
      ["/users/me/git-base/notes", "/users/me/git-base/notes"],
      ["/Users/me/Git-Base/notes", "/Users/me/Git-Base/notes"],
      ["/Users/me/git-base/notes", "notes"],
    ])("%j is stored as %j", (raw, path) => {
      expect(scopeFolderPath(raw, ws, false)).toEqual({ ok: true, path });
    });

    it("refuses an exact ancestor, but not one in another case", () => {
      const r = scopeFolderPath("/Users/me", ws, false);
      expect(r.ok ? null : r.error.code).toBe("invalid-params");
      expect(scopeFolderPath("/users/me", ws, false)).toEqual({ ok: true, path: "/users/me" });
    });
  });
});

describe("projectOffersAgent / agentStartRefusal (pomade:T-397)", () => {
  it("every agent under *, the listed ones otherwise, none under []", () => {
    expect(projectOffersAgent(["*"], "claude-pm")).toBe(true);
    expect(projectOffersAgent(["claude", "codex"], "codex")).toBe(true);
    expect(projectOffersAgent(["claude", "codex"], "claude-pm")).toBe(false);
    expect(projectOffersAgent(["claude"], "Claude")).toBe(false);
    expect(projectOffersAgent([], "claude")).toBe(false);
  });

  it("an app's start of an agent the project does not offer is capability-denied and names the project and the agent", () => {
    expect(agentStartRefusal({ appId: "crew", projectName: "QuizLab", visibleAgents: ["claude"], agentId: "claude-pm" })).toEqual({
      code: "capability-denied",
      message:
        'The project "QuizLab" does not offer the agent "claude-pm": an app starts only an agent the project lists (project.getAgents); the person adds agents to a project',
    });
    expect(agentStartRefusal({ appId: "crew", projectName: "QuizLab", visibleAgents: [], agentId: "claude" })?.code).toBe("capability-denied");
  });

  it("an offered agent, and every start of the roster app, go on", () => {
    expect(agentStartRefusal({ appId: "crew", projectName: "QuizLab", visibleAgents: ["claude"], agentId: "claude" })).toBeNull();
    expect(agentStartRefusal({ appId: "crew", projectName: "Workspace", visibleAgents: ["*"], agentId: "claude-pm" })).toBeNull();
    expect(agentStartRefusal({ appId: ROSTER_APP_ID, projectName: "QuizLab", visibleAgents: [], agentId: "claude-pm" })).toBeNull();
  });
});
