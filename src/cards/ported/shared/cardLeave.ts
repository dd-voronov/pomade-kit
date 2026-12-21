import { z } from "zod";
import * as m from "../../local/shared/i18n/messages.generated.js";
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
/** The id the note's button is recorded under, so its past card reads the label. */
export const NOTE_DONE_ACTION_ID = "note-done";

/**
 * The app's own way to say no on a decision (INF-3108, revised INF-9684): the
 * captain's answer "none of these choices", pressed like any choice and
 * recorded under this id, with their typed words saying why. The core adds it
 * (`withAppDecline`); no author declares it.
 */
export const DECLINE_ACTION_ID = "app-decline";
export const DECLINE_LABEL = m.cardDecline();
