import { z } from "zod";
import { saidSchema } from "./i18n/said.js";
export const cardCornerSchema = z.object({
  icon: z.literal("minus"),
  label: z.string(),
  restWords: z.string(),
  /** The core's operation lets a view predict the same change without classifying the card again. */
  operation: z.enum(["aside", "read", "hide"]).optional(),
});

/**
 * Every live note's one button (INF-2794): "Done" when the click closes its
 * task (the marked answer note of an active answer task), "Got it" otherwise.
 * The core decides and sends it, so the Mac and the phone draw the same thing.
 * It sends the words in its own language and the facts they were worded from
 * (`said`), so a window or phone that speaks another language words the
 * button in its own (docs/i18n.md, "Saved facts").
 */
export const noteDoneSchema = z.object({
  label: z.string(),
  restWords: z.string(),
  closesTask: z.boolean(),
  /** Absent from a core before the button was worded from the catalog, an ended card's Close included. */
  said: z.object({ label: saidSchema, restWords: saidSchema }).optional(),
});
