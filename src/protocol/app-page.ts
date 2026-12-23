// A page of an app (`AppPage`): the place in an app that another app names — one of its tabs at a route,
// or one of its screens at a key and a route — and `apps.open`, the call that opens it (HOST-API §4
// `apps`). The rules are those of the app's own calls, `tabs.openApp` and `screen.open`. Pure; Pomade
// and the fake host both serve the call with these.

import { checkOpenAppParams, checkOpenAppShape, type CheckedOpenAppParams } from "./app-tabs.js";
import { checkOpenScreenParams, checkOpenScreenShape, type CheckedOpenScreenParams } from "./screen.js";
import type { AppPage, AppScreen, AppTabKind, ErrorPayload } from "./types.js";

/**
 * Check a page's shape alone, with no manifest of its app at hand: the normalized page, or why it is
 * malformed. Exactly one of `tab` and `screen` (a key set to `undefined` is absent), an object holding
 * the params of `tabs.openApp` or `screen.open`; a tab's `route` is defaulted to `""` and its `title`
 * trimmed; unknown keys are dropped, and `background` with them: a page opens in front. Whether the app declares the tab kind or the screen is not known
 * here.
 */
export function checkAppPage(page: unknown): { ok: true; value: AppPage } | { ok: false; message: string } {
  if (typeof page !== "object" || page === null || Array.isArray(page)) return { ok: false, message: "a page must be an object" };
  const { tab, screen } = page as Record<string, unknown>;
  if ((tab === undefined) === (screen === undefined)) {
    return { ok: false, message: 'a page must have exactly one of "tab" and "screen"' };
  }
  if (tab !== undefined) {
    const r = tab === null ? NOT_AN_OBJECT : checkOpenAppShape(tab);
    if (!r.ok) return { ok: false, message: `"tab": ${r.message}` };
    const { background: _background, ...opened } = r.value;
    return { ok: true, value: { tab: opened } };
  }
  const r = screen === null ? NOT_AN_OBJECT : checkOpenScreenShape(screen);
  return r.ok ? { ok: true, value: { screen: r.value } } : { ok: false, message: `"screen": ${r.message}` };
}

/** `null` stands for omitted params in a call; in a page it is a key without its params. */
const NOT_AN_OBJECT = { ok: false, message: "params must be an object" } as const;

/** A page as the host serves it: the params its app's own call would be served with. */
export type CheckedAppPage = { tab: CheckedOpenAppParams } | { screen: CheckedOpenScreenParams };

/** What a page is checked against: its app's id and what its manifest declares (a parsed `Manifest` is one). */
export interface AppPageTarget {
  id: string;
  tabKinds?: Readonly<Record<string, AppTabKind>> | undefined;
  screens?: Readonly<Record<string, AppScreen>> | undefined;
}

/**
 * Check a page against the app it is in: the page as the host serves it (an omitted `screen` resolved to
 * the app's first), or why it cannot open — `invalid-params` for a malformed page (`checkAppPage`) and for
 * a tab kind the app does not declare, `not-found` for a screen it does not declare (or none at all). The
 * last two name the app.
 */
export function checkAppPageOf(page: unknown, target: AppPageTarget): { ok: true; value: CheckedAppPage } | { ok: false; error: ErrorPayload } {
  const shape = checkAppPage(page);
  if (!shape.ok) return refused("invalid-params", shape.message);
  if ("tab" in shape.value) {
    const r = checkOpenAppParams(shape.value.tab, target.tabKinds);
    return r.ok ? { ok: true, value: { tab: r.value } } : refused("invalid-params", inApp(target, r.message));
  }
  const r = checkOpenScreenParams(shape.value.screen, target.screens);
  return r.ok ? { ok: true, value: { screen: r.value } } : refused(r.code, inApp(target, r.message));
}

/** Validate `apps.open` params: `{ app, page }`, the page's shape alone — its app is looked up next. */
export function parseAppOpen(raw: unknown): { ok: true; app: string; page: AppPage } | { ok: false; error: ErrorPayload } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refused("invalid-params", "params must be an object");
  const { app, page } = raw as Record<string, unknown>;
  if (typeof app !== "string" || app === "") return refused("invalid-params", '"app" must be an app id');
  const shape = checkAppPage(page);
  return shape.ok ? { ok: true, app, page: shape.value } : refused("invalid-params", `"page": ${shape.message}`);
}

const refused = (code: ErrorPayload["code"], message: string): { ok: false; error: ErrorPayload } => ({ ok: false, error: { code, message } });

const inApp = (target: AppPageTarget, message: string): string => `The app "${target.id}": ${message}`;
