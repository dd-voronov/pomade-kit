import { z } from "zod";

/**
 * The app's own words saved as a fact (docs/i18n.md, "Saved facts"): a
 * catalog message by name and what it fills, worded in the language of
 * whoever shows it, when it is shown. The English sentence is saved beside
 * the fact, for a reader that words nothing itself, such as the phone, and
 * for a fact a later catalog no longer words.
 *
 * What a fact fills is a string shown as it is (a name, a key, words the
 * captain or the crew wrote), a count, a time of day worded where it is
 * shown, or another message with its own fills: one level deep, so the
 * shape stays plain data any reader can check. A list of the app's own names
 * fills a blank as such a message too (`saidList`).
 */

/** A time of day, worded where it is shown ("3:12 PM"). */
export const saidTimeSchema = z.strictObject({ time: z.number() });

const leafFillSchema = z.union([z.string(), z.number(), saidTimeSchema]);

/** A message filled only with strings, counts and times: what a fact may fill a blank with. */
export const saidPartSchema = z.strictObject({
  m: z.string(),
  a: z.record(z.string(), leafFillSchema).optional(),
});

export const saidSchema = z.strictObject({
  m: z.string(),
  a: z.record(z.string(), z.union([leafFillSchema, saidPartSchema])).optional(),
});
