import { describe, expect, it } from "vitest";

import {
  checkFindByNameParams,
  FIND_BY_NAME_MAX,
  FIND_BY_NAME_WORDS_MAX,
  foldName,
  METHOD_CAPABILITY,
  nameLevel,
  nameScope,
  nameStem,
  nameWordMatches,
  parseNameWord,
  rankNameMatches,
  WORKSPACE_NAME_SCOPE,
  type NameScope,
  type NameWord,
} from "./index.js";

const GROUPS = [
  { id: "tools", parentId: null },
  { id: "tools-sub", parentId: "tools" },
  { id: "tools-sub-deep", parentId: "tools-sub" },
  { id: "apps" },
];
const PROJECTS = [
  { id: "board", root: "Projects/board", groupId: "tools" },
  { id: "runner", root: "Projects/runner", groupId: "tools-sub" },
  { id: "deep", root: "Work/deep", groupId: "tools-sub-deep" },
  { id: "quiz", root: "Projects/quiz", groupId: "apps" },
  { id: "loose", root: "Loose", groupId: null },
  { id: "nogroup", root: "NoGroup" },
];

function word(raw: string): NameWord {
  const w = parseNameWord(raw);
  if (w === null) throw new Error(`no word in ${JSON.stringify(raw)}`);
  return w;
}

describe("nameScope", () => {
  it("a project in a top-level group: its folder, then every project of the group, sub-groups included", () => {
    expect(nameScope("board", PROJECTS, GROUPS)).toEqual({
      project: "Projects/board",
      group: ["Projects/board", "Projects/runner", "Work/deep"],
    });
  });

  it("a project in a sub-group has the whole top-level group as its group", () => {
    expect(nameScope("deep", PROJECTS, GROUPS)).toEqual({
      project: "Work/deep",
      group: ["Projects/board", "Projects/runner", "Work/deep"],
    });
  });

  it("another top-level group is not the group", () => {
    expect(nameScope("quiz", PROJECTS, GROUPS)).toEqual({ project: "Projects/quiz", group: ["Projects/quiz"] });
  });

  it("an ungrouped project has no group level", () => {
    expect(nameScope("loose", PROJECTS, GROUPS)).toEqual({ project: "Loose", group: [] });
    expect(nameScope("nogroup", PROJECTS, GROUPS)).toEqual({ project: "NoGroup", group: [] });
  });

  it("the Workspace project and an unknown id: only the workspace level", () => {
    expect(nameScope("__workspace__", PROJECTS, GROUPS)).toEqual(WORKSPACE_NAME_SCOPE);
    expect(nameScope("ghost", PROJECTS, GROUPS)).toEqual(WORKSPACE_NAME_SCOPE);
  });

  it("a group id that names no group reads as ungrouped", () => {
    expect(nameScope("x", [{ id: "x", root: "X", groupId: "gone" }], GROUPS)).toEqual({ project: "X", group: [] });
  });

  it("a parent that names no group ends the climb there; a group in a cycle has no group level", () => {
    const groups = [
      { id: "a", parentId: "missing" },
      { id: "c1", parentId: "c2" },
      { id: "c2", parentId: "c1" },
    ];
    const projects = [
      { id: "p", root: "P", groupId: "a" },
      { id: "q", root: "Q", groupId: "c1" },
      { id: "r", root: "R", groupId: "c2" },
    ];
    expect(nameScope("p", projects, groups)).toEqual({ project: "P", group: ["P"] });
    expect(nameScope("q", projects, groups)).toEqual({ project: "Q", group: [] });
    expect(nameScope("r", projects, groups)).toEqual({ project: "R", group: [] });
  });

  it("two projects on one folder list it once", () => {
    const projects = [
      { id: "a", root: "Same", groupId: "tools" },
      { id: "b", root: "Same", groupId: "tools-sub" },
    ];
    expect(nameScope("a", projects, GROUPS)).toEqual({ project: "Same", group: ["Same"] });
  });
});

describe("nameLevel", () => {
  const scope: NameScope = { project: "Projects/board", group: ["Projects/board", "Projects/runner"] };
  it.each([
    ["Projects/board/docs/VISION.md", "project"],
    ["Projects/board", "project"],
    ["Projects/runner/VISION.md", "group"],
    ["Projects/boardroom/VISION.md", "workspace"],
    ["Projects/runner2/x.md", "workspace"],
    ["VISION.md", "workspace"],
  ] as const)("%s is at the %s level", (path, level) => {
    expect(nameLevel(path, scope)).toBe(level);
  });

  it("a project at the workspace root holds everything", () => {
    expect(nameLevel("a/b.md", { project: "", group: [] })).toBe("project");
  });

  it("the Workspace project's scope has only the workspace level", () => {
    expect(nameLevel("Projects/board/a.md", WORKSPACE_NAME_SCOPE)).toBe("workspace");
  });
});

describe("foldName and nameStem", () => {
  it("folds with a plain lower-case", () => {
    expect(foldName("ReadMe.MD")).toBe("readme.md");
  });
  it.each([
    ["VISION.md", "VISION"],
    ["a.test.ts", "a.test"],
    [".zshrc", ".zshrc"],
    ["Makefile", "Makefile"],
    ["v1.", "v1"],
  ])("the stem of %s is %s", (name, stem) => {
    expect(nameStem(name)).toBe(stem);
  });
});

describe("parseNameWord", () => {
  it.each([
    ["VISION.md", { segments: ["VISION.md"], dirOnly: false, stem: false }],
    ["VISION", { segments: ["VISION"], dirOnly: false, stem: true }],
    [".zshrc", { segments: [".zshrc"], dirOnly: false, stem: true }],
    ["docs/VISION.md", { segments: ["docs", "VISION.md"], dirOnly: false, stem: false }],
    ["docs/VISION", { segments: ["docs", "VISION"], dirOnly: false, stem: false }],
    ["docs/", { segments: ["docs"], dirOnly: true, stem: false }],
    ["  ./docs/a.md  ", { segments: ["docs", "a.md"], dirOnly: false, stem: false }],
    ["/Projects/x/a.md", { segments: ["Projects", "x", "a.md"], dirOnly: false, stem: false }],
    ["~/a.md", { segments: ["a.md"], dirOnly: false, stem: false }],
    ["a//b/./c.md", { segments: ["a", "b", "c.md"], dirOnly: false, stem: false }],
    ["../a.md", { segments: ["a.md"], dirOnly: false, stem: false }],
  ])("reads %j", (raw, parsed) => {
    expect(parseNameWord(raw)).toEqual(parsed);
  });

  it.each(["", "   ", "/", "./", "..", "~", "././"])("finds no word in %j", (raw) => {
    expect(parseNameWord(raw)).toBeNull();
  });
});

describe("nameWordMatches", () => {
  it.each([
    // a name: the whole last segment, any case, files and folders
    ["VISION.md", "docs/VISION.md", "file", true],
    ["vision.MD", "docs/VISION.md", "file", true],
    ["VISION.md", "VISION.md", "file", true],
    ["docs", "Projects/x/docs", "dir", true],
    ["VISION.md", "docs/VISION.md.bak", "file", false],
    ["VISION.md", "docs/MY-VISION.md", "file", false],
    // a stem word: the name, or a name whose stem it is
    ["VISION", "docs/VISION.md", "file", true],
    ["vision", "docs/VISION.md", "file", true],
    ["LICENSE", "LICENSE", "file", true],
    ["VISION", "docs/VISION.old.md", "file", false],
    ["a.test", "a.test.ts", "file", false],
    // a path: the last segments, on segment boundaries
    ["docs/VISION.md", "Projects/x/docs/VISION.md", "file", true],
    ["Docs/vision.md", "Projects/x/docs/VISION.md", "file", true],
    ["Projects/x/docs/VISION.md", "Projects/x/docs/VISION.md", "file", true],
    ["docs-reviewed/x.md", "a/session-docs-reviewed/x.md", "file", false],
    ["y/docs/VISION.md", "docs/VISION.md", "file", false],
    ["docs/VISION", "docs/VISION.md", "file", false],
    ["x/docs", "Projects/x/docs", "dir", true],
    // a trailing slash: folders only
    ["docs/", "Projects/x/docs", "dir", true],
    ["docs/", "Projects/x/docs", "file", false],
    ["x/docs/", "Projects/x/docs", "dir", true],
  ] as const)("%j against %s (%s): %s", (raw, path, kind, matches) => {
    expect(nameWordMatches(word(raw), path, kind)).toBe(matches);
  });
});

describe("rankNameMatches", () => {
  const scope: NameScope = { project: "P", group: ["P", "G1", "G2"] };
  const paths = (ranked: { matches: { path: string }[] }) => ranked.matches.map((m) => m.path);

  it("orders by level, nearest first, and says each match's level", () => {
    const ranked = rankNameMatches(["W/a.md", "G2/a.md", "P/x/a.md", "G1/a.md", "Z/a.md"], word("a.md"), scope);
    expect(ranked).toEqual({
      matches: [
        { path: "P/x/a.md", level: "project" },
        { path: "G2/a.md", level: "group" },
        { path: "G1/a.md", level: "group" },
        { path: "W/a.md", level: "workspace" },
        { path: "Z/a.md", level: "workspace" },
      ],
      more: false,
    });
  });

  it("within a level the exact case comes first, then the order given", () => {
    const ranked = rankNameMatches(["P/b/readme.md", "W/README.md", "P/a/README.md", "P/c/ReadMe.md"], word("README.md"), scope);
    expect(paths(ranked)).toEqual(["P/a/README.md", "P/b/readme.md", "P/c/ReadMe.md", "W/README.md"]);
  });

  it("the level comes before the case: a nearer match in another case beats a farther exact one", () => {
    expect(paths(rankNameMatches(["W/VISION.md", "P/vision.md"], word("VISION.md"), scope))).toEqual(["P/vision.md", "W/VISION.md"]);
  });

  it("a stem word's exact case is its stem's", () => {
    expect(paths(rankNameMatches(["P/vision.md", "P/VISION.md"], word("VISION"), scope))).toEqual(["P/VISION.md", "P/vision.md"]);
  });

  it("a path word's exact case is its last segment's", () => {
    expect(paths(rankNameMatches(["P/Docs/a.MD", "P/docs/A.md"], word("docs/A.md"), scope))).toEqual(["P/docs/A.md", "P/Docs/a.MD"]);
  });

  it("a cut never hides a nearer match: the nearest level fills first", () => {
    const far = Array.from({ length: 50 }, (_, i) => `W${i}/f.md`);
    const group = Array.from({ length: 5 }, (_, i) => `G1/g${i}/f.md`);
    const near = Array.from({ length: 3 }, (_, i) => `P/p${i}/f.md`);
    const ranked = rankNameMatches([...far, ...group, ...near], word("f.md"), scope);
    expect(ranked.matches).toHaveLength(FIND_BY_NAME_MAX);
    expect(ranked.more).toBe(true);
    expect(ranked.matches.slice(0, 3).every((m) => m.level === "project")).toBe(true);
    expect(ranked.matches.slice(3, 8).every((m) => m.level === "group")).toBe(true);
    expect(ranked.matches.slice(8).every((m) => m.level === "workspace")).toBe(true);
  });

  it("a level larger than the cap fills the answer alone", () => {
    const near = Array.from({ length: 30 }, (_, i) => `P/p${i}/f.md`);
    const ranked = rankNameMatches(["G1/f.md", ...near], word("f.md"), scope);
    expect(ranked.matches.map((m) => m.level)).toEqual(Array(FIND_BY_NAME_MAX).fill("project"));
    expect(ranked.more).toBe(true);
  });

  it("exactly the cap is not more", () => {
    const all = Array.from({ length: FIND_BY_NAME_MAX }, (_, i) => `W/${i}/f.md`);
    expect(rankNameMatches(all, word("f.md"), scope).more).toBe(false);
    expect(rankNameMatches([...all, "W/x/f.md"], word("f.md"), scope).more).toBe(true);
  });

  it("takes a limit of its own", () => {
    const ranked = rankNameMatches(["W/a.md", "P/a.md", "G1/a.md"], word("a.md"), scope, 2);
    expect(ranked).toEqual({
      matches: [
        { path: "P/a.md", level: "project" },
        { path: "G1/a.md", level: "group" },
      ],
      more: true,
    });
  });

  it("nothing to rank", () => {
    expect(rankNameMatches([], word("a.md"), scope)).toEqual({ matches: [], more: false });
  });
});

describe("checkFindByNameParams", () => {
  it("keeps words, projectId and within; drops other keys", () => {
    expect(checkFindByNameParams({ words: ["a.md", ""], projectId: "p", within: ["q"], extra: 1 })).toEqual({
      ok: true,
      value: { words: ["a.md", ""], projectId: "p", within: ["q"] },
    });
    expect(checkFindByNameParams({ words: [] })).toEqual({ ok: true, value: { words: [] } });
  });

  it("takes at most FIND_BY_NAME_WORDS_MAX words", () => {
    expect(checkFindByNameParams({ words: Array(FIND_BY_NAME_WORDS_MAX).fill("a") }).ok).toBe(true);
    expect(checkFindByNameParams({ words: Array(FIND_BY_NAME_WORDS_MAX + 1).fill("a") })).toEqual({
      ok: false,
      message: `"words" takes at most ${FIND_BY_NAME_WORDS_MAX} words`,
    });
  });

  it.each([
    [undefined, "params must be an object"],
    [null, "params must be an object"],
    [[], "params must be an object"],
    [{}, '"words" must be a list of strings'],
    [{ words: "a.md" }, '"words" must be a list of strings'],
    [{ words: ["a", 1] }, '"words" must be a list of strings'],
    [{ words: [], projectId: 3 }, '"projectId" must be a string'],
    [{ words: [], within: "p" }, '"within" must be a non-empty list of project ids'],
    [{ words: [], within: [] }, '"within" must be a non-empty list of project ids'],
    [{ words: [], within: [1] }, '"within" must be a non-empty list of project ids'],
  ])("refuses %j", (params, message) => {
    expect(checkFindByNameParams(params)).toEqual({ ok: false, message });
  });

  it("needs files.read", () => {
    expect(METHOD_CAPABILITY["files.findByName"]).toBe("files.read");
  });
});
