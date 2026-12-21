import { z } from "zod";

/**
 * When a put-off choice comes back (INF-3846 piece 3, docs/card-authoring.md
 * "Not until"): a task's close, whatever closed it (`task` is its id), a time
 * (`at`, epoch milliseconds), any event something connected tells (as an
 * Automation event rule names it), or the captain's word, which only the
 * captain or the first mate on their words brings back. Each but the word
 * waits through an Automation rule; each is a typed fact the host holds and
 * it reads no words.
 */
export const putOffUntilSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("close"), task: z.string().min(1).max(64) }),
  z.object({ kind: z.literal("date"), at: z.number().int().nonnegative() }),
  z.object({
    kind: z.literal("event"),
    integration: z.string().min(1).max(48),
    event: z.string().min(1).max(48),
    filter: z.record(z.string(), z.string()).optional(),
  }),
  z.object({ kind: z.literal("word") }),
]);
export type PutOffUntil = z.infer<typeof putOffUntilSchema>;
