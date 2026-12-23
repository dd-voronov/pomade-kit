// A test provider: an invented app that runs agents and reports them to the agents app, for the tests
// of the app that serves `provider.reportAgent` and `provider.reportSessions`. Its calls go through the
// fake host's broker, as another app's do (`fake.callApi`). Everything it reports is fixed by its
// options: no clock, no random ids.

import {
  checkReportSessionsResult,
  PROVIDER_REPORT_AGENT_METHOD,
  PROVIDER_REPORT_SESSIONS_METHOD,
  usageQuarterAt,
  type JsonValue,
  type ModelSpend,
  type OwnSession,
  type ProviderAgent,
  type ProviderSession,
  type RefusedSession,
  type ReportSessionsParams,
  type SessionTask,
} from "../protocol/index.js";
import type { FakeHost } from "./fake-host.js";

export interface TestProviderOptions {
  /** The app id the reports come from. Default `"harbor"`. */
  appId?: string;
  /** The project the crewmate and the lookout work in. Default `"alpha"`. */
  projectId?: string;
  /** The group of the first mate. Default `"tools"`. */
  groupId?: string;
  /** When the lookout's session started, in ms since the UTC epoch; the other times follow from it.
   *  Default 2026-03-02T09:00:00Z. */
  startedAt?: number;
  /** Session ids, to match transcripts a test has. Defaults `harbor-mate-1`, `harbor-mate-2`,
   *  `harbor-crew-1`, `harbor-lookout-1`. */
  sessionIds?: Partial<TestProviderSessionIds>;
  /** The folder the crewmate works in while it is live: absolute. Default `/fake/workspace/Projects/alpha`. */
  cwd?: string;
  /** The crewmate's root processes. Default `[424242]`, above every process id macOS gives. */
  pids?: number[];
}

export interface TestProviderSessionIds {
  firstMate: string;
  /** The first mate's session after its id changed. */
  firstMateRenewed: string;
  crewmate: string;
  lookout: string;
}

/** What the test provider reports, one step after another: each is the `sessions` of one call. */
export interface TestProviderReports {
  /** A chain of three, all live: the first mate started the crewmate, the crewmate started the lookout.
   *  The first mate is idle and changes no folder; the crewmate works in one, with its processes; both
   *  have a transcript. The lookout has a role no app knows and no transcript (`own`). */
  started: ProviderSession[];
  /** The first mate's session has another id: the new one is live, the old one no longer. Both are the
   *  same `member`, and its crewmate still works. */
  firstMateRenewed: ProviderSession[];
  /** The crewmate's task is closed and its session has ended. The lookout is over: its report names its last quarter again,
   *  with more spent, and one new quarter. */
  taskClosed: ProviderSession[];
  /** The task is open again, and the crewmate works. */
  taskReopened: ProviderSession[];
}

type Broker = Pick<FakeHost, "callApi">;

export interface TestProvider {
  appId: string;
  sessionIds: TestProviderSessionIds;
  /** Has an icon and no settings page. */
  agent: ProviderAgent;
  reports: TestProviderReports;
  /** Call `provider.reportAgent` on the app under test, by default with `agent`. */
  reportAgent(fake: Broker, agent?: ProviderAgent): Promise<JsonValue>;
  /** Call `provider.reportSessions` on the app under test; resolves with what it refused, and throws
   *  when its answer is malformed. */
  reportSessions(fake: Broker, sessions: ProviderSession[]): Promise<RefusedSession[]>;
}

const MINUTE = 60_000;

const spend = (model: string, scale: number, costUsd: number | null): ModelSpend => ({
  model,
  tokens: { input: 100 * scale, output: 40 * scale, cacheRead: 900 * scale, cacheWrite: 60 * scale },
  costUsd,
});

/** The session as it is reported once it no longer runs. */
function ended({ live: _live, ...session }: ProviderSession): ProviderSession {
  return session;
}

/** The shapes are plain JSON; an interface has no index signature to say so. */
const asJson = (value: ProviderAgent | ReportSessionsParams): JsonValue => value as unknown as JsonValue;

/** A provider with one agent and a short story of three members, for an app's tests. */
export function createTestProvider(options: TestProviderOptions = {}): TestProvider {
  const { appId = "harbor", projectId = "alpha", groupId = "tools", startedAt = Date.UTC(2026, 2, 2, 9), cwd = "/fake/workspace/Projects/alpha", pids = [424_242] } = options;
  const sessionIds: TestProviderSessionIds = {
    firstMate: "harbor-mate-1",
    firstMateRenewed: "harbor-mate-2",
    crewmate: "harbor-crew-1",
    lookout: "harbor-lookout-1",
    ...options.sessionIds,
  };
  const at = (minutes: number): string => new Date(startedAt + minutes * MINUTE).toISOString();
  const quarter = (minutes: number): number => usageQuarterAt(startedAt + minutes * MINUTE);

  const agent: ProviderAgent = {
    id: "harbor-crew",
    name: "Harbor",
    role: "Works on tasks in small crews",
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor"/></svg>',
  };
  const firstMate: ProviderSession = {
    id: sessionIds.firstMate,
    member: "first-mate:1",
    role: { id: "first-mate", label: "First mate", labelMany: "First mates" },
    place: { group: groupId },
    page: { screen: { screen: "bridge", key: groupId } },
    live: { state: "idle" },
  };
  const task: SessionTask = { id: "quiz-3", label: "QUIZ-3", title: "Shuffle the answers", closed: false };
  const crewmate: ProviderSession = {
    id: sessionIds.crewmate,
    member: "crewmate:quiz-3",
    role: { id: "crewmate", label: "Crewmate", labelMany: "Crewmates" },
    task,
    place: { project: projectId },
    startedBy: sessionIds.firstMate,
    page: { tab: { route: "task/quiz-3", key: "quiz-3", title: "QUIZ-3" } },
    live: { state: "working", cwd, pids },
  };
  const own: OwnSession = {
    title: "Look for repeated questions",
    startedAt: at(0),
    lastActiveAt: at(50),
    state: "working",
    model: "sonnet",
    effort: "high",
    context: { used: 42_000, window: 200_000 },
    firstMessage: "Find the questions that repeat.",
    lastMessage: "Two found so far.",
    usage: [
      { quarter: quarter(0), spent: [spend("sonnet", 10, 0.12), spend("haiku", 5, 0.01)] },
      { quarter: quarter(15), spent: [] },
      { quarter: quarter(45), spent: [spend("sonnet", 4, null)] },
    ],
  };
  const lookout: ProviderSession = {
    id: sessionIds.lookout,
    member: "lookout:1",
    role: { id: "lookout", label: "Lookout", labelMany: "Lookouts" },
    place: { project: projectId },
    startedBy: sessionIds.crewmate,
    live: { state: "working" },
    own,
  };
  const lookoutOver: ProviderSession = {
    ...ended(lookout),
    own: {
      ...own,
      lastActiveAt: at(65),
      state: "closed",
      lastMessage: "Three questions repeat.",
      usage: [
        { quarter: quarter(45), spent: [spend("sonnet", 6, 0.07)] },
        { quarter: quarter(60), spent: [spend("sonnet", 2, 0.02)] },
      ],
    },
  };

  return {
    appId,
    sessionIds,
    agent,
    reports: {
      started: [firstMate, crewmate, lookout],
      firstMateRenewed: [ended(firstMate), { ...firstMate, id: sessionIds.firstMateRenewed }],
      taskClosed: [{ ...ended(crewmate), task: { ...task, closed: true } }, lookoutOver],
      taskReopened: [crewmate],
    },
    reportAgent: (fake, reported = agent) => fake.callApi(PROVIDER_REPORT_AGENT_METHOD, asJson(reported), { from: appId }),
    async reportSessions(fake, sessions) {
      const answer = await fake.callApi(PROVIDER_REPORT_SESSIONS_METHOD, asJson({ sessions }), { from: appId });
      const refused = checkReportSessionsResult(answer);
      if (!refused) throw new Error(`${PROVIDER_REPORT_SESSIONS_METHOD} must answer { refused: [...] }, not ${JSON.stringify(answer)}`);
      return refused;
    },
  };
}
