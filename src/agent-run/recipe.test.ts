// The README's recipe ("Run an agent in the keeper") against a real keeper process and a stand-in
// agent: started, checked, spawned, followed; its turn's end answered with the exit command; its end
// read; the keeper ended. And again with the backend gone in the middle. The built library must load
// without node-pty.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ENTRY, FIXTURES, TEST_ENV, connect, isAliveForTest, killKeepers, onCleanup, requireFreshDist, sleep, tmpDir, track, waitFor } from "../keeper/test-helpers.js";
import { endKeeper, startKeeper, type KeeperClient } from "../node/index.js";
import type { SessionExit } from "../protocol/index.js";
import { agentArgv, agentEnd, checkKeychain, createAgentTurns, loginShell, type AgentExitFacts, type AgentTurns } from "./index.js";

const STAND_IN = fileURLToPath(new URL("./fixtures/stand-in-agent.cjs", import.meta.url));
const KEY = "a-key";
const SESSION = "run:notes:1";

interface Bench {
  dir: string;
  socketPath: string;
  pid: number;
  k: KeeperClient;
  /** What the app keeps of the run: it outlives the backend. */
  run: AgentExitFacts & { worked: boolean };
  told: string[];
  /** How often a screen without a prompt was told. */
  promptless(): number;
  follow(options?: { worked?: boolean }): AgentTurns;
  finishTurn(): void;
  ended(): Promise<SessionExit>;
}

/** The recipe up to a running agent. */
async function bench(env: Record<string, string> = {}): Promise<Bench> {
  requireFreshDist();
  const dir = tmpDir();
  const socketPath = join(dir, "k.sock");
  const stateDir = join(dir, "state");
  onCleanup(() => killKeepers(stateDir));
  const started = await startKeeper({ entry: ENTRY, socketPath, app: "hello", env: { ...TEST_ENV, POMADE_APP_ID: "hello", KEEPER_TEST_STATE: stateDir, KEEPER_TEST_KEY: KEY } });
  if (started.status !== "running") throw new Error(started.reason);
  track(stateDir, "keeper", started.pid);
  const { k } = await connect(socketPath, "owner", KEY);
  expect(await checkKeychain(k, { command: "exit 0" })).toEqual({ status: "reachable" });
  const line = `'${process.execPath}' '${STAND_IN}' '${dir}'`;
  // HOME is the test's folder: the login shell reads nobody's profile.
  const info = await k.spawn({ id: SESSION, title: "Sort the notes", argv: agentArgv(loginShell(TEST_ENV), line), cwd: dir, background: false, env: { HOME: dir, ...env } });
  track(stateDir, "session", info.pid);
  const run = { exitSent: false, backgroundAsked: false, worked: false };
  const told: string[] = [];
  let promptless = 0;
  return {
    dir,
    socketPath,
    pid: started.pid,
    k,
    run,
    told,
    promptless: () => promptless,
    follow(options) {
      const turns = createAgentTurns({ socketPath, app: "hello" });
      onCleanup(() => turns.close());
      turns.watch(
        SESSION,
        "claude",
        {
          onWorking() {
            told.push("working");
            run.worked = true;
          },
          onTurnDone() {
            told.push("done");
            run.exitSent = true;
            run.backgroundAsked = false;
            turns.type(SESSION, "/exit");
          },
          onWaiting(prompt) {
            if (prompt === null) promptless++;
            else told.push(`wait:${prompt}`);
          },
          onPromptLines: () => undefined,
          onBackground(going) {
            told.push(going ? "background" : "back to work");
            if (going) run.exitSent = run.backgroundAsked = false;
          },
          onBackgroundQuestion() {
            told.push("question");
            run.backgroundAsked = true;
            turns.press(SESSION, "\x1b");
          },
          onWorksAgain: (by) => told.push(`works again: ${by}`),
        },
        options,
      );
      return turns;
    },
    finishTurn: () => writeFileSync(join(dir, "finish"), ""),
    ended: () => waitFor(async () => (await k.list()).find((info) => info.id === SESSION)?.exit, "the agent to end"),
  };
}

describe("an agent run in a real keeper", { timeout: 60_000 }, () => {
  it("works, is done, takes the exit command and ends; then the keeper is ended", async () => {
    const b = await bench();
    const turns = b.follow();
    await waitFor(() => b.run.worked, "the agent to work");
    await sleep(700);
    expect(b.told).toEqual(["working"]);
    b.finishTurn();
    const exit = await b.ended();
    expect(b.told).toEqual(["working", "done"]);
    expect(agentEnd(exit, b.run, "QuizLab")).toEqual({ state: "done", reason: null });
    turns.unwatch(SESSION);
    expect(turns.watched()).toEqual([]);
    await b.k.forget(SESSION);
    expect(await endKeeper({ socketPath: b.socketPath, app: "hello", key: KEY })).toEqual({ status: "ended", pid: b.pid });
    expect(isAliveForTest(b.pid)).toBe(false);
  });

  it("a turn that ended while no backend followed it is done for the next one, told that the agent worked — and only then", async () => {
    const b = await bench();
    const first = b.follow();
    await waitFor(() => b.run.worked, "the agent to work");
    first.close();
    b.finishTurn();
    await sleep(300);
    b.told.length = 0;
    // Not told that it worked, the backend takes the idle agent for one that has not started.
    const read = b.promptless();
    const unaware = b.follow();
    await waitFor(() => b.promptless() > read, "the screen to be read");
    await sleep(900);
    expect(b.told).toEqual([]);
    unaware.close();
    b.follow({ worked: b.run.worked });
    const exit = await b.ended();
    expect(b.told).toEqual(["done"]);
    expect(agentEnd(exit, b.run, "QuizLab")).toEqual({ state: "done", reason: null });
  });

  it("the background-work question declined as the work ends: the agent's own turn is seen, and the run ends", async () => {
    const b = await bench({ ASKS: "1" });
    b.follow();
    await waitFor(() => b.run.worked, "the agent to work");
    b.finishTurn();
    const exit = await b.ended();
    expect(b.told).toEqual(["working", "done", "question", "background", "back to work", "done"]);
    expect(agentEnd(exit, b.run, "QuizLab")).toEqual({ state: "done", reason: null });
  });

  it("an agent stopped at its empty prompt leaves that screen behind: following the ended session tells nothing", async () => {
    const b = await bench();
    const first = b.follow();
    await waitFor(() => b.run.worked, "the agent to work");
    first.close();
    b.finishTurn();
    await sleep(300);
    await b.k.stop(SESSION, { graceMs: 0 });
    await b.ended();
    b.told.length = 0;
    b.follow({ worked: true });
    await sleep(1200);
    expect(b.told).toEqual([]);
  });
});

describe("the built entries", () => {
  /** Import a built entry in a fresh Node: the URL of every module it loads, node-pty refused. */
  const loaded = (entry: string): string[] => {
    requireFreshDist();
    const script = `
      import { registerHooks } from "node:module";
      const urls = new Set();
      registerHooks({ resolve(name, context, next) {
        if (/^node-pty(\\/|$)/.test(name)) throw new Error("resolved " + name);
        const found = next(name, context);
        urls.add(found.url);
        return found;
      } });
      await import(${JSON.stringify(resolve(FIXTURES, "../../..", "dist", entry, "index.js"))});
      console.log(JSON.stringify([...urls]));`;
    return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" })) as string[];
  };
  const PTY = expect.stringMatching(/\/dist\/keeper\/pty\.js$/) as string;
  const HEADLESS = expect.stringMatching(/\/@xterm\/headless\//) as string;

  it("pomade-kit/agent-run loads without node-pty and without the keeper's module that needs it", () => {
    const urls = loaded("agent-run");
    expect(urls).toContainEqual(HEADLESS);
    expect(urls).not.toContainEqual(PTY);
    // The keeper asks for node-pty at its first session, by that module: the measure finds it there.
    expect(loaded("keeper")).toContainEqual(PTY);
  });

  it("pomade-kit/node loads neither the headless terminal nor that module", () => {
    const urls = loaded("node");
    expect(urls).not.toContainEqual(HEADLESS);
    expect(urls).not.toContainEqual(PTY);
  });
});
