// How a run ended: the matrix of the session's exit against whether the exit command was typed, the
// answer's say, and where the run's last lines end.

import { describe, expect, it } from "vitest";

import type { ExitReason, SessionExit } from "../protocol/index.js";
import { agentEnd, answeredEnd, lastLinesEnd, NO_ANSWER_REASON, type AgentRunEnd } from "./end.js";

const exit = (reason: ExitReason, code: number | null = null, signal: string | null = null): SessionExit => ({ code, signal, reason, at: 1 });
const BEFORE = { exitSent: false, backgroundAsked: false };
const TYPED = { exitSent: true, backgroundAsked: false };
const ASKED = { exitSent: true, backgroundAsked: true };
const DONE: AgentRunEnd = { state: "done", reason: null };
const BY_YOU: AgentRunEnd = { state: "stopped-by-you", reason: null };
const failed = (reason: string): AgentRunEnd => ({ state: "failed", reason });

describe("agentEnd", () => {
  it.each([
    ["exited", exit("exited", 0), failed("the agent exited before its turn was done"), DONE, DONE],
    ["stopped by the app", exit("stopped", null, "SIGTERM"), failed("stopped by QuizLab"), DONE, failed("the agent still had background work when QuizLab ended it")],
    ["crashed, a status", exit("crashed", 2), failed("the agent exited with status 2"), failed("the agent exited with status 2"), failed("the agent exited with status 2")],
    ["crashed, a signal", exit("crashed", null, "SIGKILL"), failed("the agent was ended by SIGKILL"), failed("the agent was ended by SIGKILL"), failed("the agent was ended by SIGKILL")],
    ["stopped by the person", exit("stopped-by-you", 130), BY_YOU, BY_YOU, BY_YOU],
    ["time limit", exit("time-limit"), failed("stopped: time limit"), failed("stopped: time limit"), failed("stopped: time limit")],
    ["lost", exit("lost-in-keeper-crash"), failed("lost in a keeper crash"), failed("lost in a keeper crash"), failed("lost in a keeper crash")],
    ["no session", null, failed("its session is gone"), failed("its session is gone"), failed("its session is gone")],
  ])("%s: before the exit command, after it, at its background-work question", (_name, ended, before, typed, asked) => {
    expect(agentEnd(ended, BEFORE, "QuizLab")).toEqual(before);
    expect(agentEnd(ended, TYPED, "QuizLab")).toEqual(typed);
    expect(agentEnd(ended, ASKED, "QuizLab")).toEqual(asked);
  });
});

describe("answeredEnd", () => {
  it("fails a done run whose agent never answered; an unknown answer or any other end stays as it was", () => {
    expect(answeredEnd(DONE, "none")).toEqual(failed(NO_ANSWER_REASON));
    expect(answeredEnd(DONE, "answered")).toEqual(DONE);
    expect(answeredEnd(DONE, "unknown")).toEqual(DONE);
    expect(answeredEnd(failed("lost in a keeper crash"), "none")).toEqual(failed("lost in a keeper crash"));
    expect(answeredEnd(BY_YOU, "none")).toEqual(BY_YOU);
  });
});

describe("lastLinesEnd", () => {
  it("is where the exit command was typed for a run failed for no answer; the log's end for any other", () => {
    expect(lastLinesEnd(failed(NO_ANSWER_REASON), 640)).toBe(640);
    expect(lastLinesEnd(failed(NO_ANSWER_REASON), null)).toBeNull();
    expect(lastLinesEnd(DONE, 640)).toBeNull();
    expect(lastLinesEnd(failed("the agent exited before its turn was done"), 640)).toBeNull();
    expect(lastLinesEnd(BY_YOU, 640)).toBeNull();
  });
});
