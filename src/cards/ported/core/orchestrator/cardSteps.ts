import type { PlanPart } from "../../shared/planParts.js";
import type { RequiredAction } from "../../shared/requiredActions.js";
import { CardRefusedError } from "../session/tools.js";

/**
 * What a crewmate's card does with the steps only the captain can do that it
 * declares, said to its author (docs/required-actions.md, "A step the captain
 * needs now"): a step is never invisible to the crewmate that wrote it, so
 * the tool's answer names which steps are filed now, which wait for the
 * plan's approval and which nothing files.
 */

/**
 * Refuses a step marked `now` that could not be filed at once: one on a merge
 * card, whose steps wait for its merge; one with a `when`, which reads the
 * captain's answers only start_plan reads; and one that waits on a part of
 * the plan, which is filed only at the approval. A step filed now may name an
 * event or a tag: filing holds its card on that wait.
 */
export function checkStepsNow(
  steps: readonly RequiredAction[],
  stepsNow: readonly string[],
  { merges, parts }: { merges: boolean; parts: readonly PlanPart[] },
): void {
  const now = new Set(stepsNow);
  const marked = steps.filter((step) => now.has(step.id));
  const [first] = marked;
  if (!first) return;
  const refuse = (words: string): never => {
    throw new CardRefusedError(`Card refused: ${words}`, "shape", words);
  };
  // i18n-exempt: a refusal served to the card's author, never shown to a person
  if (merges)
    refuse(
      `step ${first.id} carries now, but a merge card's steps wait for its merge. Leave now out, or show the step on a card without a merge.`,
    );
  for (const step of marked) {
    // i18n-exempt: a refusal served to the card's author, never shown to a person
    if (step.when)
      refuse(
        `step ${step.id} carries now and a when, which only a step kept for the plan's approval takes, since only start_plan reads the captain's answers.`,
      );
    const part = parts.find((one) => step.prerequisites.includes(one.id));
    // i18n-exempt: a refusal served to the card's author, never shown to a person
    if (part)
      refuse(
        `step ${step.id} carries now but waits on part ${part.id}, which is filed only once the captain approves the plan. Leave now out, or name only existing tasks in its prerequisites.`,
      );
  }
}
