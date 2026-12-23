// A page of an app (`AppPage`): the place in an app that another app names — one of its tabs at a route,
// or one of its screens at a key and a route. The rules are those of the app's own calls,
// `tabs.openApp` and `screen.open`. Pure.

import { checkOpenAppShape } from "./app-tabs.js";
import { checkOpenScreenShape } from "./screen.js";
import type { AppPage } from "./types.js";

/**
 * Check a page's shape alone, with no manifest of its app at hand: the normalized page, or why it is
 * malformed. Exactly one of `tab` and `screen` (a key set to `undefined` is absent), an object holding
 * the params of `tabs.openApp` or `screen.open`; a tab's `route` is defaulted to `""` and its `title`
 * trimmed; unknown keys are dropped. Whether the app declares the tab kind or the screen is not known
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
    return r.ok ? { ok: true, value: { tab: r.value } } : { ok: false, message: `"tab": ${r.message}` };
  }
  const r = screen === null ? NOT_AN_OBJECT : checkOpenScreenShape(screen);
  return r.ok ? { ok: true, value: { screen: r.value } } : { ok: false, message: `"screen": ${r.message}` };
}

/** `null` stands for omitted params in a call; in a page it is a key without its params. */
const NOT_AN_OBJECT = { ok: false, message: "params must be an object" } as const;
