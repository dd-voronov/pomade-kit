// A card's thread, `<card-id>.thread.jsonl`: one JSON object a line, lines only ever added. A line's number
// in the file, from 1, is its message number, the one `answers_message` takes, so no line holds its own
// number or its card's id: the reader fills them in.

import { z } from "zod";

import { type CardMessage, cardMessageSchema } from "./ported/shared/cards.js";
import { zodRefusal } from "./ported/shared/zodRefusal.js";
import { type SavedCard, savedCardSchema } from "./savedCard.js";

const { id: _id, cardId: _cardId, ...messageFields } = cardMessageSchema.shape;
const messageLineSchema = z.strictObject({ kind: z.literal("message"), ...messageFields });
/** An earlier version of the card, whole, as its file held it until a revision replaced it. */
const versionLineSchema = z.strictObject({ kind: z.literal("version"), replacedAt: z.number(), saved: savedCardSchema });
export const threadLineSchema = z.discriminatedUnion("kind", [messageLineSchema, versionLineSchema]);
export type ThreadLine = z.infer<typeof threadLineSchema>;

/** A message before it is in a thread: its number comes from the line it lands on. */
export type NewCardMessage = Omit<CardMessage, "id" | "cardId">;

/** One line as read; a line that does not read keeps its number. */
export type ThreadEntry =
  | { kind: "message"; line: number; message: CardMessage }
  | { kind: "version"; line: number; replacedAt: number; saved: SavedCard }
  | { kind: "broken"; line: number; reason: string };

/** The line's text, its line break included. A line that would not read back throws. */
export function threadLineText(line: ThreadLine): string {
  return `${JSON.stringify(threadLineSchema.parse(line))}\n`;
}

/** Every line of a thread file, in order. */
export function parseThread(text: string, cardId: string): ThreadEntry[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((content, index): ThreadEntry => {
    const line = index + 1;
    let raw: unknown;
    try {
      raw = JSON.parse(content);
    } catch (error) {
      return { kind: "broken", line, reason: `It is not JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
    const parsed = threadLineSchema.safeParse(raw);
    if (!parsed.success) return { kind: "broken", line, reason: zodRefusal(parsed.error, { input: raw, root: "the line" }) };
    if (parsed.data.kind === "version") return { line, ...parsed.data };
    const { kind, ...message } = parsed.data;
    return { kind, line, message: { id: line, cardId, ...message } };
  });
}
