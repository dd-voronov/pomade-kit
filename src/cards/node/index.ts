// pomade-kit/cards/node — the card files on disk, under Node: `<cards folder>/<owner>/<card-id>.card.json`
// and its thread beside it. Every function takes the cards folder (`<workspace>/Apps/pomade-crew/cards`).
//
// One process writes the folder: each call reads, checks and writes without giving way, so two calls of one
// process never mix, and nothing here locks against a second one. A card file is replaced whole, by a
// rename; a thread only grows.

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  answerCard,
  type CardChange,
  cardFileText,
  cardPaths,
  type CardPlace,
  type CardProblem,
  type NewAnswer,
  parseCardFile,
  type ReadCard,
  type SavedCard,
  withdrawCard,
} from "../savedCard.js";
import { type NewCardMessage, parseThread, type ThreadEntry, type ThreadLine, threadLineText } from "../thread.js";

/** The file as it is on disk: `missing`, or what `parseCardFile` says of it. */
export type CardOnDisk = ReadCard | { status: "missing" };

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

function textAt(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export function readCardFile(folder: string, place: CardPlace): CardOnDisk {
  const text = textAt(join(folder, cardPaths(place).card));
  return text === undefined ? { status: "missing" } : parseCardFile(text, place);
}

const placeOf = ({ owner, card }: SavedCard): CardPlace => ({ owner, cardId: card.id });

/** Writes the text at the path and waits until the disk has it. */
function writeThrough(path: string, flags: "a" | "wx", text: string): void {
  const file = openSync(path, flags);
  try {
    const bytes = Buffer.from(text, "utf8");
    for (let at = 0; at < bytes.length; ) at += writeSync(file, bytes, at);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}

/** Puts the card in its file's place in one step: a reader sees the old file or the new one, never a part. */
function putCard(folder: string, saved: SavedCard): void {
  const path = join(folder, cardPaths(placeOf(saved)).card);
  const text = cardFileText(saved);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  rmSync(temporary, { force: true });
  try {
    writeThrough(temporary, "wx", text);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

const unreadable = (read: Exclude<CardOnDisk, { status: "ok" }>, { cardId }: CardPlace): CardProblem => {
  switch (read.status) {
    case "missing":
      return { ok: false, problem: "missing", message: `There is no card ${cardId}.` };
    case "newer":
      return { ok: false, problem: "newer", message: `Card ${cardId} is in format ${read.format}, which a newer version of the app writes.` };
    case "broken":
      return { ok: false, problem: "broken", message: `The file of card ${cardId} is broken. ${read.reason}` };
  }
};

/** Writes a new card. A file already there is kept, whatever it holds. */
export function writeCardFile(folder: string, saved: SavedCard): CardChange {
  if (existsSync(join(folder, cardPaths(placeOf(saved)).card))) {
    return { ok: false, problem: "exists", message: `There is a card ${saved.card.id} already.` };
  }
  putCard(folder, saved);
  return { ok: true, saved };
}

/**
 * Writes the next version of a card: the version it replaces goes into the thread whole, then the file is
 * replaced. A crash between the two leaves the old card in both places; the next revision adds no second copy.
 */
export function reviseCardFile(folder: string, saved: SavedCard): CardChange {
  const place = placeOf(saved);
  const now = readCardFile(folder, place);
  if (now.status !== "ok") return unreadable(now, place);
  if (saved.revision !== now.saved.revision + 1) {
    return {
      ok: false,
      problem: "old-revision",
      message: `The revision was made from revision ${saved.revision - 1}, and the card is at revision ${now.saved.revision}.`,
    };
  }
  const replaced: ThreadLine = { kind: "version", replacedAt: saved.revisedAt, saved: now.saved };
  const kept = readCardThread(folder, place)
    .filter((entry) => entry.kind === "version")
    .at(-1);
  if (!kept || JSON.stringify(kept.saved) !== JSON.stringify(now.saved)) addLine(folder, place, replaced);
  putCard(folder, saved);
  return { ok: true, saved };
}

function changeCard(folder: string, place: CardPlace, change: (saved: SavedCard) => CardChange): CardChange {
  const now = readCardFile(folder, place);
  if (now.status !== "ok") return unreadable(now, place);
  const changed = change(now.saved);
  if (changed.ok) putCard(folder, changed.saved);
  return changed;
}

export function answerCardFile(folder: string, place: CardPlace, answer: NewAnswer): CardChange {
  return changeCard(folder, place, (saved) => answerCard(saved, answer));
}

export function withdrawCardFile(folder: string, place: CardPlace, end: { reason?: string; at: number }): CardChange {
  return changeCard(folder, place, (saved) => withdrawCard(saved, end));
}

/** The thread's lines; none for a card with no thread file. */
export function readCardThread(folder: string, place: CardPlace): ThreadEntry[] {
  return parseThread(textAt(join(folder, cardPaths(place).thread)) ?? "", place.cardId);
}

/** Adds one line and gives its number. A last line a crash cut short is ended first, and stays as it is. */
function addLine(folder: string, place: CardPlace, line: ThreadLine): number {
  const path = join(folder, cardPaths(place).thread);
  const text = threadLineText(line);
  const before = textAt(path) ?? "";
  mkdirSync(dirname(path), { recursive: true });
  writeThrough(path, "a", before === "" || before.endsWith("\n") ? text : `\n${text}`);
  return parseThread(before, place.cardId).length + 1;
}

/** Adds a message to a card's thread; its number is the one `answers_message` takes. */
export function addCardMessage(folder: string, place: CardPlace, message: NewCardMessage): { ok: true; number: number } | CardProblem {
  if (!existsSync(join(folder, cardPaths(place).card))) return unreadable({ status: "missing" }, place);
  return { ok: true, number: addLine(folder, place, { kind: "message", ...message }) };
}
