import { describe, expect, it } from "vitest";

import { checkQuickActionChoices, checkQuickActionRun, quickActionDetail, quickActionRoute, quickActionRunParams } from "./quick-actions.js";

const message = (r: { ok: true } | { ok: false; message: string }): string | null => (r.ok ? null : r.message);

describe("checkQuickActionChoices", () => {
  it("keeps the app's order and each value as given, trims labels, drops unknown keys", () => {
    expect(checkQuickActionChoices([{ value: " b ", label: " Backup ", color: "red" }, { value: "a", label: "Archive" }])).toEqual({
      ok: true,
      choices: [
        { value: " b ", label: "Backup" },
        { value: "a", label: "Archive" },
      ],
    });
  });

  it("an empty list is an answer; two choices may share a label", () => {
    expect(checkQuickActionChoices([])).toEqual({ ok: true, choices: [] });
    expect(checkQuickActionChoices([{ value: "a", label: "Same" }, { value: "b", label: "Same" }]).ok).toBe(true);
  });

  const ok = { value: "a", label: "A" };
  it.each<[string, unknown, string]>([
    ["nothing", undefined, "the choices must be an array of { value, label } (missing)"],
    ["null", null, "the choices must be an array of { value, label } (got null)"],
    ["an object", { choices: [] }, 'the choices must be an array of { value, label } (got {"choices":[]})'],
    ["an entry that is a string", [ok, "b"], 'choice [1] must be an object (got "b")'],
    ["an entry that is null", [null], "choice [0] must be an object (got null)"],
    ["an entry that is an array", [["a", "A"]], 'choice [0] must be an object (got ["a","A"])'],
    ["no value", [{ label: "A" }], '"[0].value" must be a non-empty string (missing)'],
    ["a number as value", [{ value: 1, label: "A" }], '"[0].value" must be a non-empty string (got 1)'],
    ["a blank value", [{ value: " ", label: "A" }], '"[0].value" must be a non-empty string (got " ")'],
    ["no label", [{ value: "a" }], '"[0].label" must be a non-empty string (missing)'],
    ["a blank label", [ok, { value: "b", label: "" }], '"[1].label" must be a non-empty string (got "")'],
    ["a repeated value", [ok, { value: "a", label: "B" }], '"[1].value" repeats "a"'],
  ])("%s is refused whole, in words", (_label, answer, words) => {
    expect(message(checkQuickActionChoices(answer))).toBe(words);
  });

  it("a long value is cut in the message", () => {
    expect(message(checkQuickActionChoices("x".repeat(500)))?.length).toBeLessThan(150);
  });
});

describe("checkQuickActionRun", () => {
  it.each<[string, unknown, unknown]>([
    ["null", null, {}],
    ["an empty object", {}, {}],
    ["other keys only", { runId: 4 }, {}],
    ["a message, trimmed", { message: " Backup started ", runId: 4 }, { message: "Backup started" }],
  ])("%s is an answer", (_label, answer, expected) => {
    expect(checkQuickActionRun(answer)).toEqual({ ok: true, answer: expected });
  });

  it.each<[string, unknown, string]>([
    ["a string", "done", 'the answer must be an object (got "done")'],
    ["an array", [], "the answer must be an object (got [])"],
    ["a boolean", true, "the answer must be an object (got true)"],
    ["nothing", undefined, "the answer must be an object (missing)"],
    ["a message that is a number", { message: 3 }, '"message" must be a non-empty string (got 3)'],
    ["a message that is null", { message: null }, '"message" must be a non-empty string (got null)'],
    ["a blank message", { message: " " }, '"message" must be a non-empty string (got " ")'],
  ])("%s is refused in words", (_label, answer, words) => {
    expect(message(checkQuickActionRun(answer))).toBe(words);
  });
});

describe("what Pomade sends", () => {
  it("a run action's params carry the detail only when there is one", () => {
    expect(quickActionRunParams("alpha")).toEqual({ projectId: "alpha" });
    expect(quickActionRunParams("alpha", "backup")).toEqual({ projectId: "alpha", detail: "backup" });
  });

  it.each<[string, string | undefined, string]>([
    ["note", undefined, "note"],
    ["note?a=1#x", undefined, "note?a=1#x"],
    ["note", "backup", "note?detail=backup"],
    ["", "backup", "?detail=backup"],
    ["note?", "backup", "note?detail=backup"],
    ["note?sort=a%20b", "backup", "note?sort=a%20b&detail=backup"],
    ["note?detail=old&sort=name&detail", "backup", "note?sort=name&detail=backup"],
    ["note#top?x", "backup", "note?detail=backup#top?x"],
    ["note?a=1#top", "backup", "note?a=1&detail=backup#top"],
  ])("route %j with detail %j → %j", (route, detail, expected) => {
    expect(quickActionRoute(route, detail)).toBe(expected);
  });

  it.each(["backup", "a b+c", "50%", "x&y=z", "#1?", "Köln · 東京", "a/b"])("the overlay reads the chosen value back: %j", (value) => {
    expect(quickActionDetail(quickActionRoute("note", value))).toBe(value);
    expect(quickActionDetail(quickActionRoute("note?sort=name#top", value))).toBe(value);
  });

  it.each(["note", "", "note?sort=name", "note#x?detail=1", "note?details=1"])("no detail in %j", (route) => {
    expect(quickActionDetail(route)).toBeUndefined();
  });
});
