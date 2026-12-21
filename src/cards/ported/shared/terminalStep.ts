import { z } from "zod";
import { commitSchema } from "./workIdentity.js";

/** Unicode's default-ignorable characters, which a terminal or a card draws as nothing or not at all. */
const INVISIBLE = /^\p{Default_Ignorable_Code_Point}$/u;

/**
 * Why a character may not stand in a command, folder or title a terminal
 * prints, or undefined when it may: one that moves the cursor, hides text
 * or reorders it would let the terminal show something other than what runs.
 * Newline and tab stay in a command; nothing else below space, DEL, the C1
 * controls, the direction marks, every default-ignorable character (zero-width
 * marks, the byte-order mark, the soft hyphen, fillers, variation selectors
 * and tag characters among them) and a lone surrogate.
 */
export function refusedCharacter(code: number, allowLines: boolean): string | undefined {
  if ((code === 0x0a || code === 0x09) && allowLines) return undefined;
  if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) return "a control character"; // i18n-exempt: a refusal served to the model stays English
  // The direction marks are default-ignorable too; they are named for what they do.
  if (
    code === 0x200e ||
    code === 0x200f ||
    code === 0x061c ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  )
    return "a direction-changing character";
  if (code >= 0xd800 && code <= 0xdfff) return "a lone surrogate"; // i18n-exempt: a refusal served to the model stays English
  if (INVISIBLE.test(String.fromCodePoint(code))) return "an invisible character"; // i18n-exempt: a refusal served to the model stays English
  return undefined;
}

/** The first refused character of `text`, by its 1-based position in characters. */
export function firstRefusedCharacter(
  text: string,
  allowLines: boolean,
): { position: number; code: number; why: string } | undefined {
  let position = 0;
  for (let index = 0; index < text.length; ) {
    const code = text.codePointAt(index) as number;
    position += 1;
    // A lone surrogate reads as itself; a pair as one character.
    const paired = code > 0xffff;
    const why = refusedCharacter(code, allowLines);
    if (why) return { position, code, why };
    index += paired ? 2 : 1;
  }
  return undefined;
}

function hex(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

function refuseCharacters(
  text: string,
  allowLines: boolean,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  const found = firstRefusedCharacter(text, allowLines);
  if (!found) return;
  // i18n-exempt: a refusal served to the model, which stays English (docs/i18n.md)
  ctx.addIssue({
    code: "custom",
    path,
    message: `character ${found.position} (${hex(found.code)}) is ${found.why}; ${allowLines ? "a command may hold newlines and tabs, but no other control, invisible or direction-changing character" : "it may hold no control, invisible or direction-changing character"}, so the terminal shows exactly what runs`,
  });
}

const computerId = z.string().min(1).max(128);

export type RequiredActionTerminal = {
  command: string;
  on: string[];
  folder?: string | undefined;
  version?: string | undefined;
};

export const requiredActionTerminalSchema: z.ZodType<RequiredActionTerminal> = z
  .object({
    command: z.string().min(1),
    on: z.array(computerId).min(1),
    folder: z.string().min(1).max(1024).optional(),
    version: z.string().optional(),
  })
  .strict()
  .superRefine((terminal, ctx) => {
    refuseCharacters(terminal.command, true, ["command"], ctx);
    if (terminal.command.trim() === "")
      ctx.addIssue({ code: "custom", path: ["command"], message: "the command is blank" }); // i18n-exempt: a refusal served to the model stays English
    if (terminal.folder !== undefined) {
      refuseCharacters(terminal.folder, false, ["folder"], ctx);
      if (!isAbsoluteFolder(terminal.folder))
        ctx.addIssue({
          code: "custom",
          path: ["folder"],
          message:
            "the folder must be absolute, such as /Users/sam/project or C:\\Users\\sam\\project, never relative", // i18n-exempt: a refusal served to the model stays English
        });
    }
    if (terminal.version !== undefined) {
      if (terminal.folder === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["version"],
          message: "a version pins a folder: name the folder it must be at, or leave version out", // i18n-exempt: a refusal served to the model stays English
        });
      if (!commitSchema.safeParse(terminal.version).success)
        ctx.addIssue({
          code: "custom",
          path: ["version"],
          message:
            "the version is a full commit id from git rev-parse: 40 hex characters, or 64 in a SHA-256 repository", // i18n-exempt: a refusal served to the model stays English
        });
    }
    if (new Set(terminal.on).size !== terminal.on.length)
      ctx.addIssue({ code: "custom", path: ["on"], message: "a computer is named twice" }); // i18n-exempt: a refusal served to the model stays English
  });

/** Absolute on a Mac or Linux computer (/...), or on a Windows PC (C:\... or \\server\...). */
export function isAbsoluteFolder(folder: string): boolean {
  return /^\//.test(folder) || /^[A-Za-z]:[\\/]/.test(folder) || /^\\\\[^\\]/.test(folder);
}

/** The host op the step's Run in Terminal button carries (`TerminalStepPress` as JSON). */
export const TERMINAL_STEP_OP = "run-terminal-step" as const;
