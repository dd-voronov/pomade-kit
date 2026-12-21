import { z } from "zod";
import { CARD_FILE_KINDS } from "./viewableFiles.js";

/**
 * Files for the captain on a card (docs/card-authoring.md, "Files for the
 * captain"): a crewmate names a file on its card, and the host keeps one
 * copy of it with the task's card copies on the computer the crewmate runs
 * on. The card holds only a reference - its name, size, sha256 and where the
 * kept copy is - never the bytes. The bytes move only when the captain
 * clicks Save, into Downloads on the computer whose window was clicked, or
 * View, into the app's file viewer while it is open, or presses Open on a
 * phone, which shows the file while its viewer is open.
 *
 * A file's id is SELF-LOCATING like a picture's: `<taskId>-<32 hex>`, the
 * hex the first half of its sha256, and its copy is `<id>.file` in the
 * task's `cards` folder on that computer.
 */

const CARD_FILE_ID = /^([A-Za-z0-9_-]{1,64})-([0-9a-f]{32})$/;

/**
 * One file on a card, as the card row keeps it: the reference, never the
 * bytes. `computer` names the computer that holds the kept copy by its
 * device id, absent when it is the computer where the first mate lives;
 * `path` is where the copy is there, which the home reads only for a copy
 * on another computer.
 */
export const cardFileSchema = z.strictObject({
  id: z.string().regex(CARD_FILE_ID),
  /** The file's own name, as the captain's Downloads gets it. */
  name: z.string().min(1).max(255),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  path: z.string().min(1).max(4096),
  computer: z.string().min(1).max(128).optional(),
  /**
   * Only on a merge card's file from its saved story (docs/forge.md, "Files
   * on a merge card"): what the row says the file is beside the version the
   * card offers. A view whose hello lacks `merge-card-files` gets the file
   * without it (`legacyCardSnapshot`).
   */
  origin: z.enum(["change", "made", "earlier"]).optional(),
  /**
   * What the file's own bytes said when the host kept it (`viewableType`):
   * a PDF, a video, a picture or a sound, which the row offers View for, or
   * `other`. A view whose hello lacks `card-file-kind` gets the file
   * without it (`withoutFileKinds`); a file kept before has none.
   */
  kind: z.enum(CARD_FILE_KINDS).optional(),
});
export type CardFile = z.infer<typeof cardFileSchema>;
