// The ported checks: for every refusal a card it refuses, and beside it the nearest card that passes.
// The cases follow upstream's own (cardLint.test.ts); the words come from the ported code.

import { describe, expect, it } from "vitest";

import { cardChoiceQuestions, type CardLintContext, lintCardShape, lintCrewmateCard, lintFirstmateCard, recommendedAnswers } from "./index.js";
import {
  ANYTHING_ELSE_TAKEN_WORDS,
  closedTaskChoiceRefusal,
  COMPLETION_PICTURES_REFUSAL,
  crewmateOwesCompletionRefusal,
  ESCAPED_BODY_REFUSAL,
  NOTE_NAMES_TASK_REFUSAL,
  PASSWORD_FIELD_REFUSAL,
  PREANSWERED_WORDS,
  steerNotAnswerRefusal,
  unknownRelatedRefusal,
  UNMARKED_SKIP_WORDS,
  untaggedNewMarkRefusal,
  WRITE_IN_GAP_WORDS,
} from "./ported/core/pi/cardLint.js";
import type { EmittedCard } from "./ported/core/pi/cardTool.js";

const MERGE = { kind: "merge", after: "close" } as const;
const PAIR: EmittedCard["actions"] = [
  { id: "merge", label: "Merge PR", default: true, effect: MERGE },
  { id: "discard", label: "Discard", danger: true, effect: { kind: "settle", mode: "discard" } },
];
const CHOICE: EmittedCard["actions"] = [
  { id: "later", label: "Not now" },
  { id: "approve", label: "Approve", default: true },
];
const PICTURE = '<img src="a.png" alt="the view">';

const note = (over: Partial<EmittedCard> = {}): EmittedCard => ({ title: "Pantry report", body: "<p>Flour lasts two weeks.</p>", actions: [], ...over });
const decision = (over: Partial<EmittedCard> = {}): EmittedCard => ({ ...note({ actions: CHOICE }), ...over });
const asking = (body: string): EmittedCard => decision({ body: `<p>Settle the weekly report.</p>${body}` });
const choices = (count: number): EmittedCard["actions"] =>
  Array.from({ length: count }, (_, i) => ({ id: `choice-${i + 1}`, label: `Choice ${i + 1}`, ...(i === 0 ? { default: true } : {}) }));

const radio = ({ marks = " data-inf-recommended", writeIn = true, fieldset = "" } = {}): string =>
  `<fieldset${fieldset}><legend>Who reads it?</legend><label><input type="radio" name="who" value="all"${marks}> Everyone</label>` +
  `<label><input type="radio" name="who" value="me"> Only me</label>` +
  `${writeIn ? '<label><input type="radio" name="who" value="other" data-inf-write-in> Something else</label>' : ""}</fieldset>`;
const select = (options: string, attributes = ""): string => `<select name="often"${attributes}>${options}</select>`;
const CHOOSE = '<option value="">Choose</option>';
const OTHER = '<option value="other" data-inf-write-in>Something else</option>';
const figure = (width: number, size: number): string =>
  `<figure><svg viewBox="0 0 ${width} 200" width="100%"><text style="font-size:${size}px">Label</text></svg></figure>`;

describe("lintCardShape", () => {
  it.each<[string, EmittedCard, string]>([
    ["a host effect", decision({ actions: [{ id: "retry", label: "Retry", default: true, effect: { kind: "host", op: "retry-firstmate" } as never }] }), "carries a host effect"],
    ["a merge id without the effect", decision({ actions: [{ id: "merge-pr7", label: "Go", default: true }] }), "reads like a merge but carries no merge effect"],
    ["a merge label without the effect", decision({ actions: [{ id: "go", label: "Merge it now", default: true }] }), "reads like a merge but carries no merge effect"],
    ["a password field", note({ body: '<input type="password" name="key">' }), PASSWORD_FIELD_REFUSAL],
    ["a scripted password field", note({ body: '<figure><script>i.setAttribute("type","password")</script></figure>' }), PASSWORD_FIELD_REFUSAL],
    ["one action", decision({ actions: choices(1) }), "this one gives 1 (choice-1); add the other choice"],
    ["four actions", decision({ actions: choices(4) }), "this one gives 4 (choice-1, choice-2, choice-3, choice-4); keep the 2 or 3"],
    ["no default", decision({ actions: choices(2).map(({ id, label }) => ({ id, label })) }), "set default true on exactly one action"],
    ["two defaults", decision({ actions: choices(2).map((action) => ({ ...action, default: true })) }), "this one marks 2 (choice-1, choice-2)"],
    ["a control named as the app's own field", asking('<textarea name="anything_else"></textarea>'), ANYTHING_ELSE_TAKEN_WORDS],
    ["a staged setting of that name", asking('<script>inf.stage("anything_else", "{}")</script>'), ANYTHING_ELSE_TAKEN_WORDS],
    ["a part reference written otherwise", note({ body: '<script data-inf-part="map">x</script>' }), "is not a part reference the app fills"],
    ["the app's own part", note({ body: '<script data-inf-part="stage"></script>' }), "is the app's own part"],
    ["a part nobody ships", note({ body: '<script data-inf-part="globe"></script>' }), "names no part the app ships"],
    ["figure text drawn too small", note({ body: figure(1000, 11) }), "would draw at 8.3 px"],
    ["an escaped body", note({ body: "&lt;p&gt;Flour lasts.&lt;/p&gt;" }), ESCAPED_BODY_REFUSAL],
    ["a required radio already picked", asking(radio({ marks: " required checked" })), `the required question "who" ${PREANSWERED_WORDS} ("all" is checked)`],
    ["a required select that opens on a value", asking(select(`<option value="weekly">Weekly</option>${OTHER}`, " required")), `the required question "often" ${PREANSWERED_WORDS} ("weekly" is selected)`],
    ["a radio question with no other row", asking(radio({ writeIn: false })), `the question "who" ${WRITE_IN_GAP_WORDS}`],
    ["a select with no other row", asking(select(`${CHOOSE}<option value="weekly" data-inf-recommended>Weekly</option>`)), `the question "often" ${WRITE_IN_GAP_WORDS}`],
    [
      "a checkbox question with no other row",
      asking('<input type="checkbox" name="parts" value="a"><input type="checkbox" name="parts" value="b">'),
      `the question "parts" ${WRITE_IN_GAP_WORDS}`,
    ],
    ["a question that may be skipped and marks nothing", asking(radio({ marks: "" })), `the question "who" ${UNMARKED_SKIP_WORDS}`],
  ])("refuses %s", (_name, card, words) => {
    expect(lintCardShape(card)).toContain(words);
    // Both writers' checks hold the shape.
    expect(lintCrewmateCard(card)).toContain(words);
    expect(lintFirstmateCard(card, { resolveCardId: (id) => id })).toContain(words);
  });

  it("refuses a tradeoff chart with no row for what the code does now", () => {
    const chart = (rows: string): string =>
      '<fieldset><legend>Which?</legend><label><input type="radio" name="via" value="now" data-inf-current> Keep all</label>' +
      '<label><input type="radio" name="via" value="few" data-inf-recommended> Keep few</label>' +
      '<label><input type="radio" name="via" value="other" data-inf-write-in> Something else</label>' +
      `<table data-inf-tradeoff><tr><th></th><th>Safety</th><th>Speed</th></tr>${rows}</table></fieldset>`;
    const row = (option: string): string =>
      `<tr data-inf-option="${option}"><th>Keep</th><td data-inf-level="high">safe</td><td data-inf-level="low">slow</td></tr>`;
    expect(lintCardShape(asking(chart(row("few"))))).toContain("has no row for what the code does now");
    expect(lintCardShape(asking(chart(row("few") + row("now"))))).toBeUndefined();
  });

  it.each<[string, EmittedCard]>([
    ["a note", note()],
    ["two actions", decision()],
    ["three actions", decision({ actions: choices(3) })],
    ["the app's Review carefully beside three", decision({ actions: [...choices(3), { id: "careful", label: "Review", care: "reviewed" }] })],
    ["a word like merge inside another", decision({ actions: [{ id: "landing-page", label: "Open the landing page", default: true }, { id: "no", label: "No" }] })],
    ["a password field shown as code", note({ body: '<code>&lt;input type="password"&gt;</code><p>x</p>' })],
    ["the app field's name on a note", note({ body: '<textarea name="anything_else"></textarea>' })],
    ["figure text at the floor", note({ body: figure(750, 11) })],
    ["an escaped tag inside real markup", note({ body: "<p>Use &lt;details&gt;.</p>" })],
    ["questions with a mark and a way out", asking(radio() + select(`${CHOOSE}<option value="weekly" data-inf-recommended>Weekly</option>${OTHER}`))],
    ["options that are the only answers", asking(radio({ writeIn: false, fieldset: " data-inf-options-only" }))],
    ["a required question left unpicked", asking(radio({ marks: " required" }))],
    ["a lone checkbox", asking('<input type="checkbox" name="tell" value="yes">')],
    ["a note's own questions", note({ body: radio({ marks: " required checked", writeIn: false }) })],
  ])("passes %s", (_name, card) => {
    expect(lintCardShape(card)).toBeUndefined();
  });
});

describe("lintCrewmateCard", () => {
  const story = ({ before = PICTURE, after = PICTURE } = {}): string =>
    `<h3>Why</h3><p>x</p><h3>What changed</h3><p>x</p><h3>Before</h3>${before}<h3>After</h3>${after}`;
  const merge = (body: string): EmittedCard => note({ body, actions: PAIR });
  const marked = `<figure data-inf-new>${PICTURE}</figure>`;

  it.each(["Why", "What changed", "Before", "After"])("refuses a merge card without the %s heading", (heading) => {
    expect(lintCrewmateCard(merge(story().replace(`<h3>${heading}</h3>`, "")))).toContain(`missing the "${heading}" heading in order`);
  });

  it("refuses headings out of order", () => {
    expect(lintCrewmateCard(merge(`<h3>What changed</h3>${story().replace("<h3>What changed</h3>", "")}`))).toContain('"What changed" heading');
  });

  it.each([
    ["no picture under After", story({ after: "" })],
    ["an unmarked After picture with none before", story({ before: "" })],
    ["an empty reason", story({ before: "", after: "<p data-inf-no-picture> </p>" })],
  ])("refuses %s", (_name, body) => {
    expect(lintCrewmateCard(merge(body))).toBe(COMPLETION_PICTURES_REFUSAL);
    expect(lintCrewmateCard(merge(body), { rigor: "standard" })).toBe(COMPLETION_PICTURES_REFUSAL);
    expect(lintCrewmateCard(merge(body), { rigor: "quick" })).toBeUndefined();
  });

  it.each([
    ["pictures in both", story()],
    ["a new view", story({ before: "", after: marked })],
    ["a stated reason", story({ before: "", after: "<p data-inf-no-picture>Only a log line changed.</p>" })],
  ])("passes %s", (_name, body) => {
    expect(lintCrewmateCard(merge(body))).toBeUndefined();
  });

  it.each(["img", "svg", "canvas"])("refuses the New mark on the %s itself, on a note too", (element) => {
    expect(lintCrewmateCard(note({ body: `<figure><${element} data-inf-new></${element}></figure>` }))).toBe(untaggedNewMarkRefusal(element));
  });

  it("takes the newer outline only for a saved story", () => {
    const body = "<h3>Why</h3><h3>What changed</h3><h3>Before and after</h3><h3>Checked</h3>";
    expect(lintCrewmateCard(merge(body), { tieredStory: true })).toBeUndefined();
    expect(lintCrewmateCard(merge(body))).toContain('"Before" heading');
    expect(lintCrewmateCard(merge(body.replace("<h3>Checked</h3>", "")), { tieredStory: true })).toContain('"Checked" heading');
  });
});

describe("lintFirstmateCard", () => {
  const facts = (over: Partial<CardLintContext> = {}): CardLintContext => ({ resolveCardId: (id) => `card-fm-${id}`, ...over });
  const crew = { id: "card-t58-3", title: "Shelf is ready" };
  const carded = { openCrewmateCard: (task: string) => (task === "t58" ? crew : undefined) };

  it.each<[string, EmittedCard, Partial<CardLintContext>, string]>([
    ["an unknown task", decision({ taskId: "nope" }), { taskExists: () => false }, 'unknown task_id "nope"'],
    ["a note that names a task as its own", note({ taskId: "t1" }), {}, NOTE_NAMES_TASK_REFUSAL],
    ["an unknown related task", note({ relatedTaskIds: ["T-9"] }), { taskResolves: () => false }, unknownRelatedRefusal("T-9")],
    ["a choice on a closed task", decision({ taskId: "t1" }), { taskClosed: () => true }, closedTaskChoiceRefusal("t1")],
    [
      "opening a task's browser",
      decision({ actions: [{ id: "open", label: "Open", default: true, effect: { kind: "open", target: "browser" } }, { id: "no", label: "No" }] }),
      {},
      "opens a task's browser",
    ],
    ["a card beside the crewmate's", decision({ taskId: "t58" }), carded, steerNotAnswerRefusal("t58", crew)],
    ["a note beside the crewmate's", note({ relatedTaskIds: ["t58"] }), carded, steerNotAnswerRefusal("t58", crew)],
    ["the same while a typed message waits", note({ relatedTaskIds: ["t58"] }), { ...carded, readTypedMessage: () => true }, steerNotAnswerRefusal("t58", crew, true)],
    ["answering, with no typed message", note({ relatedTaskIds: ["t58"], answering: true }), carded, steerNotAnswerRefusal("t58", crew)],
    ["a merge with no task", decision({ actions: PAIR }), {}, "must pass task_id"],
    ["a merge its crewmate owes", decision({ taskId: "t1", actions: PAIR }), { crewmateOwesCompletion: () => true }, crewmateOwesCompletionRefusal("t1")],
  ])("refuses %s", (_name, card, over, words) => {
    expect(lintFirstmateCard(card, facts(over))).toContain(words);
  });

  it.each<[string, EmittedCard, Partial<CardLintContext>]>([
    ["facts nobody can tell", decision({ taskId: "nope", relatedTaskIds: ["T-9"] }), {}],
    ["a review's findings on its task", note({ taskId: "t1", reviewTaskId: "r1" }), {}],
    ["a revision of a card already on the task", note({ id: "a", taskId: "t1" }), { openCardOnTask: (card) => card === "card-fm-a" }],
    ["an answer to a typed message", note({ relatedTaskIds: ["t58"], answering: true }), { ...carded, readTypedMessage: () => true }],
    ["a revision of its own card beside the crewmate's", note({ id: "a", relatedTaskIds: ["t58"] }), { ...carded, isOpenFirstmateCard: (card) => card === "card-fm-a" }],
    ["a merge card, with no outline asked", decision({ taskId: "t1", actions: PAIR }), { crewmateOwesCompletion: () => false }],
  ])("passes %s", (_name, card, over) => {
    expect(lintFirstmateCard(card, facts(over))).toBeUndefined();
  });
});

describe("a card's questions", () => {
  it("lists every choice question with its values, without the write-in", () => {
    expect(cardChoiceQuestions(`${radio()}${select(`${CHOOSE}<option>Weekly</option>${OTHER}`)}<input name="title">`)).toEqual([
      { name: "who", legend: "Who reads it?", values: ["all", "me"] },
      { name: "often", legend: "", values: ["Weekly"] },
    ]);
  });

  it("gives what a skip would send: the mark over the pick, and a field's prefill", () => {
    const body = `${radio()}${select(`${CHOOSE}<option value="w" data-inf-recommended>Weekly</option>`)}<input name="name" value="Pantry">`;
    expect(recommendedAnswers(body)).toEqual([
      { name: "who", values: ["all"], labels: ["Everyone"], changed: false },
      { name: "often", values: ["w"], labels: ["Weekly"], changed: false },
      { name: "name", values: ["Pantry"], changed: false },
    ]);
  });

  it("gives none when a required question proposes nothing, and passes over an optional one", () => {
    expect(recommendedAnswers(radio({ marks: " required" }))).toBeUndefined();
    expect(recommendedAnswers('<input type="checkbox" name="tell" value="yes">')).toEqual([]);
  });
});
