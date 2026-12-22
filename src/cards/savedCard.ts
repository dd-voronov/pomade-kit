// The card file: what `<card-id>.card.json` holds and how a card moves from open to answered or withdrawn.
// Pure; `node/` reads and writes the files.

import { z } from "zod";

import { type CardKind, cardKind } from "./kinds.js";
import { cardAnswerDone, cardGotIt } from "./local/shared/i18n/messages.generated.js";
import { withAppDecline } from "./ported/shared/cardDecline.js";
import { CARD_REPLY_MAX_CHARS, type CardAnswer, cardAnswersSchema } from "./ported/shared/cardAnswers.js";
import { NOTE_DONE_ACTION_ID } from "./ported/shared/cardLeave.js";
import { cardSchema } from "./ported/shared/cards.js";
import { zodRefusal } from "./ported/shared/zodRefusal.js";

/** The version of the card file's format this kit writes, and the newest it reads. */
export const CARD_FORMAT = 1;

/** The Workspace project's id, which is also its owner's folder. */
export const WORKSPACE_OWNER_ID = "__workspace__";

const CARD_FILE_END = ".card.json";
const THREAD_FILE_END = ".thread.jsonl";

/** A card's id names its file, so it is kebab-case: no separator, no case a Mac's disk would fold. */
export const cardIdSchema = z.string().max(128).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
/** A project's or group's stable id, as one part of a folder's name. */
const ownerIdSchema = z.string().max(128).regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/);

/** Whose folder the card is in: a project, a group of projects, or the workspace. */
export const cardOwnerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), id: ownerIdSchema.refine((id) => id !== WORKSPACE_OWNER_ID) }),
  z.strictObject({ kind: z.literal("group"), id: ownerIdSchema }),
  z.strictObject({ kind: z.literal("workspace"), id: z.literal(WORKSPACE_OWNER_ID) }),
]);
export type CardOwner = z.infer<typeof cardOwnerSchema>;

/** Which card: its owner and its id, all its files' names follow from. */
export type CardPlace = { owner: CardOwner; cardId: string };

const revisionSchema = z.number().int().positive();
const savedFields = {
  format: z.literal(CARD_FORMAT),
  owner: cardOwnerSchema,
  /** The other projects it concerns, by stable id. */
  relatedProjects: z.array(ownerIdSchema),
  /** The agent session that wrote this version. */
  session: z.string().min(1),
  /** 1 for a new card, one more on each revision. */
  revision: revisionSchema,
  /** When this version was written; the card's `createdAt` is when it first went up. */
  revisedAt: z.number(),
  card: cardSchema.extend({ id: cardIdSchema }),
};

export const cardAnsweredSchema = z.strictObject({
  button: z.strictObject({ id: z.string(), label: z.string() }),
  /** The Owner's own words sent with the button. */
  words: z.string().optional(),
  /** What the Owner chose in the body's questions. */
  answers: cardAnswersSchema.optional(),
  at: z.number(),
  revision: revisionSchema,
});
export type CardAnswered = z.infer<typeof cardAnsweredSchema>;

export const cardWithdrawnSchema = z.strictObject({ reason: z.string().optional(), at: z.number() });
export type CardWithdrawn = z.infer<typeof cardWithdrawnSchema>;

export const CARD_STATES = ["open", "answered", "withdrawn"] as const;
export type CardState = (typeof CARD_STATES)[number];

/** What a card file holds. */
export const savedCardSchema = z.discriminatedUnion("state", [
  z.strictObject({ ...savedFields, state: z.literal("open") }),
  z.strictObject({ ...savedFields, state: z.literal("answered"), answered: cardAnsweredSchema }),
  z.strictObject({ ...savedFields, state: z.literal("withdrawn"), withdrawn: cardWithdrawnSchema }),
]);
export type SavedCard = z.infer<typeof savedCardSchema>;

/** The owner's folder under the cards folder: `project-<id>`, `group-<id>` or `__workspace__`. */
export function cardOwnerFolder(owner: CardOwner): string {
  const { kind, id } = cardOwnerSchema.parse(owner);
  return kind === "workspace" ? id : `${kind}-${id}`;
}

/** A card's files under the cards folder. An id that is not one part of a name throws. */
export function cardPaths({ owner, cardId }: CardPlace): { card: string; thread: string; files: string } {
  const files = `${cardOwnerFolder(owner)}/${cardIdSchema.parse(cardId)}`;
  return { card: `${files}${CARD_FILE_END}`, thread: `${files}${THREAD_FILE_END}`, files };
}

/** The card a path under the cards folder names; undefined when it is no card file's. */
export function cardPlaceOf(path: string): CardPlace | undefined {
  const [folder = "", file = "", ...deeper] = path.split("/");
  if (deeper.length > 0 || !file.endsWith(CARD_FILE_END)) return undefined;
  const [, kind, id] = /^(project|group)-(.*)$/s.exec(folder) ?? [undefined, "workspace", folder];
  const owner = cardOwnerSchema.safeParse({ kind, id });
  const cardId = cardIdSchema.safeParse(file.slice(0, -CARD_FILE_END.length));
  return owner.success && cardId.success ? { owner: owner.data, cardId: cardId.data } : undefined;
}

export type ReadCard =
  | { status: "ok"; saved: SavedCard }
  /** A newer kit wrote it: nothing is wrong with the file, this app is older. */
  | { status: "newer"; format: number }
  | { status: "broken"; reason: string };

/** A card file's content, checked; with its place, also that the file is the one its name says. */
export function parseCardFile(text: string, place?: CardPlace): ReadCard {
  const broken = (reason: string): ReadCard => ({ status: "broken", reason });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return broken(`It is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const format = raw && typeof raw === "object" ? (raw as { format?: unknown }).format : undefined;
  if (typeof format === "number" && Number.isInteger(format) && format > CARD_FORMAT) return { status: "newer", format };
  const parsed = savedCardSchema.safeParse(raw);
  if (!parsed.success) return broken(zodRefusal(parsed.error, { input: raw, root: "the card file" }));
  if (place) {
    const holds = cardPaths({ owner: parsed.data.owner, cardId: parsed.data.card.id }).card;
    const named = cardPaths(place).card;
    if (holds !== named) return broken(`The file is ${named}, but the card inside is ${holds}.`);
  }
  return { status: "ok", saved: parsed.data };
}

/** A card file's text. A card that would not read back throws. */
export function cardFileText(saved: SavedCard): string {
  return `${JSON.stringify(savedCardSchema.parse(saved), null, 2)}\n`;
}

/** Why a card could not be written, revised, answered or withdrawn; `message` is for a person. */
export type CardProblem = {
  ok: false;
  problem: "missing" | "exists" | "newer" | "broken" | "not-open" | "old-revision" | "no-such-button" | "too-long" | "invalid-answer";
  message: string;
};
export type CardChange = { ok: true; saved: SavedCard } | CardProblem;

export type NewAnswer = {
  /** The id of the button pressed: an action's, the app's Decline, or `note-done` on a note. */
  button: string;
  /** The revision the Owner saw. */
  revision: number;
  /** The Owner's own words, at most CARD_REPLY_MAX_CHARS once trimmed. */
  words?: string;
  /** What the Owner chose in the body's questions, as `cardAnswersSchema` takes them; each `written` is at most CARD_REPLY_MAX_CHARS. */
  answers?: CardAnswer[];
  at: number;
};

const problem = (kind: CardProblem["problem"], message: string): CardProblem => ({ ok: false, problem: kind, message });

/** The open version of a card, without what an earlier end left. */
const fieldsOf = ({ format, owner, relatedProjects, session, revision, revisedAt, card }: SavedCard) => ({
  format,
  owner,
  relatedProjects,
  session,
  revision,
  revisedAt,
  card,
});

const characters = (count: number): string => count.toLocaleString("en-US");

/** An answer's words over the bound a reply has, the words and each question's written-in text alike. */
function tooLong(words: string | undefined, answers: CardAnswer[] | undefined): CardProblem | undefined {
  const limit = characters(CARD_REPLY_MAX_CHARS);
  if (words !== undefined && words.length > CARD_REPLY_MAX_CHARS) {
    return problem("too-long", `The words are ${characters(words.length)} characters, over the ${limit}-character limit of an answer. Shorten them and send the answer again.`);
  }
  const written = answers?.find((answer) => (answer.written?.length ?? 0) > CARD_REPLY_MAX_CHARS);
  if (written?.written === undefined) return undefined;
  return problem(
    "too-long",
    `The words written in for "${written.name}" are ${characters(written.written.length)} characters, over the ${limit}-character limit of an answer. Shorten them and send the answer again.`,
  );
}

/**
 * The buttons an answer may name: a decision's own and the app's Decline; a note's one button, which says
 * "Done" when its press closes the note's task (`noteDone.closesTask`) and "Got it" otherwise. The label saved
 * is the English one, as Infinitary's past card saves it, and not `noteDone.label`, worded in the language
 * the app spoke.
 */
function buttonsOf({ card }: SavedCard): { id: string; label: string }[] {
  if (card.actions.length > 0) return withAppDecline(card).actions;
  return [{ id: NOTE_DONE_ACTION_ID, label: card.noteDone?.closesTask === true ? cardAnswerDone() : cardGotIt() }];
}

export function answerCard(saved: SavedCard, { button, revision, words, answers, at }: NewAnswer): CardChange {
  if (saved.state !== "open") return problem("not-open", `The card is already ${saved.state}.`);
  if (revision !== saved.revision) {
    return problem("old-revision", `The answer is to revision ${revision}, and the card is at revision ${saved.revision}.`);
  }
  const pressed = buttonsOf(saved).find(({ id }) => id === button);
  if (!pressed) return problem("no-such-button", `The card has no button "${button}".`);
  const kept = words?.trim();
  const over = tooLong(kept, answers);
  if (over) return over;
  const read = cardAnswersSchema.safeParse(answers ?? []);
  if (!read.success) {
    const why = zodRefusal(read.error, { input: answers, prefix: "answers" });
    return problem("invalid-answer", `The answers are not ones a card keeps: ${why} Correct them and send the answer again.`);
  }
  const answered: CardAnswered = {
    button: { id: pressed.id, label: pressed.label },
    ...(kept ? { words: kept } : {}),
    ...(answers?.length ? { answers } : {}),
    at,
    revision,
  };
  return { ok: true, saved: { ...fieldsOf(saved), state: "answered", answered } };
}

export function withdrawCard(saved: SavedCard, { reason, at }: { reason?: string; at: number }): CardChange {
  if (saved.state !== "open") return problem("not-open", `The card is already ${saved.state}.`);
  return { ok: true, saved: { ...fieldsOf(saved), state: "withdrawn", withdrawn: { ...(reason?.trim() ? { reason: reason.trim() } : {}), at } } };
}

/** A card's searchable attributes, for an app's index: one flat row, `null` for what the card does not have. */
export type CardIndexEntry = {
  cardId: string;
  title: string;
  kind: CardKind;
  state: CardState;
  ownerKind: CardOwner["kind"];
  ownerId: string;
  relatedProjects: string[];
  taskId: string | null;
  session: string;
  revision: number;
  createdAt: number;
  revisedAt: number;
  /** When it was answered or withdrawn. */
  closedAt: number | null;
  answerButton: string | null;
  answerLabel: string | null;
  answerWords: string | null;
};

export function cardIndexEntry(saved: SavedCard): CardIndexEntry {
  const { card, owner } = saved;
  const answered = saved.state === "answered" ? saved.answered : undefined;
  return {
    cardId: card.id,
    title: card.title,
    kind: cardKind(card),
    state: saved.state,
    ownerKind: owner.kind,
    ownerId: owner.id,
    relatedProjects: [...saved.relatedProjects],
    taskId: card.taskId ?? null,
    session: saved.session,
    revision: saved.revision,
    createdAt: card.createdAt,
    revisedAt: saved.revisedAt,
    closedAt: answered?.at ?? (saved.state === "withdrawn" ? saved.withdrawn.at : null),
    answerButton: answered?.button.id ?? null,
    answerLabel: answered?.button.label ?? null,
    answerWords: answered?.words ?? null,
  };
}
