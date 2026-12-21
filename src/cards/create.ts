// Creating a card: what the agent passes to `emit_card` and what the app knows, through upstream's checks
// in upstream's order (`emitCard`, then a crewmate's `CrewmateCards` or the first mate's lint, then
// `CardEmits`), to the finished card or the refusal the agent reads. Pure: the app reads and copies files,
// looks up cards and tasks, and passes what it found.

import { type AppToolWordsMode, appTool } from "./local/core/axi/appToolWords.js";
import { withoutBrowserActions } from "./ported/core/browser/browserPolicy.js";
import { buildEmittedCard, crewmateCardId } from "./ported/core/orchestrator/cardEmit.js";
import { checkStepsNow } from "./ported/core/orchestrator/cardSteps.js";
import { MAX_CARD_BODY_LENGTH } from "./ported/core/pi/cardBodyFile.js";
import { type CardLintContext, lintCrewmateCard, lintFirstmateCard } from "./ported/core/pi/cardLint.js";
import {
  cardReadsOf,
  type EmitCardParams,
  type EmitCardRole,
  emittedAction,
  FIRSTMATE_SIGN_OFF_BODY_REFUSAL,
  parseStableCardId,
  relatedOf,
  REPLY_ALONE_REFUSAL,
  resolveFirstmateCardId,
  RISK_ELSEWHERE_REFUSAL,
  RISK_MISSING_REFUSAL,
  riskDeclarationOf,
  savedStoryCopies,
  savedStoryRefusal,
  savedStoryRefusedFields,
  stepsNowOf,
} from "./ported/core/pi/cardTool.js";
import { type DeclaredCardInput, type EmittedAction, type EmittedCardInput, labeledActions } from "./ported/core/session/tools.js";
import { parsePlanParts } from "./ported/core/tasks/planChain.js";
import { CARD_REPLY_MAX_CHARS } from "./ported/shared/cardAnswers.js";
import { type MergeEffect, mergeEffectOf } from "./ported/shared/cardEffects.js";
import type { CardFile } from "./ported/shared/cardFiles.js";
import { NOTE_DONE_ACTION_ID } from "./ported/shared/cardLeave.js";
import { cardSizeRefusal } from "./ported/shared/cardSize.js";
import {
  type CardAction,
  type CardPicture,
  FIRSTMATE_CARD_META,
  type LiveAttachment,
  MERGE_NOT_NOW_ID,
  requestWriteEffectOf,
  type RiskDeclaration,
  riskDeclarationSchema,
  settleEffectOf,
} from "./ported/shared/cards.js";
import { servedNumber } from "./ported/shared/i18n/format.js";
import { declaredRequiredActionsSchema, type RequiredAction, requiredActionsSchema } from "./ported/shared/requiredActions.js";
import type { Rigor } from "./ported/shared/rigor.js";
import { MERGE_NOT_NOW_WORDS, MERGE_WORDS, sendWriteWords } from "./ported/shared/vocabulary.js";
import { parseWithZodRefusal, zodRefusal } from "./ported/shared/zodRefusal.js";
import { REFUSALS } from "./refusals.js";
import { CARD_FORMAT, cardIdSchema, type CardOwner, type SavedCard, savedCardSchema } from "./savedCard.js";
import type { NewCardMessage } from "./thread.js";

const FIRSTMATE_SCOPE = "fm";

/** Who writes the card. */
export type CardWriter = {
  role: EmitCardRole;
  /** The agent session. */
  session: string;
  /**
   * A crewmate's: the short name its card ids carry, `card-<scope>-<id>`, kebab-case, one per task (or per
   * session, for an agent with no task). It tells a writer's own card from someone else's. The first
   * mate's ids start with `card-fm-`, so `fm` is taken.
   */
  scope?: string;
  /** A crewmate's: the task it works on. The first mate names a task in the call. */
  taskId?: string;
  /** A crewmate's: the words under the title, its task's title. */
  meta?: string;
  model?: string;
  modelEffort?: Parameters<typeof buildEmittedCard>[2]["modelEffort"];
  /** Where it runs, as words after a verb, when not here ("on Mac mini"). */
  place?: string;
};

/** What the app did for the call before it creates the card. */
export type ResolvedCardInput = {
  /** The text of `body_file`. */
  bodyFile?: string;
  /** The body with its pictures' paths rewritten to the copies, and the pictures. */
  body?: string;
  pictures?: CardPicture[];
  /** The kept copies of `files`. */
  files?: CardFile[];
  /** The saved story `presentation` names. */
  story?: {
    body: string;
    risk: RiskDeclaration;
    requiredActions: RequiredAction[];
    /** It has upstream's newer outline (`TIERED_STORY_HEADINGS`). */
    tiered?: boolean;
  };
  /** What `browser_button` opens. */
  attachment?: LiveAttachment;
};

/**
 * Live facts the checks read. A function left out leaves its check out, as upstream's own
 * `CardLintContext` has it.
 */
export type CardFacts = Omit<CardLintContext, "resolveCardId" | "isOpenFirstmateCard" | "openCardOnTask"> & {
  /** The care the crewmate's task is done with: at `quick`, a merge card needs no pictures. */
  rigor?: Rigor;
  /** The crewmate's change merges as a pull request; else its branch merges here. It words the merge button. */
  pullRequest?: boolean;
  /** The crewmate has a working copy of its own, so its merge card offers Discard. */
  ownCopy?: boolean;
  /** The crewmate's task has a browser, so its schema offered the browser fields. */
  browser?: boolean;
  /** Where a kept write goes, for its button ("Send it to GitHub"). */
  writePlace?: (ask: string) => string | undefined;
  /** The task a put-off choice waits for. */
  awaitedTask?: (ref: string) => { id: string; key: string; closed: boolean } | undefined;
  /** Why nothing can watch for the event a put-off choice waits for. */
  eventRefusal?: (event: Extract<CardAction["until"], { kind: "event" }>) => string | undefined;
  /** Whether a task is an independent review of another, for `review_task_id`. */
  isReviewOf?: (review: string, taskId: string) => boolean;
  /** The number of the captain's message in this card's thread that still waits on an answer. */
  waitingMessage?: number;
};

export type NewCard = {
  params: EmitCardParams;
  writer: CardWriter;
  owner: CardOwner;
  relatedProjects?: string[];
  now: number;
  /** The id of a card whose author gave none, unique among the writer's: `card-<scope>-<newId>`. */
  newId: string;
  /** The saved card `namedCardId` names, when there is one. */
  named?: SavedCard;
  resolved?: ResolvedCardInput;
  facts?: CardFacts;
  /** How the refusals name the app's tools. */
  tools?: AppToolWordsMode;
};

/** A call as read; `relatedTaskIds` are the first mate's `related`. */
export type EmittedCard = EmittedCardInput & { relatedTaskIds?: string[] };

export type CreatedCard =
  | {
      ok: true;
      kind: "card";
      /** The file's content: a new card at revision 1, a revision of `named` above it. */
      saved: SavedCard;
      /** The line that goes into the thread after the revision is written. */
      reply?: NewCardMessage;
      /** The call as read, with what the card itself does not keep (`allows`, `planParts`, `sinceSeen`…). */
      emitted: EmittedCard;
    }
  /** The first mate's reply alone: a line on the card's thread, which stays as it is. */
  | { ok: true; kind: "reply"; cardId: string; reply: NewCardMessage; signsOff?: true; settles?: string }
  /** The words the agent reads. Nothing is to be written. */
  | { ok: false; refusal: string };

const prefixOf = ({ role, scope }: Pick<CardWriter, "role" | "scope">): string => {
  if (role === "firstmate") return `card-${FIRSTMATE_SCOPE}-`;
  if (!cardIdSchema.safeParse(scope).success || scope === FIRSTMATE_SCOPE) {
    throw new TypeError(`A crewmate's scope is kebab-case and not "${FIRSTMATE_SCOPE}": ${String(scope)}`);
  }
  return `card-${scope}-`;
};

/** The full id an `id` names; throws upstream's refusal of one that is no id. */
function resolvedId(raw: string | undefined, writer: Pick<CardWriter, "role" | "scope">): string | undefined {
  const given = raw?.trim();
  // An id the app gave back is whole, whatever its length and whosever card it is.
  if (given?.startsWith("card-") && cardIdSchema.safeParse(given).success) return given;
  const id = parseStableCardId(raw);
  if (id === undefined) return undefined;
  prefixOf(writer);
  return writer.role === "firstmate" ? resolveFirstmateCardId(id) : crewmateCardId(writer.scope ?? "", id);
}

/**
 * The card an `emit_card` call's `id` names, for the app to look up before it creates the card. Undefined
 * for a call with none, and for one `createCard` refuses.
 */
export function namedCardId(id: string | undefined, writer: Pick<CardWriter, "role" | "scope">): string | undefined {
  try {
    return resolvedId(id, writer);
  } catch (error) {
    if (isRefusal(error)) return undefined;
    throw error;
  }
}

/** Upstream throws its refusals as `Error`, and the kit its caller's mistakes as `TypeError`. */
const isRefusal = (error: unknown): error is Error =>
  error instanceof Error && (error.constructor === Error || error.name === "CardRefusedError");

const refuse = (words: string): never => {
  throw new Error(words);
};

export function createCard(input: NewCard): CreatedCard {
  prefixOf(input.writer);
  try {
    const { params, writer } = input;
    if (writer.role === "firstmate") {
      if ((params.signs_off === true || params.settles !== undefined) && params.body !== undefined) refuse(FIRSTMATE_SIGN_OFF_BODY_REFUSAL);
      if (params.body === undefined && params.body_file === undefined) return replyAlone(input);
    }
    const story = writer.role === "crewmate" && params.presentation !== undefined;
    return finished(input, story ? storyCard(input, params.presentation) : declaredCard(input));
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error.message };
    throw error;
  }
}

function replyAlone({ params, writer, named, now }: NewCard): CreatedCard {
  const text = params.reply?.trim();
  const cardId = params.id?.trim() ? resolvedId(params.id, writer) : undefined;
  if (!text || !cardId) return refuse(REPLY_ALONE_REFUSAL);
  if (!named) return refuse(REFUSALS.unknownCard({ id: cardId }));
  if (text.length > CARD_REPLY_MAX_CHARS) refuse(REFUSALS.replyTooLong({ limit: CARD_REPLY_MAX_CHARS }));
  return {
    ok: true,
    kind: "reply",
    cardId,
    reply: threadLine(writer, text, now, params.answers_message),
    ...(params.signs_off === true ? { signsOff: true as const } : {}),
    ...(params.settles !== undefined ? { settles: params.settles } : {}),
  };
}

const threadLine = (writer: CardWriter, text: string, at: number, answersMessage?: number): NewCardMessage => ({
  who: writer.role,
  text,
  at,
  ...(answersMessage !== undefined ? { answersMessage } : {}),
});

/** A merge card that gives `presentation`: the call's shape, then the story's own facts. */
function storyCard({ params, writer, resolved }: NewCard, presentation: number | undefined): DeclaredCardInput {
  const actions = params.actions ?? [];
  const merges = actions.length === 1 && actions[0]?.effect?.kind === "merge" && !actions[0].effect.review;
  const refused = savedStoryRefusedFields(params);
  if (!merges || refused.length > 0) refuse(savedStoryRefusal(refused));
  const copies = savedStoryCopies(params).facts;
  resolvedId(params.id, writer);
  const story = resolved?.story ?? refuse(REFUSALS.storyNotPublished());
  const risk = riskDeclarationSchema.parse(story.risk);
  const requiredActions = requiredActionsSchema.parse(story.requiredActions);
  // Both sides come from the same schema, so equal facts have equal text.
  const differs = (copy: unknown, own: unknown): boolean => copy !== undefined && JSON.stringify(copy) !== JSON.stringify(own);
  const differing = [
    ...(differs(copies.riskDeclaration, risk) ? [REFUSALS.riskDiffers()] : []),
    ...(differs(copies.requiredActions, requiredActions) ? [REFUSALS.requiredActionsDiffer()] : []),
  ];
  if (differing.length > 0) refuse(savedStoryRefusal(differing));
  return {
    title: params.title,
    body: story.body,
    ...(presentation !== undefined ? { presentationRevision: presentation } : {}),
    ...(resolved?.pictures?.length ? { pictures: resolved.pictures } : {}),
    ...(resolved?.files?.length ? { files: resolved.files } : {}),
    actions: actions.map(emittedAction),
    riskDeclaration: risk,
    requiredActions,
    ...everyCard(params),
    ...(params.since_seen?.trim() ? { sinceSeen: params.since_seen.trim() } : {}),
  };
}

/** The fields every card may carry, a saved story's included. */
const everyCard = (params: EmitCardParams) => ({
  ...(params.id?.trim() ? { id: params.id.trim() } : {}),
  ...(params.width ? { width: params.width } : {}),
  ...(params.holds_place ? { holdsPlace: true } : {}),
  ...(params.reply?.trim() ? { reply: params.reply.trim() } : {}),
  ...(params.reply?.trim() && params.interim === true ? { interim: true } : {}),
  ...(params.answering ? { answering: true } : {}),
  ...(params.expected_revision?.trim() ? { expectedRevision: params.expected_revision.trim() } : {}),
  ...(params.answers_message !== undefined ? { answersMessage: params.answers_message } : {}),
});

/** The call read as upstream's `emitCard` reads it, each refusal in its order. */
function declaredCard({ params, writer, resolved, facts, tools }: NewCard): DeclaredCardInput {
  const firstmate = writer.role === "firstmate";
  const actions = params.actions ?? [];
  const mergeEffects = actions.flatMap(({ effect }) => (effect?.kind === "merge" ? [effect] : []));
  if ((params.body !== undefined) === (params.body_file !== undefined)) {
    const story =
      params.body === undefined && mergeEffects.length > 0
        ? REFUSALS.mergeWithoutBody({ prepare: appTool("prepare_change", tools), open: appTool("open_change", tools) })
        : "";
    refuse(REFUSALS.bodyOrBodyFile({ story }));
  }
  if (firstmate && params.body_file !== undefined) refuse(REFUSALS.firstmateBodyFile());
  const source = params.body ?? resolved?.bodyFile;
  if (source === undefined) throw new TypeError("createCard needs the text of body_file in resolved.bodyFile");
  if (source.length > MAX_CARD_BODY_LENGTH) {
    refuse(REFUSALS.bodyTooLarge({ length: servedNumber(source.length), limit: servedNumber(MAX_CARD_BODY_LENGTH) }));
  }
  const tooLarge = cardSizeRefusal(source);
  if (tooLarge) refuse(tooLarge);
  const keptOpen = actions.find((action) => Object.hasOwn(action, "keeps_open"));
  if (keptOpen) refuse(REFUSALS.keepsOpen({ action: keptOpen.id }));
  resolvedId(params.id, writer);
  let riskDeclaration: RiskDeclaration | undefined;
  if (!firstmate && params.risk !== undefined) {
    if (mergeEffects.length === 0) refuse(REFUSALS.refused({ why: RISK_ELSEWHERE_REFUSAL }));
    riskDeclaration = riskDeclarationOf(params.risk);
  } else if (!firstmate && mergeEffects.some(({ review }) => !review)) {
    refuse(REFUSALS.refused({ why: RISK_MISSING_REFUSAL }));
  }
  const live = firstmate ? {} : cardReadsOf(params.reads, params.sql);
  if (params.files?.length && !firstmate && !resolved?.files) throw new TypeError("createCard needs the kept files in resolved.files");
  const planParts = firstmate || params.parts === undefined ? undefined : parsePlanParts(params.parts);
  if (planParts && !Array.isArray(planParts)) return refuse(REFUSALS.refused({ why: planParts.refused }));
  const browser = !firstmate && facts?.browser === true;
  const stepsNow = firstmate ? [] : stepsNowOf(params.required_actions);
  const related = firstmate ? relatedOf(params.related) : [];
  return {
    title: params.title,
    body: resolved?.body ?? source,
    ...(resolved?.pictures?.length ? { pictures: resolved.pictures } : {}),
    ...(!firstmate && resolved?.files?.length ? { files: resolved.files } : {}),
    ...live,
    actions: (browser || firstmate ? actions : withoutBrowserActions(actions)).map(emittedAction),
    ...everyCard(params),
    ...(browser && params.browser_button !== undefined ? { browserButton: params.browser_button } : {}),
    ...(params.validation_request ? { validationDecision: params.validation_request } : {}),
    ...(params.allows ? { allows: params.allows } : {}),
    ...(!firstmate && params.standing ? { standing: params.standing } : {}),
    ...(!firstmate && params.since_seen?.trim() ? { sinceSeen: params.since_seen.trim() } : {}),
    ...(browser && params.browser_handoff
      ? {
          browserHandoff: {
            site: params.browser_handoff.site,
            reason: params.browser_handoff.reason,
            after: params.browser_handoff.after,
            ...(params.browser_handoff.saved_failed === true ? { savedFailed: true as const } : {}),
            ...(params.browser_sign_in === true ? { signIn: true as const } : {}),
          },
        }
      : {}),
    ...(browser && params.browser_page !== undefined ? { browserPage: params.browser_page } : {}),
    ...(riskDeclaration ? { riskDeclaration } : {}),
    ...(params.required_actions !== undefined
      ? {
          requiredActions: parseWithZodRefusal(declaredRequiredActionsSchema, params.required_actions, {
            prefix: "required_actions",
            lead: "Card refused",
          }),
        }
      : {}),
    ...(stepsNow.length > 0 ? { stepsNow } : {}),
    ...(planParts ? { planParts } : {}),
    ...(params.asking ? { asking: true } : {}),
    ...(params.design_only ? { designOnly: true } : {}),
    ...(params.continues ? { continues: true } : {}),
    ...(params.asks_again?.card.trim() && params.asks_again.why.trim()
      ? { asksAgain: { card: params.asks_again.card.trim(), why: params.asks_again.why.trim() } }
      : {}),
    ...(firstmate && params.task_id?.trim() ? { taskId: params.task_id.trim() } : {}),
    ...(firstmate && params.review_task_id?.trim() ? { reviewTaskId: params.review_task_id.trim() } : {}),
    ...(related.length > 0 ? { relatedTaskIds: related } : {}),
    ...(params.contribution_reason?.trim() ? { contributionReason: params.contribution_reason.trim() } : {}),
    ...(params.operation_id?.trim() ? { operationId: params.operation_id.trim() } : {}),
  };
}

/** The card as its writer's side of the app finishes it, checks it whole and puts it up. */
function finished(input: NewCard, declared: DeclaredCardInput): CreatedCard {
  const { params, writer, named, now, facts = {} } = input;
  const own = prefixOf(writer);
  const id = resolvedId(declared.id, writer);
  if (named && named.card.id !== id) throw new TypeError(`createCard got the saved card ${named.card.id} for the id ${String(id)}`);
  if (named && !id?.startsWith(own)) refuse(REFUSALS.someoneElses({ id: named.card.id }));
  if (named && declared.expectedRevision !== undefined && declared.expectedRevision !== String(named.revision)) {
    refuse(REFUSALS.staleRevision({ title: named.card.title, id: named.card.id, read: declared.expectedRevision, now: named.revision }));
  }
  const taskId = writer.role === "firstmate" ? declared.taskId : writer.taskId;
  const emitted = writer.role === "firstmate" ? checkedFirstmate(input, declared) : checkedCrewmate(declared, params, facts, input.resolved);
  const card = withPutOffs(emitted, now, facts);

  const write = card.actions.find((action) => requestWriteEffectOf(action));
  if (write && (writer.role !== "crewmate" || !taskId)) refuse(REFUSALS.writeIsCrewmates({ action: write.id }));
  const settle = card.actions.find((action) => settleEffectOf(action) ?? mergeEffectOf(action));
  if (settle && !taskId) refuse(REFUSALS.settleNeedsTask({ action: settle.id }));
  if (taskId && card.actions.length > 0 && facts.taskClosed?.(taskId)) refuse(REFUSALS.taskClosed({ task: taskId }));
  const review = card.reviewTaskId;
  if (review && facts.isReviewOf && !(taskId && facts.isReviewOf(review, taskId))) refuse(REFUSALS.notItsReview());
  if (id && !named && !id.startsWith(own)) refuse(REFUSALS.unknownCard({ id }));
  const open = named?.state === "open" ? named : undefined;
  if (named) (open ? checkOpenRevision : checkClosedRevision)(input, named, card);

  const built = buildEmittedCard(
    id ?? `${own}${input.newId}`,
    {
      ...card,
      ...(card.riskDeclaration ? { risk: { declared: card.riskDeclaration } } : {}),
      ...(input.resolved?.attachment ? { attachment: input.resolved.attachment } : {}),
    },
    {
      ...(taskId ? { taskId } : {}),
      author: writer.role,
      meta: writer.role === "firstmate" ? FIRSTMATE_CARD_META : (writer.meta ?? ""),
      ...(writer.model ? { model: writer.model } : {}),
      ...(writer.modelEffort ? { modelEffort: writer.modelEffort } : {}),
      ...(writer.place ? { place: writer.place } : {}),
    },
    open?.card.createdAt ?? now,
  );
  // The last line behind the checks: what does not read back as a card file is never written.
  const saved = savedCardSchema.safeParse({
    format: CARD_FORMAT,
    owner: named?.owner ?? input.owner,
    relatedProjects: [...new Set(input.relatedProjects ?? [])],
    session: writer.session,
    revision: (named?.revision ?? 0) + 1,
    revisedAt: now,
    card: built,
    state: "open",
  });
  if (!saved.success) return refuse(REFUSALS.refused({ why: zodRefusal(saved.error, { root: "the card" }) }));
  return {
    ok: true,
    kind: "card",
    saved: saved.data,
    ...(open && card.reply ? { reply: threadLine(writer, card.reply, now, card.answersMessage) } : {}),
    emitted: card,
  };
}

function checkedFirstmate({ named, facts, writer }: NewCard, declared: DeclaredCardInput): EmittedCardInput {
  const card = { ...declared, actions: labeledActions(declared.actions) };
  const refusal = lintFirstmateCard(card, {
    ...facts,
    resolveCardId: (id) => resolvedId(id, writer) ?? id,
    isOpenFirstmateCard: (_cardId, taskId) => named?.state === "open" && (named.card.taskId === undefined || named.card.taskId === taskId),
    openCardOnTask: (_cardId, taskId) => named?.card.taskId === taskId,
  });
  if (refusal) refuse(REFUSALS.refused({ why: refusal }));
  return card;
}

function checkedCrewmate(
  declared: DeclaredCardInput,
  params: EmitCardParams,
  facts: CardFacts,
  resolved: ResolvedCardInput | undefined,
): EmittedCardInput {
  const { actions } = declared;
  const merges = actions.flatMap((action) => mergeEffectOf(action) ?? []);
  if (merges.length > 1) refuse(REFUSALS.oneMerge());
  if (merges.some(({ review }) => !review) && declared.requiredActions === undefined) refuse(REFUSALS.requiredActionsMissing());
  checkStepsNow(declared.requiredActions ?? [], declared.stepsNow ?? [], {
    merges: merges.length > 0 || declared.riskDeclaration !== undefined,
    parts: declared.planParts ?? [],
  });
  const writes = actions.filter((action) => requestWriteEffectOf(action));
  const settles = merges.length > 0 || actions.some((action) => settleEffectOf(action));
  if (writes.length > 1 || (writes.length > 0 && settles)) refuse(REFUSALS.oneWrite());
  const card = { ...declared, actions: hostButtons(actions, merges[0], facts) };
  const refusal = lintCrewmateCard(card, {
    ...(facts.rigor ? { rigor: facts.rigor } : {}),
    tieredStory: params.presentation !== undefined && resolved?.story?.tiered === true,
  });
  if (refusal) refuse(REFUSALS.refused({ why: refusal }));
  return card;
}

/**
 * The buttons the app words itself (upstream's `CrewmateCards.withCompletionActions`): a crewmate declares
 * the merge or the write alone, without a label, and the app writes the button and its way out.
 */
function hostButtons(actions: DeclaredCardInput["actions"], merge: MergeEffect | undefined, facts: CardFacts): EmittedAction[] {
  if (actions.some((action) => requestWriteEffectOf(action))) {
    return labeledActions(
      actions.map((action) => {
        const declared = requestWriteEffectOf(action);
        if (!declared) return action;
        // Only the app's own standing yes carries words to keep.
        const { standing: _words, ...effect } = declared;
        return { ...action, id: action.id || "send", label: sendWriteWords(facts.writePlace?.(effect.ask) ?? "GitHub"), default: true, effect };
      }),
    );
  }
  if (!merge) return labeledActions(actions);
  const declared = labeledActions(actions.filter((action) => !mergeEffectOf(action) && !settleEffectOf(action)));
  const button: EmittedAction = {
    id: "merge",
    label: merge.review || facts.pullRequest ? MERGE_WORDS["merge-pr"] : MERGE_WORDS.land,
    default: true,
    effect: merge,
  };
  const dropsOwnCopy = merge.after === "close" && !merge.review && facts.ownCopy === true;
  if (dropsOwnCopy) {
    return [...declared, button, { id: "discard", label: "Discard", danger: true, effect: { kind: "settle", mode: "discard" } }];
  }
  return declared.some(({ id }) => id === MERGE_NOT_NOW_ID)
    ? [...declared, button]
    : [...declared, button, { id: MERGE_NOT_NOW_ID, label: MERGE_NOT_NOW_WORDS }];
}

/** The put-off choices ("Not until…"), each naming something that can still come (`CardEmits.putOffsChecked`). */
function withPutOffs(card: EmittedCardInput, now: number, facts: CardFacts): EmittedCardInput {
  const actions = card.actions.map((action) => {
    const { until } = action;
    if (!until) return action;
    if (action.effect) refuse(REFUSALS.putOffWithEffect({ action: action.id }));
    if (until.kind === "date") {
      if (!Number.isFinite(until.at)) refuse(REFUSALS.putOffNoTime({ action: action.id }));
      if (until.at <= now) refuse(REFUSALS.putOffPassed({ action: action.id }));
    }
    if (until.kind === "close" && facts.awaitedTask) {
      const awaited = (until.task ? facts.awaitedTask(until.task) : undefined) ?? refuse(REFUSALS.putOffUnknownTask({ action: action.id, task: until.task }));
      if (awaited.closed) refuse(REFUSALS.putOffClosedTask({ task: awaited.key }));
      return { ...action, until: { kind: "close" as const, task: awaited.id } };
    }
    if (until.kind === "event") {
      const why = facts.eventRefusal?.(until);
      if (why) refuse(REFUSALS.putOffEvent({ action: action.id, why }));
    }
    return action;
  });
  return { ...card, actions };
}

/** A revision of an open card, while the captain's message in its thread may wait on an answer. */
function checkOpenRevision({ writer, facts, tools }: NewCard, { card: { id } }: SavedCard, card: EmittedCardInput): void {
  const waiting = facts?.waitingMessage;
  const emit = appTool("emit_card", tools);
  if (waiting !== undefined && !card.reply) refuse(REFUSALS.replyWaits({ id, emit }));
  if (card.reply && card.reply.length > CARD_REPLY_MAX_CHARS) refuse(REFUSALS.replyTooLong({ limit: CARD_REPLY_MAX_CHARS }));
  if (waiting !== undefined && writer.role === "crewmate" && card.interim !== true && card.answersMessage !== waiting) {
    refuse(REFUSALS.replyNamesNone({ message: waiting, id, emit, answers: waiting }));
  }
}

/** A card under a closed one's id: a read note stays closed, an answered question is not asked again. */
function checkClosedRevision({ tools }: NewCard, named: SavedCard, card: EmittedCardInput): void {
  if (named.state !== "answered") return;
  const { id, title } = named.card;
  if (named.answered.button.id === NOTE_DONE_ACTION_ID && named.card.actions.length === 0) {
    refuse(REFUSALS.noteRead({ id, title, report: appTool("report", tools) }));
  }
  if (card.actions.length > 0) refuse(REFUSALS.answered({ id, title, choice: `"${named.answered.button.label}"` }));
}
