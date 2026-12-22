import { describe, expect, it } from "vitest";

import { parseManifest } from "./manifest.js";
import { checkOpenScreenParams } from "./screen.js";
import { FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, type AppScreen } from "./types.js";
import { parseHostMessage } from "./guards.js";

const screens: Record<string, AppScreen> = { "first-mate": { title: "First mate" }, board: { title: "Board" } };

describe("screen.open params", () => {
  it("screen defaults to the first declared; key and route are kept; unknown keys are dropped", () => {
    expect(checkOpenScreenParams(undefined, screens)).toEqual({ ok: true, value: { screen: "first-mate" } });
    expect(checkOpenScreenParams({}, screens)).toEqual({ ok: true, value: { screen: "first-mate" } });
    expect(checkOpenScreenParams({ screen: "board", key: "group:7", route: "", x: 1 }, screens)).toEqual({
      ok: true,
      value: { screen: "board", key: "group:7", route: "" },
    });
    expect(checkOpenScreenParams({ route: "card/3" }, screens)).toEqual({ ok: true, value: { screen: "first-mate", route: "card/3" } });
  });

  it("a param of the wrong shape is invalid-params", () => {
    const bad = (params: unknown, message: string): void =>
      expect(checkOpenScreenParams(params, screens)).toEqual({ ok: false, code: "invalid-params", message });
    bad("board", "params must be an object");
    bad([], "params must be an object");
    bad({ screen: 1 }, '"screen" must be a screen id');
    bad({ route: 7 }, '"route" must be a string');
    bad({ route: null }, '"route" must be a string');
    bad({ key: "" }, '"key" must match ^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$');
    bad({ key: ".x" }, '"key" must match ^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$');
    bad({ key: "a b" }, '"key" must match ^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$');
    bad({ key: "a".repeat(129) }, '"key" must match ^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$');
    bad({ key: 3 }, '"key" must match ^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$');
  });

  it("a key of 128 characters is a key", () => {
    expect(checkOpenScreenParams({ key: "a".repeat(128) }, screens).ok).toBe(true);
  });

  it("every group id Pomade makes is a key: one may start with _ or -", () => {
    for (const key of ["_V1StGXR8_Z5jdHi6B-myT", "-x", "V1StGXR8_Z5jdHi6B-myT"]) {
      expect(checkOpenScreenParams({ key }, screens)).toEqual({ ok: true, value: { screen: "first-mate", key } });
    }
  });

  it("an undeclared screen, or an app without screens, is not-found", () => {
    expect(checkOpenScreenParams({ screen: "nope" }, screens)).toEqual({
      ok: false,
      code: "not-found",
      message: 'No screen "nope" in the manifest\'s "screens"',
    });
    expect(checkOpenScreenParams({ screen: "toString" }, screens)).toMatchObject({ ok: false, code: "not-found" });
    expect(checkOpenScreenParams({}, undefined)).toEqual({
      ok: false,
      code: "not-found",
      message: 'The app declares no screen (manifest "screens")',
    });
    expect(checkOpenScreenParams({}, {})).toMatchObject({ ok: false, code: "not-found" });
  });

  it("screen.open and screen.close are frame-only and need no capability", () => {
    expect(FRAME_ONLY_METHODS).toContain("screen.open");
    expect(FRAME_ONLY_METHODS).toContain("screen.close");
    expect(METHOD_CAPABILITY["screen.open"]).toBeNull();
    expect(METHOD_CAPABILITY["screen.close"]).toBeNull();
  });
});

describe("manifest screens", () => {
  const base = { id: "crew", name: "Crew", version: "0.1.0", hostApi: 0, capabilities: [] };

  it("an object of screens by id, titles trimmed, extra keys ignored, in manifest order", () => {
    const r = parseManifest({ ...base, screens: { "first-mate": { title: " First mate ", icon: "x.svg" }, board: { title: "Board" } } });
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.screens).toEqual({ "first-mate": { title: "First mate" }, board: { title: "Board" } });
    expect(Object.keys(r.manifest.screens ?? {})).toEqual(["first-mate", "board"]);
    expect(r.unsupportedKeys).toEqual([]);
  });

  it("absent stays absent; an empty object is no screen", () => {
    const r = parseManifest(base);
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.screens).toBeUndefined();
    const e = parseManifest({ ...base, screens: {} });
    if (!e.ok) throw new Error(e.message);
    expect(e.manifest.screens).toEqual({});
  });

  it("errors name the screen by id", () => {
    const fields = (screensValue: unknown): string[] => {
      const r = parseManifest({ ...base, screens: screensValue });
      return r.ok ? [] : r.errors.map((e) => e.field);
    };
    expect(fields([])).toEqual(["screens"]);
    expect(fields("first-mate")).toEqual(["screens"]);
    expect(fields({ "First mate": { title: "x" } })).toEqual(["screens.First mate"]);
    expect(fields({ ["a".repeat(33)]: { title: "x" } })).toEqual([`screens.${"a".repeat(33)}`]);
    expect(fields({ board: "Board" })).toEqual(["screens.board"]);
    expect(fields({ board: { title: " " } })).toEqual(["screens.board.title"]);
    expect(fields({ board: {} })).toEqual(["screens.board.title"]);
    expect(fields({ board: { title: 1 }, ok: { title: "Ok" }, Bad: { title: "x" } })).toEqual(["screens.board.title", "screens.Bad"]);
  });
});

describe("welcome of a screen frame", () => {
  it("carries the screen id and its key", () => {
    const msg = parseHostMessage({
      channel: "pomade",
      type: "welcome",
      hostApi: 0,
      pomadeVersion: "1.0.0",
      appId: "crew",
      surface: "screen",
      screen: "first-mate",
      key: "group:7",
      route: "",
      project: { id: "__workspace__", kind: "workspace", name: "Workspace", root: "" },
    });
    expect(msg).toMatchObject({ type: "welcome", surface: "screen", screen: "first-mate", key: "group:7" });
  });

  it("a screen that is not a string makes it no welcome", () => {
    expect(
      parseHostMessage({
        channel: "pomade",
        type: "welcome",
        hostApi: 0,
        pomadeVersion: "1.0.0",
        appId: "crew",
        surface: "screen",
        screen: 3,
        route: "",
        project: { id: "__workspace__", kind: "workspace", name: "Workspace", root: "" },
      }),
    ).toBeNull();
  });
});
