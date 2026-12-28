// Pomade's theme in full (HOST-API §3 `welcome.themeInfo`, §4 `theme.changed`): what travels beside the
// light-or-dark `theme`, and its guard. The theme's colours come as values, so an app needs no release
// for a theme it has never seen.

import { isTheme, type Theme } from "./types.js";

/** Pomade's theme: which one it is, and its colours. */
export interface ThemeInfo {
  /** `"neon-club"`. */
  id: string;
  /** As Settings shows it: `"Neon club"`. */
  name: string;
  /** Whether it is light or dark; always equal to the `theme` beside it. */
  base: Theme;
  /** Every colour token of `pomade-kit/tokens.css` by CSS variable name (`"--bg"`), each a plain CSS value: no `var()`. */
  tokens: Readonly<Record<string, string>>;
}

const TOKEN_NAME = /^--[A-Za-z][\w-]*$/;

/**
 * The theme in full from a message that says `theme`, or `undefined` for anything else: a Pomade that sends
 * none, or one that is malformed or says another base. The message keeps its `theme` either way.
 */
export function pickThemeInfo(v: unknown, theme: Theme): ThemeInfo | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { id, name, base, tokens } = v as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || typeof name !== "string" || !isTheme(base) || base !== theme) return undefined;
  if (typeof tokens !== "object" || tokens === null || Array.isArray(tokens)) return undefined;
  const entries = Object.entries(tokens);
  if (entries.length === 0 || !entries.every(([key, value]) => TOKEN_NAME.test(key) && typeof value === "string" && value !== "")) return undefined;
  return { id, name, base, tokens: Object.fromEntries(entries) as Record<string, string> };
}
