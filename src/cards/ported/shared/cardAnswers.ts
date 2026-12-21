import { z } from "zod";

/**
 * What a card's footer click carries beside its choice (docs/card-evidence.md,
 * "What a click carries"): the answers its body's questions and its one field
 * give, the question definitions the frame read, and what the shell says about
 * the click itself. `./cards` re-exports all of it. Nothing here imports the
 * card's own shape, so `cardSchema` builds on these schemas with no import
 * cycle.
 */

/** The named questions one card body's answers may carry. */
export const CARD_MAX_ANSWERS = 256;
/** The values one answer may carry (a checkbox group, a multiple select). */
export const CARD_MAX_ANSWER_VALUES = 256;
/** A question's name, as a control's `name` or `inf.stage` gives it. */
export const CARD_ANSWER_NAME_MAX = 200;
/**
 * One value or one label of an answer. The frame's reading is the shell's
 * draft and is bounded per value; what a footer click may SEND is
 * CARD_ANSWERS_MAX_BYTES on the whole set.
 */
export const CARD_ANSWER_TEXT_MAX = 16_384;

/**
 * The answer a card's one field rides a footer click as (INF-680; the
 * field and its Chat button, INF-924): the words the captain wrote under
 * the card before he clicked a choice, marked written in. An author may not
 * name a control of its own this (`cardLint`).
 */
export const ANYTHING_ELSE_ANSWER = "anything_else";
/** A reply is one message, not a document: longer is refused at the boundary. */
export const CARD_REPLY_MAX_CHARS = 4_000;
export const ANYTHING_ELSE_MAX_CHARS = CARD_REPLY_MAX_CHARS;

/**
 * One question a card body asks with its own form (inline decisions,
 * contract 4.22; docs/card-authoring.md "Questions in the body"), as the
 * frame bridge reads it: its name, the value or values picked (none when
 * nothing is), each pick's label (aligned with `values`: a picked option's
 * bound `<label>` text, or its value when no words are bound to it, so an
 * option is never read as a typed answer; empty for a typed value; present
 * when at least one pick is an option, and absent on answers saved before
 * options were labelled by value), and
 * whether the pick differs from the state the author wrote. `json` marks a
 * snapshot staged with `inf.stage`, whose one value is JSON text. `written`
 * is what the captain wrote under the question's Something else row
 * (`data-inf-write-in`, FI3-1002): an answer of the captain's own, none of
 * the options, so `values` never holds that row and an answer with words
 * is always `changed`. The answers reach the author with a footer click or
 * an author-directed reply.
 */
export const cardAnswerSchema = z.strictObject({
  name: z.string().min(1).max(CARD_ANSWER_NAME_MAX),
  values: z.array(z.string().max(CARD_ANSWER_TEXT_MAX)).max(CARD_MAX_ANSWER_VALUES),
  labels: z.array(z.string().max(CARD_ANSWER_TEXT_MAX)).max(CARD_MAX_ANSWER_VALUES).optional(),
  changed: z.boolean(),
  json: z.literal(true).optional(),
  // The Something else field holds itself to CARD_WRITTEN_MAX; the words
  // the card's field sends with a choice are the longest written there is.
  written: z.string().min(1).max(ANYTHING_ELSE_MAX_CHARS).optional(),
  // A question the captain may skip and left untouched (INF-4425,
  // `card-answer-skipped.md`): `values` and `labels` hold the Default the
  // skip sent, as the card proposed it, never a pick of the captain's.
  skipped: z.literal(true).optional(),
});
export type CardAnswer = z.infer<typeof cardAnswerSchema>;
export const cardAnswersSchema = z.array(cardAnswerSchema).max(CARD_MAX_ANSWERS);
