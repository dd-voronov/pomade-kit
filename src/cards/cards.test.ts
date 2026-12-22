// The card format: what each kind of card, its thread, its required actions and its risk ratings may
// hold, and what the schema refuses.

import { describe, expect, it } from "vitest";

import {
  CARD_KINDS,
  type Card,
  type CardAction,
  captainActionResult,
  cardKind,
  cardMessageSchema,
  cardPresentation,
  cardSchema,
  cardThreadSchema,
  cardWord,
  type ChoiceCarriedRecord,
  choiceCarriedRecordSchema,
  copiedRequiredActionsSchema,
  declaredRequiredActionsSchema,
  mergeEffectOf,
  newRequiredActionsSchema,
  type RequiredAction,
  requiredActionSchema,
  requiredActionsSchema,
  requestWriteEffectOf,
  RISK_DIMENSIONS,
  RISK_LABELS,
  RISK_LEVELS,
  RISK_WHY_MAX,
  RISK_WORDS,
  riskAssessmentSchema,
  type RiskDeclaration,
  riskDeclarationSchema,
  riskStep,
  riskTone,
  settleEffectOf,
  stepWayBackWords,
} from "./index.js";

const note: Card = {
  id: "quizlab-import",
  author: "crewmate",
  priority: 0,
  title: "Import is ready",
  meta: "quizlab",
  body: "<p>Questions now import from a spreadsheet.</p>",
  actions: [],
  status: "ready",
  createdAt: 1_790_000_000_000,
};
const reply: CardAction = { id: "keep", label: "Keep both", default: true };
const merge: CardAction = { id: "merge", label: "Merge", default: true, effect: { kind: "merge", after: "close" } };
const discard: CardAction = { id: "discard", label: "Discard", effect: { kind: "settle", mode: "discard" } };
const risk = Object.fromEntries(
  RISK_DIMENSIONS.map((dimension) => [dimension, { level: "low", why: "One screen changes" }]),
) as RiskDeclaration;
const step: RequiredAction = {
  id: "accept-terms",
  target: "Play Console",
  title: "Accept the new terms",
  consequence: "The release waits until then",
  whyOnlyYou: "Only the account owner can accept",
  instructions: ["Open the console", "Accept the terms"],
  criterion: "The banner is gone",
  prerequisites: [],
  completion: { kind: "manual", label: "Accepted" },
};

describe("a card", () => {
  it.each([
    ["note", note],
    ["decision", { ...note, actions: [reply, { id: "drop", label: "Drop one", danger: true }] }],
    ["merge", { ...note, actions: [merge, discard], risk: { declared: risk }, requiredActions: [step] }],
  ] as const)("passes and reads as a %s", (kind, card) => {
    expect(cardSchema.parse(card)).toEqual(card);
    expect(cardKind(card as Card)).toBe(kind);
    expect(CARD_KINDS).toContain(kind);
  });

  it.each(["id", "author", "priority", "title", "meta", "body", "actions", "status", "createdAt"] as const)("needs its %s", (field) => {
    const { [field]: _left, ...rest } = note;
    const result = cardSchema.safeParse(rest);
    expect(result.error?.issues.map(({ path }) => path)).toEqual([[field]]);
  });

  it("refuses a kind, or any field the format does not have", () => {
    expect(cardSchema.safeParse({ ...note, kind: "note" }).error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["kind"] });
  });

  it("refuses an effect it does not know", () => {
    expect(cardSchema.safeParse({ ...note, actions: [{ ...reply, effect: { kind: "deploy" } }] }).success).toBe(false);
  });

  it("reads as attention only when the app wrote it and it asks something", () => {
    expect(cardPresentation(note)).toBe("note");
    expect(cardPresentation({ ...note, actions: [reply] })).toBe("decision");
    expect(cardPresentation({ author: "host", actions: [reply] })).toBe("attention");
    expect(cardPresentation({ author: "host", actions: [] })).toBe("note");
    expect(cardWord(note)).toBe("note");
    expect(cardWord({ actions: [merge] })).toBe("decision");
  });

  it("finds the effect an action carries", () => {
    expect(mergeEffectOf(merge)).toEqual({ kind: "merge", after: "close" });
    expect(mergeEffectOf(reply)).toBeUndefined();
    expect(settleEffectOf(discard)).toEqual({ kind: "settle", mode: "discard" });
    expect(settleEffectOf(merge)).toBeUndefined();
    expect(requestWriteEffectOf({ effect: { kind: "request_write", ask: "ask-1" } })).toEqual({ kind: "request_write", ask: "ask-1" });
    expect(requestWriteEffectOf(merge)).toBeUndefined();
  });
});

describe("a card's thread", () => {
  const line = { id: 1, cardId: note.id, who: "captain", text: "Which spreadsheet?", at: note.createdAt };

  it("holds each line with who wrote it and what it answers", () => {
    const messages = [line, { ...line, id: 2, who: "crewmate", text: "Any CSV.", answersMessage: 1 }];
    expect(cardThreadSchema.parse({ cardId: note.id, messages })).toEqual({ cardId: note.id, messages });
  });

  it.each([
    ["an unknown writer", { ...line, who: "guest" }],
    ["no words", { ...line, text: undefined }],
    ["an answer to line 0", { ...line, answersMessage: 0 }],
    ["an unknown field", { ...line, mood: "good" }],
  ])("refuses a line with %s", (_what, message) => {
    expect(cardMessageSchema.safeParse(message).success).toBe(false);
  });
});

describe("what a choice carried", () => {
  const picture = {
    id: "pic-1",
    kind: "image",
    name: "shelf.png",
    mimeType: "image/png",
    bytes: 2048,
    sha256: "a".repeat(64),
    file: "m-1/shelf.png",
  } as const;
  const carried: ChoiceCarriedRecord = { files: "shopping.txt\nflour, two bags", pictures: [picture] };

  it("holds its files and pictures", () => {
    expect(choiceCarriedRecordSchema.parse(carried)).toEqual(carried);
  });

  it("refuses a field it does not have", () => {
    expect(choiceCarriedRecordSchema.safeParse({ ...carried, mood: "good" }).success).toBe(false);
  });
});

describe("required actions", () => {
  it("pass whole", () => {
    expect(declaredRequiredActionsSchema.parse([step])).toEqual([step]);
    expect(newRequiredActionsSchema.parse([step])).toEqual([step]);
    expect(requiredActionsSchema.parse([])).toEqual([]);
  });

  it("need the reason only the captain can do it when an author declares one, not when saved", () => {
    const { whyOnlyYou: _left, ...saved } = step;
    expect(requiredActionSchema.safeParse(saved).success).toBe(true);
    expect(declaredRequiredActionsSchema.safeParse([saved]).error?.issues[0]?.path).toEqual([0, "whyOnlyYou"]);
  });

  it("read a copied step with no prerequisites as waiting on none", () => {
    const { prerequisites: _left, ...copied } = step;
    expect(copiedRequiredActionsSchema.parse([copied])[0]?.prerequisites).toEqual([]);
    expect(declaredRequiredActionsSchema.safeParse([copied]).success).toBe(false);
  });

  it.each([
    ["an id that is not kebab-case", { id: "Accept Terms" }],
    ["no instructions", { instructions: [] }],
    ["a reason over 100 characters", { whyOnlyYou: "x".repeat(101) }],
    ["a reason of two lines", { whyOnlyYou: "one\ntwo" }],
    ["a site with a path", { site: "example.com/terms" }],
    ["a terminal folder that is not absolute", { terminal: { command: "make", on: ["this-mac"], folder: "app" } }],
    ["a terminal command with a hidden character", { terminal: { command: "make\u200b", on: ["this-mac"] } }],
    ["an unknown completion", { completion: { kind: "guess" } }],
  ])("refuse a step with %s", (_what, change) => {
    expect(requiredActionSchema.safeParse({ ...step, ...change }).success).toBe(false);
  });

  it("word how a step ended and what brings it back", () => {
    const action = { requirements: [], generation: 1, cardId: note.id, presentedGeneration: 1, activatedAt: 1 };
    expect(captainActionResult({ ...action, state: "confirmed" })).toBe("Confirmed by you");
    expect(captainActionResult({ ...action, state: "confirmed", ran: { runId: "r1", computer: "this-mac" } })).toBe("Ran in your terminal");
    expect(captainActionResult({ ...action, state: "checked" })).toBe("Checked by your first mate");
    expect(captainActionResult({ ...action, state: "cancelled" })).toBe("Cancelled");
    expect(captainActionResult({ ...action, state: "cancelled", carriedBy: "QL-7" })).toBe("Carried on by QL-7");
    expect(captainActionResult({ ...action, state: "ready" })).toBe("Waiting on you");
    expect(stepWayBackWords({ kind: "event", event: "the 1.8.0 release" })).toBe("Its card comes up after the 1.8.0 release");
    expect(stepWayBackWords({ kind: "work", work: ["QL-7", "QL-8"] })).toBe("Its card comes up once this work is done: QL-7, QL-8");
    expect(stepWayBackWords({ kind: "tag", tag: "^v2" })).toBe("Its card comes up once a tag matching ^v2 holds its work");
    expect(stepWayBackWords({ kind: "tag" })).toBe("Its card comes up once a tag holds its work");
    expect(stepWayBackWords({ kind: "none" })).toBeUndefined();
  });
});

describe("risk ratings", () => {
  it("take every dimension, each at one of three levels with one line why", () => {
    expect(riskDeclarationSchema.parse(risk)).toEqual(risk);
    for (const dimension of RISK_DIMENSIONS) {
      const { [dimension]: _left, ...rest } = risk;
      expect(riskDeclarationSchema.safeParse(rest).success).toBe(false);
    }
  });

  it.each([
    ["an unknown level", { level: "severe", why: "One" }],
    ["no line", { level: "low", why: "" }],
    ["a line too long", { level: "low", why: "x".repeat(RISK_WHY_MAX + 1) }],
  ])("refuse %s", (_what, rating) => {
    expect(riskDeclarationSchema.safeParse({ ...risk, blast: rating }).success).toBe(false);
  });

  it("refuse an unknown dimension, and drop an unknown field of a saved assessment", () => {
    expect(riskDeclarationSchema.safeParse({ ...risk, cost: risk.blast }).success).toBe(false);
    expect(riskAssessmentSchema.parse({ declared: risk, overall: "low" })).toEqual({ declared: risk });
  });

  it("read on the card in the words the agent is given", () => {
    for (const dimension of RISK_DIMENSIONS) {
      expect(RISK_LABELS[dimension].label).toBe(RISK_WORDS[dimension].label);
      for (const level of RISK_LEVELS) expect(RISK_LABELS[dimension].levels[level]).toBe(RISK_WORDS[dimension].levels[level]);
    }
    expect(RISK_LEVELS.map((level) => [riskStep(level), riskTone(level)])).toEqual([
      [1, "ok"],
      [2, "warn"],
      [3, "danger"],
    ]);
  });
});
