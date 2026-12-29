// An app's workspace row (Host API §1 `workspaceRow`, §4 `workspaceRow`): the line Pomade draws under
// Workspace in the Projects panel, with a number the app sets. The rules for the params of
// `workspaceRow.setCount` and `workspaceRow.get`. Pure; Pomade and the fake host both serve the calls
// with these.

import type { AppWorkspaceRow, SetWorkspaceRowCountParams } from "./types.js";

/** Why an app that declares no workspace row may not call `workspaceRow.*` (a `not-found`), or `null` when it declares one. */
export function workspaceRowProblem(
  workspaceRow: AppWorkspaceRow | null | undefined,
): { code: "not-found"; message: string } | null {
  return workspaceRow ? null : { code: "not-found", message: 'The app declares no workspace row (manifest "workspaceRow")' };
}

/**
 * Check `workspaceRow.setCount` params against the calling app's manifest `workspaceRow`: the params
 * with unknown keys dropped, or why the call fails — `not-found` when the manifest declares no
 * workspace row, `invalid-params` for a param of the wrong shape.
 */
export function checkSetWorkspaceRowCountParams(
  params: unknown,
  workspaceRow: AppWorkspaceRow | null | undefined,
): { ok: true; value: SetWorkspaceRowCountParams } | { ok: false; code: "invalid-params" | "not-found"; message: string } {
  if (params === null || typeof params !== "object" || Array.isArray(params)) {
    return { ok: false, code: "invalid-params", message: "params must be an object" };
  }
  const { count } = params as Record<string, unknown>;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    return { ok: false, code: "invalid-params", message: '"count" must be a non-negative integer' };
  }
  const problem = workspaceRowProblem(workspaceRow);
  return problem ? { ok: false, ...problem } : { ok: true, value: { count } };
}
