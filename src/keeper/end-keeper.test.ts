// `endKeeper` against keepers on temporary sockets: one in its own process, one that ignores SIGTERM,
// and everything that must not be signalled.

import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ATTACH_PROTOCOL } from "../protocol/index.js";
import { endKeeper } from "../node/keeper.js";
import { connect, isAliveForTest, keeperInProcess, keeperProcess, onCleanup, tmpDir, track, waitFor } from "./test-helpers.js";

/** A stand-in keeper in its own process: answers `hello` with `welcome` naming `pid`, and any request. */
async function standIn(options: { pid?: number; ignoresTerm?: boolean; answersList?: boolean } = {}): Promise<{ socketPath: string; pid: number }> {
  const dir = tmpDir();
  const socketPath = join(dir, "k.sock");
  const file = join(dir, "keeper.cjs");
  writeFileSync(
    file,
    `${options.ignoresTerm === true ? 'process.on("SIGTERM", () => {});' : ""}
    require("node:net").createServer((sock) => {
      sock.on("error", () => {});
      sock.on("data", (data) => {
        for (const line of String(data).split("\\n").filter(Boolean)) {
          const m = JSON.parse(line);
          if (m.type === "hello") sock.write(JSON.stringify({ type: "welcome", protocol: ${ATTACH_PROTOCOL}, app: "hello", keeper: { version: "0", pid: ${options.pid ?? "process.pid"} } }) + "\\n");
          else if (${options.answersList !== false}) sock.write(JSON.stringify({ type: "result", rid: m.rid, value: [] }) + "\\n");
          else sock.destroy();
        }
      });
    }).listen(${JSON.stringify(socketPath)}, () => console.log("up"));`,
  );
  const child = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "ignore"] });
  onCleanup(() => void child.kill("SIGKILL"));
  let up = false;
  child.stdout.once("data", () => (up = true));
  await waitFor(() => up, "the stand-in keeper");
  return { socketPath, pid: child.pid ?? 0 };
}

describe("endKeeper", () => {
  it("ends the keeper that answers and resolves once its process is gone; a session left running ends with it, and the next keeper reports it lost", async () => {
    const { child, socketPath, dir, stateDir } = await keeperProcess({ KEEPER_TEST_KEY: "a-key" });
    const { k } = await connect(socketPath, "owner", "a-key");
    const session = await k.spawn({ id: "web", title: "Web", command: "echo up > up; exec sleep 60", cwd: dir, background: false });
    track(stateDir, "session", session.pid);
    await waitFor(() => existsSync(join(dir, "up")), "the program to run");
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key" })).toEqual({ status: "ended", pid: child.pid });
    expect(isAliveForTest(child.pid ?? 0)).toBe(false);
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key" })).toEqual({ status: "not-running" });
    await waitFor(() => !isAliveForTest(session.pid ?? 0), "the session to end", 3000);
    await keeperProcess({ KEEPER_TEST_KEY: "a-key" }, dir);
    const next = await connect(socketPath, "viewer");
    expect(await next.k.list()).toMatchObject([{ id: "web", exit: { reason: "lost-in-keeper-crash" } }]);
  });

  it("nothing running is no error: no socket file", async () => {
    expect(await endKeeper({ socketPath: join(tmpDir(), "k.sock"), app: "hello", key: "a-key" })).toEqual({ status: "not-running" });
  });

  it("a keeper that does not take the key runs on", async () => {
    const { child, socketPath } = await keeperProcess({ KEEPER_TEST_KEY: "a-key" });
    expect(await endKeeper({ socketPath, app: "hello", key: "another" })).toEqual({ status: "failed", reason: "not the owner of hello's keeper" });
    expect(isAliveForTest(child.pid ?? 0)).toBe(true);
  });

  it("a keeper that ignores SIGTERM is killed after graceMs", async () => {
    const { socketPath, pid } = await standIn({ ignoresTerm: true });
    const from = performance.now();
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key", graceMs: 300 })).toEqual({ status: "ended", pid });
    expect(performance.now() - from).toBeGreaterThanOrEqual(300);
    expect(isAliveForTest(pid)).toBe(false);
  });

  it("signals nothing when the keeper is gone before it answered again: its pid may be another's by now", async () => {
    const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
    onCleanup(() => void other.kill("SIGKILL"));
    const { socketPath } = await standIn({ pid: other.pid ?? 0, answersList: false });
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key", graceMs: 300 })).toEqual({ status: "failed", reason: "the keeper connection closed" });
    expect(isAliveForTest(other.pid ?? 0)).toBe(true);
  });

  it("does not signal a pid no process has, nor its own process", async () => {
    const gone = await standIn({ pid: 999_999 });
    expect(await endKeeper({ socketPath: gone.socketPath, app: "hello", key: "a-key" })).toEqual({ status: "failed", reason: "ps does not show the keeper's process (pid 999999)" });
    const { socketPath } = await keeperInProcess({ ownerKey: "a-key" });
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key" })).toEqual({ status: "failed", reason: "the keeper runs in this process" });
  });

  it("a socket that listens but does not answer is a failure, not an absence", async () => {
    const socketPath = join(tmpDir(), "k.sock");
    const server = createServer((sock) => sock.on("error", () => undefined)).listen(socketPath);
    onCleanup(() => void server.close());
    await waitFor(() => server.listening, "the socket");
    expect(await endKeeper({ socketPath, app: "hello", key: "a-key" })).toEqual({ status: "failed", reason: "the keeper did not answer" });
  });

  it("says what is missing when neither an option nor the environment names the keeper", async () => {
    expect(await endKeeper({ socketPath: "", app: "hello", key: "a-key" })).toEqual({ status: "failed", reason: 'no socket — pass "socketPath" or set POMADE_KEEPER_SOCKET' });
    expect(await endKeeper({ socketPath: join(tmpDir(), "k.sock"), app: "", key: "a-key" })).toEqual({ status: "failed", reason: 'no app id — pass "app" or set POMADE_APP_ID' });
  });
});
