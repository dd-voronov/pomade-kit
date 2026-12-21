import { z } from "zod";
import { afterMergeShownListSchema } from "./afterMerge.js";
import { sentLineFields, sentPicturesSchema } from "./attachments.js";
import { cardAnswersSchema } from "./cardAnswers.js";
import { cardEffectSchema, type RequestWriteEffect, type SettleEffect } from "./cardEffects.js";

export { mergeEffectOf } from "./cardEffects.js";

import { cardFileSchema } from "./cardFiles.js";
import { cardCornerSchema, noteDoneSchema } from "./cardLeave.js";
import { cardNotesSchema } from "./cardNotes.js";
import { cardLiveReadsShape } from "./cardReads.js";
import { cardWidthSchema } from "./cardWidth.js";
import { cardEndedSchema } from "./endedCard.js";
import { putOffUntilSchema } from "./putOff.js";
import { reasoningSchema } from "./reasoning.js";
import { requiredActionsSchema } from "./requiredActions.js";
import { rigorSchema } from "./rigor.js";

export { type CardWidth, cardWidthSchema, widerCardWidth } from "./cardWidth.js";

import { markedThroughSchema } from "./through.js";

/**
 * The card model (decision D-9; cards/tasks/agents P1, captain ruling D1 a):
 * ONE card shape on the wire. There is no `kind`. A card with actions is a
 * decision, a card without is a note, and a card the host itself authored -
 * the agent-down set - reads as attention; the badge is derived from the
 * actions and the author (`cardPresentation`), never declared.
 *
 * What an action DOES is its `effect` (ruling D2: settle and open are the
 * only host semantics an agent may declare). The host dispatches on the
 * effect and never on an action id: an action with no effect is a reply
 * that returns to its author - an [fm-op] for a Firstmate card, a steer for
 * a crewmate's. The `host` effect is the agent-down cards' own (sign in,
 * move the flagship, retry the failed turn) and every emit boundary refuses
 * it.
 */

export * from "./cardAnswers.js";
export * from "./cardEffects.js";

/** Who put the card on the stack: the fact the badge derives from. */
export const cardAuthorSchema = z.enum(["crewmate", "firstmate", "host"]);
export type CardAuthor = z.infer<typeof cardAuthorSchema>;

/**
 * The tags `isPreviewBody` reads, in document order: a comment, a script or
 * style element with its raw text (so a `</figure>` inside a script string
 * closes nothing, as in the browser), or a figure or canvas tag.
 */
const PREVIEW_TAGS =
  /<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s>/])[^>]*>(?:[\s\S]*?<\/\1\s*>|[\s\S]*$)|<(\/?)(figure|canvas)(?=[\s>/])[^>]*>/gi;

/**
 * What a body brings of its own: a style sheet, and controls of its own (a
 * `<canvas>`, or a `<script>` outside every `<figure>`). A script inside a
 * figure only makes that figure move (FI3-796, the captain's yes).
 */
function bodyShape(body: string): { styled: boolean; playable: boolean } {
  let figures = 0;
  let styled = false;
  for (const [, raw, close, tag] of body.matchAll(PREVIEW_TAGS)) {
    const name = (raw ?? tag ?? "").toLowerCase();
    if (name === "style") styled = true;
    if ((name === "canvas" && !close) || (name === "script" && figures === 0)) {
      return { styled, playable: true };
    }
    if (name === "figure") figures = close ? Math.max(0, figures - 1) : figures + 1;
  }
  return { styled, playable: false };
}

/**
 * Whether a body is a preview rather than prose: a style sheet or controls
 * of its own. It is markup first, so the Firstmate's context line quotes no
 * excerpt from it (core/orchestrator/firstmateContext.ts) and no change bar
 * marks it (core/orchestrator/cardChanges.ts). A shape test, never a kind.
 */
export function isPreviewBody(body: string): boolean {
  const shape = bodyShape(body);
  return shape.styled || shape.playable;
}

export const cardActionSchema = z.object({
  id: z.string(),
  label: z.string(),
  variant: z.enum(["primary", "secondary", "ghost", "danger"]).optional(),
  /**
   * The step the emitter would take (interaction P1, WI-10): a decision
   * marks exactly one, and the host renders it primary. This is how a
   * decision carries an answer's proposed next step - no separate kind.
   */
  default: z.boolean().optional(),
  /**
   * Published compatibility only: contract 4.65 retired non-closing actions,
   * and migration 73 removes them from open cards. Changes come by reply.
   */
  keepsOpen: z.boolean().optional(),
  /** What the host does on the click; absent = the click returns to the author. */
  effect: cardEffectSchema.optional(),
  /** A destructive choice: rendered in the danger variant. */
  danger: z.boolean().optional(),
  /**
   * The care the captain's click sets on the card's task before the choice
   * returns to its author like any reply (INF-562, docs/delivery-rigor.md
   * "Raising care from a merge card"). Only the host adds it, to the merge
   * card it words; no agent declares it, and a body's script cannot press it.
   */
  care: rigorSchema.optional(),
  /**
   * The soft hold the captain's click passes at the card's version before
   * its merge runs (INF-1137 friction 6, docs/delivery-rigor.md "Its
   * words"): Merge anyway on failed checks. Only the host adds it, beside
   * the merge it words; no agent declares it, and a body's script cannot
   * press it.
   */
  passes: z.literal("checks").optional(),
  /**
   * Critique on a ready plan card (#426, docs/delivery-rigor.md "Critiquing
   * a plan"): the press starts a critique of the plan shown and resolves
   * nothing, so no automatic choice or swipe presses it. Only the host adds
   * it, and a body's script cannot press it.
   */
  critique: z.literal(true).optional(),
  /** Only the host binds this send to a draft observation; it carries no merge effect. */
  sendDraft: z.string().optional(),
  /** The choice says no to every other one (INF-3108); a decision with none gets `withAppDecline`'s. */
  declines: z.literal(true).optional(),
  /** A put-off ("Not until…", INF-3846 piece 3): the host keeps the card and raises it again (`./putOff`). */
  until: putOffUntilSchema.optional(),
});
export type CardAction = z.infer<typeof cardActionSchema>;

/**
 * One verified picture on a card (card pictures, phase 2; minted and
 * served through `./cardPictures`), as the host records it on the row
 * (`cards.pictures`, captain's Q9): what it proves, its size from its own
 * header, and which group it belongs to - a `figure.inf-pictures`, or the
 * picture alone. Never the bytes.
 */
/**
 * The recording a demo poster stands for (demo videos, docs/card-authoring.md
 * "Demo recordings"): the host's verified copy, minted and served through
 * `./cardPictures` at its `media` host, and what the host read from it before
 * keeping it. Never the bytes.
 */
export const cardDemoSchema = z.strictObject({
  /** The copy's minted id, `<taskId>-<32 hex>`; its file is `<id>.<kind>`. */
  id: z.string(),
  /**
   * An MP4, or the single-play GIF a crewmate made when no MP4 could be:
   * `CARD_MEDIA_KINDS` (`./cardPictures`), written out because that module's
   * imports reach this one; `cardPictures.test.ts` holds the two equal.
   */
  kind: z.enum(["mp4", "gif"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  durationMs: z.number().int().positive(),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const cardPictureSchema = z.strictObject({
  /** Verified content identity, absent on older pictures. */
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  id: z.string(),
  alt: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** 0-based, in body order; each lone picture is a group of its own. */
  group: z.number().int().nonnegative(),
  /**
   * The demo recording this picture is the poster of, when it sits in a
   * `figure[data-inf-demo]`: the poster's own id is the recording's poster id.
   */
  demo: cardDemoSchema.optional(),
});
export type CardPicture = z.infer<typeof cardPictureSchema>;

/** The longest label an author may give a card's live attachment ("View booking"). */
export const LIVE_ATTACHMENT_LABEL_MAX = 32;

/** The longest path a card's page from its task's project may name (`./projectPage`). */
export const PROJECT_PAGE_PATH_MAX = 256;

/**
 * One live thing a card points at, which the host owns and draws as chrome
 * between the body and the buttons, labeled by the card's author
 * (docs/task-browser.md, "From a card"; design skill ResponseCard, "A live
 * attachment"). The first kind is a task's own browser: the task, the
 * run of this Mac's task browsers it was open in (`session`, a new one each
 * time the app starts) and which of that task's browsers it was in that run
 * (`generation`), so a click can tell the browser the card was emitted with
 * from a newer one. The host writes every field but the label from what it
 * holds at emit; the author only names the label. A click opens the view and
 * nothing else: it never answers the card, runs no effect, and the body's
 * script can neither see nor press it. `handoff` marks a card that asks the
 * captain to take the browser over (docs/task-browser.md, "Asking for
 * help"): its strip is drawn as attention while the request stands.
 *
 * The second kind is a page from the task's project (docs/task-browser.md,
 * "A page from the project"): the task and the path of an HTML file
 * relative to its project folder, from a browser button with
 * `browser_page`. A click opens it in the task's own browser with the
 * captain in control after the host checks it again inside that folder
 * (`inf:cards:open-page`); no browser need be open, and it works the same
 * once the task has closed.
 */
export const liveAttachmentSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("browser"),
    label: z.string().min(1).max(LIVE_ATTACHMENT_LABEL_MAX),
    taskId: z.string().min(1).max(64),
    session: z.string().min(1).max(64),
    generation: z.number().int().positive(),
    handoff: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal("page"),
    label: z.string().min(1).max(LIVE_ATTACHMENT_LABEL_MAX),
    taskId: z.string().min(1).max(64),
    path: z.string().min(1).max(PROJECT_PAGE_PATH_MAX),
  }),
]);
export type LiveAttachment = z.infer<typeof liveAttachmentSchema>;

/**
 * A merge card's risk assessment (FI3-1127's plan, built in FI3-1128;
 * docs/card-authoring.md "The risk chart"), as the card and its task carry
 * it: seven dimensions a person weighs before merging, each declared by the
 * crewmate that did the work at one of three levels with one line why. No overall level
 * exists. The words and the drawing's reading of it live in `./risk`.
 */
/** The dimensions, in the radar's order: clockwise from the top. */
export const RISK_DIMENSIONS = [
  "blast",
  "behavior",
  "undo",
  "evidence",
  "sensitivity",
  "novelty",
  "deps",
] as const;
export type RiskDimension = (typeof RISK_DIMENSIONS)[number];

/** A dimension's level, from least to most risk. */
export const RISK_LEVELS = ["low", "medium", "high"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

/** The longest line a crewmate may give for one dimension. */
export const RISK_WHY_MAX = 100;

export const riskRatingSchema = z.strictObject({
  level: z.enum(RISK_LEVELS),
  why: z.string().min(1).max(RISK_WHY_MAX),
});
export type RiskRating = z.infer<typeof riskRatingSchema>;

/** Every dimension, declared: none may be left out. */
export const riskDeclarationSchema = z.strictObject({
  blast: riskRatingSchema,
  behavior: riskRatingSchema,
  undo: riskRatingSchema,
  evidence: riskRatingSchema,
  sensitivity: riskRatingSchema,
  novelty: riskRatingSchema,
  deps: riskRatingSchema,
} satisfies Record<RiskDimension, typeof riskRatingSchema>);
export type RiskDeclaration = z.infer<typeof riskDeclarationSchema>;

/** What a merge card and its task keep: the crewmate's declaration alone.
 * Unknown historical fields are discarded when saved cards are read.
 */
export const riskAssessmentSchema = z.object({
  declared: riskDeclarationSchema,
});
export type RiskAssessment = z.infer<typeof riskAssessmentSchema>;

/** The id of the Not now the host puts beside a merge that keeps the task open. */
export const MERGE_NOT_NOW_ID = "not-now";

/** What a card off the stage waits on (`Card.awaiting`). */
export const cardAwaitingSchema = z.enum(["answer", "close-out"]);

/** The most change bars one card draws: past it, a long body's new parts are counted, not drawn. */
export const CARD_CHANGE_MARKS_MAX = 512;

/**
 * What changed in the version of a card on the stage since the captain last
 * saw it (the accepted FI3-472 plan; docs/card-authoring.md "What changed
 * since you looked"). The host compares the two versions part by part -
 * paragraph, list item, table row, figure, question - and the author marks
 * nothing. Absent on a card the captain never saw before it changed, and on
 * one unchanged since.
 */
export const cardChangesSchema = z.strictObject({
  /** When the version on the stage was written. */
  at: z.number(),
  /** Its parts the captain has not seen. */
  added: z.number().int().nonnegative(),
  /** Parts of the version last seen that it no longer has: counted, never drawn. */
  removed: z.number().int().nonnegative(),
  /** More than half its parts are new: the line says Rewritten and nothing is marked. */
  rewritten: z.boolean(),
  /**
   * Where each new part's opening tag starts in `body`, for its change bar.
   * Empty when rewritten, and on a playable preview, whose own code draws it.
   */
  marks: z.array(z.number().int().nonnegative()).max(CARD_CHANGE_MARKS_MAX),
});

/** The meta line of a card the Firstmate itself writes, where a crewmate's card names its task. */
export const FIRSTMATE_CARD_META = "firstmate";

/**
 * Strict on purpose: the wire refuses a `kind` (or any other field the
 * model does not have), so a card can only ever be dressed by what it is.
 */
/**
 * What a card's line under its title says about where its work came from
 * (INF-2326, docs/card-authoring.md "The You asked line"), nearest first:
 * the captain's message that filed or started it (`asked`, also when `kind`
 * is absent), their reply typed under a card (`replied`), an automation that
 * filed it, their card click it was filed from (`chose`), else a message of
 * theirs aimed at that work alone (`said`), else the nearest task it came
 * from (`from`).
 */
export const CARD_ASKED_KINDS = [
  "asked",
  "said",
  "chose",
  "replied",
  "automation",
  "from",
] as const;

/**
 * The line's facts (`Card.asked`): when it happened and the words. `text`
 * is the captain's words, whole, for `asked`, `said` and `replied`; what
 * they wrote with a click for `chose`, whose button words are `choice` and
 * whose card's title is `card` (INF-2744: the line names the card the click
 * was on); `replied` also names its source card in `card`; both `chose` and
 * `replied` carry `cardId` so the line opens that card; the automation's
 * name, as it was when it ran, for `automation`; and the task's title for
 * `from`, whose key is `key`. `through` counts the tasks between the card's
 * task and the one the source sits on. The chrome shows the start of the
 * captain's words and opens the rest on request, so a long message never
 * fills the card.
 */
export const cardAskedSchema = z.strictObject({
  at: z.number(),
  text: z.string(),
  kind: z.enum(CARD_ASKED_KINDS).optional(),
  choice: z.string().optional(),
  card: z.string().optional(),
  cardId: z.string().optional(),
  key: z.string().optional(),
  through: z.number().int().positive().optional(),
});

export const cardSchema = z.strictObject({
  id: z.string(),
  taskId: z.string().optional(),
  /** Host-validated independent review of this card’s task (INF-63). */
  reviewTaskId: z.string().optional(),
  author: cardAuthorSchema,
  /** Higher shows first in the stack; the task rank orders one priority (`compareStack`). */
  priority: z.number(),
  title: z.string(),
  meta: z.string(),
  /**
   * The model its author ran on, as a label. The chrome
   * paints it as a chip beside the meta line, never inside it. Absent on a
   * card with no model to name and on every card written before it.
   */
  model: z.string().optional(),
  modelEffort: reasoningSchema.shape.level.optional(),
  /**
   * Where its task runs, for a crewmate's card from a task on a computer
   * that runs work, as the words after a verb ("on Mac mini", "as Builder";
   * `signInPlace`). The chrome paints it right after the meta line, which
   * gives way to it (docs/helper.md, "A card from there"). Absent on a card
   * from a task that runs here and on every card written before it.
   */
  place: z.string().optional(),
  /** Semantic HTML rendered only inside a sandboxed iframe. */
  body: z.string(),
  /** Core-owned presentation and explicit answer receipt (INF-1879). */
  corner: cardCornerSchema.optional(),
  answerDone: z.object({ taskId: z.string(), label: z.string(), restWords: z.string() }).optional(),
  /** Every live note's one button, Done or Got it (INF-2794). */
  noteDone: noteDoneSchema.optional(),
  requiredActions: requiredActionsSchema.optional(),
  /** The crew's after-merge steps its saved story declared (INF-2796), drawn beside the merge. */
  afterMerge: afterMergeShownListSchema.optional(),
  actions: z.array(cardActionSchema),
  status: z.enum(["streaming", "ready"]),
  createdAt: z.number(),
  /**
   * The pictures the host verified in the body (card pictures, phase 2;
   * `cards.pictures`): id, alt, size and group, never the bytes. Absent on a
   * card that names none.
   */
  pictures: z.array(cardPictureSchema).optional(),
  /** Files for the captain (`cards.files_json`, docs/card-authoring.md): references, never bytes. */
  files: z.array(cardFileSchema).optional(),
  /**
   * The width the host decided at emit (`cards.width`): the body's facts,
   * widened by the author's hint. Absent means default-wide; regular means short plain copy.
   */
  width: cardWidthSchema.optional(),
  /**
   * The one live thing the card points at, which the chrome draws between
   * the body and the buttons (`cards.attachment_json`): a crewmate's
   * labeled door to its task's browser. Absent on every other card.
   */
  attachment: liveAttachmentSchema.optional(),
  /** The live reads its crewmate declared (`cards.live_reads_json`; cardReads.ts). */
  ...cardLiveReadsShape,
  /**
   * A merge card's risk assessment (`cards.risk_json`; docs/card-authoring.md
   * "The risk chart"): the levels and lines its crewmate declared, which the chrome draws as a
   * radar at the card's top right. Absent on every other card.
   */
  risk: riskAssessmentSchema.optional(),
  /**
   * False on a card that takes no reply (docs/card-threads.md "Who answers
   * a card"): the chrome draws no reply row and the core refuses one
   * (`cardTakesReplies`). The host sets it on the welcome, the first mate's
   * own note (`cards.replies`); no host card carries it, and one saved with
   * it by an earlier version loses it on restore (`withHostAnswerer`).
   */
  replies: z.literal(false).optional(),
  /**
   * Who answers a reply under a card whose author cannot (`cards.answered_by`,
   * read through `cardAnswerer`): "crewmate" on the app's own card for a
   * crewmate's ask (a secret to keep or use, secrets to move in, an
   * integration call, an unsafe data reader's held calls), so the crewmate
   * that asked answers in the thread while its ask stays open; "firstmate"
   * on every other host card, named by its builder or filled in as the
   * card goes up and as it is restored (`withHostAnswerer`), so the first
   * mate answers in the thread, never the task's crewmate. Absent on a
   * crewmate's or the first mate's own card, which its author answers.
   */
  answeredBy: z.enum(["firstmate", "crewmate"]).optional(),
  /** Declared by the author: replies stay shown; each arrival comes forward. Choices still close. */
  holdsPlace: z.literal(true).optional(),
  /**
   * The planner declared this card still asks a question and is not the
   * ready plan. Absent means it did not. The host does not infer it.
   */
  asking: z.literal(true).optional(),
  /**
   * The planner declared this offer design-only. Absent means it did not.
   * The host does not infer it from the card's sentences.
   */
  designOnly: z.literal(true).optional(),
  /**
   * Its crewmate declared that the captain's choice on it is not its answer
   * but something it goes on from, such as a consent before it uses
   * something sensitive (INF-1226): on a task that only answers, the choice
   * reaches the crewmate and the task stays open. Absent means it did not;
   * the host does not infer it. Kept in `cards.continues`.
   */
  continues: z.literal(true).optional(),
  /**
   * Its author declared that the card answers the captain's message it is
   * about (INF-1610): the outcome of the work they asked for, or the first
   * mate's own note answering it. Absent means it did not; the host never
   * infers it from the card's words. Kept in `cards.answering`.
   */
  answering: z.literal(true).optional(),
  /**
   * Off the stage until its author closes out (docs/card-threads.md "When
   * a card reaches the stage"; the captain's Q1, Q4 and Q5 A of
   * 2026-09-27): `answer` while the captain's reply is the newest line on
   * the thread, `close-out` while its author has written on it - a new
   * card, a revision, a thread answer - and has not yet closed out (a
   * crewmate's next report or its idle, the Firstmate's turn end). Absent
   * on a card the stage shows. `CardService` is its one writer.
   */
  awaiting: cardAwaitingSchema.optional(),
  /** Captain-only saved stack visibility, independent of author holds and task gates. */
  minimized: z.literal(true).optional(),
  /**
   * A reply kept shown at send time (docs/card-threads.md), or a legacy reply:
   * it sorts after new arrivals while awaiting its author, in reply order. The author's
   * close-out clears it, returning the card to its original place. Host stamp,
   * never an author's; `CardService` is its one writer.
   */
  sentBackAt: z.number().int().nonnegative().optional(),
  /**
   * The card's current occurrence on the stack and the exact version it
   * carries (the human-supervision capture, docs/card-evidence.md): host
   * stamps, never an author's. A reopen starts a new lifecycle and a change
   * to anything the card shows mints a new offer; a status or stage change
   * does not. The shell echoes the offer it mounted with a click, so the
   * record names the version the captain chose from. Absent on a card no
   * capture has stamped.
   */
  lifecycleId: z.string().max(64).optional(),
  offerId: z.string().max(64).optional(),
  /**
   * What changed since the captain last saw the card: the host's revised
   * line and change bars. Host-computed on the stage's snapshot, never
   * stored on the row and never an author's.
   */
  changes: cardChangesSchema.optional(),
  /**
   * The captain's message the card is about, as they sent it, which the
   * chrome draws as the "You asked" line (INF-1610): read from the saved
   * message through the card's task, never from the card's words. Host-
   * computed on the stage's snapshot, never stored on the row and never an
   * author's. Absent on a card about no message of theirs.
   */
  asked: cardAskedSchema.optional(),
  /**
   * The app's Quick answer mark (INF-4344, the captain's direction C of
   * INF-4341): a crewmate's card from a task sorted as a quick answer
   * (`isQuickAnswer`), which the chrome draws as a quiet chip after the kind
   * chip. Host-computed on the stage's snapshot from the task's recorded
   * kind, never stored on the row and never an author's.
   */
  quick: z.literal(true).optional(),
  /**
   * A crewmate's card from an unsafe data reader (docs/agents-reach.md, "An
   * unsafe data reader"), which the chrome draws as one line saying it read
   * words anyone can write, so a link on it may be a stranger's.
   * Host-computed on the stage's snapshot from the task's recorded shape,
   * never stored on the row and never an author's.
   */
  unsafeData: z.literal(true).optional(),
  /**
   * The projects a first mate card is about (#311), which its head draws as
   * project parts before "first mate": the project of the task its buttons
   * act on, then those of the tasks its newest emit named as related, in
   * that order, one each, with the task that brought each project in.
   * Host-computed on the stage's snapshot (`firstmateCardProjects`), never
   * stored on the row and never an author's; absent on every other card and
   * on one about no task.
   */
  projects: z
    .array(z.strictObject({ projectId: z.string(), key: z.string(), taskId: z.string() }))
    .optional(),
  /** Snapshot-only: the captain has seen an offer in this lifecycle, from card observations. */
  seen: z.boolean().optional(),
  /** Snapshot-only: the exact released update, distinct from its historical offer. */
  currentUpdateId: z.string().max(64).optional(),
  /** An accepted sighting of that exact update, shared by every updated view. */
  currentUpdateSeen: z.boolean().optional(),
  /**
   * Its author ended it while the captain had seen it (INF-3071): the record
   * has closed it, and the stack keeps drawing it with no actions, one Close
   * and this app line until the captain closes it. Host stamp, never an
   * author's; absent on every live card.
   */
  ended: cardEndedSchema.optional(),
});
export type Card = z.infer<typeof cardSchema>;
/** One project a first mate card is about (`Card.projects`). */
export type CardProject = NonNullable<Card["projects"]>[number];

/**
 * How a card reads, derived from what it is: a card with actions is a
 * decision, one the host authored an attention, one without actions a
 * note. The renderer's chrome, the built-in manifest's card-kind rows, and
 * the words the agents' context blocks use are all keyed on this.
 */
export const CARD_PRESENTATIONS = ["decision", "note", "attention"] as const;
export type CardPresentation = (typeof CARD_PRESENTATIONS)[number];

export function cardPresentation(card: Pick<Card, "author" | "actions">): CardPresentation {
  if (card.actions.length === 0) return "note";
  return card.author === "host" ? "attention" : "decision";
}

/**
 * Cards as threads (phase 1, captain-approved 2026-09-20; the design is R4
 * of `fm3000-card-close-decision-model-s1`). Every card is the head of a
 * thread between the captain and the card's AUTHOR: what the captain types
 * under a card goes to that author, and the author answers either by
 * revising the card (preferred - the head re-renders and the thread shows
 * one host line) or with a prose message in the thread.
 *
 * A reply never closes a card and never resolves a decision: the buttons
 * stay pinned, and a card still leaves the stage on a button, a settle, the
 * captain's close or the author's withdrawal - all
 * host code.
 */
export const cardMessageWhoSchema = z.enum(["captain", "crewmate", "firstmate", "host"]);
export type CardMessageWho = z.infer<typeof cardMessageWhoSchema>;

/** Host-derived, bounded destinations, never author selectors. */
export const REVISION_TARGETS_MAX = 512;
export const revisionTargetSchema = z.strictObject({
  id: z
    .number()
    .int()
    .nonnegative()
    .max(REVISION_TARGETS_MAX + 1),
  label: z.string().max(160),
  region: z.enum(["body", "title", "buttons", "whole", "preview"]),
  start: z.number().int().nonnegative().optional(),
});
export const cardRevisionSchema = z.strictObject({
  lifecycleId: z.string().min(1).max(64),
  offerId: z.string().min(1).max(64),
  previousOfferId: z.string().min(1).max(64),
  released: z.boolean(),
  targets: z.array(revisionTargetSchema).max(REVISION_TARGETS_MAX + 2),
  removed: z.number().int().nonnegative(),
});
/** Projection into the offer actually displayed; absent targets remain unavailable links. */
export const revisionShownSchema = z.strictObject({
  offerId: z.string().min(1).max(64),
  targets: z.array(revisionTargetSchema).max(REVISION_TARGETS_MAX + 2),
});

/**
 * Who actually wrote a line or a revision on a card that is not their own
 * (docs/card-threads.md, "Shared cards"): the first mate, or a crewmate by
 * its task. `label` is the host's words for them, the same on every view.
 * A line with no contributor was written by the card's own author, or is
 * older than this record and stays unattributed.
 */
export const cardContributorSchema = z.strictObject({
  actor: z.enum(["crewmate", "firstmate"]),
  taskId: z.string().min(1).max(64).optional(),
  label: z.string().min(1).max(160),
});

export const cardMessageSchema = z.strictObject({
  notes: cardNotesSchema.optional(),
  revision: cardRevisionSchema.optional(),
  revisionShown: revisionShownSchema.optional(),
  /** Who wrote a line on a card that is not theirs (major 15). */
  contributor: cardContributorSchema.optional(),
  /** The captain's message this line answers and ends, by its row id. */
  answersMessage: z.number().int().positive().optional(),
  /** A dated note added after the card closed; it reopens and changes nothing. */
  clarification: z.literal(true).optional(),
  /** Row id, ascending with `at`; the renderer's key. */
  id: z.number(),
  cardId: z.string(),
  who: cardMessageWhoSchema,
  /** Prose only - no actions, no script, no figure (captain's Q4 B). */
  text: z.string(),
  at: z.number(),
  /**
   * On a captain's reply: the settings and answers the card sent with his
   * words, kept beside them rather than in `text`, so the thread shows what
   * he typed and his settings apart (FI3-617). The author still reads both
   * together (`replyWithSettings`).
   */
  answers: cardAnswersSchema.optional(),
  /** On a captain's line: sent from his own command, `crew-axi`, or by a call's voice, not the window. */
  through: markedThroughSchema.optional(),
  /** On a captain's line: the pictures it sent, each read with `inf:pictures:sent`. */
  sent: sentPicturesSchema.optional(),
  ...sentLineFields,
});
export type CardMessage = z.infer<typeof cardMessageSchema>;

export const cardThreadSchema = z.strictObject({
  cardId: z.string(),
  messages: z.array(cardMessageSchema),
});
export type CardThread = z.infer<typeof cardThreadSchema>;

export function cardWord(card: { actions: readonly unknown[] }): "decision" | "note" {
  return card.actions.length > 0 ? "decision" : "note";
}

/** The discard a card action asks for, if any. */
export function settleEffectOf(action: Pick<CardAction, "effect">): SettleEffect | undefined {
  return action.effect?.kind === "settle" ? action.effect : undefined;
}

/** The kept write a card action asks to send, if any. */
export function requestWriteEffectOf(
  action: Pick<CardAction, "effect">,
): RequestWriteEffect | undefined {
  return action.effect?.kind === "request_write" ? action.effect : undefined;
}
