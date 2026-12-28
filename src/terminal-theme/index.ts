// pomade-kit/terminal-theme — what the programs in a terminal hear about Pomade's theme. The process that holds
// the terminal answers, not a view of it: it reads every byte once and in order, so a terminal nobody looks at
// answers too, and a view that repaints recorded output answers nothing again. Pomade does it for its own
// terminals, the keeper (`pomade-kit/keeper`) for the sessions it holds. `push` comes before the output goes
// anywhere else, so an answer comes ahead of the terminal's answers to what the program asked with it:
// programs ask for the device attributes last and take that answer for "nothing more comes".
//
//   OSC 10 / 11 / 12 ; ?    the text, background and cursor colour; a program that set one hears its own
//   CSI ? 996 n             is the theme dark or light?  → CSI ? 997 ; 1 (dark) or 2 (light) n
//   CSI ? 2031 h / l        tell me when that changes / no longer → the same report, unasked
//   CSI ? 2031 $ p          is that mode on?
//
// While the theme is not known, no question is answered and mode 2031 is not recognized; who switches it on is
// told once it is known. Pure; runs in Node and in the browser.
//
// An unasked report typed into a shell's prompt would be garbage there. Programs die without switching
// the mode off, so it belongs to the process group that was in front when it was switched on, and a
// report is written only while that group is in front again.

import { checkTerminalTheme, type TerminalTheme, type ThemeInfo } from "../protocol/index.js";

export type { TerminalColours, TerminalTheme } from "../protocol/index.js";

/** A theme as a terminal shows it — Pomade's terminals take their text, background and cursor from these tokens
 *  — or `null` when it lacks one of them as `#rrggbb`. */
export function terminalThemeOf({ base, tokens }: Pick<ThemeInfo, "base" | "tokens">): TerminalTheme | null {
  const theme = checkTerminalTheme({ base, colours: [tokens["--text"], tokens["--panel-raised"], tokens["--accent"]] });
  return theme.ok ? theme.value : null;
}

/** An xterm's own answer to what the holder of the terminal answers, as xterm emits it: one answer, whole. */
const XTERM_ANSWER = /^\x1b(?:\]1[012];rgb:[\da-f/]+\x1b\\|\[\?2031;\d\$y)$/;

/** True for an answer of an xterm's (a view's, the keeper's) to a question a `TerminalThemeTalk` answers: it is
 *  to be dropped, so that the program hears one. */
export function answeredByThemeTalk(data: string): boolean {
  return XTERM_ANSWER.test(data);
}

export interface ThemeTerm {
  /** Type into the program. */
  write(data: string): void;
  /** The process group in front; null = a shell's at its prompt, or not known. */
  frontGroup(): Promise<number | null>;
  /** Whether any process of the group is left. */
  groupRuns(group: number): boolean;
}

/** An OSC (its number, its text) up to its end, a CSI (its mark, numbers, final), or a full reset. An ESC
 *  ends an OSC, whatever follows it. */
const SEQUENCE = /\x1b(?:\](\d+)(?:;([^\x07\x1b\x9c\x18\x1a]*))?(?:[\x07\x9c]|(?=\x1b))|\[([?!]?)([\d;]*)(\$?[@-~])|c)/g;
/** The start of one that matters here, cut off by the end of a chunk. */
const UNFINISHED = /^\x1b(?:\](?:1(?:0|2|1[0-2]?)?(?:;[^\x07\x1b\x9c\x18\x1a]*)?)?|\[[?!]?[\d;]*\$?)?$/;
/** Longer than any of them. */
const UNFINISHED_MAX = 256;

const REPORT_MODE = "2031";

/** A colour as programs write it (`#rgb` to `#rrrrggggbbbb`, `rgb:r/g/b` to `rgb:rrrr/gggg/bbbb`), as
 *  `rrrr/gggg/bbbb`; null = none. Rounded to 8 bits a channel, as the view draws it. */
function parseColour(spec: string): string | null {
  const low = spec.toLowerCase();
  const slashed = /^rgb:([\da-f]{1,4})\/([\da-f]{1,4})\/([\da-f]{1,4})$/.exec(low);
  const hashed = /^#((?:[\da-f]{3}){1,4})$/.exec(low);
  let bytes: number[];
  if (slashed) {
    const parts = slashed.slice(1);
    if (parts.some((p) => p.length !== parts[0]!.length)) return null;
    bytes = parts.map((p) => Math.round((parseInt(p, 16) / (16 ** p.length - 1)) * 255));
  } else if (hashed) {
    const digits = hashed[1]!;
    const width = digits.length / 3;
    bytes = [0, 1, 2].map((i) => parseInt(digits.slice(i * width, (i + 1) * width).padEnd(2, "0").slice(0, 2), 16));
  } else return null;
  return bytes.map((b) => b.toString(16).padStart(2, "0").repeat(2)).join("/");
}

/** A talk as another process goes on with it (a keeper's update). */
export interface ThemeTalkState {
  /** The group that asked to be told; `null` = nobody. */
  asked: number | null;
  /** The text, background and cursor colour a program set, as `rrrr/gggg/bbbb`. */
  set: (string | null)[];
  /** The start of a sequence whose end is not printed yet. */
  rest: string;
}

function isState(v: unknown): v is ThemeTalkState {
  if (typeof v !== "object" || v === null) return false;
  const { asked, set, rest } = v as Record<string, unknown>;
  return (
    (asked === null || (typeof asked === "number" && Number.isInteger(asked) && asked > 0)) &&
    Array.isArray(set) && set.length === 3 && set.every((c) => c === null || (typeof c === "string" && /^[\da-f]{4}(?:\/[\da-f]{4}){2}$/.test(c))) &&
    typeof rest === "string"
  );
}

/** One terminal's side of the talk. */
export class TerminalThemeTalk {
  private rest = "";
  /** Colours a program set, over the theme's. */
  private set: (string | null)[] = [null, null, null];
  /** The group that asked to be told; undefined = nobody did. */
  private asked: Promise<number | null> | undefined;
  /** The question under way which group is in front: a program that switches the mode in a loop asks once. */
  private lookup: Promise<number | null> | undefined;

  constructor(
    private readonly term: ThemeTerm,
    /** The theme in use; `null` = not known. */
    private readonly theme: () => TerminalTheme | null,
    /** What `state` gave in the process that held the terminal before. */
    from?: unknown,
  ) {
    if (!isState(from)) return;
    if (from.asked !== null) this.asked = Promise.resolve(from.asked);
    this.set = [...from.set];
    this.rest = from.rest;
  }

  /** What a program printed, chunk by chunk. */
  push(chunk: string): void {
    const data = this.rest + chunk;
    this.rest = "";
    const last = data.lastIndexOf("\x1b");
    if (last < 0) return;
    for (const m of data.matchAll(SEQUENCE)) this.handle(m);
    const tail = data.slice(last);
    if (tail.length <= UNFINISHED_MAX && UNFINISHED.test(tail)) this.rest = tail;
  }

  private handle([whole, osc, text, mark, params, final]: RegExpMatchArray): void {
    if (whole === "\x1bc" || (mark === "!" && final === "p")) this.asked = undefined;
    else if (osc !== undefined) this.colour(Number(osc), text ?? "");
    else if (mark === "?") {
      const modes = params!.split(";");
      if (final === "n" && params === "996") this.report();
      else if (final === "$p" && params === REPORT_MODE) this.term.write(`\x1b[?${REPORT_MODE};${this.theme() ? (this.asked ? 1 : 2) : 0}$y`);
      else if (final === "h" && modes.includes(REPORT_MODE)) this.subscribe();
      else if (final === "l" && modes.includes(REPORT_MODE)) this.asked = undefined;
    }
  }

  private colour(osc: number, text: string): void {
    if (osc >= 110 && osc <= 112) this.set[osc - 110] = null;
    if (osc < 10 || osc > 12) return;
    const theme = this.theme();
    // `OSC 10 ; a ; b` sets or asks for 10 and 11: each further text is the next one's.
    text.split(";").forEach((spec, i) => {
      const at = osc - 10 + i;
      if (at > 2) return;
      if (spec === "?") {
        const colour = theme && (this.set[at] ?? parseColour(theme.colours[at]!));
        if (colour) this.term.write(`\x1b]${10 + at};rgb:${colour}\x1b\\`);
      } else this.set[at] = parseColour(spec) ?? this.set[at]!;
    });
  }

  private report(): void {
    const theme = this.theme();
    if (theme) this.term.write(`\x1b[?997;${theme.base === "dark" ? 1 : 2}n`);
  }

  private subscribe(): void {
    if (!this.lookup) {
      const lookup = this.term.frontGroup();
      this.lookup = lookup;
      void lookup.then((group) => {
        this.lookup = undefined;
        if (group === null) this.forget(lookup);
      });
    }
    this.asked = this.lookup;
  }

  private forget(asked: Promise<number | null>): void {
    if (this.asked === asked) this.asked = undefined;
  }

  /** The shell is at its prompt: a program that ended without switching the mode off no longer listens. */
  async atPrompt(): Promise<void> {
    const asked = this.asked;
    const group = await asked;
    if (asked && typeof group === "number" && !this.term.groupRuns(group)) this.forget(asked);
  }

  /** The theme in use is another one, or known now: the view shows its colours, also in place of those a program set. */
  async themeChanged(baseChanged: boolean): Promise<void> {
    this.set = [null, null, null];
    const asked = this.asked;
    if (!baseChanged || !asked) return;
    const [group, front] = await Promise.all([asked, this.term.frontGroup()]);
    if (this.asked !== asked || group === null) return;
    if (!this.term.groupRuns(group)) this.forget(asked);
    else if (front === group) this.report();
  }

  /** For the process that holds the terminal next. */
  async state(): Promise<ThemeTalkState> {
    const asked = (await this.asked) ?? null;
    return { asked, set: [...this.set], rest: this.rest };
  }

  /** The terminal's process ended. */
  end(): void {
    this.asked = undefined;
    this.rest = "";
  }
}
