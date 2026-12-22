// The card file: its place, reading and writing it, answering, withdrawing, its thread's lines and its
// index entry.

import { describe, expect, it } from "vitest";

import {
  answerCard,
  type Card,
  CARD_REPLY_MAX_CHARS,
  cardFileText,
  cardIndexEntry,
  type CardOwner,
  cardOwnerFolder,
  cardPaths,
  cardPlaceOf,
  parseCardFile,
  parseThread,
  type SavedCard,
  type ThreadLine,
  threadLineText,
  withdrawCard,
} from "./index.js";

const card: Card = {
  id: "card-shelf-flour",
  taskId: "t1",
  author: "crewmate",
  priority: 30,
  title: "Buy flour?",
  meta: "Count the shelf",
  body: "<p>One bag left.</p>",
  actions: [
    { id: "wait", label: "Wait", variant: "secondary" },
    { id: "buy", label: "Buy flour", variant: "primary", default: true },
  ],
  status: "ready",
  createdAt: 1000,
};
const open: SavedCard = {
  format: 1,
  owner: { kind: "project", id: "p1" },
  relatedProjects: ["p2"],
  session: "s-1",
  revision: 2,
  revisedAt: 2000,
  state: "open",
  card,
};
const place = { owner: open.owner, cardId: card.id };
const changed = (over: object): string => JSON.stringify({ ...open, ...over });

describe("a card's place", () => {
  it.each<[CardOwner, string]>([
    [{ kind: "project", id: "p1" }, "project-p1"],
    [{ kind: "group", id: "home.a_B" }, "group-home.a_B"],
    [{ kind: "workspace", id: "__workspace__" }, "__workspace__"],
  ])("%j is %s, and back", (owner, folder) => {
    expect(cardOwnerFolder(owner)).toBe(folder);
    const paths = cardPaths({ owner, cardId: "card-a-1" });
    expect(paths).toEqual({ card: `${folder}/card-a-1.card.json`, thread: `${folder}/card-a-1.thread.jsonl`, files: `${folder}/card-a-1` });
    expect(cardPlaceOf(paths.card)).toEqual({ owner, cardId: "card-a-1" });
  });

  it.each(["", ".", "..", "../up", "a/b", "a\\b", "a\0b", "A", "a.b", "a b", "a--b", "a\n", "x".repeat(129)])("takes no card id %j", (cardId) => {
    expect(() => cardPaths({ owner: open.owner, cardId })).toThrow();
  });

  it.each(["", ".", "..", "../up", "a/b", "a\\b", "a\0", "a b", "a\n"])("takes no owner id %j", (id) => {
    for (const kind of ["project", "group"] as const) expect(() => cardOwnerFolder({ kind, id })).toThrow();
  });

  it("holds the workspace's id to the workspace", () => {
    expect(() => cardOwnerFolder({ kind: "project", id: "__workspace__" })).toThrow();
    expect(() => cardOwnerFolder({ kind: "workspace", id: "p1" } as never)).toThrow();
  });

  it.each(["project-p1/a.thread.jsonl", "project-p1/a.json", "p1/a.card.json", "project-p1/x/a.card.json", "a.card.json", "project-/a.card.json", "project-p1/A.card.json"])(
    "%s is no card's",
    (path) => {
      expect(cardPlaceOf(path)).toBeUndefined();
    },
  );
});

describe("parseCardFile", () => {
  it("reads what cardFileText wrote, in every state", () => {
    const answered = answerCard(open, { button: "buy", revision: 2, at: 3000 });
    const withdrawn = withdrawCard(open, { at: 3000, reason: "Bought." });
    for (const change of [{ ok: true as const, saved: open }, answered, withdrawn]) {
      if (!change.ok) throw new Error(change.message);
      expect(parseCardFile(cardFileText(change.saved), place)).toEqual({ status: "ok", saved: change.saved });
    }
  });

  it("tells a newer format from a broken file", () => {
    expect(parseCardFile(changed({ format: 2, state: "asleep" }))).toEqual({ status: "newer", format: 2 });
  });

  it.each<[string, string, RegExp]>([
    ["nothing", "", /not JSON/],
    ["half a file", cardFileText(open).slice(0, 80), /not JSON/],
    ["no object", "[]", /./],
    ["no format", changed({ format: undefined }), /format/],
    ["a format that is no version", changed({ format: "2" }), /format/],
    ["an unknown state", changed({ state: "asleep" }), /state/],
    ["an answer missing", changed({ state: "answered" }), /answered/],
    ["an answer on an open card", changed({ answered: { button: { id: "a", label: "A" }, at: 1, revision: 1 } }), /answered/],
    ["a card with no title", changed({ card: { ...card, title: undefined } }), /title/],
    ["an owner that leaves the folder", changed({ owner: { kind: "project", id: "../p1" } }), /owner/],
  ])("reports %s as broken, with the reason", (_name, text, reason) => {
    const read = parseCardFile(text);
    expect(read.status).toBe("broken");
    if (read.status === "broken") expect(read.reason).toMatch(reason);
  });

  it("reports a file that holds another card than its name says", () => {
    expect(parseCardFile(cardFileText(open), { ...place, cardId: "card-shelf-rice" })).toEqual({
      status: "broken",
      reason: "The file is project-p1/card-shelf-rice.card.json, but the card inside is project-p1/card-shelf-flour.card.json.",
    });
  });

  it("writes no card that would not read back", () => {
    expect(() => cardFileText({ ...open, revision: 0 })).toThrow();
  });
});

describe("answering and withdrawing", () => {
  it("records the button, the words, the answers, the time and the revision", () => {
    const answers = [{ name: "bags", values: ["2"], changed: true }];
    expect(answerCard(open, { button: "buy", revision: 2, words: " Two bags. ", answers, at: 3000 })).toEqual({
      ok: true,
      saved: { ...open, state: "answered", answered: { button: { id: "buy", label: "Buy flour" }, words: "Two bags.", answers, at: 3000, revision: 2 } },
    });
  });

  it("takes the app's own Decline on a decision, and Got it on a note", () => {
    const declined = answerCard(open, { button: "app-decline", revision: 2, at: 3000 });
    expect(declined).toMatchObject({ ok: true, saved: { answered: { button: { id: "app-decline" } } } });
    const note: SavedCard = { ...open, card: { ...card, actions: [] } };
    expect(answerCard(note, { button: "note-done", revision: 2, at: 3000 })).toMatchObject({ saved: { answered: { button: { id: "note-done", label: "Got it" } } } });
    expect(answerCard(open, { button: "note-done", revision: 2, at: 3000 })).toMatchObject({ ok: false, problem: "no-such-button" });
  });

  it("saves a note's button as it reads: Done when its press closes the task, Got it otherwise", () => {
    const noteDone = { label: "Hecho", restWords: "Closes the task", closesTask: true };
    const note = (over: Partial<Card>): SavedCard => ({ ...open, card: { ...card, actions: [], ...over } });
    const labelOf = (saved: SavedCard): unknown => {
      const made = answerCard(saved, { button: "note-done", revision: 2, at: 3000 });
      return made.ok && made.saved.state === "answered" ? made.saved.answered.button : made;
    };
    expect(labelOf(note({ noteDone }))).toEqual({ id: "note-done", label: "Done" });
    expect(labelOf(note({ noteDone: { ...noteDone, label: "Got it", closesTask: false } }))).toEqual({ id: "note-done", label: "Got it" });
    expect(labelOf(note({}))).toEqual({ id: "note-done", label: "Got it" });
  });

  it("bounds the words and each written-in answer at CARD_REPLY_MAX_CHARS, and says which is over", () => {
    const fits = "w".repeat(CARD_REPLY_MAX_CHARS);
    const answer = (written: string) => ({ name: "bags", values: [], changed: true, written });
    const made = answerCard(open, { button: "buy", revision: 2, words: ` ${fits} `, answers: [answer(fits)], at: 3000 });
    expect(made).toMatchObject({ ok: true, saved: { answered: { words: fits, answers: [{ written: fits }] } } });
    if (made.ok) expect(parseCardFile(cardFileText(made.saved))).toMatchObject({ status: "ok" });
    expect(answerCard(open, { button: "buy", revision: 2, words: `${fits}w`, at: 3000 })).toEqual({
      ok: false,
      problem: "too-long",
      message: "The words are 4,001 characters, over the 4,000-character limit of an answer. Shorten them and send the answer again.",
    });
    const over = [answer("Two."), { ...answer(`${fits}w`), name: "brand" }];
    expect(answerCard(open, { button: "buy", revision: 2, answers: over, at: 3000 })).toEqual({
      ok: false,
      problem: "too-long",
      message:
        'The words written in for "brand" are 4,001 characters, over the 4,000-character limit of an answer. Shorten them and send the answer again.',
    });
  });

  it.each([
    ["a question's name over 200 characters", [{ name: "n".repeat(201), values: [], changed: true }], "answers[0].name is 201 characters, and at most 200 characters pass."],
    ["a value over 16,384 characters", [{ name: "bags", values: ["v".repeat(16_385)], changed: true }], "answers[0].values[0] is 16,385 characters, and at most 16,384 characters pass."],
    ["more than 256 answers", Array.from({ length: 257 }, (_, at) => ({ name: `q${at}`, values: [], changed: false })), "answers has 257 items, and at most 256 items pass."],
  ])("refuses %s, in words that say what to correct", (_what, answers, why) => {
    expect(answerCard(open, { button: "buy", revision: 2, answers, at: 3000 })).toEqual({
      ok: false,
      problem: "invalid-answer",
      message: `The answers are not ones a card keeps: ${why} Correct them and send the answer again.`,
    });
  });

  it("refuses an older revision, an unknown button and a card that is not open", () => {
    expect(answerCard(open, { button: "buy", revision: 1, at: 3000 })).toMatchObject({ ok: false, problem: "old-revision" });
    expect(answerCard(open, { button: "sell", revision: 2, at: 3000 })).toMatchObject({ ok: false, problem: "no-such-button" });
    for (const ended of [answerCard(open, { button: "buy", revision: 2, at: 3000 }), withdrawCard(open, { at: 3000 })]) {
      if (!ended.ok) throw new Error(ended.message);
      expect(answerCard(ended.saved, { button: "buy", revision: 2, at: 4000 })).toMatchObject({ ok: false, problem: "not-open" });
      expect(withdrawCard(ended.saved, { at: 4000 })).toMatchObject({ ok: false, problem: "not-open" });
    }
  });

  it("records why and when a card was withdrawn", () => {
    expect(withdrawCard(open, { reason: " Bought. ", at: 3000 })).toEqual({ ok: true, saved: { ...open, state: "withdrawn", withdrawn: { reason: "Bought.", at: 3000 } } });
    expect(withdrawCard(open, { reason: " ", at: 3000 })).toMatchObject({ saved: { withdrawn: { at: 3000 } } });
  });
});

describe("a thread's lines", () => {
  const message: ThreadLine = { kind: "message", who: "captain", text: "How many\nbags?", at: 1 };
  const version: ThreadLine = { kind: "version", replacedAt: 2, saved: open };

  it("are one line each, and get their number and card from where they stand", () => {
    const text = threadLineText(message) + threadLineText(version) + threadLineText(message);
    expect(text.split("\n")).toHaveLength(4);
    expect(threadLineText(message)).not.toContain(card.id);
    expect(parseThread(text, card.id)).toEqual([
      { kind: "message", line: 1, message: { id: 1, cardId: card.id, who: "captain", text: "How many\nbags?", at: 1 } },
      { kind: "version", line: 2, replacedAt: 2, saved: open },
      { kind: "message", line: 3, message: { id: 3, cardId: card.id, who: "captain", text: "How many\nbags?", at: 1 } },
    ]);
    expect(parseThread("", card.id)).toEqual([]);
  });

  it("keep their numbers around a broken one", () => {
    const entries = parseThread(`${threadLineText(message)}{"kind":"mess\n\n{"kind":"message"}\n{"kind":"wave"}\n${threadLineText(message)}`, card.id);
    expect(entries.map(({ kind, line }) => [line, kind])).toEqual([[1, "message"], [2, "broken"], [3, "broken"], [4, "broken"], [5, "broken"], [6, "message"]]);
    for (const entry of entries) if (entry.kind === "broken") expect(entry.reason).not.toBe("");
  });

  it("do not take a line that would not read back", () => {
    expect(() => threadLineText({ kind: "message", who: "nobody", text: "x", at: 1 } as never)).toThrow();
  });
});

describe("cardIndexEntry", () => {
  const base = {
    cardId: card.id,
    title: "Buy flour?",
    kind: "decision",
    state: "open",
    ownerKind: "project",
    ownerId: "p1",
    relatedProjects: ["p2"],
    taskId: "t1",
    session: "s-1",
    revision: 2,
    createdAt: 1000,
    revisedAt: 2000,
    closedAt: null,
    answerButton: null,
    answerLabel: null,
    answerWords: null,
  };
  it("is flat, with null for what a card does not have", () => {
    expect(cardIndexEntry(open)).toEqual(base);
    const { taskId: _task, ...taskless } = card;
    expect(cardIndexEntry({ ...open, card: taskless })).toEqual({ ...base, taskId: null });
  });

  it("holds how the card ended", () => {
    const answered = answerCard(open, { button: "buy", revision: 2, words: "Two.", at: 3000 });
    const withdrawn = withdrawCard(open, { at: 3500 });
    if (!answered.ok || !withdrawn.ok) throw new Error("The card did not close.");
    expect(cardIndexEntry(answered.saved)).toEqual({ ...base, state: "answered", closedAt: 3000, answerButton: "buy", answerLabel: "Buy flour", answerWords: "Two." });
    expect(cardIndexEntry(withdrawn.saved)).toEqual({ ...base, state: "withdrawn", closedAt: 3500 });
  });
});
