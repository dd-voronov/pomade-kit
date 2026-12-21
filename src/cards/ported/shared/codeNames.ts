/**
 * Code names in both spellings (the Crew rename, FI3-1780's plan; the
 * captain's answer there: every code name is renamed, and the old names stay
 * as aliases). Step 2 taught Firstmate 3000 to read both while it writes its
 * own; step 8 made this build write Crew's and read both, so a
 * Firstmate 3000 computer paired with it, or a profile that comes back to
 * it, keeps working. No person reads either: they name channels on the
 * connection, card hooks, panel imports and the background service a system
 * keeps.
 *
 * `fm` is Firstmate 3000's spelling and `inf` Crew's. A name spelled
 * out in full takes the long form: `window.infinitary`, `@infinitary/ui`.
 */
export const SPELLINGS = ["fm", "inf"] as const;
export type Spelling = (typeof SPELLINGS)[number];

/** The spelling this build writes its code names in: channels, card hooks, panel modules. */
export const OWN_SPELLING: Spelling = "inf";

/** A card hook's attribute in every spelling, this build's first: `data-inf-action`, `data-fm-action`. */
export function hookAttributes(name: string): string[] {
  return [OWN_SPELLING, ...SPELLINGS.filter((spelling) => spelling !== OWN_SPELLING)].map(
    (spelling) => `data-${spelling}-${name}`,
  );
}

export function hasHook(
  attribs: Readonly<Record<string, string>> | undefined,
  name: string,
): boolean {
  return hookValue(attribs, name) !== undefined;
}

export function hookValue(
  attribs: Readonly<Record<string, string>> | undefined,
  name: string,
): string | undefined {
  if (!attribs) return undefined;
  for (const attribute of hookAttributes(name))
    if (Object.hasOwn(attribs, attribute)) return attribs[attribute];
  return undefined;
}

/** Whether a `class` attribute holds the stylesheet's class in any spelling: `fm-pictures`, `inf-pictures`. */
export function hasHookClass(classes: string | undefined, name: string): boolean {
  const tokens = (classes ?? "").split(/\s+/);
  return SPELLINGS.some((spelling) => tokens.includes(`${spelling}-${name}`));
}
