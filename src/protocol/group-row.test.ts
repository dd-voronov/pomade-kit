import { describe, expect, it } from "vitest";

import { checkSetGroupRowCountParams, groupRowGroupProblem } from "./group-row.js";
import { parseManifest } from "./manifest.js";
import { FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, type AppGroupRow } from "./types.js";

const row: AppGroupRow = { title: "First mate", screen: "first-mate" };

describe("groupRow.setCount params", () => {
  it("keeps groupId and count, drops unknown keys", () => {
    expect(checkSetGroupRowCountParams({ groupId: "g1", count: 3, x: 1 }, row)).toEqual({ ok: true, value: { groupId: "g1", count: 3 } });
    expect(checkSetGroupRowCountParams({ groupId: "_g", count: 0 }, row)).toEqual({ ok: true, value: { groupId: "_g", count: 0 } });
  });

  it("a param of the wrong shape is invalid-params", () => {
    const bad = (params: unknown, message: string): void =>
      expect(checkSetGroupRowCountParams(params, row)).toEqual({ ok: false, code: "invalid-params", message });
    bad(undefined, "params must be an object");
    bad(null, "params must be an object");
    bad([], "params must be an object");
    bad("g1", "params must be an object");
    bad({ count: 1 }, '"groupId" must be a group id');
    bad({ groupId: "", count: 1 }, '"groupId" must be a group id');
    bad({ groupId: 7, count: 1 }, '"groupId" must be a group id');
    bad({ groupId: "g1" }, '"count" must be a non-negative integer');
    bad({ groupId: "g1", count: -1 }, '"count" must be a non-negative integer');
    bad({ groupId: "g1", count: 1.5 }, '"count" must be a non-negative integer');
    bad({ groupId: "g1", count: "2" }, '"count" must be a non-negative integer');
    bad({ groupId: "g1", count: Number.NaN }, '"count" must be a non-negative integer');
  });

  it("an app without a group row is not-found", () => {
    const none = { ok: false, code: "not-found", message: 'The app declares no group row (manifest "groupRow")' };
    expect(checkSetGroupRowCountParams({ groupId: "g1", count: 1 }, undefined)).toEqual(none);
    expect(checkSetGroupRowCountParams({ groupId: "g1", count: 1 }, null)).toEqual(none);
  });

  it("needs no capability and is open to a backend", () => {
    expect(METHOD_CAPABILITY["groupRow.setCount"]).toBeNull();
    expect(FRAME_ONLY_METHODS).not.toContain("groupRow.setCount");
  });
});

describe("groupRowGroupProblem", () => {
  const parents: Record<string, string | null> = { top: null, sub: "top" };
  const parentOf = (id: string): string | null | undefined => (Object.hasOwn(parents, id) ? parents[id] : undefined);

  it("a top-level group takes the row; a sub-group is invalid-params; no group not-found", () => {
    expect(groupRowGroupProblem("top", parentOf)).toBeNull();
    expect(groupRowGroupProblem("sub", parentOf)).toEqual({
      code: "invalid-params",
      message: 'Group "sub" is a sub-group: only a top-level group has a group row',
    });
    expect(groupRowGroupProblem("gone", parentOf)).toEqual({ code: "not-found", message: 'No group "gone"' });
  });
});

describe("manifest groupRow", () => {
  const base = { id: "crew", name: "Crew", version: "0.1.0", hostApi: 0, capabilities: [], screens: { "first-mate": { title: "First mate" }, board: { title: "Board" } } };

  it("title trimmed, icon kept, screen defaulted to the first declared; extra keys ignored", () => {
    const r = parseManifest({ ...base, groupRow: { title: " First mate ", icon: "wheel.svg", extra: 1 } });
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.groupRow).toEqual({ title: "First mate", icon: "wheel.svg", screen: "first-mate" });
    expect(r.unsupportedKeys).toEqual([]);
    const b = parseManifest({ ...base, groupRow: { title: "Board", screen: "board" } });
    if (!b.ok) throw new Error(b.message);
    expect(b.manifest.groupRow).toEqual({ title: "Board", screen: "board" });
  });

  it("absent stays absent", () => {
    const r = parseManifest(base);
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.groupRow).toBeUndefined();
  });

  it("errors name the field", () => {
    const fields = (manifest: Record<string, unknown>): string[] => {
      const r = parseManifest(manifest);
      return r.ok ? [] : r.errors.map((e) => e.field);
    };
    expect(fields({ ...base, groupRow: "First mate" })).toEqual(["groupRow"]);
    expect(fields({ ...base, groupRow: [] })).toEqual(["groupRow"]);
    expect(fields({ ...base, groupRow: {} })).toEqual(["groupRow.title"]);
    expect(fields({ ...base, groupRow: { title: " " } })).toEqual(["groupRow.title"]);
    expect(fields({ ...base, groupRow: { title: "x", icon: "../x.svg" } })).toEqual(["groupRow.icon"]);
    expect(fields({ ...base, groupRow: { title: "x", icon: 3 } })).toEqual(["groupRow.icon"]);
    expect(fields({ ...base, groupRow: { title: "x", screen: "nope" } })).toEqual(["groupRow.screen"]);
    expect(fields({ ...base, groupRow: { title: "x", screen: 1 } })).toEqual(["groupRow.screen"]);
    expect(fields({ ...base, screens: undefined, groupRow: { title: "x" } })).toEqual(["groupRow.screen"]);
    expect(fields({ ...base, screens: {}, groupRow: { title: "x" } })).toEqual(["groupRow.screen"]);
    expect(fields({ ...base, groupRow: { title: 1, icon: "/abs.svg", screen: "nope" } })).toEqual(["groupRow.title", "groupRow.icon", "groupRow.screen"]);
  });

  it("a screen-less row says what it needs", () => {
    const r = parseManifest({ ...base, screens: undefined, groupRow: { title: "x" } });
    expect(r.ok ? "" : r.message).toBe('"groupRow" needs a screen for its click to open (manifest "screens")');
  });
});
