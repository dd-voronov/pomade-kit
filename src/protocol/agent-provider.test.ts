import { describe, expect, it } from "vitest";

import {
  AGENT_ICON_MAX_BYTES,
  checkReportAgentParams,
  checkReportSessionsParams,
  checkReportSessionsResult,
  checkSubscribe,
  mergeUsageQuarters,
  PROVIDER_READY_EVENT,
  PROVIDER_REPORT_AGENT_METHOD,
  PROVIDER_REPORT_SESSIONS_METHOD,
  REPORT_LABEL_MAX,
  REPORT_MESSAGE_MAX,
  REPORT_SESSIONS_MAX,
  USAGE_QUARTER_MS,
  usageQuarterAt,
  API_METHOD_RE,
  type OwnSession,
  type ProviderAgent,
  type ProviderSession,
  type UsageQuarter,
} from "./index.js";

const ID_RULE = "must be an id: 1 to 128 characters, no slashes, line breaks or surrounding blanks";
const FOLDER_RULE = '"folder" must be the name of a folder under "Agents/": 1 to 128 characters, no slashes';
const COUNT_RULE = "must be a whole number, 0 or more";
const TIME_RULE = 'must be an ISO 8601 time with its time zone, like "2026-03-02T09:30:00Z"';
const COST_RULE = "must be a number, 0 or more, or null when it is not known";
const LONG = `must be at most ${REPORT_LABEL_MAX} characters`;

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const agent: ProviderAgent = { id: "harbor", name: "Harbor", role: "Works on tasks", icon: SVG };

const Q = 1_969_380;
const tokens = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
const spent = [{ model: "sonnet", tokens, costUsd: 0.5 }];
const own: OwnSession = { title: "Look around", startedAt: "2026-03-02T09:00:00Z", lastActiveAt: "2026-03-02T10:00:00.250+02:00", usage: [] };
const fullOwn: OwnSession = {
  ...own,
  state: "needs-you",
  model: "sonnet",
  effort: "high",
  account: "acc/1 of two",
  agent: "claude",
  context: { used: 0, window: 200_000 },
  firstMessage: "Look.",
  lastMessage: "Done.\nTwo found.",
  usage: [{ quarter: Q, spent }, { quarter: Q + 1, spent: [] }],
};
const minimal: ProviderSession = {
  id: "s1",
  member: "mate:1",
  role: { id: "first-mate", label: "First mate", labelMany: "First mates" },
  place: { group: "g-tools" },
};
const full: ProviderSession = {
  ...minimal,
  id: "s2",
  task: { id: "quiz-3", label: "QUIZ-3", title: "Shuffle", closed: false },
  place: { project: "__workspace__" },
  startedBy: "s1",
  page: { screen: { screen: "bridge", key: "g-tools", route: "card/3" } },
  live: { state: "needs-you", cwd: "/ws/Projects/alpha", pids: [412, 977] },
  own: fullOwn,
};

/** One session checked alone: the session, or its refusal's message. */
function check(session: unknown): ProviderSession | string | undefined {
  const r = checkReportSessionsParams({ sessions: [session] });
  if (!r.ok) throw new Error(r.message);
  expect(r.value.sessions.length + r.value.refused.length).toBe(1);
  return r.value.sessions[0] ?? r.value.refused[0]?.message;
}
const checkOwn = (change: Record<string, unknown>) => check({ ...minimal, own: { ...own, ...change } });
const checkUsage = (usage: unknown) => checkOwn({ usage });
const checkSpend = (change: Record<string, unknown>) => checkUsage([{ quarter: Q, spent: [{ ...spent[0], ...change }] }]);

describe("names and limits", () => {
  it("the methods are broker method names", () => {
    expect([PROVIDER_REPORT_AGENT_METHOD, PROVIDER_REPORT_SESSIONS_METHOD]).toEqual(["provider.reportAgent", "provider.reportSessions"]);
    for (const m of [PROVIDER_REPORT_AGENT_METHOD, PROVIDER_REPORT_SESSIONS_METHOD]) expect(m).toMatch(API_METHOD_RE);
    expect(PROVIDER_READY_EVENT).toBe("pomade-agents:provider.ready");
    expect(checkSubscribe({ publish: [], subscribe: [PROVIDER_READY_EVENT] }, { name: PROVIDER_READY_EVENT })).toMatchObject({ ok: true });
  });
  it("the limits", () => {
    expect([REPORT_SESSIONS_MAX, AGENT_ICON_MAX_BYTES, REPORT_LABEL_MAX, REPORT_MESSAGE_MAX, USAGE_QUARTER_MS]).toEqual([200, 16384, 200, 16384, 900000]);
  });
});

describe("checkReportAgentParams", () => {
  it("takes an agent without and with a settings page and a folder of its own", () => {
    expect(checkReportAgentParams(agent)).toEqual({ ok: true, value: agent });
    const settings = { tab: { route: "settings" } };
    expect(checkReportAgentParams({ ...agent, settings })).toEqual({ ok: true, value: { ...agent, settings } });
    expect(checkReportAgentParams({ ...agent, folder: "Harbor-agent" })).toEqual({ ok: true, value: { ...agent, folder: "Harbor-agent" } });
    const r = checkReportAgentParams({ ...agent, settings: undefined, folder: undefined });
    expect(r.ok && Object.keys(r.value)).toEqual(["id", "name", "role", "icon"]);
  });

  it("trims texts, and blanks before the icon; drops unknown fields at every level", () => {
    const sent = { ...agent, name: " Harbor ", role: "\tWorks on tasks\n", icon: `\n  ${SVG}`, motto: "x", settings: { tab: { route: "s", x: 1 }, y: 1 } };
    expect(checkReportAgentParams(sent)).toEqual({ ok: true, value: { ...agent, settings: { tab: { route: "s" } } } });
  });

  it("an icon's limit is in UTF-8 bytes, after the trim", () => {
    const iconOf = (bytes: number) => `<svg>${"é".repeat((bytes - 6) / 2)} `;
    expect(checkReportAgentParams({ ...agent, icon: `   ${iconOf(AGENT_ICON_MAX_BYTES)}` }).ok).toBe(true);
    expect(checkReportAgentParams({ ...agent, icon: iconOf(AGENT_ICON_MAX_BYTES + 2) })).toEqual({ ok: false, message: '"icon" must be at most 16384 bytes' });
  });

  it("a label of the longest length passes, counted in characters", () => {
    expect(checkReportAgentParams({ ...agent, name: "🚀".repeat(REPORT_LABEL_MAX) }).ok).toBe(true);
  });

  it.each<[string, unknown, string]>([
    ["no params", undefined, "params must be an object"],
    ["null", null, "params must be an object"],
    ["a list", [agent], "params must be an object"],
    ["no id", { ...agent, id: undefined }, `"id" ${ID_RULE}`],
    ["an empty id", { ...agent, id: "" }, `"id" ${ID_RULE}`],
    ["an id with a slash", { ...agent, id: "a/b" }, `"id" ${ID_RULE}`],
    ["an id with a trailing blank", { ...agent, id: "a " }, `"id" ${ID_RULE}`],
    ["an id too long", { ...agent, id: "a".repeat(129) }, `"id" ${ID_RULE}`],
    ["no name", { ...agent, name: undefined }, '"name" must be a string'],
    ["a blank name", { ...agent, name: "  " }, '"name" must not be empty'],
    ["a name too long", { ...agent, name: "a".repeat(201) }, `"name" ${LONG}`],
    ["a role of two lines", { ...agent, role: "a\nb" }, '"role" must be one line'],
    ["a role object", { ...agent, role: { id: "x" } }, '"role" must be a string'],
    ["no icon", { ...agent, icon: undefined }, '"icon" must be SVG text'],
    ["an icon that is a path", { ...agent, icon: "icon.svg" }, '"icon" must be SVG text that starts with "<svg"'],
    ["an icon with an XML header", { ...agent, icon: `<?xml version="1.0"?>${SVG}` }, '"icon" must be SVG text that starts with "<svg"'],
    ["another element", { ...agent, icon: "<svgx/>" }, '"icon" must be SVG text that starts with "<svg"'],
    ["a settings string", { ...agent, settings: "settings" }, '"settings": a page must be an object'],
    ["a folder with its parent", { ...agent, folder: "Agents/Harbor-agent" }, FOLDER_RULE],
    ["a folder that is its parent", { ...agent, folder: ".." }, FOLDER_RULE],
    ["an empty folder", { ...agent, folder: "" }, FOLDER_RULE],
    ["settings null", { ...agent, settings: null }, '"settings": a page must be an object'],
  ])("refuses %s", (_what, params, message) => {
    expect(checkReportAgentParams(params)).toEqual({ ok: false, message });
  });
});

describe("checkReportSessionsParams: the call", () => {
  it.each([[undefined], [null], [{}], [{ sessions: {} }], [[minimal]]])("refuses %j whole", (params) => {
    expect(checkReportSessionsParams(params)).toEqual({ ok: false, message: "expected { sessions: [...] }" });
  });

  it("takes none, and the most; one more refuses the whole call", () => {
    const many = (n: number) => ({ sessions: Array.from({ length: n }, (_, i) => ({ ...minimal, id: `s${i}` })) });
    expect(checkReportSessionsParams({ sessions: [], extra: 1 })).toEqual({ ok: true, value: { sessions: [], refused: [] } });
    const most = checkReportSessionsParams(many(REPORT_SESSIONS_MAX));
    expect(most.ok && most.value.sessions.length).toBe(200);
    expect(checkReportSessionsParams(many(REPORT_SESSIONS_MAX + 1))).toEqual({ ok: false, message: '"sessions" takes at most 200 sessions, not 201' });
  });

  it("a bad session is refused alone, with its index and its id when readable; the others keep their order", () => {
    const r = checkReportSessionsParams({ sessions: [full, { ...minimal, id: "bad", member: "" }, null, { ...minimal, id: 7 }, minimal] });
    expect(r).toEqual({
      ok: true,
      value: {
        sessions: [full, minimal],
        refused: [
          { index: 1, id: "bad", message: `"member" ${ID_RULE}` },
          { index: 2, message: "a session must be an object" },
          { index: 3, message: `"id" ${ID_RULE}` },
        ],
      },
    });
    expect(r.ok && r.value.refused.map((x) => "id" in x)).toEqual([true, false, false]);
  });

  it("the same id twice: the first good one is taken, the later refused; a refused one does not count", () => {
    const later = { ...minimal, member: "mate:2" };
    expect(checkReportSessionsParams({ sessions: [{ ...minimal, place: {} }, minimal, later] })).toEqual({
      ok: true,
      value: {
        sessions: [minimal],
        refused: [
          { index: 0, id: "s1", message: '"place" must have "project" or "group", exactly one' },
          { index: 2, id: "s1", message: '"id" is the id of sessions[1] too: a call takes a session once' },
        ],
      },
    });
  });

  it("does not change what it was given", () => {
    const params = { sessions: [{ ...full, extra: 1 }] };
    const before = structuredClone(params);
    checkReportSessionsParams(params);
    expect(params).toEqual(before);
  });
});

describe("checkReportSessionsParams: a session", () => {
  it("takes the least and the most, and a checked one passes again unchanged", () => {
    for (const s of [minimal, full]) expect(check(s)).toStrictEqual(s);
  });

  it("optional fields that are undefined stay absent", () => {
    const blank = Object.fromEntries(["state", "model", "effort", "account", "agent", "context", "firstMessage", "lastMessage"].map((k) => [k, undefined]));
    expect(check({ ...minimal, task: undefined, startedBy: undefined, page: undefined, live: undefined, own: undefined })).toStrictEqual(minimal);
    expect(checkOwn(blank)).toStrictEqual({ ...minimal, own });
    expect(check({ ...minimal, place: { project: undefined, group: "g-tools" } })).toStrictEqual(minimal);
  });

  it("drops unknown fields at every level", () => {
    const x = { extra: 1 };
    expect(
      check({
        ...full,
        ...x,
        role: { ...full.role, ...x },
        task: { ...full.task, ...x },
        place: { ...full.place, ...x },
        page: { screen: { screen: "bridge", key: "g-tools", route: "card/3", ...x }, ...x },
        live: { ...full.live, ...x },
        own: {
          ...fullOwn,
          ...x,
          context: { ...fullOwn.context, ...x },
          usage: [
            { quarter: Q, ...x, spent: [{ ...spent[0], tokens: { ...tokens, ...x }, ...x }] },
            { quarter: Q + 1, spent: [], ...x },
          ],
        },
      }),
    ).toStrictEqual(full);
  });

  it("trims labels and titles; keeps Pomade's ids and the account as given", () => {
    const sent = { ...minimal, role: { id: "r", label: " One ", labelMany: " Many " }, task: { id: "t", label: " T-1 ", title: " Do ", closed: true }, place: { project: "a/b c" } };
    expect(check(sent)).toEqual({ ...sent, role: { id: "r", label: "One", labelMany: "Many" }, task: { id: "t", label: "T-1", title: "Do", closed: true } });
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["no id", { id: undefined }, `"id" ${ID_RULE}`],
    ["no member", { member: undefined }, `"member" ${ID_RULE}`],
    ["a member with a line break", { member: "a\nb" }, `"member" ${ID_RULE}`],
    ["no role", { role: undefined }, '"role" must be an object'],
    ["a role that is a word", { role: "crewmate" }, '"role" must be an object'],
    ["a role without an id", { role: { label: "A", labelMany: "As" } }, `"role.id" ${ID_RULE}`],
    ["a role without a label", { role: { id: "a", labelMany: "As" } }, '"role.label" must be a string'],
    ["a role without its plural", { role: { id: "a", label: "A" } }, '"role.labelMany" must be a string'],
    ["a task null", { task: null }, '"task" must be an object'],
    ["a task without an id", { task: { label: "T", closed: false } }, `"task.id" ${ID_RULE}`],
    ["a task without a label", { task: { id: "t", closed: false } }, '"task.label" must be a string'],
    ["a blank task title", { task: { id: "t", label: "T", title: " ", closed: false } }, '"task.title" must not be empty'],
    ["a long task title", { task: { id: "t", label: "T", title: "a".repeat(201), closed: false } }, `"task.title" ${LONG}`],
    ["a task without closed", { task: { id: "t", label: "T" } }, '"task.closed" must be true or false'],
    ["no place", { place: undefined }, '"place" must be an object'],
    ["a place with neither", { place: { team: "x" } }, '"place" must have "project" or "group", exactly one'],
    ["a place with both", { place: { project: "p", group: "g" } }, '"place" must have "project" or "group", exactly one'],
    ["a project null", { place: { project: null } }, '"place.project" must be a project id'],
    ["a blank group", { place: { group: " " } }, '"place.group" must be a group id'],
    ["startedBy null", { startedBy: null }, `"startedBy" ${ID_RULE}`],
    ["started by itself", { startedBy: "s1" }, '"startedBy" must be another session'],
    ["a page with neither key", { page: { panel: {} } }, '"page": a page must have exactly one of "tab" and "screen"'],
    ["a page's bad route", { page: { tab: { route: 1 } } }, '"page": "tab": "route" must be a string'],
    ["own null", { own: null }, '"own" must be an object'],
    ["own a flag", { own: true }, '"own" must be an object'],
  ])("refuses %s", (_what, change, message) => {
    expect(check({ ...minimal, ...change })).toBe(message);
  });
});

describe("checkReportSessionsParams: a session that runs now", () => {
  const checkLive = (live: unknown) => check({ ...minimal, live });

  it("is live with a transcript and without one; its folder and processes are optional", () => {
    for (const state of ["working", "needs-you", "idle"] as const) {
      expect(checkLive({ state })).toStrictEqual({ ...minimal, live: { state } });
      expect(check({ ...minimal, live: { state }, own })).toStrictEqual({ ...minimal, live: { state }, own });
    }
    expect(checkLive({ state: "idle", cwd: undefined, pids: undefined })).toStrictEqual({ ...minimal, live: { state: "idle" } });
    expect(checkLive({ state: "working", cwd: "/ws/a", pids: [2] })).toStrictEqual({ ...minimal, live: { state: "working", cwd: "/ws/a", pids: [2] } });
  });

  it("reads a state it does not know as working", () => {
    expect(checkLive({ state: "compacting", cwd: "/ws/a" })).toStrictEqual({ ...minimal, live: { state: "working", cwd: "/ws/a" } });
  });

  const STATE = '"live.state" must be one of working, needs-you, idle; a session that does not run has no "live"';
  const PIDS = '"live.pids" must be a list of process ids, whole numbers above 1';
  it.each<[string, unknown, string]>([
    ["null", null, '"live" must be an object'],
    ["a flag", true, '"live" must be an object'],
    ["no state", {}, STATE],
    ["a closed session", { state: "closed" }, STATE],
    ["a state that is no word", { state: 1 }, STATE],
    ["a relative folder", { state: "idle", cwd: "Projects/alpha" }, '"live.cwd" must be an absolute path'],
    ["a folder null", { state: "idle", cwd: null }, '"live.cwd" must be an absolute path'],
    ["one process", { state: "idle", pids: 412 }, PIDS],
    ["process 1, everyone's ancestor", { state: "idle", pids: [412, 1] }, PIDS],
    ["half a process", { state: "idle", pids: [2.5] }, PIDS],
  ])("refuses %s", (_what, live, message) => {
    expect(checkLive(live)).toBe(message);
  });
});

describe("checkReportSessionsParams: a session without a transcript", () => {
  it.each([["exited"], [""], [null], [3], [{}]])("reads the unknown state %j as none", (state) => {
    expect(checkOwn({ state })).toStrictEqual({ ...minimal, own });
  });

  it.each([["working"], ["needs-you"], ["idle"], ["closed"]])("keeps the state %s", (state) => {
    expect(checkOwn({ state })).toEqual({ ...minimal, own: { ...own, state } });
  });

  it("cuts a long message, never inside a character; a blank one is none", () => {
    const max = "a".repeat(REPORT_MESSAGE_MAX);
    const messages = (s: ProviderSession | string | undefined) => (typeof s === "object" ? [s.own?.firstMessage, s.own?.lastMessage] : s);
    expect(messages(checkOwn({ firstMessage: max, lastMessage: `${max}b` }))).toEqual([max, max]);
    expect(messages(checkOwn({ firstMessage: `${max.slice(1)}🚀`, lastMessage: `${max.slice(2)}🚀b` }))).toEqual([max.slice(1), `${max.slice(2)}🚀`]);
    expect(checkOwn({ firstMessage: "", lastMessage: " \n" })).toStrictEqual({ ...minimal, own });
  });

  it.each([["2026-03-02T09:00Z"], ["2026-03-02T09:00:00Z"], ["2026-03-02T09:00:00.123456Z"], ["2026-03-02T09:00:00-05:30"]])("takes the time %s", (startedAt) => {
    expect(checkOwn({ startedAt })).toEqual({ ...minimal, own: { ...own, startedAt } });
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["no title", { title: undefined }, '"own.title" must be a string'],
    ["a title of two lines", { title: "a\r\nb" }, '"own.title" must be one line'],
    ["a time in ms", { startedAt: 1_772_442_000_000 }, `"own.startedAt" ${TIME_RULE}`],
    ["a day alone", { startedAt: "2026-03-02" }, `"own.startedAt" ${TIME_RULE}`],
    ["a time without a zone", { lastActiveAt: "2026-03-02T09:00:00" }, `"own.lastActiveAt" ${TIME_RULE}`],
    ["a time that does not exist", { lastActiveAt: "2026-13-02T09:00:00Z" }, `"own.lastActiveAt" ${TIME_RULE}`],
    ["no last activity", { lastActiveAt: undefined }, `"own.lastActiveAt" ${TIME_RULE}`],
    ["a blank model", { model: " " }, '"own.model" must not be empty'],
    ["an effort number", { effort: 3 }, '"own.effort" must be a string'],
    ["a blank account", { account: "" }, '"own.account" must be an account id'],
    ["an agent with a slash", { agent: "a/b" }, `"own.agent" ${ID_RULE}`],
    ["context null", { context: null }, '"own.context" must be an object'],
    ["context without its window", { context: { used: 1 } }, `"own.context.window" ${COUNT_RULE}`],
    ["an empty window", { context: { used: 0, window: 0 } }, '"own.context.window" must be more than 0'],
    ["context used below 0", { context: { used: -1, window: 5 } }, `"own.context.used" ${COUNT_RULE}`],
    ["a message object", { firstMessage: {} }, '"own.firstMessage" must be a string'],
    ["a last message null", { lastMessage: null }, '"own.lastMessage" must be a string'],
    ["no usage", { usage: undefined }, '"own.usage" must be a list'],
    ["a quarter that is a number", { usage: [Q] }, '"own.usage[0]" must be an object'],
    ["a quarter without its number", { usage: [{ spent }] }, `"own.usage[0].quarter" ${COUNT_RULE}`],
    ["half a quarter", { usage: [{ quarter: Q + 0.5, spent }] }, `"own.usage[0].quarter" ${COUNT_RULE}`],
    ["a quarter below 0", { usage: [{ quarter: -1, spent }] }, `"own.usage[0].quarter" ${COUNT_RULE}`],
    ["no spent", { usage: [{ quarter: Q, spent }, { quarter: Q + 1 }] }, '"own.usage[1].spent" must be a list'],
    ["a quarter twice", { usage: [{ quarter: Q, spent }, { quarter: Q, spent: [] }] }, `"own.usage[1].quarter" names quarter ${Q} a second time`],
    ["a spend that is a number", { usage: [{ quarter: Q, spent: [1] }] }, '"own.usage[0].spent[0]" must be an object'],
    ["a model twice in a quarter", { usage: [{ quarter: Q, spent: [spent[0], { ...spent[0], model: " sonnet" }] }] }, '"own.usage[0].spent[1].model" names "sonnet" a second time in one quarter'],
  ])("refuses %s", (_what, change, message) => {
    expect(checkOwn(change)).toBe(message);
  });

  it("one model in two quarters is fine", () => {
    const usage = [{ quarter: Q, spent }, { quarter: Q + 1, spent }];
    expect(checkUsage(usage)).toEqual({ ...minimal, own: { ...own, usage } });
  });

  it("a time in seconds or milliseconds is no quarter", () => {
    const now = Date.parse("2026-03-02T09:00:00Z");
    for (const quarter of [now, now / 1000, 10_000_000]) {
      expect(checkUsage([{ quarter, spent }])).toBe('"own.usage[0].quarter" must be a quarter of an hour counted from the UTC epoch, floor(ms / 900000), not a time in seconds or milliseconds');
    }
    expect(checkUsage([{ quarter: 9_999_999, spent }])).toBeTypeOf("object");
  });

  it.each(["input", "output", "cacheRead", "cacheWrite"])("needs %s tokens as a whole number", (key) => {
    for (const v of [undefined, null, -1, 1.5, "3", Number.NaN, 2 ** 53]) {
      expect(checkSpend({ tokens: { ...tokens, [key]: v } })).toBe(`"own.usage[0].spent[0].tokens.${key}" ${COUNT_RULE}`);
    }
  });

  it("needs a model, tokens and a cost, null when unknown", () => {
    expect(checkSpend({ model: undefined })).toBe('"own.usage[0].spent[0].model" must be a string');
    expect(checkSpend({ tokens: undefined })).toBe('"own.usage[0].spent[0].tokens" must be an object');
    for (const costUsd of [undefined, -0.1, "1", Number.NaN, Number.POSITIVE_INFINITY]) expect(checkSpend({ costUsd })).toBe(`"own.usage[0].spent[0].costUsd" ${COST_RULE}`);
    for (const costUsd of [null, 0, 1.25]) expect(checkSpend({ costUsd })).toBeTypeOf("object");
  });
});

describe("usageQuarterAt", () => {
  it("counts quarters of an hour from the UTC epoch", () => {
    expect([0, 899_999, 900_000, Date.parse("2026-03-02T09:14:59.999Z"), Date.parse("2026-03-02T09:15:00Z")].map(usageQuarterAt)).toEqual([0, 0, 1, 1_969_380, 1_969_381]);
  });
});

describe("mergeUsageQuarters", () => {
  const q = (quarter: number, output: number): UsageQuarter => ({ quarter, spent: [{ model: "m", tokens: { ...tokens, output }, costUsd: null }] });

  it("replaces the quarters named, keeps the others, oldest first", () => {
    expect(mergeUsageQuarters([q(3, 1), q(1, 1)], [q(4, 2), q(3, 2)])).toEqual([q(1, 1), q(3, 2), q(4, 2)]);
  });
  it("a quarter named with nothing spent is emptied, not left out", () => {
    expect(mergeUsageQuarters([q(1, 1)], [{ quarter: 1, spent: [] }])).toEqual([{ quarter: 1, spent: [] }]);
  });
  it("no quarters leave the known ones; the same report again changes nothing; the inputs stay", () => {
    const known = [q(2, 1), q(1, 1)];
    const report = [q(2, 5)];
    expect(mergeUsageQuarters([], [])).toEqual([]);
    expect(mergeUsageQuarters(known, [])).toEqual([q(1, 1), q(2, 1)]);
    const once = mergeUsageQuarters(known, report);
    expect(mergeUsageQuarters(once, report)).toEqual(once);
    expect([known, report]).toEqual([[q(2, 1), q(1, 1)], [q(2, 5)]]);
  });
});

describe("checkReportSessionsResult", () => {
  it("keeps well-formed refusals with only their fields; an unreadable id is left out", () => {
    const answer = { refused: [{ index: 0, id: "s1", message: "a", extra: 1 }, { index: 3, message: "b" }, { index: 4, id: 7, message: "c" }], extra: 1 };
    expect(checkReportSessionsResult(answer)).toStrictEqual([{ index: 0, id: "s1", message: "a" }, { index: 3, message: "b" }, { index: 4, message: "c" }]);
    expect(checkReportSessionsResult({ refused: [] })).toEqual([]);
  });
  it.each([[null], ["x"], [{ index: -1, message: "a" }], [{ index: 0.5, message: "a" }], [{ message: "a" }], [{ index: 0 }]])("drops the malformed refusal %j", (entry) => {
    expect(checkReportSessionsResult({ refused: [entry, { index: 1, message: "ok" }] })).toEqual([{ index: 1, message: "ok" }]);
  });
  it.each([[undefined], [null], [{}], [{ refused: {} }], [[]]])("a malformed answer is no answer: %j", (answer) => {
    expect(checkReportSessionsResult(answer)).toBeNull();
  });
  it("takes the refusals the check of the call gives", () => {
    const r = checkReportSessionsParams({ sessions: [null, { ...minimal, own: 1 }] });
    if (!r.ok) throw new Error(r.message);
    expect(checkReportSessionsResult({ refused: r.value.refused })).toEqual(r.value.refused);
  });
});
