import { z } from "zod";
import { saidSchema } from "./i18n/said.js";

/**
 * A card its author ended while the captain had it in front of them
 * (INF-3071): the record ends it at once, as any withdrawal, but the stack
 * keeps drawing it, marked ended, until the captain closes it. Snapshot and
 * saved-row facts, never an author's: `CardService` is the one writer.
 */
export const cardEndedSchema = z.object({
  by: z.enum(["crewmate", "firstmate"]),
  /** The author's reason, written for the captain; absent when it gave none. */
  reason: z.string().optional(),
  at: z.number(),
  /** The thread's app line, whole, in English for a view that words nothing itself. */
  line: z.string(),
  /**
   * The fact `line` was worded from, so each view words it in its own
   * language (`endedLineWords`); absent on a card ended before it was saved.
   */
  said: saidSchema.optional(),
});
