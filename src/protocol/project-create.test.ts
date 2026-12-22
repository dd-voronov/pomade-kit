import { describe, expect, it } from "vitest";
import { checkProjectCreateParams, firstCommitMessage, projectCreateRefusal, sameProjectKey, type CheckedProjectCreate } from "./project-create.js";
import { CAPABILITIES, METHOD_CAPABILITY } from "./types.js";

const codeOf = (params: unknown): string | null => {
  const r = checkProjectCreateParams(params);
  return r.ok ? null : r.error.code;
};

describe("checkProjectCreateParams", () => {
  it("a new folder: name trimmed, path normalized, git on by default; unknown keys dropped", () => {
    expect(checkProjectCreateParams({ name: "  QuizLab ", folder: { new: "/Projects//quizlab/" }, extra: 1 })).toEqual({
      ok: false,
      error: { code: "outside-workspace", message: '"/Projects//quizlab/" is outside the workspace' },
    });
    expect(checkProjectCreateParams({ name: "  QuizLab ", folder: { new: "Projects//quizlab/", extra: 1 }, extra: 1 })).toEqual({
      ok: true,
      value: { name: "QuizLab", groupId: null, folder: { kind: "new", path: "Projects/quizlab", git: true } },
    });
  });

  it("an existing folder: git off by default; git and groupId as given", () => {
    expect(checkProjectCreateParams({ name: "Notes", groupId: "g1", folder: { existing: "Notes" } })).toEqual({
      ok: true,
      value: { name: "Notes", groupId: "g1", folder: { kind: "existing", path: "Notes", git: false } },
    });
    expect(checkProjectCreateParams({ name: "Notes", groupId: null, folder: { existing: "./Notes/sub/..", git: true } })).toEqual({
      ok: true,
      value: { name: "Notes", groupId: null, folder: { kind: "existing", path: "Notes", git: true } },
    });
    expect(checkProjectCreateParams({ name: "N", folder: { new: "a/b", git: false } })).toMatchObject({ ok: true, value: { folder: { git: false } } });
  });

  it.each([
    ["params not an object", null],
    ["params an array", []],
    ["no name", { folder: { new: "a" } }],
    ["a blank name", { name: "  ", folder: { new: "a" } }],
    ["a name of two lines", { name: "a\nb", folder: { new: "a" } }],
    ["a name with a carriage return", { name: "a\rb", folder: { new: "a" } }],
    ["a non-string name", { name: 3, folder: { new: "a" } }],
    ["an empty groupId", { name: "a", groupId: "", folder: { new: "a" } }],
    ["a numeric groupId", { name: "a", groupId: 1, folder: { new: "a" } }],
    ["no folder", { name: "a" }],
    ["a string folder", { name: "a", folder: "a" }],
    ["both new and existing", { name: "a", folder: { new: "a", existing: "b" } }],
    ["neither new nor existing", { name: "a", folder: { git: true } }],
    ["a non-string path", { name: "a", folder: { new: 3 } }],
    ["an empty path", { name: "a", folder: { existing: "" } }],
    ["a blank path", { name: "a", folder: { existing: "  " } }],
    ["a NUL in the path", { name: "a", folder: { new: "a\0b" } }],
    ["a non-boolean git", { name: "a", folder: { new: "a", git: "yes" } }],
  ])("invalid-params: %s", (_label, params) => {
    expect(codeOf(params)).toBe("invalid-params");
  });

  it.each([
    ["an absolute path", "/Users/me/ws/a"],
    ["a climb out", "../elsewhere"],
    ["a climb out after a folder", "a/../../b"],
  ])("outside-workspace: %s", (_label, path) => {
    expect(codeOf({ name: "a", folder: { existing: path } })).toBe("outside-workspace");
    expect(codeOf({ name: "a", folder: { new: path } })).toBe("outside-workspace");
  });

  it("the .pomade folder is capability-denied, any case; the workspace root already-exists (the Workspace project's)", () => {
    expect(codeOf({ name: "a", folder: { new: ".pomade/x" } })).toBe("capability-denied");
    expect(codeOf({ name: "a", folder: { existing: ".Pomade" } })).toBe("capability-denied");
    expect(codeOf({ name: "a", folder: { existing: "." } })).toBe("already-exists");
    expect(codeOf({ name: "a", folder: { new: "a/.." } })).toBe("already-exists");
  });
});

describe("projectCreateRefusal", () => {
  const checked = (name: string, path: string, groupId: string | null = null): CheckedProjectCreate => ({
    name,
    groupId,
    folder: { kind: "existing", path, git: false },
  });
  const ctx = {
    projects: [
      { name: "Alpha", root: "Projects/alpha" },
      { name: "Café", root: "Projects/Beta" },
    ],
    hasGroup: (id: string) => id === "g1",
  };

  it("passes a free name and folder, nested inside or holding another project's folder, in a known group or none", () => {
    expect(projectCreateRefusal(checked("Gamma", "Projects/gamma"), ctx)).toBeNull();
    expect(projectCreateRefusal(checked("Inner", "Projects/alpha/inner"), ctx)).toBeNull();
    expect(projectCreateRefusal(checked("All", "Projects"), ctx)).toBeNull();
    expect(projectCreateRefusal(checked("Gamma", "Projects/gamma", "g1"), ctx)).toBeNull();
  });

  it("an unknown group is not-found", () => {
    expect(projectCreateRefusal(checked("Gamma", "Projects/gamma", "nope"), ctx)).toEqual({ code: "not-found", message: 'No group "nope"' });
  });

  it("a taken name is already-exists, case- and normalization-insensitively; so is Workspace", () => {
    expect(projectCreateRefusal(checked("alpha", "x"), ctx)).toEqual({ code: "already-exists", message: 'A project is already named "Alpha"' });
    expect(projectCreateRefusal(checked("CAFE\u0301", "x"), ctx)?.code).toBe("already-exists");
    expect(projectCreateRefusal(checked("workspace", "x"), ctx)?.code).toBe("already-exists");
  });

  it("a folder that already is a project's is already-exists, case-insensitively", () => {
    expect(projectCreateRefusal(checked("New", "projects/beta"), ctx)).toEqual({
      code: "already-exists",
      message: '"projects/beta" is already the folder of the project "Café"',
    });
  });

  it("the group is checked first, then the name, then the folder", () => {
    expect(projectCreateRefusal(checked("Alpha", "Projects/alpha", "nope"), ctx)?.code).toBe("not-found");
    expect(projectCreateRefusal(checked("Alpha", "Projects/alpha"), ctx)?.message).toContain("named");
  });
});

describe("the rest", () => {
  it("sameProjectKey ignores case and Unicode normalization only", () => {
    expect(sameProjectKey("Ab", "aB")).toBe(true);
    expect(sameProjectKey("e\u0301", "\u00e9")).toBe(true);
    expect(sameProjectKey("a b", "ab")).toBe(false);
  });

  it("the first commit says Start <name>", () => {
    expect(firstCommitMessage("QuizLab")).toBe("Start QuizLab");
  });

  it("project.create needs its own capability, which project.write does not give", () => {
    expect(CAPABILITIES).toContain("project.create");
    expect(METHOD_CAPABILITY["project.create"]).toBe("project.create");
    expect(METHOD_CAPABILITY["project.setSettings"]).toBe("project.write");
  });
});
