// An app's group row (Host API §1 `groupRow`, §4 `groupRow`): the row Pomade draws first in every
// top-level group of the Projects panel, with a number the app sets. The rules for
// `groupRow.setCount`'s params. Pure; Pomade and the fake host both serve the call with these and
// check the group against their own tree.

import type { AppGroupRow, SetGroupRowCountParams } from "./types.js";

/**
 * Check `groupRow.setCount` params against the calling app's manifest `groupRow`: the params with
 * unknown keys dropped, or why the call fails — `not-found` when the manifest declares no group row,
 * `invalid-params` for a param of the wrong shape. Whether `groupId` names a top-level group is the
 * host's to check.
 */
export function checkSetGroupRowCountParams(
  params: unknown,
  groupRow: AppGroupRow | null | undefined,
): { ok: true; value: SetGroupRowCountParams } | { ok: false; code: "invalid-params" | "not-found"; message: string } {
  if (params === null || typeof params !== "object" || Array.isArray(params)) {
    return { ok: false, code: "invalid-params", message: "params must be an object" };
  }
  const o = params as Record<string, unknown>;
  if (typeof o.groupId !== "string" || o.groupId === "") {
    return { ok: false, code: "invalid-params", message: '"groupId" must be a group id' };
  }
  if (typeof o.count !== "number" || !Number.isInteger(o.count) || o.count < 0) {
    return { ok: false, code: "invalid-params", message: '"count" must be a non-negative integer' };
  }
  if (!groupRow) return { ok: false, code: "not-found", message: 'The app declares no group row (manifest "groupRow")' };
  return { ok: true, value: { groupId: o.groupId, count: o.count } };
}

/** Why `groupId` takes no group row: the message of a `not-found` (no such group) or an
 *  `invalid-params` (a sub-group), or null when it is a top-level group. `parentOf` answers a group's
 *  parent id (`null` at the top level), `undefined` for an unknown group. */
export function groupRowGroupProblem(
  groupId: string,
  parentOf: (id: string) => string | null | undefined,
): { code: "invalid-params" | "not-found"; message: string } | null {
  const parent = parentOf(groupId);
  if (parent === undefined) return { code: "not-found", message: `No group ${JSON.stringify(groupId)}` };
  if (parent !== null) return { code: "invalid-params", message: `Group ${JSON.stringify(groupId)} is a sub-group: only a top-level group has a group row` };
  return null;
}
