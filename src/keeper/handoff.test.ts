// Keepers as processes (the built library): an update hands the PTYs to a new keeper with no byte
// lost or doubled under a flood; sessions, screens, window titles and exit reasons survive it; a
// session exiting during it is adopted as exited with its whole log; a failed update
// leaves the old keeper serving; a dead keeper's sessions end at once and the next keeper reports them,
// killing what outlived it;
// `followSession` and `startKeeper`.

import fs, { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import type { SessionExit } from "../protocol/index.js";
import { connectKeeper, followSession, startKeeper } from "../node/keeper.js";
import { runKeeper } from "./keeper.js";
import {
  ENTRY,
  FIXTURES,
  TEST_ENV,
  connect,
  groupMembers,
  isAliveForTest,
  keeperInProcess,
  keeperProcess,
  killKeepers,
  onCleanup,
  openFifos,
  openPtys,
  requireFreshDist,
  sleep,
  tmpDir,
  track,
  waitFor,
} from "./test-helpers.js";

const readOr = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

async function upgradeTo(socketPath: string, stateDir: string, version: string, entry = ENTRY): Promise<number> {
  const before = await connect(socketPath);
  const oldPid = before.k.keeper.pid;
  await before.k.upgrade(entry, [version]);
  const pid = await waitFor(async () => {
    const r = await connectKeeper({ socketPath, app: "test", timeoutMs: 500 });
    if (r.status !== "connected") return 0;
    r.keeper.close();
    return r.keeper.keeper.pid !== oldPid ? r.keeper.keeper.pid : 0;
  }, "the new keeper");
  track(stateDir, "keeper", pid);
  return pid;
}

/** The lines of a counting flood: 1, 2, 3, … — the gaps and repeats in them. Lines end in CR LF,
 *  and the PTY's own output processing now and then adds a second CR under a flood (macOS): the
 *  CRs are the terminal's, not the program's bytes, so any number of them ends a line. */
function countingProblems(text: string): { last: number; gaps: number; repeats: number } {
  const lines = text.split(/\r*\n/).filter((l) => /^\d+$/.test(l));
  lines.pop(); // the program was stopped mid-line
  let prev = 0;
  let gaps = 0;
  let repeats = 0;
  for (const l of lines) {
    if (!/^\d+$/.test(l)) continue;
    const n = Number(l);
    if (n === prev + 1) prev = n;
    else if (n <= prev) repeats++;
    else {
      gaps++;
      prev = n;
    }
  }
  return { last: prev, gaps, repeats };
}

describe("keeper update (fd hand-off)", { timeout: 30_000 }, () => {
  it("hands the sessions to a new keeper twice under a flood: no byte lost or doubled, in the log or at the client", async () => {
    const { socketPath, stateDir, dir } = await keeperProcess({ KEEPER_TEST_RING: String(256 * 1024 * 1024) });
    const owner = await connect(socketPath);
    const log = join(dir, "flood.log");
    // The flood starts once the follower is attached: its snapshot is then empty and the client's
    // stream has to hold every line from 1.
    const flood = "read go; exec /usr/bin/awk 'BEGIN { for (i = 1; ; i++) print i }'";
    const s = await owner.k.spawn({ id: "flood", title: "flood", argv: ["/bin/sh", "-c", flood], cwd: dir, log });
    track(stateDir, "session", s.pid);
    let seen = "";
    let snapshots = 0;
    const follower = followSession(
      { socketPath, app: "pomade", session: "flood", minDelayMs: 20 },
      {
        onSnapshot: () => snapshots++,
        onDelta: (d) => (seen += d),
        onOutput: (d) => (seen += d),
      },
    );
    await waitFor(() => follower.state.kind === "attached", "the follower to attach");
    owner.k.input("flood", "\r");
    await sleep(400);
    await upgradeTo(socketPath, stateDir, "v2");
    await sleep(400);
    await upgradeTo(socketPath, stateDir, "v3");
    await waitFor(() => follower.state.kind === "attached", "the follower to reattach");
    await sleep(400);
    const owner3 = await connect(socketPath);
    await owner3.k.stop("flood");
    await waitFor(async () => (await owner3.k.list())[0]?.state === "exited", "the flood to stop");
    follower.close();

    const fromLog = countingProblems(readFileSync(log, "utf8"));
    expect(fromLog.last).toBeGreaterThan(10000);
    expect(fromLog).toMatchObject({ gaps: 0, repeats: 0 });
    // The follower attached once (snapshot), then resumed twice from what it had seen (delta).
    expect(snapshots).toBe(1);
    const fromClient = countingProblems(seen);
    expect(fromClient).toMatchObject({ gaps: 0, repeats: 0 });
    expect(fromClient.last).toBeGreaterThan(fromLog.last - 100000);
  });

  it("adopted sessions keep their screen, input, resize and exit reasons", async () => {
    const { socketPath, stateDir, dir } = await keeperProcess();
    const owner = await connect(socketPath);
    const spawn = async (id: string, command: string): Promise<void> => {
      const s = await owner.k.spawn({ id, title: id, command, cwd: dir, cols: 80, rows: 24 });
      track(stateDir, "session", s.pid);
    };
    await spawn("echo", "echo before-update; while read l; do echo \"got:$l\"; done");
    await spawn("winch", "trap 'echo \"size $(stty size)\"' WINCH; while :; do sleep 0.1; done");
    await spawn("ctrlc", "sleep 60");
    await spawn("killed", "echo $$ > killed.pid; exec sleep 60");
    await spawn("clean", "read l; exit 0");
    await owner.k.update("echo", { status: "Waiting for you" });
    await sleep(500);
    const oldPid = owner.k.keeper.pid;
    await upgradeTo(socketPath, stateDir, "v2");
    await waitFor(() => !isAliveForTest(oldPid), "the old keeper to exit");

    const c = await connect(socketPath, "viewer");
    const listed = await c.k.list();
    expect(listed.map((x) => x.state)).toEqual(["running", "running", "running", "running", "running"]);
    expect(listed.map((x) => x.status)).toEqual(["Waiting for you", null, null, null, null]);
    for (const id of ["echo", "winch", "ctrlc", "killed", "clean"]) await c.k.attach(id);
    const snap = c.events.find((e) => e.type === "snapshot" && e.session === "echo");
    expect(snap && "data" in snap ? snap.data : "").toContain("before-update");
    c.k.input("echo", "after\r");
    await waitFor(() => c.output("echo").includes("got:after"), "input on an adopted session");
    c.k.resize("winch", 100, 30);
    await waitFor(() => c.output("winch").includes("size 30 100"), "resize on an adopted session");

    c.k.input("ctrlc", "\x03");
    const killedPid = Number(readFileSync(join(dir, "killed.pid"), "utf8").trim());
    process.kill(killedPid, "SIGKILL");
    c.k.input("clean", "x\r");
    const exits = await waitFor(() => {
      const all = ["ctrlc", "killed", "clean"].map((id) => c.exitOf(id));
      return all.every(Boolean) ? (all as SessionExit[]) : null;
    }, "three exits");
    expect(exits[0]).toMatchObject({ reason: "stopped-by-you", code: 130 });
    expect(exits[1]).toMatchObject({ reason: "crashed", code: 137, signal: "SIGKILL" });
    expect(exits[2]).toMatchObject({ reason: "exited", code: 0 });
  });

  it("an adopted session keeps the window title its program set", async () => {
    const { socketPath, stateDir, dir } = await keeperProcess();
    const owner = await connect(socketPath);
    // The program sets its title on a key, once the viewer is attached: the title then comes as output.
    const s = await owner.k.spawn({ id: "titled", title: "titled", command: "read go; printf '\\033]2;Nora build\\007ready\\n'; sleep 60", cwd: dir });
    track(stateDir, "session", s.pid);
    const before = await connect(socketPath, "viewer");
    await before.k.attach("titled");
    owner.k.input("titled", "go\r");
    await waitFor(() => /\x1b\]2;Nora build\x07ready/.test(before.output("titled")), "the program to set its title");
    await upgradeTo(socketPath, stateDir, "v2");

    const c = await connect(socketPath, "viewer");
    await c.k.attach("titled");
    const snap = c.events.find((e) => e.type === "snapshot" && e.session === "titled");
    const data = snap && "data" in snap ? snap.data : "";
    expect(data).toContain("ready");
    expect(data).toMatch(/\x1b\]2;Nora build\x07$/);
  });

  it("a session exiting while its log is still being written is adopted as exited, with every byte in its log", async () => {
    requireFreshDist();
    const dir = tmpDir();
    const socketPath = join(dir, "k.sock");
    const stateDir = join(dir, "state");
    onCleanup(() => killKeepers(stateDir));
    // Every log write takes a while: the program's exit is announced only once its log is complete.
    const slow = <A extends unknown[]>(real: (...a: A) => void) =>
      (...args: A): void => {
        const cb = args[args.length - 1] as (...r: unknown[]) => void;
        (real as (...a: unknown[]) => void)(...args.slice(0, -1), (...r: unknown[]) => setTimeout(() => cb(...r), 1500));
      };
    const [realWrite, realWritev] = [fs.write.bind(fs), fs.writev.bind(fs)];
    const write = vi.spyOn(fs, "write").mockImplementation(slow(realWrite) as typeof fs.write);
    const writev = vi.spyOn(fs, "writev").mockImplementation(slow(realWritev) as typeof fs.writev);
    onCleanup(() => {
      write.mockRestore();
      writev.mockRestore();
    });
    // The old keeper runs in this process; leaving it is where its unwritten log bytes would be lost.
    const atExit: { log?: string } = {};
    const log = join(dir, "last.log");
    const ptysBefore = openPtys(process.pid);
    await keeperInProcess(
      {
        env: { ...TEST_ENV, POMADE_APP_ID: "hello", POMADE_KEEPER_SOCKET: socketPath, KEEPER_TEST_STATE: stateDir },
        exit: () => {
          atExit.log = readFileSync(log, "utf8");
        },
      },
      dir,
    );
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "last", title: "last", command: "seq 1 2000; echo the-last-line; exit 3", cwd: dir, log });
    track(stateDir, "session", s.pid);
    await waitFor(() => existsSync(join(stateDir, "status", "last")), "the program to exit");
    await sleep(200);
    expect((await owner.k.list())[0]).toMatchObject({ id: "last", state: "running" });
    await upgradeTo(socketPath, stateDir, "v2");
    const leftLog = await waitFor(() => atExit.log, "the old keeper to leave");

    expect(leftLog).toContain("the-last-line");
    expect(leftLog.split(/\r*\n/).filter((l) => /^\d+$/.test(l))).toHaveLength(2000);
    const c = await connect(socketPath, "viewer");
    expect(await c.k.list()).toMatchObject([{ id: "last", state: "exited", exit: { code: 3, reason: "crashed" } }]);
    // The old keeper (this process) kept no PTY of the session that ended during the hand-off.
    expect(openPtys(process.pid)).toBe(ptysBefore);
  });

  it("the old keeper closes its copies of the PTYs it handed over: only the new keeper holds a live session's PTY", async () => {
    requireFreshDist();
    const dir = tmpDir();
    const socketPath = join(dir, "k.sock");
    const stateDir = join(dir, "state");
    onCleanup(() => killKeepers(stateDir));
    const before = openPtys(process.pid);
    // The old keeper runs in this process and stays alive after the hand-off: its own fds show.
    const left = { done: false };
    await keeperInProcess(
      {
        env: { ...TEST_ENV, POMADE_APP_ID: "hello", POMADE_KEEPER_SOCKET: socketPath, KEEPER_TEST_STATE: stateDir },
        exit: () => {
          left.done = true;
        },
      },
      dir,
    );
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "live", title: "live", command: "sleep 30", cwd: dir });
    track(stateDir, "session", s.pid);
    expect(openPtys(process.pid)).toBe(before + 1);
    const newPid = await upgradeTo(socketPath, stateDir, "v2");
    await waitFor(() => left.done, "the old keeper to leave");
    expect(openPtys(process.pid)).toBe(before);
    expect(openPtys(newPid)).toBe(1);
  });

  it("a hand-off carries each live session's one PTY and one lifeline: the old keeper held one of each per live session, the new one does, and none once they end", async () => {
    const { socketPath, stateDir, dir } = await keeperProcess();
    const owner = await connect(socketPath);
    const oldPid = owner.k.keeper.pid;
    for (let i = 0; i < 5; i++) {
      await owner.k.spawn({ id: "job", title: "job", command: "echo ran", cwd: dir });
      await waitFor(async () => (await owner.k.list())[0]?.state === "exited", `run ${i} to end`);
    }
    for (const id of ["a", "b"]) {
      const s = await owner.k.spawn({ id, title: id, command: "read l; echo \"bye $l\"", cwd: dir });
      track(stateDir, "session", s.pid);
    }
    expect(openPtys(oldPid)).toBe(2);
    expect(readdirSync(join(stateDir, "lifelines")).sort()).toEqual(["a", "b"]);
    const newPid = await upgradeTo(socketPath, stateDir, "v2");
    await waitFor(() => !isAliveForTest(oldPid), "the old keeper to exit");
    expect(openPtys(newPid)).toBe(2);
    expect(openFifos(newPid)).toBe(2);
    const c = await connect(socketPath);
    c.k.input("a", "x\r");
    await waitFor(async () => (await c.k.list()).find((x) => x.id === "a")?.state === "exited", "a to end in the new keeper");
    expect(openPtys(newPid)).toBe(1);
    c.k.input("b", "y\r");
    await waitFor(async () => (await c.k.list()).find((x) => x.id === "b")?.state === "exited", "b to end in the new keeper");
    expect(openPtys(newPid)).toBe(0);
    expect(openFifos(newPid)).toBe(0);
    expect(readdirSync(join(stateDir, "lifelines"))).toEqual([]);
  });

  it("an update whose new keeper never answers leaves the old keeper serving the same sessions", async () => {
    const { socketPath, stateDir, dir } = await keeperProcess();
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "svc", title: "svc", command: "while read l; do echo \"got:$l\"; done", cwd: dir });
    track(stateDir, "session", s.pid);
    const pid = owner.k.keeper.pid;
    await owner.k.upgrade(join(FIXTURES, "broken-entry.mjs"));
    const back = await waitFor(async () => {
      const r = await connectKeeper({ socketPath, app: "test", timeoutMs: 500 });
      if (r.status !== "connected") return null;
      r.keeper.close();
      return r.keeper.keeper.pid;
    }, "the keeper to serve again");
    expect(back).toBe(pid);
    const c = await connect(socketPath, "viewer");
    await c.k.attach("svc");
    c.k.input("svc", "still\r");
    await waitFor(() => c.output("svc").includes("got:still"), "the session to answer");
  });
});

describe("keeper crash", { timeout: 30_000 }, () => {
  it("a killed keeper takes its sessions down; the next keeper reports them lost-in-keeper-crash", async () => {
    const dir = tmpDir();
    const first = await keeperProcess({}, dir);
    const owner = await connect(first.socketPath);
    const s = await owner.k.spawn({ id: "svc", title: "Coda web", command: "echo up > up; exec sleep 60", cwd: dir });
    track(first.stateDir, "session", s.pid);
    await waitFor(() => readOr(join(dir, "up")), "the program to run");
    process.kill(first.child.pid ?? 0, "SIGKILL");
    await waitFor(() => !isAliveForTest(s.pid ?? 0), "the session to end with its keeper", 3000);
    await keeperProcess({}, dir);
    const c = await connect(first.socketPath, "viewer");
    expect(await c.k.list()).toMatchObject([{ id: "svc", title: "Coda web", state: "exited", exit: { reason: "lost-in-keeper-crash" } }]);
  });

  // Programs that never read their terminal: only the hang-up signal ends them.
  const programs: Record<string, string[]> = {
    sleep: ["/bin/sleep", "60"],
    loop: ["/bin/sh", "-c", "while :; do sleep 0.2; done"],
    node: [process.execPath, "-e", "setInterval(() => {}, 1000)"],
  };
  it.each([
    { signal: "SIGTERM", updated: false },
    { signal: "SIGKILL", updated: false },
    { signal: "SIGTERM", updated: true },
    { signal: "SIGKILL", updated: true },
  ] as const)("a keeper ended by $signal ends sleep, a shell loop and node at once, with no next keeper (after an update: $updated)", async ({ signal, updated }) => {
    const dir = tmpDir();
    const { socketPath, stateDir, child } = await keeperProcess({}, dir);
    const pids = new Map<string, number>();
    const spawnAll = async (prefix: string): Promise<void> => {
      const owner = await connect(socketPath);
      for (const [name, argv] of Object.entries(programs)) {
        const s = await owner.k.spawn({ id: `${prefix}-${name}`, title: name, argv, cwd: dir });
        track(stateDir, "session", s.pid);
        pids.set(s.id, s.pid ?? 0);
      }
    };
    await spawnAll("first");
    let keeper = child.pid ?? 0;
    if (updated) {
      await sleep(300);
      const next = await upgradeTo(socketPath, stateDir, "v2");
      await waitFor(() => !isAliveForTest(keeper), "the old keeper to exit");
      keeper = next;
      await spawnAll("second");
    }
    await sleep(500);
    const running = (): string[] => [...pids].filter(([, pid]) => groupMembers(pid).length > 0).map(([id]) => id);
    expect(running()).toEqual([...pids.keys()]);
    process.kill(keeper, signal);
    await waitFor(() => running().length === 0, "every session to end with its keeper", 5000);

    await keeperProcess({}, dir);
    const c = await connect(socketPath, "viewer");
    const listed = await c.k.list();
    expect(listed.map((s) => s.id).sort()).toEqual([...pids.keys()].sort());
    for (const s of listed) expect(s).toMatchObject({ state: "exited", exit: { reason: "lost-in-keeper-crash", code: 129, signal: null } });
  });

  it("an interactive shell and the job in its foreground, in groups of their own, end with the keeper", async () => {
    const dir = tmpDir();
    const { socketPath, stateDir, child } = await keeperProcess({}, dir);
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "sh", title: "sh", argv: ["/bin/zsh", "-f", "-i"], cwd: dir });
    track(stateDir, "session", s.pid);
    owner.k.input("sh", "echo $$ > shell.pid; /bin/sh -c 'echo $$ > job.pid; exec sleep 60'\r");
    const pids = await waitFor(() => {
      const both = ["shell.pid", "job.pid"].map((f) => Number(readOr(join(dir, f)).trim()));
      return both.every((p) => p > 0) ? both : null;
    }, "the shell's job");
    for (const pid of pids) track(stateDir, "session", pid);
    expect(pids.map((p) => groupMembers(p).length)).toEqual([1, 1]);
    process.kill(child.pid ?? 0, "SIGKILL");
    await waitFor(() => [s.pid ?? 0, ...pids].every((p) => !isAliveForTest(p)), "the shell and its job to end", 3000);
  });

  it("a keeper taking over from an older one, which hands over no lifelines, gives its new sessions one", async () => {
    const dir = tmpDir();
    const file = join(dir, "handoff.json");
    writeFileSync(file, JSON.stringify({ from: 1, sessions: [] }));
    const { socketPath, stateDir, child } = await keeperProcess({ POMADE_KEEPER_HANDOFF: file }, dir);
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "svc", title: "svc", command: "sleep 60", cwd: dir });
    track(stateDir, "session", s.pid);
    await sleep(300);
    process.kill(child.pid ?? 0, "SIGKILL");
    await waitFor(() => !isAliveForTest(s.pid ?? 0), "the session to end with its keeper", 3000);
  });

  it("what outlives a killed keeper — a program ignoring the hang-up, with its group — is killed when the next keeper starts", async () => {
    const dir = tmpDir();
    const first = await keeperProcess({}, dir);
    const owner = await connect(first.socketPath);
    const s = await owner.k.spawn({ id: "svc", title: "svc", command: "trap '' HUP; sleep 61 & echo $! > bg; sleep 60", cwd: dir });
    track(first.stateDir, "session", s.pid);
    const bg = Number(await waitFor(() => readOr(join(dir, "bg")).trim(), "the background pid"));
    process.kill(first.child.pid ?? 0, "SIGKILL");
    await sleep(500);
    expect([isAliveForTest(s.pid ?? 0), isAliveForTest(bg)]).toEqual([true, true]);
    await keeperProcess({}, dir);
    await waitFor(() => !isAliveForTest(s.pid ?? 0) && !isAliveForTest(bg), "the session's group to be killed", 3000);
    const c = await connect(first.socketPath, "viewer");
    expect(await c.k.list()).toMatchObject([{ id: "svc", state: "exited", exit: { reason: "lost-in-keeper-crash", signal: "SIGKILL" } }]);
  });

  it("a keeper refuses to start while the keeper recorded for its state folder still runs, and kills nothing", async () => {
    const dir = tmpDir();
    const first = await keeperProcess({}, dir);
    const owner = await connect(first.socketPath);
    const s = await owner.k.spawn({ id: "svc", title: "svc", command: "sleep 60", cwd: dir });
    track(first.stateDir, "session", s.pid);
    // As during an update: the old keeper still runs, its socket file is gone.
    rmSync(first.socketPath, { force: true });
    await expect(
      runKeeper({ app: "hello", socketPath: first.socketPath, stateDir: first.stateDir, ownerKey: null, env: TEST_ENV, log: () => undefined }),
    ).rejects.toThrow(/still runs/);
    expect(isAliveForTest(s.pid ?? 0)).toBe(true);
  });
});

describe("followSession and startKeeper", { timeout: 30_000 }, () => {
  it("startKeeper starts the keeper once, detached, and reports it running afterwards", async () => {
    const dir = tmpDir();
    const socketPath = join(dir, "k.sock");
    const stateDir = join(dir, "state");
    const env = { ...TEST_ENV, POMADE_APP_ID: "hello", KEEPER_TEST_STATE: stateDir };
    onCleanup(() => killKeepers(stateDir));
    const started = await startKeeper({ entry: ENTRY, socketPath, env, logFile: join(dir, "keeper.out") });
    expect(started).toMatchObject({ status: "running", started: true });
    if (started.status === "running") track(stateDir, "keeper", started.pid);
    const again = await startKeeper({ entry: ENTRY, socketPath, env });
    expect(again).toEqual(started.status === "running" ? { status: "running", started: false, pid: started.pid } : again);
    const tooLong = await startKeeper({ entry: ENTRY, socketPath: join(dir, "y".repeat(120), "k.sock"), env });
    expect(tooLong).toMatchObject({ status: "failed" });
    expect(tooLong.status === "failed" ? tooLong.reason : "").toMatch(/at most 103/);
  });

  it("followSession reports gone for an unknown session and unreachable without a keeper, and attaches when it appears", async () => {
    const dir = tmpDir();
    const socketPath = join(dir, "k.sock");
    const states: string[] = [];
    const follower = followSession({ socketPath, app: "pomade", session: "later", minDelayMs: 20, maxDelayMs: 100 }, { onState: (s) => states.push(s.kind) });
    await waitFor(() => states.includes("unreachable"), "unreachable");
    const { stateDir } = await keeperProcess({}, dir);
    await waitFor(() => states.includes("gone"), "gone");
    const owner = await connect(socketPath);
    const s = await owner.k.spawn({ id: "later", title: "later", command: "sleep 60", cwd: dir });
    track(stateDir, "session", s.pid);
    await waitFor(() => follower.state.kind === "attached", "attached once the session exists");
    follower.close();
  });
});
