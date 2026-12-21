// The word map: every replacement a ported text may carry besides its upstream words. Each entry
// rewrites one kind of Infinitary's own name into Crew's; everything else an agent reads stays
// Infinitary's, tool names, "the captain", "first mate" and "crewmate" included.
//
// The map is applied to the upstream copy when a file is ported, so a ported file holds Crew's
// words as plain source. A tool call's form needs no entry of its own: `appTool` (ported
// `core/axi/appToolWords.ts`) renders a tool by its name, which Crew keeps, or as `<command> <verb>`,
// whose command words are the registry's constants and so pass through the `command` entry.
//
// A web address's location (its scheme, host and path, up to a `?` or `#`) is kept as written: it
// names a real place on the web, such as Infinitary's public source, and a mapped one would point
// at a place that does not exist. Its query and fragment are words the app sends, such as the name
// a new access token is given, and are mapped like any other text.
//
// The comparison check accepts a difference as a map word only where applying the whole map to the
// upstream line gives the ported line exactly: a word left unmapped fails like a changed one.

export type WordMapKind = "app-name" | "folder" | "command" | "tool-call";

export type WordMapEntry = {
  readonly kind: WordMapKind;
  /** What the entry finds in upstream text; global, applied to every line of a ported file. */
  readonly upstream: RegExp;
  /** What it becomes in Crew. */
  readonly crew: string;
  readonly why: string;
};

// Order matters: a folder name is rewritten before the command prefix and the app's name could
// read part of it, and the crewmate's commands before the general command prefix.
export const WORD_MAP: readonly WordMapEntry[] = [
  {
    kind: "folder",
    upstream: /(?<![\w-])\.infinitary(?![\w])/g,
    crew: ".crew",
    why: "Infinitary's per-project folder and the files named after it (`.infinitary/`, `.infinitary-artifacts/`) are Crew's own.",
  },
  {
    kind: "command",
    upstream: /(?<![\w.-])infinitary-crew-(?=[a-z])/g,
    crew: "crewmate-",
    why: "Crew names the crewmate's own commands after the crewmate (`infinitary-crew-axi`, `infinitary-crew-shell`); `crew-axi` is the captain's.",
  },
  {
    kind: "command",
    upstream: /(?<![\w.-])infinitary-(?=[a-z])/g,
    crew: "crew-",
    why: "Infinitary's commands and launchers (`infinitary-card-axi`, `infinitary-load-axi`) are named after the app; Crew's carry its name.",
  },
  {
    kind: "app-name",
    upstream: /(?<![\w.@/-])infinitary\/(?=queue\b)/g,
    crew: "crew/",
    why: "The check the app's merge queue posts on a pull request (`infinitary/queue`), which an agent reads by name, is named after the app; Crew's carries its name.",
  },
  {
    kind: "app-name",
    upstream: /\bInfinitary\b/g,
    crew: "Crew",
    why: "The app an agent runs inside is Crew.",
  },
];

/**
 * A web address's location as written: scheme, host and path, up to a query, a fragment, an
 * interpolation or the address's end (a space, a quote, a bracket or a `;` or `,` after it).
 */
export const WEB_LOCATION = /https?:\/\/[^\s?#"'`<>()[\]{};,$]*/g;

/** `text` without the web address locations the map keeps as written: the part that carries Crew's names. */
export function mappedPartOf(text: string): string {
  return text.replace(WEB_LOCATION, "");
}

/** `text` with every word of the map replaced, in the map's order, outside each web address's location. */
export function applyWordMap(text: string): string {
  return WORD_MAP.reduce((mapped, entry) => {
    const kept = [...mapped.matchAll(WEB_LOCATION)].map((location) => ({
      from: location.index,
      to: location.index + location[0].length,
    }));
    return mapped.replace(entry.upstream, (word: string, ...rest: unknown[]) => {
      const at = rest.find((part): part is number => typeof part === "number") ?? -1;
      return kept.some((location) => at >= location.from && at < location.to) ? word : entry.crew;
    });
  }, text);
}
