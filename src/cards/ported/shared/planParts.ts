import { z } from "zod";
import { planEventSchema } from "./planEvent.js";
import { KINDS_BY_DELIVERABLE } from "./routingPolicy.js";
import { shortTitleRefusal, TASK_TITLE_MAX } from "./taskTitle.js";

/**
 * A plan's parts and what each needs (docs/task-graph.md, "An approved
 * plan's chain"): what a plan card declares beside its steps for the
 * captain, so the first mate's one start_plan call files the whole chain.
 * The planner judges each need; the host keeps, checks and files them.
 */
const planRefSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/);

const partIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/**
 * approved: the part needs the other work's code, files or output, which its
 * approved version holds; merged: something outside the part's working copy
 * must see that work merged or released, and `why` says what. A new card's
 * merged need carries a why (`mergedNeedRefusal`); a chain saved before
 * it was asked for has none and still files (docs/saved-data-compatibility.md,
 * "Plan needs saved without a why").
 */
export const planNeedSchema = z.object({
  on: planRefSchema,
  moment: z.enum(["approved", "merged"]).default("approved"),
  why: z.string().trim().min(1).max(120).optional(),
});

export { planEventSchema };

export const PLAN_PART_GOAL_MAX = 2000;

/**
 * The tag wait a part or step names on a plan card (docs/task-graph.md, "A
 * part or step that waits for a tag"): the fields update_task sets on filed
 * work, `moment` tag and the optional `moment_tag` expression, which
 * start_plan files as the side-effect task's tag moment, so it is the one
 * tag wait every task takes, never a kind of its own.
 */
export const planTagWaitShape = {
  moment: z.literal("tag").optional(),
  moment_tag: z.string().trim().min(1).max(200).optional(),
};

/**
 * What a part delivers, read from the routing kinds (docs/task-graph.md, "An
 * approved plan's chain"): a change kind ships through the project's
 * delivery, and an answer kind files with the read-only constraint, so it
 * starts as an answer whatever that delivery is. `plan` is an answer: a
 * read-only plan of its own, filed when its needs clear.
 */
export const PLAN_PART_KINDS = [
  ...KINDS_BY_DELIVERABLE.change,
  ...KINDS_BY_DELIVERABLE.answer,
] as const;
export const planPartKindSchema = z.enum(PLAN_PART_KINDS);

/**
 * A part's short title, refused past its room as an author's title is, with
 * the room and its length named (docs/task-record.md, "A task's short title").
 */
const shortTitleSchema = z
  .string()
  .trim()
  .min(1)
  .superRefine((shortTitle, context) => {
    const refused = shortTitleRefusal(shortTitle);
    if (refused) context.addIssue({ code: "custom", message: refused });
  });

export const planPartSchema = z.object({
  id: partIdSchema,
  title: z.string().trim().min(1).max(TASK_TITLE_MAX),
  short_title: shortTitleSchema.optional(),
  goal: z.string().trim().min(1).max(PLAN_PART_GOAL_MAX),
  /** The project's name or id; the plan's own when absent. */
  repo: z.string().trim().min(1).max(200).optional(),
  /**
   * What the part delivers (`PLAN_PART_KINDS`). A new card names it
   * (`missingKindRefusal`); a chain saved before kinds were asked for files a
   * part with none as implement (docs/saved-data-compatibility.md, "Plan
   * parts saved without a kind").
   */
  kind: planPartKindSchema.optional(),
  /**
   * Filed only when the captain's answer to this question holds one of these
   * values. `careful` is what cards saved before careful review moved to each
   * part's row (`review`) declared; nothing reads it, since those cards took
   * the tick reading once (`stampPlanChainTicks`), and emit_card refuses it
   * on a new card (`checkPlanDeclaration`).
   */
  when: z
    .object({
      question: z.string().min(1).max(64),
      values: z.array(z.string().min(1).max(200)).min(1).max(20),
      careful: z.array(z.string().min(1).max(200)).max(20).optional(),
    })
    .refine((when) => (when.careful ?? []).every((value) => when.values.includes(value)), {
      // i18n-exempt: served only to the model that declares the chain
      message: "each when.careful value must also be one of when.values",
    })
    .optional(),
  needs: z.array(planNeedSchema).max(20),
  /**
   * The planner's reason to recommend a careful review of this part: its
   * row's careful tick arrives ticked and marked recommended, with these
   * words under it (`planPartsStrip`).
   */
  review: z.string().trim().min(1).max(300).optional(),
  /** The part starts only once this event came, and its needs are met. */
  waits_for: planEventSchema.optional(),
  ...planTagWaitShape,
});
export type PlanPart = z.infer<typeof planPartSchema>;

/**
 * No fact bounds how many parts a plan files: its planner judges the plan's
 * size and the captain approves it on the plan card (docs/agents-reach.md,
 * "The limits ledger").
 */
export const planPartsSchema = z.array(planPartSchema);
