import { z } from "zod";
/** The largest file a message may carry by reference (1 GB, matching `HANDOVER_FILE_BYTES`). */
export const REFERENCED_FILE_MAX_BYTES = 1024 * 1024 * 1024;

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** Whether a path contains ASCII control characters (0x00-0x1f or 0x7f). */
export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** A picture or file the message owns a copy of (`src/core/attachments.ts`). */
export const attachmentRefSchema = z.strictObject({
  id: z.string().min(1).max(64),
  kind: z.enum(["image"]),
  name: z.string().max(120),
  mimeType: z.enum(IMAGE_TYPES),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().length(64),
  /** The copy's path relative to the attachments folder: `<message id>/<file>`. */
  file: z.string().min(1).max(200),
});

/** A non-text or >5 MB text file the message owns a copy of, or a >25 MB file referenced on its computer (`src/core/attachments.ts`). */
export const keptFileRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("file"),
    name: z.string().max(120),
    path: z.string().min(1).max(4096),
    bytes: z.number().int().nonnegative(),
    sha256: z.string().length(64),
  }),
  z.strictObject({
    kind: z.literal("reference"),
    name: z.string().max(120),
    path: z
      .string()
      .min(1)
      .max(4096)
      .refine((value) => !hasControlChars(value)),
    bytes: z.number().int().positive().max(REFERENCED_FILE_MAX_BYTES),
    sha256: z.string().length(64),
    /** Display name of the computer where the file stays (e.g. "home" or a paired computer's name). */
    computer: z.string().min(1).max(128),
    /** Machine id (`local` or paired device id) of the computer where the file stays. */
    computerId: z.string().min(1).max(128).optional(),
  }),
]);

/**
 * The record that sent a picture, which owns its kept copy (docs/composer.md,
 * "Pictures you sent"): a message to the first mate by its id, a line typed
 * under a card by its row, a card choice by its observation, and a line a
 * task's crewmate was told by its timeline event.
 */
export const sentPictureOwnerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ask"), id: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal("card-message"), id: z.number().int().positive() }),
  z.strictObject({ kind: z.literal("choice"), id: z.number().int().positive() }),
  z.strictObject({ kind: z.literal("steer"), id: z.number().int().positive() }),
]);

/**
 * One sent picture as a view reads it: never where its copy lives or its
 * digest, which stay in the core (`AttachmentRef.file`, `sha256`).
 */
export const sentPictureSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.enum(IMAGE_TYPES),
  bytes: z.number().int().nonnegative(),
});

/** The pictures one record sent, in order; picture `n` is read as `inf:pictures:sent` (owner, n). */
export const sentPicturesSchema = z.object({
  owner: sentPictureOwnerSchema,
  pictures: z.array(sentPictureSchema).min(1),
});

/**
 * One file the captain sent with a line, pasted or dropped (docs/composer.md,
 * "Files you sent"), text or any other format, as a view reads it: its name
 * and size, never where its copy lives or the preview the first mate read of it.
 */
export const sentFileSchema = z.object({
  name: z.string().max(120),
  bytes: z.number().int().nonnegative(),
  /** Text pasted into the message box with no file name, which a view calls pasted text. */
  pasted: z.literal(true).optional(),
});

/** The files one line sent, in order. */
export const sentFilesSchema = z.array(sentFileSchema).min(1);

/**
 * What a captain's card line carries beside `sent`: the text files it sent,
 * pasted or dropped, by name and size, and, on a line that sent pictures or
 * files, their own words alone, which a view that draws `sent` and `files`
 * shows in place of the line's `text`; `text` keeps what the author read,
 * the picture line and each file's preview included.
 */
export const sentLineFields = {
  files: sentFilesSchema.optional(),
  words: z.string().optional(),
};
