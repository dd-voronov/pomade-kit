// How an agent run ended, from its keeper session's exit and what the app typed before it.

import type { SessionExit } from "../protocol/attach.js";

/** An agent run's end. `reason`: why it failed, in words; `null` when it did not. */
export interface AgentRunEnd {
  state: "done" | "failed" | "stopped-by-you";
  reason: string | null;
}

/** What the app knows of a run as its session ends. */
export interface AgentExitFacts {
  /** The exit command is typed, and not void since (`onBackground(true)`, `onWorksAgain("prompt")`). */
  exitSent: boolean;
  /** The agent answered it with its background-work question, and has not left that question since. */
  backgroundAsked: boolean;
}

/**
 * An agent run's end. Once its turn was done and the exit command typed, the agent's exit — or the
 * app's stop, when it did not exit within `AGENT_EXIT_WAIT_MS` — is **done**; a stop while its
 * background-work question was still up is **failed**. An end before the exit command is **failed**, an
 * exit with status 0 included. `exit`: the session's, or `null` when the keeper no longer holds the
 * session. `app`: the app's name, for the reasons that say who ended the agent.
 */
export function agentEnd(exit: SessionExit | null, { exitSent, backgroundAsked }: AgentExitFacts, app: string): AgentRunEnd {
  const failed = (reason: string): AgentRunEnd => ({ state: "failed", reason });
  const done: AgentRunEnd = { state: "done", reason: null };
  if (exit === null) return failed("its session is gone");
  switch (exit.reason) {
    case "exited":
      return exitSent ? done : failed("the agent exited before its turn was done");
    case "stopped":
      if (!exitSent) return failed(`stopped by ${app}`);
      return backgroundAsked ? failed(`the agent still had background work when ${app} ended it`) : done;
    case "stopped-by-you":
      return { state: "stopped-by-you", reason: null };
    case "crashed":
      return failed(exit.signal !== null ? `the agent was ended by ${exit.signal}` : `the agent exited with status ${exit.code ?? "unknown"}`);
    case "time-limit":
      return failed("stopped: time limit");
    case "lost-in-keeper-crash":
      return failed("lost in a keeper crash");
  }
}

/** Whether the agent answered in the session whose turn ended, as the Agents app's
 *  `sessions.lastMessage` says: a message (`answered`), none (`none` — an API error such as "Not
 *  logged in" ends a turn with none), or it could not be asked (`unknown`). */
export type TurnAnswer = "answered" | "none" | "unknown";

/** Why an agent run whose turn ended without an answer failed. */
export const NO_ANSWER_REASON = "the agent's turn ended without an answer";

/** An agent run's end once its answer is known: a run `agentEnd` read as done whose agent never
 *  answered is **failed**, `NO_ANSWER_REASON`; an unknown answer leaves it as it was. */
export function answeredEnd(end: AgentRunEnd, answer: TurnAnswer): AgentRunEnd {
  return end.state === "done" && answer === "none" ? { state: "failed", reason: NO_ANSWER_REASON } : end;
}

/** Where a run's last lines end in its output log (bytes); `null` for the log's end. A run that failed
 *  because its turn ended without an answer shows the agent's screen at the turn's end, which says why
 *  — the log as long as it was when the exit command was typed (`exitLogBytes`; `null` when unknown) —
 *  not the agent's goodbye to that command. */
export function lastLinesEnd(end: AgentRunEnd, exitLogBytes: number | null): number | null {
  return end.state === "failed" && end.reason === NO_ANSWER_REASON ? exitLogBytes : null;
}
