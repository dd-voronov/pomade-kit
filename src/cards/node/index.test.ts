// The card files on disk, in a temporary folder of each test's own.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CARD_REPLY_MAX_CHARS, cardFileText, cardPaths, type SavedCard, threadLineText } from "../index.js";
import { addCardMessage, answerCardFile, readCardFile, readCardThread, reviseCardFile, withdrawCardFile, writeCardFile } from "./index.js";

const first: SavedCard = {
  format: 1,
  owner: { kind: "project", id: "p1" },
  relatedProjects: [],
  session: "s-1",
  revision: 1,
  revisedAt: 1000,
  state: "open",
  card: {
    id: "card-shelf-flour",
    author: "crewmate",
    priority: 30,
    title: "Buy flour?",
    meta: "",
    body: "<p>One bag left, größer.</p>",
    actions: [
      { id: "wait", label: "Wait", variant: "secondary" },
      { id: "buy", label: "Buy flour", variant: "primary", default: true },
    ],
    status: "ready",
    createdAt: 1000,
  },
};
const next = (from: SavedCard, title: string): SavedCard => ({ ...first, revision: from.revision + 1, revisedAt: from.revisedAt + 1000, card: { ...first.card, title } });
const second = next(first, "Buy two bags?");
const third = next(second, "Buy three bags?");
const place = { owner: first.owner, cardId: first.card.id };
const paths = cardPaths(place);
const message = (text: string) => ({ who: "captain" as const, text, at: 5 });

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "kit-cards-"));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});
const put = (path: string, text: string): void => {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
};
const names = (): string[] => readdirSync(join(folder, "project-p1")).sort();
const versions = () => readCardThread(folder, place).flatMap((entry) => (entry.kind === "version" ? [entry.saved] : []));

describe("writing and reading", () => {
  it("writes a new card in its owner's folder, and leaves nothing beside it", () => {
    expect(readCardFile(folder, place)).toEqual({ status: "missing" });
    expect(writeCardFile(folder, first)).toEqual({ ok: true, saved: first });
    expect(readFileSync(join(folder, paths.card), "utf8")).toBe(cardFileText(first));
    expect(names()).toEqual(["card-shelf-flour.card.json"]);
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: first });
    expect(readCardThread(folder, place)).toEqual([]);
  });

  it("never writes a new card over a file, a broken one included", () => {
    put(paths.card, "{");
    expect(writeCardFile(folder, first)).toMatchObject({ ok: false, problem: "exists" });
    expect(readFileSync(join(folder, paths.card), "utf8")).toBe("{");
  });

  it("changes no file it cannot read, and says which kind it is", () => {
    const attempts = () => [
      reviseCardFile(folder, second),
      answerCardFile(folder, place, { button: "buy", revision: 1, at: 2 }),
      withdrawCardFile(folder, place, { at: 2 }),
    ];
    for (const made of attempts()) expect(made).toMatchObject({ ok: false, problem: "missing" });
    for (const [text, problem] of [["{", "broken"], [JSON.stringify({ format: 9 }), "newer"]] as const) {
      put(paths.card, text);
      for (const made of attempts()) expect(made).toMatchObject({ ok: false, problem });
      expect(readFileSync(join(folder, paths.card), "utf8")).toBe(text);
    }
    expect(existsSync(join(folder, paths.thread))).toBe(false);
  });

  it("writes nothing for an id that leaves the folder", () => {
    expect(() => writeCardFile(folder, { ...first, card: { ...first.card, id: "../../up" } })).toThrow();
    expect(() => readCardThread(folder, { ...place, cardId: "../up" })).toThrow();
    expect(readdirSync(folder)).toEqual([]);
  });
});

describe("revising", () => {
  beforeEach(() => {
    writeCardFile(folder, first);
  });

  it("keeps each earlier version whole in the thread, then replaces the file", () => {
    expect(reviseCardFile(folder, second)).toEqual({ ok: true, saved: second });
    expect(reviseCardFile(folder, third)).toEqual({ ok: true, saved: third });
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: third });
    expect(readCardThread(folder, place)).toEqual([
      { kind: "version", line: 1, replacedAt: 2000, saved: first },
      { kind: "version", line: 2, replacedAt: 3000, saved: second },
    ]);
    expect(names()).toEqual(["card-shelf-flour.card.json", "card-shelf-flour.thread.jsonl"]);
  });

  it("refuses a revision not made from the version on disk", () => {
    reviseCardFile(folder, second);
    for (const stale of [second, next(third, "Late")]) expect(reviseCardFile(folder, stale)).toMatchObject({ ok: false, problem: "old-revision" });
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: second });
    expect(versions()).toEqual([first]);
  });

  it("has the version in the thread before the file changes, and adds it once when tried again", () => {
    // The rename fails: a folder stands where the temporary file goes.
    const temporary = join(folder, `${paths.card}.${process.pid}.tmp`);
    mkdirSync(temporary);
    expect(() => reviseCardFile(folder, second)).toThrow();
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: first });
    expect(versions()).toEqual([first]);
    rmSync(temporary, { recursive: true, force: true });
    expect(reviseCardFile(folder, second).ok).toBe(true);
    expect(versions()).toEqual([first]);
  });

  it("keeps an answered card's answer in the thread when the card comes back", () => {
    const answered = answerCardFile(folder, place, { button: "buy", revision: 1, at: 1500 });
    reviseCardFile(folder, second);
    expect(answered.ok && versions()[0]).toEqual(answered.ok && answered.saved);
  });
});

describe("answering and withdrawing", () => {
  it("replaces the file with the closed card, once", () => {
    writeCardFile(folder, first);
    expect(answerCardFile(folder, place, { button: "buy", revision: 2, at: 2000 })).toMatchObject({ ok: false, problem: "old-revision" });
    const answered = answerCardFile(folder, place, { button: "buy", revision: 1, words: "Yes", at: 2000 });
    expect(answered).toMatchObject({ ok: true, saved: { state: "answered", answered: { words: "Yes", revision: 1 } } });
    expect(withdrawCardFile(folder, place, { at: 3000 })).toMatchObject({ ok: false, problem: "not-open" });
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: answered.ok && answered.saved });
    expect(names()).toEqual(["card-shelf-flour.card.json"]);
  });

  it("keeps an open card as it is when the answer is too long or not one a card keeps", () => {
    writeCardFile(folder, first);
    const words = "w".repeat(CARD_REPLY_MAX_CHARS + 1);
    expect(answerCardFile(folder, place, { button: "buy", revision: 1, words, at: 2000 })).toMatchObject({ ok: false, problem: "too-long" });
    const answers = [{ name: "n".repeat(201), values: [], changed: true }];
    expect(answerCardFile(folder, place, { button: "buy", revision: 1, answers, at: 2000 })).toMatchObject({ ok: false, problem: "invalid-answer" });
    expect(readCardFile(folder, place)).toEqual({ status: "ok", saved: first });
  });

  it("withdraws with a reason", () => {
    writeCardFile(folder, first);
    expect(withdrawCardFile(folder, place, { reason: "Bought.", at: 3000 })).toMatchObject({ ok: true, saved: { state: "withdrawn" } });
    expect(readCardFile(folder, place)).toMatchObject({ saved: { withdrawn: { reason: "Bought.", at: 3000 } } });
  });
});

describe("the thread", () => {
  beforeEach(() => {
    writeCardFile(folder, first);
  });

  it("gives each message the number of its line", () => {
    expect(addCardMessage(folder, place, message("One?"))).toEqual({ ok: true, number: 1 });
    reviseCardFile(folder, second);
    expect(addCardMessage(folder, place, message("Größer\nstill?"))).toEqual({ ok: true, number: 3 });
    expect(readCardThread(folder, place).map(({ kind, line }) => [line, kind])).toEqual([[1, "message"], [2, "version"], [3, "message"]]);
  });

  it("only grows: every earlier byte stays", () => {
    addCardMessage(folder, place, message("One?"));
    const before = readFileSync(join(folder, paths.thread), "utf8");
    reviseCardFile(folder, second);
    addCardMessage(folder, place, message("Two?"));
    expect(readFileSync(join(folder, paths.thread), "utf8").startsWith(before)).toBe(true);
  });

  it("starts a line of its own after one a crash cut short, which keeps its number", () => {
    addCardMessage(folder, place, message("One?"));
    appendFileSync(join(folder, paths.thread), threadLineText({ kind: "message", ...message("Two?") }).slice(0, 20));
    expect(addCardMessage(folder, place, message("Three?"))).toEqual({ ok: true, number: 3 });
    expect(readCardThread(folder, place).map(({ kind, line }) => [line, kind])).toEqual([[1, "message"], [2, "broken"], [3, "message"]]);
  });

  it("starts no thread for a card that is not there", () => {
    const nobody = { ...place, cardId: "card-shelf-rice" };
    expect(addCardMessage(folder, nobody, message("One?"))).toMatchObject({ ok: false, problem: "missing" });
    expect(names()).toEqual(["card-shelf-flour.card.json"]);
  });
});
