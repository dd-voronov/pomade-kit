// An app's screen (Host API §1 `screens`, §4 `screen`): a view that takes the whole area beside the
// Projects panel. The rules for `screen.open`'s params and which screen it shows. Pure; Pomade and
// the fake host both serve the call with these.

import type { AppScreen, OpenScreenParams } from "./types.js";

/** An app screen's id (manifest `screens`). */
export const SCREEN_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;

/** A screen frame's key: one frame per (app, screen, key). A keyed tab's rule, except that it may start with
 *  `_` or `-` too, as a group id Pomade makes may: a group's screen is keyed by the group's id (`groupRow`). */
export const SCREEN_KEY_RE = /^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}$/;

/** `screen.open` params as the host serves them: `screen` resolved to a declared id. */
export interface CheckedOpenScreenParams extends OpenScreenParams {
  screen: string;
}

/**
 * Check the shape of `screen.open` params, with no manifest at hand: the params as given, or why they
 * are `invalid-params`. Which screen an omitted `screen` names, and whether the app declares the named
 * one, is left to `checkOpenScreenParams`. Omitted params are `{}`; unknown keys are dropped.
 */
export function checkOpenScreenShape(params: unknown): { ok: true; value: OpenScreenParams } | { ok: false; message: string } {
  const p = params === undefined || params === null ? {} : params;
  if (typeof p !== "object" || Array.isArray(p)) return { ok: false, message: "params must be an object" };
  const o = p as Record<string, unknown>;
  if (o.screen !== undefined && typeof o.screen !== "string") return { ok: false, message: '"screen" must be a screen id' };
  if (o.key !== undefined && (typeof o.key !== "string" || !SCREEN_KEY_RE.test(o.key))) {
    return { ok: false, message: `"key" must match ${SCREEN_KEY_RE.source}` };
  }
  if (o.route !== undefined && typeof o.route !== "string") return { ok: false, message: '"route" must be a string' };
  return {
    ok: true,
    value: {
      ...(o.screen !== undefined ? { screen: o.screen } : {}),
      ...(o.key !== undefined ? { key: o.key } : {}),
      ...(o.route !== undefined ? { route: o.route } : {}),
    },
  };
}

/**
 * Check `screen.open` params against the opened app's manifest `screens`: the normalized params
 * (`screen` defaulted to the first declared screen), or why the call fails — `invalid-params` for a
 * param of the wrong shape (`checkOpenScreenShape`), `not-found` for a screen the manifest does not
 * declare (or none at all).
 */
export function checkOpenScreenParams(
  params: unknown,
  screens: Readonly<Record<string, AppScreen>> | undefined,
): { ok: true; value: CheckedOpenScreenParams } | { ok: false; code: "invalid-params" | "not-found"; message: string } {
  const shape = checkOpenScreenShape(params);
  if (!shape.ok) return { ok: false, code: "invalid-params", message: shape.message };
  const named = shape.value.screen;
  const ids = Object.keys(screens ?? {});
  const screen = named === undefined ? ids[0] : ids.find((id) => id === named);
  if (screen === undefined) {
    return {
      ok: false,
      code: "not-found",
      message:
        named === undefined
          ? 'The app declares no screen (manifest "screens")'
          : `No screen ${JSON.stringify(named)} in the manifest's "screens"`,
    };
  }
  return { ok: true, value: { ...shape.value, screen } };
}
