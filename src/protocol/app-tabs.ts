// An app's own tabs (Host API §4 "Own tab"): the rules for `tabs.openApp`'s params, keyed tabs,
// `tabs.setTitle`, `tabs.setRoute` and `tabs.update`. Pure; Pomade and the fake host both check calls with these.

import { LIVE_AGENT_STATES } from "./agent-sessions.js";
import type { AppOwnTab, AppTabKind, AppTabView, OpenAppParams, UpdateAppTabParams } from "./types.js";

/** A keyed tab's key: one per (app, key, project). */
export const APP_TAB_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/** An app tab kind's id (manifest `tabKinds`). */
export const TAB_KIND_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;

/** The tab of its own the view at `route` has (manifest `tabViews[].tab`), if any; of several such views, the first. */
export function ownTabForRoute(tabViews: readonly AppTabView[] | undefined, route: string): AppOwnTab | undefined {
  return tabViews?.find((v) => v.tab !== undefined && v.route === route)?.tab;
}

/** Why `title` is not a valid tab title (a string that is not blank), or null when it is. */
export function checkTabTitle(title: unknown): string | null {
  return typeof title === "string" && title.trim() !== "" ? null : '"title" must be a non-empty string';
}

/** Why `route` is not a valid `tabs.setRoute` route (a string; "" is the app's default view), or null when it is. */
export function checkTabRoute(route: unknown): string | null {
  return typeof route === "string" ? null : '"route" must be a string';
}

/** `tabs.openApp` params as the host serves them: `route` defaulted to `""`, `title` trimmed. */
export interface CheckedOpenAppParams extends OpenAppParams {
  route: string;
}

type OpenAppCheck = { ok: true; value: CheckedOpenAppParams } | { ok: false; message: string };

/**
 * Check the shape of `tabs.openApp` params, with no manifest at hand: the normalized params, or why
 * they are `invalid-params`. `title` and `kind` need `key`; whether the app declares `kind` is left
 * to `checkOpenAppParams`. Omitted params are `{}`; unknown keys are dropped.
 */
export function checkOpenAppShape(params: unknown): OpenAppCheck {
  const p = params === undefined || params === null ? {} : params;
  if (typeof p !== "object" || Array.isArray(p)) return { ok: false, message: "params must be an object" };
  const o = p as Record<string, unknown>;
  if (o.route !== undefined && typeof o.route !== "string") return { ok: false, message: '"route" must be a string' };
  if (o.projectId !== undefined && typeof o.projectId !== "string") return { ok: false, message: '"projectId" must be a project id' };
  if (o.key !== undefined && (typeof o.key !== "string" || !APP_TAB_KEY_RE.test(o.key))) {
    return { ok: false, message: `"key" must match ${APP_TAB_KEY_RE.source}` };
  }
  if (o.title !== undefined) {
    const bad = checkTabTitle(o.title);
    if (bad) return { ok: false, message: bad };
    if (o.key === undefined) return { ok: false, message: '"title" needs "key": only a keyed tab takes an app title' };
  }
  if (o.kind !== undefined) {
    if (typeof o.kind !== "string") return { ok: false, message: '"kind" must be a tab kind id' };
    if (o.key === undefined) return { ok: false, message: '"kind" needs "key": only a keyed tab has a kind' };
  }
  if (o.background !== undefined && typeof o.background !== "boolean") return { ok: false, message: '"background" must be true or false' };
  return {
    ok: true,
    value: {
      route: (o.route as string | undefined) ?? "",
      ...(o.projectId !== undefined ? { projectId: o.projectId as string } : {}),
      ...(o.key !== undefined ? { key: o.key as string } : {}),
      ...(o.title !== undefined ? { title: (o.title as string).trim() } : {}),
      ...(o.kind !== undefined ? { kind: o.kind as string } : {}),
      ...(o.background === true ? { background: true } : {}),
    },
  };
}

/** Check `tabs.update` params: the title trimmed, unknown keys dropped, absent fields left out, or why they are
 *  `invalid-params`. Whether the tab is open is the host's to check (`not-found`). */
export function checkUpdateAppTab(params: unknown): { ok: true; value: UpdateAppTabParams } | { ok: false; message: string } {
  if (typeof params !== "object" || params === null || Array.isArray(params)) return { ok: false, message: "params must be an object" };
  const { key, projectId, title, state, unread, quiet } = params as Record<string, unknown>;
  if (typeof key !== "string" || !APP_TAB_KEY_RE.test(key)) return { ok: false, message: `"key" must match ${APP_TAB_KEY_RE.source}` };
  if (projectId !== undefined && typeof projectId !== "string") return { ok: false, message: '"projectId" must be a project id' };
  const badTitle = title === undefined ? null : checkTabTitle(title);
  if (badTitle) return { ok: false, message: badTitle };
  const known = state === null ? null : LIVE_AGENT_STATES.find((s) => s === state);
  if (state !== undefined && known === undefined) return { ok: false, message: `"state" must be one of ${LIVE_AGENT_STATES.join(", ")}, or null` };
  if (unread !== undefined && typeof unread !== "boolean") return { ok: false, message: '"unread" must be true or false' };
  if (quiet !== undefined && typeof quiet !== "boolean") return { ok: false, message: '"quiet" must be true or false' };
  return {
    ok: true,
    value: {
      key,
      ...(projectId !== undefined ? { projectId } : {}),
      ...(title !== undefined ? { title: (title as string).trim() } : {}),
      ...(known !== undefined ? { state: known } : {}),
      ...(unread !== undefined ? { unread } : {}),
      ...(quiet !== undefined ? { quiet } : {}),
    },
  };
}

/** Check `tabs.openApp` params against the opened app's manifest `tabKinds`: the rules of
 *  `checkOpenAppShape`, and `kind` must be declared. */
export function checkOpenAppParams(params: unknown, tabKinds: Readonly<Record<string, AppTabKind>> | undefined): OpenAppCheck {
  const shape = checkOpenAppShape(params);
  if (!shape.ok) return shape;
  const { kind } = shape.value;
  if (kind !== undefined && !(tabKinds && Object.hasOwn(tabKinds, kind))) {
    return { ok: false, message: `No tab kind ${JSON.stringify(kind)} in the manifest's "tabKinds"` };
  }
  return shape;
}
