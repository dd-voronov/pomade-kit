import { type Card, settleEffectOf } from "../../shared/cards.js";
import { PANEL_READ_NAMES } from "../../shared/personal/manifest.js";
import { isPublishedView } from "../../shared/sql.js";
import { decidedCardWidth } from "../pi/cardWidth.js";
import type { WritingModel } from "../session/session.js";
import type { EmittedCardInput } from "../session/tools.js";

/** A decision (a card with actions) shows before a note; the host's own cards sit above both. */
function cardPriority(input: Pick<EmittedCardInput, "actions">): number {
  return input.actions.length > 0 ? 30 : 15;
}

/**
 * Uniform chrome for agent-emitted cards (crewmate and firstmate alike). A
 * card carries exactly the actions its author declared (cards/tasks/agents
 * P0, WI-1): the host prepends, appends, and arranges nothing - an agent
 * that wants "ask me tomorrow" declares that as an ordinary action.
 */
export function buildEmittedCard(
  id: string,
  input: EmittedCardInput,
  context: {
    taskId?: string;
    author: "crewmate" | "firstmate";
    meta: string;
    model?: string;
    modelEffort?: WritingModel["modelEffort"];
    place?: string;
  },
  createdAt: number,
): Card {
  // The emitter's own default is the primary button (WI-10) - never an
  // accident of which option it listed last.
  // The footer reads the same on every card (design skill ResponseCard):
  // the other choices, then the default last. Notes with no declared
  // actions have no footer; close lives in the card chrome.
  const rank = (action: EmittedCardInput["actions"][number]) => (action.default ? 1 : 0);
  const declared: Card["actions"] = [...input.actions]
    .sort((a, b) => rank(a) - rank(b))
    .map((action) => {
      // A destructive choice reads as one: declared danger, or a discard
      // (which is always destructive). Danger outranks the default's primary.
      const danger = action.danger === true || settleEffectOf(action) !== undefined;
      return {
        id: action.id,
        label: action.label,
        variant: danger
          ? ("danger" as const)
          : action.default
            ? ("primary" as const)
            : ("secondary" as const),
        ...(action.default ? { default: true } : {}),
        ...(action.effect ? { effect: action.effect } : {}),
        ...(danger ? { danger: true } : {}),
        ...(action.declines ? { declines: true as const } : {}),
        ...(action.care ? { care: action.care } : {}),
        ...(action.critique ? { critique: true as const } : {}),
        ...(action.until ? { until: action.until } : {}),
      };
    });
  const width = decidedCardWidth(input);
  return {
    id,
    ...(context.taskId ? { taskId: context.taskId } : {}),
    author: context.author,
    ...(input.reviewTaskId ? { reviewTaskId: input.reviewTaskId } : {}),
    priority: cardPriority(input),
    title: input.title,
    meta: context.meta,
    ...(context.model ? { model: context.model } : {}),
    ...(context.modelEffort ? { modelEffort: context.modelEffort } : {}),
    ...(context.place ? { place: context.place } : {}),
    body: input.body,
    actions: declared,
    status: "ready",
    createdAt,
    ...(input.pictures?.length ? { pictures: input.pictures } : {}),
    // A revision's list replaces the card's: one without files takes them away.
    ...(input.files?.length ? { files: input.files } : {}),
    // Facts first, then the author's hint, which only widens (the
    // captain's Q5 A); decided again on every revision, since a revised
    // body can hold a different table or picture.
    ...(width ? { width } : {}),
    // The host resolved it from the author's label (docs/task-browser.md,
    // "From a card"); a revision without one takes it away.
    ...(input.attachment ? { attachment: input.attachment } : {}),
    // A crewmate's card alone carries live reads (docs/ui-plugins.md "A
    // card's reads"), held to this home's own lists whichever computer's
    // tool checked them; a revision without them takes them away.
    ...(context.author === "crewmate" ? liveReadsOf(input) : {}),
    // The host keeps the author's declaration alone
    // (docs/card-authoring.md "The risk chart"); a revision replaces it.
    ...(input.risk ? { risk: input.risk } : {}),
    ...(input.requiredActions !== undefined ? { requiredActions: input.requiredActions } : {}),
    ...(input.afterMerge?.length ? { afterMerge: input.afterMerge } : {}),
    ...(input.asking ? { asking: true as const } : {}),
    ...(input.designOnly ? { designOnly: true as const } : {}),
    ...(input.continues ? { continues: true as const } : {}),
    ...(input.answering ? { answering: true as const } : {}),
    ...(input.holdsPlace ? { holdsPlace: true as const } : {}),
  };
}

/**
 * A crewmate card's id on its task. Idempotent, like resolveFirstmateCardId:
 * emit_card hands the model back the resolved id, so a crewmate revising its
 * own card resends that id. Prefixing it again would mint a duplicate instead.
 * A report naming its card reads the id the same way (`ReportIntake`).
 */
export function crewmateCardId(taskId: string, stableId: string): string {
  return stableId.startsWith(`card-${taskId}-`) ? stableId : `card-${taskId}-${stableId}`;
}

/**
 * A crewmate card's declared reads and views as this home keeps them: the
 * reads a custom panel may name and the views this version publishes. A
 * computer that runs work checked them with its own lists, which a newer
 * build may have widened; a name this home does not have is left out.
 */
function liveReadsOf(input: Pick<EmittedCardInput, "reads" | "sql">): Pick<Card, "reads" | "sql"> {
  const reads = (input.reads ?? []).filter((read) =>
    (PANEL_READ_NAMES as readonly string[]).includes(read),
  );
  const sql = (input.sql ?? []).filter(isPublishedView);
  return { ...(reads.length ? { reads } : {}), ...(sql.length ? { sql } : {}) };
}
