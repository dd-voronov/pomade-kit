import type { AfterMergeShown } from "../../shared/afterMerge.js";
import type { CardFile } from "../../shared/cardFiles.js";
import type { CardEffect, CardPicture, LiveAttachment } from "../../shared/cards.js";
import type { SqlViewName } from "../../shared/personal/contracts.js";
import type { PlanPart } from "../../shared/planParts.js";
import type { PutOffUntil } from "../../shared/putOff.js";
import type { RequiredAction } from "../../shared/requiredActions.js";
import type { Rigor } from "../../shared/rigor.js";
import type { RiskAssessment, RiskDeclaration } from "../../shared/risk.js";
import { type TUnsafe, Type } from "typebox";
import type { CardRefusalReason } from "../storage/taskRecords.js";

/**
 * One tool spec for every seat and both runtimes (primitives P7). A tool is
 * written once - its name, the words the model reads, its parameters and
 * what it does - as a bound tool, and each runtime generates its own tool
 * from that entry: `piToolOf` behind the Pi fence (`src/core/pi/toolSpec.ts`),
 * `claudeToolOf` behind the Claude one (`src/core/claude/claudeTaskTools.ts`).
 * This half imports neither runtime, so the session contract names a tool
 * without reaching into a backend's directory. A rule reaches both twins in
 * one edit, and the self-source pin reads the same lists the runtimes serve
 * (`CREWMATE_TOOLS` in `pi/crewmateTaskTools.ts`, `FIRSTMATE_TOOLS` below).
 *
 * A crewmate tool is an entry that binds to one crewmate's callbacks; the
 * Firstmate's factories bind to the host at once. Either way the result is
 * the same bound tool.
 *
 * The parameters are typebox, which is plain JSON Schema: Pi takes it as
 * is, and the Claude generator reads the same schema. A rule a Claude
 * model must see lives in the description or a top-level parameter's
 * description, because no app tool describes a nested one
 * (`docs/claude-client.md`).
 */

/**
 * A declared card action (cards/tasks/agents P1): `default` marks the
 * proposed step, `effect` what the host does on the click - settle or open,
 * the only host semantics an agent may declare (ruling D2); the host kind is
 * refused at every emit boundary - and `danger` a destructive choice. No
 * effect: the click is a reply. Every declared action closes its card; the
 * non-closing `keepsOpen` is retired (contract 4.65); migration 73 drops
 * saved keep-open actions before the legacy click path is removed.
 */
export type EmittedAction = {
  id: string;
  label: string;
  default?: boolean;
  effect?: CardEffect;
  danger?: boolean;
  /** The author's own way to say no to every choice (INF-3108); the app adds no Decline beside it. */
  declines?: true;
  /** The care the captain's click sets on the task; the host's own, never declared. */
  care?: Rigor;
  /** Critique on a ready plan card; the host's own, never declared. */
  critique?: true;
  /** A put-off choice ("Not until…"): the host keeps the card and raises it again then. */
  until?: PutOffUntil;
};

/**
 * One card shape (ruling D1 a): no kind. A card with actions is a decision,
 * one without is a note; the host derives everything else.
 */
export type EmittedCardInput = {
  title: string;
  body: string;
  /** Current published story revision, resolved by the home before any card lint. */
  presentationRevision?: number;
  /**
   * A crewmate's summary of what changed since the captain last saw a merge
   * card for its change (`since_seen`, INF-3715): drawn first on its merge
   * card, never published.
   */
  sinceSeen?: string;
  requiredActions?: RequiredAction[];
  /**
   * The ids of a crewmate's steps marked `now` on a card without a merge,
   * filed at once with cards of their own instead of waiting for an approval
   * (docs/required-actions.md, "A step the captain needs now").
   */
  stepsNow?: string[];
  /** A plan card's parts (docs/task-graph.md, "An approved plan's chain"). */
  planParts?: PlanPart[];
  /** The saved story's after-merge steps (INF-2796); the host's own, never a tool parameter. */
  afterMerge?: AfterMergeShown[];
  actions: EmittedAction[];
  /** Stable kebab-case id; reuse to revise an open card in place. */
  id?: string;
  /** Task named by a Firstmate settle/merge decision. */
  taskId?: string;
  /**
   * The host's own note about its task, which heads with that task (a
   * closing note); a first mate card the tool emits is its own and names
   * none (INF-2714). The host's own, never a tool parameter.
   */
  aboutTask?: true;
  /** The independent review whose findings the first mate relays; host validates reviewOf. */
  reviewTaskId?: string;
  /** The pictures the tool verified in the body, for the card row (card pictures, phase 2). */
  pictures?: CardPicture[];
  /**
   * The files for the captain the tool kept where the crewmate runs
   * (`files`, docs/card-authoring.md "Files for the captain"): references,
   * never the bytes. The home names the computer that holds them.
   */
  files?: CardFile[];
  /** The author's width hint: it can only widen what the body's facts ask for. */
  width?: "wide" | "full";
  holdsPlace?: boolean;
  /** The author's short answer to the captain's reply in this card's thread (`reply` on the tool). */
  reply?: string;
  /** A crewmate's `reply` is a progress note: the captain's reply keeps waiting (INF-2884). */
  interim?: boolean;
  /**
   * The label a crewmate gave its task's browser button (`browser_button`),
   * which the host turns into `attachment` from the browser it holds, or
   * refuses (docs/task-browser.md, "From a card").
   */
  browserButton?: string;
  /**
   * A crewmate's request that the captain take over its task's browser
   * (`browser_handoff`, docs/task-browser.md "Asking for help"): the site it
   * is on, why it needs him, and what it does once control comes back. The
   * host pauses the browser before the card goes up, or refuses the card.
   */
  browserHandoff?: {
    site: string;
    reason: string;
    after: string;
    savedFailed?: true;
    signIn?: true;
  };
  /** Bind the shown ordinary action to a recorded validation request. */
  validationDecision?: { request: string; action: string; gaps?: string[] };
  /**
   * The ordinary action whose click the app keeps as the captain's yes, and
   * what that yes covers (`allows`, INF-3170 piece 2); `gate` names the
   * action key of a call the action gate stopped, which the yes lets run
   * once (docs/action-gate.md).
   */
  allows?: { action: string; covers: string; gate?: string };
  /**
   * The standing yes the host offers beside a kept write's send, and the
   * project direction's words it asks the first mate to keep (`standing`,
   * docs/forge.md "A yes that still stands").
   */
  standing?: { covers: string };
  /**
   * The HTML file in its task's project that a crewmate's browser button
   * opens (`browser_page`, docs/task-browser.md "A page from the project"):
   * the host checks it and turns the button into `attachment`, or refuses.
   */
  browserPage?: string;
  /** The live attachment the host resolved; never the author's to write. */
  attachment?: LiveAttachment;
  /**
   * The read-catalog names a crewmate's card body may subscribe to while the
   * card is open (`reads`, docs/ui-plugins.md "A card's reads"), and the
   * views its `sql` read runs under (`sql`): checked by the tool, kept on
   * the card. Only a crewmate's schema offers them.
   */
  reads?: string[];
  sql?: SqlViewName[];
  /**
   * The risk a crewmate declared on its completion card (`risk`,
   * docs/card-authoring.md "The risk chart"), which the host keeps as `risk`.
   */
  riskDeclaration?: RiskDeclaration;
  /** The risk assessment the host resolved; never the author's to write. */
  risk?: RiskAssessment;
  /** Declared: this card still asks a question and is not the ready plan. */
  asking?: boolean;
  /** Declared: this offer is design-only. Not inferred from its sentences. */
  designOnly?: boolean;
  /** Declared: the captain's choice on it is not the task's answer (INF-1226). */
  continues?: boolean;
  /** Declared: it answers the captain's message it is about (INF-1610). */
  answering?: boolean;
  /**
   * Declared: it asks again, on purpose, a question the captain answered on
   * this earlier card, and why (`asks_again`, INF-6523 part 4).
   */
  asksAgain?: { card: string; why: string };
  /**
   * On someone else's card (docs/card-threads.md, "Shared cards"): the
   * revision the writer read, which a revision must name, why it writes,
   * its operation identity, and the captain message its reply answers.
   */
  expectedRevision?: string;
  contributionReason?: string;
  operationId?: string;
  answersMessage?: number;
};

/**
 * An action as a crewmate's emit_card declares it: an `EmittedAction` whose
 * label may be missing. A completion decision's settle actions are the
 * host's to word (`CrewmateCards.withCompletionActions`), so the crewmate
 * is told to declare no labels and its schema asks for none (FI3-249); the
 * host refuses any action it keeps that has no words.
 */
export type DeclaredAction = Omit<EmittedAction, "label" | "care" | "critique"> & {
  label?: string;
};

/** A crewmate's card as its tool hands it to the host, before the host words its own buttons. */
export type DeclaredCardInput = Omit<EmittedCardInput, "actions"> & { actions: DeclaredAction[] };

/**
 * A card the host refused, typed: `message` is the tool text the author
 * reads, `reason` and `why` the fact the host records when the card was a
 * completion card (`CrewmateToolDelegate.onCardRefused`). Any other error
 * the card tool throws records as `other`, with its message as the why.
 */
export class CardRefusedError extends Error {
  constructor(
    message: string,
    readonly reason: CardRefusalReason,
    readonly why: string,
    /** A checks refusal whose checks registered and are still running: the app wakes the crewmate when they finish. */
    readonly running = false,
  ) {
    super(message);
    this.name = "CardRefusedError";
  }
}

/**
 * A card's actions, each with the words its author gave, once the host has
 * worded its own (`DeclaredAction`). An action with no words, or blank
 * ones, would be a button that says nothing, so the card is refused.
 */
export function labeledActions(actions: readonly DeclaredAction[]): EmittedAction[] {
  return actions.map(({ label, ...action }) => {
    if (label === undefined || !label.trim()) {
      const why = `action "${action.id}" has no label. Give each action you declare a short label; only a merge card's actions take theirs from the app.`;
      throw new CardRefusedError(`Card refused: ${why}`, "shape", why);
    }
    return { ...action, label };
  });
}

/**
 * A parameter that takes one of a fixed set of words, written as one string
 * with an `enum` rather than a union of literals. Both validate the same
 * values; the union spells `{"type":"string","const":...}` once per value in
 * the schema every model reads on every request, which is most of what a
 * choice costs there (contract v4.59, the fixed-context trim).
 */
export function stringEnum<const T extends readonly string[]>(
  values: T,
  options?: { description?: string },
): StringEnum<T[number]> {
  return Type.Unsafe<T[number]>({
    type: "string",
    enum: [...values],
    ...(options?.description !== undefined ? { description: options.description } : {}),
  }) as StringEnum<T[number]>;
}

/** The schema `stringEnum` writes: its value type for typebox, its keywords for a reader of the schema. */
export type StringEnum<V extends string> = TUnsafe<V> & {
  type: "string";
  enum: V[];
  description?: string;
};
