import { z } from "zod";

/**
 * Who does a step (finding 4 of INF-3060, the captain's "an after-merge step
 * names its doer, and app changes go to the first mate"): a crewmate in a
 * project's working copy, the default, or the first mate, for a change in
 * the app itself - an Automation rule, a setting, a direction - which no
 * crewmate can reach. A first-mate step is filed at the merge as a task
 * assigned to the first mate (`WorkShape.doer`), marked `FirstmateStepRow`.
 */
export const AFTER_MERGE_DOERS = ["crewmate", "firstmate"] as const;
export type AfterMergeDoer = (typeof AFTER_MERGE_DOERS)[number];

/**
 * A step as its merge card draws it: a new step's title and goal, or an
 * existing task's key with its own title and goal, read when the card is shown.
 */
export type AfterMergeShown = {
  title: string;
  goal?: string;
  key?: string;
  waitsFor?: string[];
  /** Who does it; a crewmate when absent. */
  doer?: AfterMergeDoer;
  /** What it will use that the captain's merge click allows (`AfterMergeStep.uses`). */
  uses?: string;
};
export const afterMergeShownSchema = z.object({
  doer: z.enum(AFTER_MERGE_DOERS).optional(),
  title: z.string().min(1).max(500),
  goal: z.string().max(4000).optional(),
  key: z.string().max(64).optional(),
  waitsFor: z.array(z.string().max(64)).optional(),
  uses: z.string().max(1000).optional(),
});
export const afterMergeShownListSchema = z.array(afterMergeShownSchema);
