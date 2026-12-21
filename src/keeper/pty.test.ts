// The keeper's PTYs, counted as `lsof` sees them: a session holds one PTY master while it runs and
// none once it has ended — over many runs of one id, a restart of a live session under its id, and
// a program that leaves a background child behind — with every byte of the output still in its log.

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { connect, isAliveForTest, keeperInProcess, onCleanup, openPtys, waitFor } from "./test-helpers.js";

const ptys = (): number => openPtys(process.pid);

describe("the keeper's PTYs", { timeout: 30_000 }, () => {
  it("a job run 20 times under one id leaves the keeper's PTY count where it started; each run's output is in the log, and the keeper logs the count", async () => {
    const lines: string[] = [];
    const { socketPath, dir } = await keeperInProcess({ log: (l) => lines.push(l) });
    const owner = await connect(socketPath);
    const base = ptys();
    const log = join(dir, "job.log");
    for (let i = 1; i <= 20; i++) {
      await owner.k.spawn({ id: "job", title: "job", command: `seq 1 200; echo run-${i}-last`, cwd: dir, log });
      await waitFor(async () => (await owner.k.list())[0]?.exit?.at, `run ${i} to end`);
    }
    expect(ptys()).toBe(base);
    const text = readFileSync(log, "utf8");
    for (let i = 1; i <= 20; i++) expect(text).toContain(`run-${i}-last`);
    const ended = lines.filter((l) => l.startsWith("session job ended"));
    expect(ended).toHaveLength(20);
    for (const l of ended) expect(l).toMatch(new RegExp(`; PTYs open: ${base}$`));
  });

  it("a live session holds one PTY; restarted under its id it still holds one, and none once it ends", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const owner = await connect(socketPath);
    const base = ptys();
    await owner.k.spawn({ id: "svc", title: "svc", command: "sleep 30", cwd: dir });
    expect(ptys()).toBe(base + 1);
    // A restart: stop, then spawn the id again the moment the keeper takes it.
    await owner.k.stop("svc");
    const again = await waitFor(
      () => owner.k.spawn({ id: "svc", title: "svc", command: "sleep 30", cwd: dir }).catch(() => null),
      "the id to be free again",
    );
    expect(again.state).toBe("running");
    expect(ptys()).toBe(base + 1);
    await owner.k.stop("svc");
    await waitFor(async () => (await owner.k.list())[0]?.state === "exited", "the restarted session to end");
    expect(ptys()).toBe(base);
  });

  it("a program that leaves a background child behind: its PTY closes when it ends, hanging the child up", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const owner = await connect(socketPath);
    const base = ptys();
    await owner.k.spawn({ id: "bg", title: "bg", command: "sleep 30 & echo $! > bg.pid; echo started", cwd: dir });
    await waitFor(async () => (await owner.k.list())[0]?.state === "exited", "the program to end");
    const child = Number(readFileSync(join(dir, "bg.pid"), "utf8").trim());
    onCleanup(() => {
      if (isAliveForTest(child)) process.kill(child, "SIGKILL");
    });
    expect(ptys()).toBe(base);
    await waitFor(() => !isAliveForTest(child), "the hung-up child to end", 3000);
  });

  it("a background child that ignores the hang-up keeps running; the keeper's PTY still closes", async () => {
    const { socketPath, dir } = await keeperInProcess();
    const owner = await connect(socketPath);
    const base = ptys();
    // The child ignores the hang-up from its first instruction on: the shell ignores it before the
    // fork, and an ignored signal stays ignored in the child and across its exec. A child that set
    // the trap itself could be hung up before it ran it, when the program ends first.
    await owner.k.spawn({ id: "nohup", title: "nohup", command: "trap '' HUP; sleep 30 & echo $! > bg.pid; echo started", cwd: dir });
    await waitFor(async () => (await owner.k.list())[0]?.state === "exited", "the program to end");
    const child = Number(readFileSync(join(dir, "bg.pid"), "utf8").trim());
    onCleanup(() => {
      if (isAliveForTest(child)) process.kill(child, "SIGKILL");
    });
    expect(ptys()).toBe(base);
    expect(isAliveForTest(child)).toBe(true);
  });
});
