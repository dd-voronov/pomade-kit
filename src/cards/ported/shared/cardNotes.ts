import { z } from "zod";

/**
 * A drawn line holds at most this many points: a longer one is thinned to it as it is drawn
 * (`linePlace`), since a note rides one connection frame beside its reply.
 */
export const NOTE_LINE_POINTS_MAX = 256;
/** One note's place holds at most this many drawn lines, for the same frame. */
export const NOTE_PLACE_LINES_MAX = 8;

const pixel = z.number().int().nonnegative();
const placeBoxSchema = z.object({ x: pixel, y: pixel, width: pixel, height: pixel });
const placePointSchema = z.object({
  x: pixel,
  y: pixel,
  /** The line's width here, in the picture's pixels, where the pointer reported its pressure. */
  w: z.number().int().positive().optional(),
});

/**
 * A place in a picture (docs/card-threads.md, "Pointing at a place"), in the picture's own pixels:
 * a box, where a box with no size is a spot, or lines drawn freehand. `width` and `height` are
 * the picture's size, so a reader knows what the numbers are measured in. `picture` says which
 * of the part's pictures it is, counted from 1, where the picture is inside its part.
 */
export const notePlaceSchema = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    picture: z.number().int().positive().optional(),
    box: placeBoxSchema.optional(),
    lines: z
      .array(z.array(placePointSchema).min(1).max(NOTE_LINE_POINTS_MAX))
      .min(1)
      .max(NOTE_PLACE_LINES_MAX)
      .optional(),
  })
  .refine((place) => place.box !== undefined || place.lines !== undefined);

/**
 * The running page a note marks (docs/task-browser.md, "Pointing at a page"): its address and
 * title as the crewmate's own reads give them, and what the page's outline names under the mark.
 */
export const notePageSchema = z.object({
  url: z.string().max(2_048),
  title: z.string().max(240),
  under: z.object({ role: z.string().max(64), name: z.string().max(240) }).optional(),
});

/** One phrase of a note's place: `NOTE_WHERE_PHRASE_MAX` characters, kept under this bound when saved. */
const wherePhrase = z.string().min(1).max(160);

/**
 * Where a note on a card's part sits, in words (docs/card-threads.md, "The author reads a Pointed
 * at block"): the host reads it from the body the captain answered when the note is sent
 * (`withNoteWhere`, `cardNoteWhere.ts`), and replaces any a view sent. `line` is the label or
 * line holding the picked words, `question` the legend of the question around them, `heading` the
 * heading above when no question holds them, and `row` the run card row they sit in (docs/automation.md,
 * "A run's card"). Not found says the part is gone, or its characters no longer hold the excerpt.
 */
export const noteWhereSchema = z.discriminatedUnion("found", [
  z.object({
    found: z.literal(true),
    line: wherePhrase.optional(),
    question: wherePhrase.optional(),
    heading: wherePhrase.optional(),
    row: z.object({ task: wherePhrase, title: wherePhrase, card: wherePhrase }).optional(),
  }),
  z.object({ found: z.literal(false), why: z.enum(["gone", "moved"]) }),
]);

/** A note uses the same part identity as revision navigation, never a selector. */
export const cardNoteSchema = z.object({
  start: z.number().int().nonnegative(),
  key: z.string().max(65_536),
  endKey: z.string().max(65_536).optional(),
  kind: z.string().min(1).max(32),
  excerpt: z.string().max(240),
  span: z
    .object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
      endPart: z.number().int().nonnegative().optional(),
    })
    .refine((span) => span.endPart !== undefined || span.end > span.start)
    .optional(),
  // Same physical field size as the card reply (CARD_REPLY_MAX_CHARS).
  comment: z.string().max(4_000),
  line: z.number().int().positive(),
  /** Where in the part's picture the note points (`card-note-places.md`). */
  place: notePlaceSchema.optional(),
  /** The running page the note marks, in place of a part of a card. */
  page: notePageSchema.optional(),
  /** Where the note sits in words, stamped by the host when it is sent (`noteWhereSchema`). */
  where: noteWhereSchema.optional(),
});
export const cardNotesSchema = z.array(cardNoteSchema);
