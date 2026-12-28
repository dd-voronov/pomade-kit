// Pomade's theme on an app's own root element (HOST-API §3 `welcome.theme`, §4 `theme.changed`).
// Pomade's design tokens (`pomade-kit/tokens.css`) hold a light and a dark set, keyed by `data-theme` on
// the root, `color-scheme` included. Inside Pomade the theme's own colours are written over them, on the
// root's style: an app that loads the tokens and follows the theme looks like Pomade in every theme —
// whatever appearance the Mac has.

import type { Theme, ThemeInfo } from "../protocol/index.js";
import type { HostClient } from "./client.js";

/** The root attribute that says light or dark: `<html data-theme="light">`. */
export const THEME_ATTRIBUTE = "data-theme";

/** Where the theme is written: by default the document's root element. */
export interface ThemeRoot {
  setAttribute(name: string, value: string): void;
  /** Takes the theme's colours; a root without it gets the attribute only. */
  style?: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
}

function documentRoot(): ThemeRoot {
  if (typeof document === "undefined") throw new Error("pomade-kit: no document — pass the root element");
  return document.documentElement;
}

/** The properties written on each root's style: what the next theme does not set is taken off. */
const written = new WeakMap<ThemeRoot, string[]>();

/**
 * Put a theme on the root. `"light"` or `"dark"` (an app outside Pomade, which has no host) shows the
 * kit's own set of that kind; a `ThemeInfo` its own colours, with `color-scheme` for native controls.
 * Nothing of the theme put there before is left.
 */
export function applyTheme(theme: Theme | ThemeInfo, root: ThemeRoot = documentRoot()): void {
  const info = typeof theme === "string" ? null : theme;
  root.setAttribute(THEME_ATTRIBUTE, info ? info.base : (theme as Theme));
  const { style } = root;
  if (!style) return;
  const values: Record<string, string> = info ? { ...info.tokens, "color-scheme": info.base } : {};
  for (const name of written.get(root) ?? []) if (!(name in values)) style.removeProperty(name);
  for (const [name, value] of Object.entries(values)) style.setProperty(name, value);
  written.set(root, Object.keys(values));
}

/** Put Pomade's theme on the root now and on every `theme.changed`; returns the stop function. A Pomade
 *  that says only light or dark gets the kit's own set of that kind. */
export function followTheme(host: Pick<HostClient, "theme">, root: ThemeRoot = documentRoot()): () => void {
  applyTheme(host.theme.info() ?? host.theme.get(), root);
  return host.theme.onChange((theme, info) => applyTheme(info ?? theme, root));
}
