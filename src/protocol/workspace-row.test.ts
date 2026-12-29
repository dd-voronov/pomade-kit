import { describe, expect, it } from "vitest";

import { checkSubscribe } from "./events.js";
import { parseManifest } from "./manifest.js";
import { BACKEND_ONLY_METHODS, FRAME_ONLY_METHODS } from "./socket.js";
import { METHOD_CAPABILITY, type AppWorkspaceRow } from "./types.js";
import { checkSetWorkspaceRowCountParams, workspaceRowProblem } from "./workspace-row.js";

const row: AppWorkspaceRow = { title: "First Mate", screen: "mate" };
const none = { code: "not-found", message: 'The app declares no workspace row (manifest "workspaceRow")' };

describe("workspaceRow.setCount params", () => {
  it("keeps count, drops unknown keys", () => {
    expect(checkSetWorkspaceRowCountParams({ count: 3, x: 1 }, row)).toEqual({ ok: true, value: { count: 3 } });
    expect(checkSetWorkspaceRowCountParams({ count: 0 }, row)).toEqual({ ok: true, value: { count: 0 } });
  });

  it("a param of the wrong shape is invalid-params", () => {
    for (const params of [undefined, null, [], "3", 3]) {
      expect(checkSetWorkspaceRowCountParams(params, row)).toEqual({ ok: false, code: "invalid-params", message: "params must be an object" });
    }
    for (const count of [undefined, null, -1, 1.5, "2", Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(checkSetWorkspaceRowCountParams({ count }, row)).toEqual({ ok: false, code: "invalid-params", message: '"count" must be a non-negative integer' });
    }
  });

  it("an app without a workspace row is not-found", () => {
    expect(checkSetWorkspaceRowCountParams({ count: 1 }, undefined)).toEqual({ ok: false, ...none });
    expect(checkSetWorkspaceRowCountParams({ count: 1 }, null)).toEqual({ ok: false, ...none });
  });
});

describe("workspaceRow calls", () => {
  it("an app without a workspace row is not-found", () => {
    expect(workspaceRowProblem(row)).toBeNull();
    expect(workspaceRowProblem(undefined)).toEqual(none);
    expect(workspaceRowProblem(null)).toEqual(none);
  });

  it.each(["workspaceRow.setCount", "workspaceRow.get"] as const)("%s needs no capability and is open to frames and a backend", (method) => {
    expect(METHOD_CAPABILITY[method]).toBeNull();
    expect(FRAME_ONLY_METHODS).not.toContain(method);
    expect(BACKEND_ONLY_METHODS).not.toContain(method);
  });

  it("workspaceRow.changed is a platform event the manifest declares", () => {
    const params = { name: "workspaceRow.changed" };
    expect(checkSubscribe({ publish: [], subscribe: ["workspaceRow.changed"] }, params)).toEqual({ ok: true, name: "workspaceRow.changed" });
    expect(checkSubscribe(undefined, params)).toMatchObject({ ok: false, error: { code: "capability-denied" } });
  });
});

describe("manifest workspaceRow", () => {
  const base = { id: "crew", name: "Crew", version: "0.1.0", hostApi: 0, capabilities: [], screens: { mate: { title: "First Mate" }, board: { title: "Board" } } };

  it("title trimmed, icon kept, screen defaulted to the first declared; extra keys ignored", () => {
    const r = parseManifest({ ...base, workspaceRow: { title: " First Mate ", icon: "wheel.svg", extra: 1 } });
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.workspaceRow).toEqual({ title: "First Mate", icon: "wheel.svg", screen: "mate" });
    expect(r.unsupportedKeys).toEqual([]);
    const b = parseManifest({ ...base, workspaceRow: { title: "Board", screen: "board" } });
    if (!b.ok) throw new Error(b.message);
    expect(b.manifest.workspaceRow).toEqual({ title: "Board", screen: "board" });
  });

  it("absent stays absent", () => {
    const r = parseManifest(base);
    if (!r.ok) throw new Error(r.message);
    expect(r.manifest.workspaceRow).toBeUndefined();
  });

  it("errors name the field", () => {
    const fields = (manifest: Record<string, unknown>): string[] => {
      const r = parseManifest(manifest);
      return r.ok ? [] : r.errors.map((e) => e.field);
    };
    expect(fields({ ...base, workspaceRow: "First Mate" })).toEqual(["workspaceRow"]);
    expect(fields({ ...base, workspaceRow: [] })).toEqual(["workspaceRow"]);
    expect(fields({ ...base, workspaceRow: {} })).toEqual(["workspaceRow.title"]);
    expect(fields({ ...base, workspaceRow: { title: " " } })).toEqual(["workspaceRow.title"]);
    expect(fields({ ...base, workspaceRow: { title: "x", icon: "../x.svg" } })).toEqual(["workspaceRow.icon"]);
    expect(fields({ ...base, workspaceRow: { title: "x", icon: 3 } })).toEqual(["workspaceRow.icon"]);
    expect(fields({ ...base, workspaceRow: { title: "x", screen: "nope" } })).toEqual(["workspaceRow.screen"]);
    expect(fields({ ...base, workspaceRow: { title: "x", screen: 1 } })).toEqual(["workspaceRow.screen"]);
    expect(fields({ ...base, screens: undefined, workspaceRow: { title: "x" } })).toEqual(["workspaceRow.screen"]);
    expect(fields({ ...base, screens: {}, workspaceRow: { title: "x" } })).toEqual(["workspaceRow.screen"]);
    expect(fields({ ...base, workspaceRow: { title: 1, icon: "/abs.svg", screen: "nope" } })).toEqual(["workspaceRow.title", "workspaceRow.icon", "workspaceRow.screen"]);
  });

  it("a screen-less row says what it needs", () => {
    const r = parseManifest({ ...base, screens: undefined, workspaceRow: { title: "x" } });
    expect(r.ok ? "" : r.message).toBe('"workspaceRow" needs a screen for its click to open (manifest "screens")');
  });
});
