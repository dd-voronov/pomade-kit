/**
 * What the app's own file viewer shows (docs/card-authoring.md, "Files for
 * the captain"; the design skill's FileViewer): a card's file whose own
 * bytes say it is a PDF, a video, a picture or a sound. The file's name is
 * never the judge: a `.pdf` whose bytes are text is not a PDF, and a PDF
 * named `.bin` is one.
 */
export const VIEWABLE_KINDS = ["pdf", "video", "picture", "sound"] as const;

/**
 * What the host records of a card file's bytes when it keeps it: one of the
 * viewable kinds, or `other` for every file the viewer does not show. A file
 * kept before files recorded it carries none (`viewableKindOf`).
 */
export const CARD_FILE_KINDS = [...VIEWABLE_KINDS, "other"] as const;
