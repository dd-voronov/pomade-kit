// What the programs in a keeper's sessions hear about Pomade's theme: with the theme the owner told last, one
// answer a question, ahead of the terminal of record's own, attached or not; a report of a change to the program
// that asked, never to a shell; all of it across a keeper update. A keeper that was told nothing answers nothing,
// and one that does not know the message goes on as it is.

import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { connectKeeper, type KeeperClient } from "../node/keeper.js";
import { createLineDecoder, encodeLine, type TerminalTheme } from "../protocol/index.js";
import { ENTRY, FIXTURES, connect, keeperInProcess, keeperProcess, onCleanup, sleep, tmpDir, track, waitFor, type Connected } from "./test-helpers.js";
import { isPromptingShell } from "./proc.js";

const LIGHT: TerminalTheme = { base: "light", colours: ["#1f2933", "#ffffff", "#4fb8d8"] };
const DARK: TerminalTheme = { base: "dark", colours: ["#eeeeee", "#101418", "#4fb8d8"] };
const DARKER: TerminalTheme = { base: "dark", colours: ["#ffffff", "#000000", "#4fb8d8"] };
const TOLD_DARK = "\x1b[?997;1n";
const TOLD_LIGHT = "\x1b[?997;2n";
const DEVICE = "\x1b[?1;2c";

const heardAs = (hex: string): string => `rgb:${[1, 3, 5].map((i) => hex.slice(i, i + 2).repeat(2)).join("/")}`;
/** All that one round of questions is answered with, in order. */
const answers = (theme: TerminalTheme): string[] => [
  ...theme.colours.map((c, i) => `\x1b]${10 + i};${heardAs(c)}\x1b\\`),
  theme.base === "dark" ? TOLD_DARK : TOLD_LIGHT,
  "\x1b[?2031;1$y",
  DEVICE,
];

const LISTENER = join(FIXTURES, "theme-listener.cjs");
const lines = (file: string): unknown[] => {
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as unknown);
  } catch {
    return [];
  }
};
const heard = (log: string): unknown[] => lines(log).slice(1);
const hears = (log: string, want: string[]): Promise<true> =>
  waitFor(() => JSON.stringify(heard(log)) === JSON.stringify(want) || null, `${JSON.stringify(want)} in ${log}`, 10_000).catch(() => {
    expect(heard(log)).toEqual(want);
    return true as const;
  });

async function listen(k: KeeperClient, dir: string, id: string): Promise<string> {
  const log = join(dir, `${id}.heard`);
  await k.spawn({ id, title: id, argv: [process.execPath, LISTENER], cwd: dir, env: { THEME_LOG: log } });
  return log;
}

describe("programs in a session", () => {
  it("hear the theme told before they started, once a question, ahead of the device attributes, with no client attached", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const { k } = await connect(socketPath);
    expect(await k.setTheme(LIGHT)).toBe(true);
    const log = await listen(k, dir, "one");
    await hears(log, answers(LIGHT));
    await k.setTheme(DARK);
    await hears(log, [...answers(LIGHT), TOLD_DARK]);
    // Another dark theme, then the same again: no report, but the new colours when asked.
    await k.setTheme(DARKER);
    await k.setTheme(DARKER);
    k.input("one", "a");
    await hears(log, [...answers(LIGHT), TOLD_DARK, ...answers(DARKER)]);
  });

  it("hear nothing from a keeper that was told no theme, and of the theme once it is told", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const { k } = await connect(socketPath);
    const log = await listen(k, dir, "early");
    // What the keeper's own terminal says of a mode it does not know.
    await hears(log, ["\x1b[?2031;0$y", DEVICE]);
    await k.setTheme(LIGHT);
    await hears(log, ["\x1b[?2031;0$y", DEVICE, TOLD_LIGHT]);
  });

  it("a session started again under its id hears it afresh", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const c = await connect(socketPath);
    await c.k.setTheme(LIGHT);
    await hears(await listen(c.k, dir, "again"), answers(LIGHT));
    await c.k.watch();
    await c.k.stop("again");
    await waitFor(() => c.exitOf("again"), "the first to end");
    const second = join(dir, "second.heard");
    await c.k.spawn({ id: "again", title: "again", command: `sleep 0.2; exec "${process.execPath}" "${LISTENER}"`, cwd: dir, env: { THEME_LOG: second } });
    // Nobody asked in the new session yet: a change before the program starts is not reported.
    await c.k.setTheme(DARK);
    await hears(second, answers(DARK));
  });
});

/** An interactive shell in a session, a listener run in it and killed, and the theme turned: what comes to the shell. */
async function shellAfter(program: (log: string) => string, kill: boolean): Promise<void> {
  const { socketPath, dir } = await keeperInProcess();
  const { k, output }: Connected = await connect(socketPath);
  await k.setTheme(LIGHT);
  const log = join(dir, "dead.heard");
  await k.spawn({ id: "sh", title: "sh", argv: ["/bin/bash", "--norc", "--noprofile", "-i"], cwd: dir });
  await k.attach("sh");
  const prompts = (): number => output("sh").split("ready> ").length - 1;
  // Quoted so that the typed command does not read as the prompt.
  k.input("sh", "PS1='rea''dy> '\r");
  await waitFor(() => prompts() > 0, "the shell");
  const before = prompts();
  k.input("sh", `${program(log)}\r`);
  if (kill) {
    await hears(log, answers(LIGHT));
    process.kill(lines(log)[0] as number, "SIGKILL");
  }
  await waitFor(() => prompts() > before, "the shell's next prompt");
  // Time for the look at who asked.
  await sleep(300);
  const from = output("sh").length;
  await k.setTheme(DARK);
  await sleep(300);
  await k.setTheme(LIGHT);
  await sleep(300);
  // Typed on the same line, so anything there before it spoils the command.
  k.input("sh", "echo clean-$((20+1))\r");
  await waitFor(() => output("sh").slice(from).includes("clean-21"), "the typed command");
  expect(output("sh").slice(from)).not.toMatch(/997|;[12]n/);
}

describe("a shell never gets a report", () => {
  it("that a killed program had asked for", () => shellAfter((log) => `THEME_LOG='${log}' '${process.execPath}' '${LISTENER}'`, true));

  it("that something it printed itself had asked for", () => shellAfter(() => "printf '\\033[?2031h'", false));

  it.each(["-zsh", "/bin/zsh -l -i", "bash", "/bin/bash --norc --noprofile -i", "zsh --rcfile x -i", "/bin/sh"])("%s waits at a prompt", (args) => {
    expect(isPromptingShell(args)).toBe(true);
  });
  it.each(["/bin/bash ./wrapper.sh", "zsh -l -c claude", "zsh -ilc claude", "node cli.js -i", "claude", ""])("%s does not", (args) => {
    expect(isPromptingShell(args)).toBe(false);
  });
});

it("only the owner tells the theme, and only a whole one", async () => {
  const { socketPath } = await keeperInProcess();
  const viewer = await connect(socketPath, "viewer");
  await expect(viewer.k.setTheme(DARK)).rejects.toMatchObject({ code: "not-owner" });
  const owner = await connect(socketPath);
  await expect(owner.k.setTheme({ base: "dark", colours: ["#fff", "#000000", "red"] })).rejects.toMatchObject({ code: "bad-request" });
});

it("a keeper that does not know the message refuses it, and the connection goes on", async () => {
  const socketPath = join(tmpDir(), "old.sock");
  // An older keeper: every request it does not know is a `bad-request`.
  const server = createServer((sock) => {
    const decoder = createLineDecoder();
    sock.setEncoding("utf8");
    sock.on("data", (chunk: string) => {
      for (const m of decoder.push(chunk) as { type: string; rid?: string }[]) {
        if (m.type === "hello") sock.write(encodeLine({ type: "welcome", protocol: 1, app: "hello", keeper: { version: "old", pid: 1 } }));
        else if (m.type === "list") sock.write(encodeLine({ type: "result", rid: m.rid, value: [] }));
        else sock.write(encodeLine({ type: "error", rid: m.rid, code: "bad-request", message: "unknown message type" }));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  onCleanup(() => void server.close());
  const r = await connectKeeper({ socketPath, app: "hello", role: "owner" });
  if (r.status !== "connected") throw new Error(r.status);
  expect(await r.keeper.setTheme(DARK)).toBe(false);
  expect(await r.keeper.list()).toEqual([]);
  r.keeper.close();
});

it("a keeper update keeps the theme and who asked", { timeout: 60_000 }, async () => {
  const { socketPath, stateDir, dir } = await keeperProcess();
  const before = await connect(socketPath);
  await before.k.setTheme(DARK);
  const asked = await listen(before.k, dir, "asked");
  await hears(asked, answers(DARK));
  for (const s of await before.k.list()) track(stateDir, "session", s.pid);
  const oldPid = before.k.keeper.pid;
  await before.k.upgrade(ENTRY, ["v2"]);
  await waitFor(async () => {
    const r = await connectKeeper({ socketPath, app: "test", timeoutMs: 500 });
    if (r.status !== "connected") return false;
    r.keeper.close();
    track(stateDir, "keeper", r.keeper.keeper.pid);
    return r.keeper.keeper.pid !== oldPid;
  }, "the new keeper");
  const after = await connect(socketPath);
  after.k.input("asked", "a");
  await hears(asked, [...answers(DARK), ...answers(DARK)]);
  // The owner tells the theme on every connection: the same one is no change.
  await after.k.setTheme(DARK);
  await after.k.setTheme(LIGHT);
  await hears(asked, [...answers(DARK), ...answers(DARK), TOLD_LIGHT]);
});
