import { describe, expect, it } from "vitest";
import { parseAppMessage, parseHostMessage } from "./guards.js";
import { pickThemeInfo } from "./theme.js";

const NEON = { id: "neon-club", name: "Neon club", base: "dark", tokens: { "--bg": "#120b1f", "--shadow-1": "0 1px 2px rgba(0, 0, 0, 0.4)" } };

describe("pickThemeInfo", () => {
  it("takes a whole theme, and only its own fields", () => {
    expect(pickThemeInfo({ ...NEON, later: 1 }, "dark")).toEqual(NEON);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a string", "neon-club"],
    ["no id", { ...NEON, id: undefined }],
    ["an empty id", { ...NEON, id: "" }],
    ["no name", { ...NEON, name: 7 }],
    ["an unknown base", { ...NEON, base: "blue" }],
    ["another base than the theme's", { ...NEON, base: "light" }],
    ["no tokens", { ...NEON, tokens: undefined }],
    ["a list of tokens", { ...NEON, tokens: ["--bg"] }],
    ["an empty set of tokens", { ...NEON, tokens: {} }],
    ["a name that is no CSS variable", { ...NEON, tokens: { background: "#000" } }],
    ["a value that is no string", { ...NEON, tokens: { "--bg": 0 } }],
    ["an empty value", { ...NEON, tokens: { "--bg": "" } }],
  ])("refuses %s", (_label, v) => {
    expect(pickThemeInfo(v, "dark")).toBeUndefined();
  });
});

describe("messages with a theme", () => {
  const project = { id: "p1", kind: "project", name: "QuizLab", root: "Projects/quizlab" };
  const welcome = { channel: "pomade", type: "welcome", hostApi: 0, pomadeVersion: "0.3.0", appId: "a1", surface: "tab", route: "", project, theme: "dark" };
  const changed = (payload: unknown) => ({ channel: "pomade", type: "event", name: "theme.changed", payload });

  it("welcome and theme.changed carry it beside the base", () => {
    expect(parseHostMessage({ ...welcome, themeInfo: NEON })).toEqual({ ...welcome, themeInfo: NEON });
    expect(parseHostMessage(changed({ theme: "dark", themeInfo: NEON }))).toEqual(changed({ theme: "dark", themeInfo: NEON }));
  });

  it("without it, or with a malformed one, the base still arrives", () => {
    for (const themeInfo of [undefined, { ...NEON, tokens: null }, { ...NEON, base: "light" }]) {
      expect(parseHostMessage({ ...welcome, themeInfo })).toStrictEqual(welcome);
      expect(parseHostMessage(changed({ theme: "dark", themeInfo }))).toStrictEqual(changed({ theme: "dark" }));
    }
  });
});

describe("drawn", () => {
  it("a hello may promise it; anything but true is no promise", () => {
    const hello = { channel: "pomade", type: "hello", hostApi: 0 };
    expect(parseAppMessage({ ...hello, drawn: true })).toStrictEqual({ ...hello, drawn: true });
    for (const drawn of [undefined, false, "yes"]) expect(parseAppMessage({ ...hello, drawn })).toStrictEqual(hello);
  });

  it("is a message of its own", () => {
    expect(parseAppMessage({ channel: "pomade", type: "drawn", extra: 1 })).toStrictEqual({ channel: "pomade", type: "drawn" });
  });
});
