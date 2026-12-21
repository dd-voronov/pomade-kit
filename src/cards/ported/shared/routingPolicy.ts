import { z } from "zod";

/**
 * The work shape and the tier policy over it (captain-approved design
 * 2026-09-18, `fm3000-intelligence-bucket-routing-s1/report.md` sections
 * 3-5). The eight rules the captain locked are not eight model
 * preferences: they are ONE deterministic table over three facts about a
 * piece of work - what KIND it is, whether it is grounded in an
 * established spec or reproduction (`basis`), and whether a weaker
 * attempt already failed (`escalation`). This module is the shared home
 * of that vocabulary, the way `STARTER_SLOTS` is the shared home of the
 * slot seed: a later user-override record (deferred, S6) reads the same
 * definition.
 *
 * Nothing here reads a task's text and nothing here picks a model. The
 * kind arrives from a `KindClassifier` (`src/core/routing/kindClassifier.ts`),
 * the table lives in `src/core/routing/policy.ts`, and everything under
 * the tier - slots, the fallback ladder, the premium boundary, pins,
 * spend-priority ranking - is untouched.
 */

/**
 * What a piece of work IS. Retrieval - a fact, or a how or why, read from
 * what the app can already read - is separate from research and reproduction
 * (FI3-1238, widened by INF-1430). `review` is the host's alone (delivery rigor phase 2): an independent
 * read of another task's pull request, stamped `kind_source: host:review`
 * and never a classifier's answer.
 */
export const workKindSchema = z.enum([
  "plan",
  "research",
  "retrieval",
  "reproduce",
  "implement",
  "fix",
  "chore",
  "review",
  "unclear",
]);
export type WorkKind = z.infer<typeof workKindSchema>;

/**
 * What a piece of work DELIVERS (the deliverable axis, crew-posture
 * rationalization Task B, captain F1 A of 2026-09-20). Orthogonal to the
 * kind and to the tier: an `answer` task finds something out and lands one
 * card - its worktree is a laboratory it commits nothing from, it pushes
 * nothing, it opens no pull request, and it closes when the captain
 * resolves that card. A `change` task ships something through a gate and
 * is everything the fleet did before this axis existed.
 *
 * An `operation` makes and verifies a named effect and closes finished on
 * reported evidence, without code delivery. Folder work is an operation.
 * The host derives this from the first mate's typed `read-only` or
 * `operation` constraint (`deliverableFor`), refusing contradictory declarations.
 */
export const deliverableSchema = z.enum(["answer", "change", "operation"]);
export type Deliverable = z.infer<typeof deliverableSchema>;

/** The kinds a classifier may actually assert; `unclear` is its abstention. */
export const CLASSIFIABLE_KINDS = [
  "plan",
  "research",
  "retrieval",
  "reproduce",
  "implement",
  "fix",
  "chore",
] as const satisfies ReadonlyArray<WorkKind>;

/**
 * The classifiable kinds nested under what the work delivers (INF-1430
 * piece 1). The host tells the classifier the deliverable it derived and
 * offers only that branch, so an answer is never sorted into a change kind
 * or a change into an answer kind. A crewmate's follow-up carries no
 * declaration, so its kind decides the branch the other way round
 * (`deliverableFor`).
 */
export const KINDS_BY_DELIVERABLE = {
  answer: ["retrieval", "research", "plan", "reproduce"],
  change: ["implement", "fix", "chore"],
  operation: [],
} as const satisfies Record<Deliverable, ReadonlyArray<(typeof CLASSIFIABLE_KINDS)[number]>>;
