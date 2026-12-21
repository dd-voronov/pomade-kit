// Creating a card: what each writer's call becomes, and each refusal with the words the agent reads.

import { describe, expect, it } from "vitest";

import { createCard, namedCardId, type NewCard, parseCardFile, cardFileText, type SavedCard } from "./index.js";
import { closedTaskChoiceRefusal, COMPLETION_PICTURES_REFUSAL } from "./ported/core/pi/cardLint.js";
import {
  FIRSTMATE_SIGN_OFF_BODY_REFUSAL,
  REPLY_ALONE_REFUSAL,
  RISK_ELSEWHERE_REFUSAL,
  RISK_MISSING_REFUSAL,
  savedStoryRefusal,
} from "./ported/core/pi/cardTool.js";
import { REFUSALS } from "./refusals.js";

const NOW = 1_800_000_000_000;
type Params = NewCard["params"];
type Over = Partial<Omit<NewCard, "params" | "writer">> & { writer?: Partial<NewCard["writer"]> };

const crewmate = (params: Partial<Params>, { writer, ...over }: Over = {}): NewCard => ({
  params: { title: "Shelf report", ...(params.body_file === undefined && !("body" in params) ? { body: "<p>Flour is low.</p>" } : {}), ...params } as Params,
  writer: { role: "crewmate", session: "s-1", scope: "shelf", taskId: "t1", meta: "Count the shelf", ...writer },
  owner: { kind: "project", id: "p1" },
  now: NOW,
  newId: "a1",
  ...over,
});
const firstmate = (params: Partial<Params>, { writer, ...over }: Over = {}): NewCard =>
  crewmate(params, { ...over, writer: { role: "firstmate", session: "s-0", ...writer } });

const refusalOf = (input: NewCard): string => {
  const made = createCard(input);
  if (made.ok) throw new Error("The card was not refused.");
  return made.refusal;
};
const cardOf = (input: NewCard) => {
  const made = createCard(input);
  if (!made.ok) throw new Error(made.refusal);
  if (made.kind !== "card") throw new Error("A reply, not a card.");
  return made;
};

const CHOICES: Params["actions"] = [
  { id: "buy", label: "Buy flour", default: true },
  { id: "wait", label: "Wait" },
];
const MERGE: Params["actions"] = [{ id: "merge", effect: { kind: "merge", after: "close" } }];
const RISK = Object.fromEntries(
  ["blast", "behavior", "undo", "evidence", "sensitivity", "novelty", "deps"].map((name) => [name, { level: "low", why: "One label." }]),
) as unknown as NonNullable<Params["risk"]>;
const STORY = '<h3>Why</h3><h3>What changed</h3><h3>Before</h3><h3>After</h3><p data-inf-no-picture>Only a log line changed.</p>';
const merging = { body: STORY, actions: MERGE, risk: RISK, required_actions: [] };
const STEP = {
  id: "order-flour",
  title: "Order flour",
  consequence: "The shelf stays empty.",
  instructions: ["Order two bags."],
  criterion: "Two bags are on the shelf.",
  target: "the shop",
  whyOnlyYou: "Only you can pay.",
  prerequisites: [],
  completion: { kind: "manual", label: "Ordered" },
};

describe("a crewmate's card", () => {
  it("is a finished open card file, with every fact the app's", () => {
    const { saved, reply } = cardOf(crewmate({ actions: CHOICES }, { relatedProjects: ["p2", "p2", "p3"], writer: { model: "claude-opus-5-5" } }));
    expect(saved).toMatchObject({
      format: 1,
      owner: { kind: "project", id: "p1" },
      relatedProjects: ["p2", "p3"],
      session: "s-1",
      revision: 1,
      revisedAt: NOW,
      state: "open",
      card: { id: "card-shelf-a1", taskId: "t1", author: "crewmate", meta: "Count the shelf", model: "claude-opus-5-5", title: "Shelf report", createdAt: NOW },
    });
    // The default stands last, as the footer draws it.
    expect(saved.card.actions.map(({ id, variant }) => [id, variant])).toEqual([["wait", "secondary"], ["buy", "primary"]]);
    expect(reply).toBeUndefined();
    expect(parseCardFile(cardFileText(saved))).toEqual({ status: "ok", saved });
  });

  it("takes a short id of the agent's own", () => {
    expect(cardOf(crewmate({ id: "flour" })).saved.card.id).toBe("card-shelf-flour");
  });

  it("takes the text of body_file, and the body with its copied pictures", () => {
    expect(cardOf(crewmate({ body_file: "/tmp/a.html" }, { resolved: { bodyFile: "<p>From a file.</p>" } })).saved.card.body).toBe("<p>From a file.</p>");
    expect(cardOf(crewmate({}, { resolved: { body: "<p>Copied.</p>" } })).saved.card.body).toBe("<p>Copied.</p>");
    expect(() => createCard(crewmate({ body_file: "/tmp/a.html" }))).toThrow(TypeError);
    expect(() => createCard(crewmate({ files: ["a.csv"] }))).toThrow(TypeError);
  });

  it("keeps apart what the card itself does not hold", () => {
    const { emitted, saved } = cardOf(crewmate({ actions: CHOICES, allows: { action: "buy", covers: "Two bags" } }));
    expect(emitted.allows).toEqual({ action: "buy", covers: "Two bags" });
    expect(saved.card).not.toHaveProperty("allows");
  });

  it("drops a browser action when its task has no browser", () => {
    const actions: Params["actions"] = [...CHOICES, { id: "look", label: "Look", effect: { kind: "open", target: "browser" } }];
    expect(cardOf(crewmate({ actions })).saved.card.actions).toHaveLength(2);
    expect(cardOf(crewmate({ actions }, { facts: { browser: true } })).saved.card.actions).toHaveLength(3);
  });

  it.each<[string, Partial<Params>, string]>([
    ["body and body_file", { body: "a", body_file: "b" }, REFUSALS.bodyOrBodyFile({ story: "" })],
    ["neither", { body: undefined as never }, REFUSALS.bodyOrBodyFile({ story: "" })],
    ["a merge card with neither", { ...merging, body: undefined as never }, REFUSALS.mergeWithoutBody({ prepare: "prepare_change", open: "open_change" })],
    ["a body over the limit", { body: "x".repeat(65_537) }, REFUSALS.bodyTooLarge({ length: "65,537", limit: "65,536" })],
    ["keeps_open", { actions: [{ ...CHOICES[0], keeps_open: true } as never] }, REFUSALS.keepsOpen({ action: "buy" })],
    ["an id that is no id", { id: "Flour Shelf" }, "Card id must be kebab-case"],
    ["risk off a merge card", { risk: RISK }, REFUSALS.refused({ why: RISK_ELSEWHERE_REFUSAL })],
    ["a merge card with no risk", { ...merging, risk: undefined as never }, REFUSALS.refused({ why: RISK_MISSING_REFUSAL })],
    ["a risk that lacks a rating", { ...merging, risk: { blast: { level: "low", why: "x" } } as never }, RISK_MISSING_REFUSAL],
    ["an unknown read", { reads: ["pantry"] }, 'reads names "pantry"'],
    ["an unknown view", { sql: ["pantry"] }, 'sql names "pantry"'],
    ["a plan part that does not read", { parts: [{ id: "a" }] }, "Card refused: parts"],
    ["a required action that does not read", { required_actions: [{ id: "a" }] as never }, "Card refused"],
    ["two merges", { ...merging, actions: [...MERGE, { ...MERGE[0]!, id: "merge-2" }] }, REFUSALS.oneMerge()],
    ["a merge card with no required_actions", { ...merging, required_actions: undefined as never }, REFUSALS.requiredActionsMissing()],
    ["a step for now on a merge card", { ...merging, required_actions: [{ ...STEP, now: true }] as never }, "carries now, but a merge card's steps wait"],
    [
      "a write beside a merge",
      { ...merging, actions: [...MERGE, { id: "send", effect: { kind: "request_write", ask: "w1" } }] },
      REFUSALS.oneWrite(),
    ],
    ["an action with no label", { actions: [{ id: "buy", default: true }, CHOICES[1]!] }, "label"],
    ["a merge card with no outline", { ...merging, body: "<p>Done.</p>" }, 'missing the "Why" heading'],
    ["a merge card with no picture", { ...merging, body: STORY.replace(/<p.*/, "") }, REFUSALS.refused({ why: COMPLETION_PICTURES_REFUSAL })],
    ["a put-off with an effect", { actions: [CHOICES[0]!, { id: "later", label: "Later", until: { kind: "word" }, effect: { kind: "open", target: "settings" } }] }, REFUSALS.putOffWithEffect({ action: "later" })],
    ["a put-off to no time", { actions: [CHOICES[0]!, { id: "later", label: "Later", until: { kind: "date", at: "soon" } }] }, REFUSALS.putOffNoTime({ action: "later" })],
    ["a put-off to the past", { actions: [CHOICES[0]!, { id: "later", label: "Later", until: { kind: "date", at: "2020-01-01T00:00:00Z" } }] }, REFUSALS.putOffPassed({ action: "later" })],
    ["a whole id with no card", { id: "card-shop-a1" }, REFUSALS.unknownCard({ id: "card-shop-a1" })],
  ])("is refused with %s", (_name, params, words) => {
    expect(refusalOf(crewmate(params))).toContain(words);
  });

  it("is refused by the live facts the app gives, and passes without them", () => {
    const until = (over: object): Partial<Params> => ({ actions: [CHOICES[0]!, { id: "later", label: "Later", until: over } as never] });
    const close = until({ kind: "close", task: "T-2" });
    const event = until({ kind: "event", integration: "shop", event: "restock" });
    const awaited = (closed: boolean) => ({ awaitedTask: (ref: string) => (ref === "T-2" ? { id: "t2", key: "T-2", closed } : undefined) });
    expect(refusalOf(crewmate({ actions: CHOICES }, { facts: { taskClosed: () => true } }))).toBe(REFUSALS.taskClosed({ task: "t1" }));
    expect(refusalOf(crewmate(until({ kind: "close", task: "T-9" }), { facts: awaited(false) }))).toBe(REFUSALS.putOffUnknownTask({ action: "later", task: "T-9" }));
    expect(refusalOf(crewmate(close, { facts: awaited(true) }))).toBe(REFUSALS.putOffClosedTask({ task: "T-2" }));
    expect(refusalOf(crewmate(event, { facts: { eventRefusal: () => "Nothing is connected." } }))).toBe(
      REFUSALS.putOffEvent({ action: "later", why: "Nothing is connected." }),
    );
    expect(cardOf(crewmate(close, { facts: awaited(false) })).saved.card.actions.find(({ id }) => id === "later")?.until).toEqual({ kind: "close", task: "t2" });
    for (const params of [close, event]) expect(createCard(crewmate(params)).ok).toBe(true);
  });

  it("asks to merge or send only for a task", () => {
    const { taskId: _task, ...noTask } = crewmate({}).writer;
    expect(refusalOf({ ...crewmate(merging), writer: noTask })).toBe(REFUSALS.settleNeedsTask({ action: "merge" }));
    const sending = crewmate({ actions: [{ id: "send", effect: { kind: "request_write", ask: "w1" } }, { id: "no", label: "No" }] });
    expect(refusalOf({ ...sending, writer: noTask })).toBe(REFUSALS.writeIsCrewmates({ action: "send" }));
  });
});

describe("the buttons the app words", () => {
  const labels = (input: NewCard) => cardOf(input).saved.card.actions.map(({ id, label }) => `${id}: ${label}`);

  it("a merge card's: the merge by how it lands, and its way out", () => {
    expect(labels(crewmate(merging, { facts: { pullRequest: true, ownCopy: true } }))).toEqual(["discard: Discard", expect.stringMatching(/^merge: Merge/)]);
    expect(labels(crewmate(merging))).toEqual(["not-now: Not now", expect.stringMatching(/^merge: /)]);
    expect(labels(crewmate(merging))[1]).not.toBe(labels(crewmate(merging, { facts: { pullRequest: true } }))[1]);
    const goesOn: Params["actions"] = [{ id: "m", effect: { kind: "merge", after: "continue" } }];
    expect(labels(crewmate({ ...merging, actions: goesOn }, { facts: { ownCopy: true } }))[0]).toBe("not-now: Not now");
  });

  it("a write's: where it goes", () => {
    const sending = crewmate({ actions: [{ id: "send", effect: { kind: "request_write", ask: "w1" } }, { id: "no", label: "No" }] });
    expect(labels(sending)).toEqual(["no: No", "send: Send it to GitHub"]);
    expect(labels({ ...sending, facts: { writePlace: (ask) => (ask === "w1" ? "GitLab" : undefined) } })).toEqual(["no: No", "send: Send it to GitLab"]);
  });

  it("keeps the risk and the required actions on the card", () => {
    const { card } = cardOf(crewmate({ ...merging, required_actions: [STEP] as never })).saved;
    expect(card.risk?.declared.blast).toEqual({ level: "low", why: "One label." });
    expect(card.requiredActions).toEqual([STEP]);
  });
});

describe("a merge card of a saved story", () => {
  const story = { body: STORY, risk: RISK as never, requiredActions: [STEP] as never };
  const call = (params: Partial<Params> = {}, resolved: NewCard["resolved"] = { story }): NewCard =>
    crewmate({ body: undefined as never, presentation: 2, actions: MERGE, ...params }, { resolved });

  it("takes the body, the risk and the required actions of the story", () => {
    const { saved, emitted } = cardOf(call());
    expect(saved.card).toMatchObject({ body: STORY, risk: { declared: RISK }, requiredActions: [STEP] });
    expect(emitted.presentationRevision).toBe(2);
    expect(createCard(call({ risk: RISK, required_actions: [STEP] as never })).ok).toBe(true);
  });

  it("reads a tiered story by its own outline", () => {
    const body = "<h3>Why</h3><h3>What changed</h3><h3>Before and after</h3><h3>Checked</h3>";
    expect(createCard(call({}, { story: { ...story, body, tiered: true } })).ok).toBe(true);
    expect(refusalOf(call({}, { story: { ...story, body } }))).toContain('"Before" heading');
  });

  it.each<[string, NewCard, string]>([
    ["a body", call({ body: "x" }), savedStoryRefusal(["body"])],
    ["no merge", call({ actions: CHOICES }), "actions (2 given; one merge action only)"],
    ["a story nobody published", call({}, {}), REFUSALS.storyNotPublished()],
    ["a risk that differs", call({ risk: { ...RISK, undo: { level: "high", why: "x" } } }), savedStoryRefusal([REFUSALS.riskDiffers()])],
    ["required actions that differ", call({ required_actions: [] }), savedStoryRefusal([REFUSALS.requiredActionsDiffer()])],
    ["a risk that does not read", call({ risk: {} as never }), savedStoryRefusal(["risk (does not read as a risk declaration)"])],
  ])("is refused with %s", (_name, input, words) => {
    expect(refusalOf(input)).toContain(words);
  });
});

describe("the first mate's card", () => {
  it("has its own ids and names its task in the call", () => {
    const { saved } = cardOf(firstmate({ actions: CHOICES, task_id: "t7" }));
    expect(saved.card).toMatchObject({ id: "card-fm-a1", author: "firstmate", taskId: "t7" });
    expect(cardOf(firstmate({ id: "flour", related: ["T-1", "T-1"] }))).toMatchObject({ saved: { card: { id: "card-fm-flour" } }, emitted: { relatedTaskIds: ["T-1"] } });
  });

  it.each<[string, NewCard, string]>([
    ["body_file", firstmate({ body_file: "a.html" }), REFUSALS.firstmateBodyFile()],
    ["signs_off beside a body", firstmate({ signs_off: true }), FIRSTMATE_SIGN_OFF_BODY_REFUSAL],
    ["nothing at all", firstmate({ body: undefined as never }), REPLY_ALONE_REFUSAL],
    ["a write", firstmate({ task_id: "t1", actions: [{ id: "send", label: "Send", default: true, effect: { kind: "request_write", ask: "w" } } as never, CHOICES[1]!] }), REFUSALS.writeIsCrewmates({ action: "send" })],
    ["a closed task", firstmate({ actions: CHOICES, task_id: "t1" }, { facts: { taskClosed: () => true } }), REFUSALS.refused({ why: closedTaskChoiceRefusal("t1") })],
    ["a review of another task", firstmate({ task_id: "t1", review_task_id: "r1" }, { facts: { isReviewOf: () => false } }), REFUSALS.notItsReview()],
  ])("is refused with %s", (_name, input, words) => {
    expect(refusalOf(input)).toBe(words);
  });

  it("writes a reply alone, on anyone's card", () => {
    const { saved: named } = cardOf(crewmate({}));
    const params = { body: undefined as never, id: named.card.id, reply: " Counted twice. ", answers_message: 3, signs_off: true };
    expect(createCard(firstmate(params, { named }))).toEqual({
      ok: true,
      kind: "reply",
      cardId: named.card.id,
      reply: { who: "firstmate", text: "Counted twice.", at: NOW, answersMessage: 3 },
      signsOff: true,
    });
    expect(refusalOf(firstmate(params))).toBe(REFUSALS.unknownCard({ id: named.card.id }));
    expect(refusalOf(firstmate({ ...params, reply: "x".repeat(50_000) }, { named }))).toMatch(/reply is at most \d+ characters/);
  });
});

describe("a revision", () => {
  const { saved: named } = cardOf(crewmate({ id: "flour", actions: CHOICES }));
  const later = NOW + 60_000;
  const revise = (params: Partial<Params>, over: Over = {}): NewCard => crewmate({ id: "flour", title: "Shelf, recounted", ...params }, { named, now: later, ...over });
  const answered = (button: { id: string; label: string }, actions = named.card.actions): SavedCard => ({
    ...named,
    card: { ...named.card, actions },
    state: "answered",
    answered: { button, at: NOW, revision: 1 },
  });

  it("is the next version of the same card, with its owner and first time", () => {
    const { saved, reply } = cardOf(revise({ reply: "Two bags left.", answers_message: 4 }, { owner: { kind: "group", id: "g" }, facts: { waitingMessage: 4 } }));
    expect(saved).toMatchObject({ revision: 2, revisedAt: later, owner: named.owner, card: { id: named.card.id, title: "Shelf, recounted", createdAt: NOW } });
    expect(reply).toEqual({ who: "crewmate", text: "Two bags left.", at: later, answersMessage: 4 });
    expect(createCard(revise({ expected_revision: "1", id: named.card.id })).ok).toBe(true);
  });

  it.each<[string, NewCard, string]>([
    ["an older revision read", revise({ expected_revision: "3" }), REFUSALS.staleRevision({ title: "Shelf report", id: "card-shelf-flour", read: 3, now: 1 })],
    ["no reply while a message waits", revise({}, { facts: { waitingMessage: 4 } }), REFUSALS.replyWaits({ id: "card-shelf-flour", emit: "emit_card" })],
    [
      "a reply that names no message",
      revise({ reply: "Done." }, { facts: { waitingMessage: 4 } }),
      REFUSALS.replyNamesNone({ message: 4, id: "card-shelf-flour", emit: "emit_card", answers: 4 }),
    ],
    ["a question answered already", revise({ actions: CHOICES }, { named: answered({ id: "buy", label: "Buy flour" }) }), REFUSALS.answered({ id: "card-shelf-flour", title: "Shelf report", choice: '"Buy flour"' })],
    ["a note read already", revise({}, { named: answered({ id: "note-done", label: "Got it" }, []) }), REFUSALS.noteRead({ id: "card-shelf-flour", title: "Shelf report", report: "report" })],
    ["someone else's card", revise({ id: named.card.id }, { writer: { scope: "shop" } }), REFUSALS.someoneElses({ id: "card-shelf-flour" })],
  ])("is refused with %s", (_name, input, words) => {
    expect(refusalOf(input)).toBe(words);
  });

  it("takes a progress note while a message waits", () => {
    expect(createCard(revise({ reply: "Counting.", interim: true }, { facts: { waitingMessage: 4 } })).ok).toBe(true);
  });

  it("brings back a withdrawn card, and an answered one only as a note", () => {
    const withdrawn: SavedCard = { ...named, state: "withdrawn", withdrawn: { at: NOW } };
    expect(cardOf(revise({ actions: CHOICES }, { named: withdrawn })).saved).toMatchObject({ state: "open", revision: 2, card: { createdAt: later } });
    expect(cardOf(revise({}, { named: answered({ id: "buy", label: "Buy flour" }) })).saved).toMatchObject({ state: "open", revision: 2 });
  });
});

describe("the ids", () => {
  it("names the card to look up", () => {
    const writer = { role: "crewmate", scope: "shelf" } as const;
    expect(namedCardId("flour", writer)).toBe("card-shelf-flour");
    expect(namedCardId(" card-shop-a1 ", writer)).toBe("card-shop-a1");
    expect(namedCardId("flour", { role: "firstmate" })).toBe("card-fm-flour");
    for (const none of [undefined, " ", "Not An Id", "../up"]) expect(namedCardId(none, writer)).toBeUndefined();
  });

  it("takes no scope that would pass for the first mate's, or for a path", () => {
    for (const scope of ["fm", "a/b", "", undefined as never]) expect(() => createCard(crewmate({}, { writer: { scope } }))).toThrow(TypeError);
  });

  it("refuses a saved card that is not the one the call names", () => {
    const { saved } = cardOf(crewmate({ id: "flour" }));
    expect(() => createCard(crewmate({ id: "rice" }, { named: saved }))).toThrow(TypeError);
  });
});
