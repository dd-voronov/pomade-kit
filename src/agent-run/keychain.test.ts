// The keychain check: its command, its verdict, and the check run in a real keeper by stand-ins for
// `security list-keychains`.

import { describe, expect, it } from "vitest";

import { connect, keeperInProcess } from "../keeper/test-helpers.js";
import { checkKeychain, elapsedMs, keychainCheckArgv, keychainVerdict, processStartedAt } from "./keychain.js";

describe("the keychain check", () => {
  it("runs `security list-keychains`, or the command line given", () => {
    expect(keychainCheckArgv()).toEqual(["/usr/bin/security", "list-keychains"]);
    expect(keychainCheckArgv("")).toEqual(["/usr/bin/security", "list-keychains"]);
    expect(keychainCheckArgv("exit 50")).toEqual(["/bin/sh", "-c", "exit 50"]);
  });

  it("reads its end by the exit status: 0 is reachable, any other end is not", () => {
    const at = 1;
    expect(keychainVerdict({ code: 0, signal: null, reason: "exited", at })).toEqual({ status: "reachable" });
    expect(keychainVerdict({ code: 50, signal: null, reason: "crashed", at })).toEqual({ status: "unreachable", detail: "exit 50" });
    expect(keychainVerdict({ code: null, signal: "SIGKILL", reason: "crashed", at })).toEqual({ status: "unreachable", detail: "ended by SIGKILL" });
    expect(keychainVerdict({ code: null, signal: null, reason: "lost-in-keeper-crash", at })).toEqual({ status: "unreachable", detail: "ended: lost-in-keeper-crash" });
  });

  it("reads ps's elapsed time", () => {
    expect(elapsedMs("  00:07\n")).toBe(7_000);
    expect(elapsedMs("12:34")).toBe((12 * 60 + 34) * 1000);
    expect(elapsedMs("03:12:34")).toBe(((3 * 60 + 12) * 60 + 34) * 1000);
    expect(elapsedMs("1-03:12:34")).toBe((((24 + 3) * 60 + 12) * 60 + 34) * 1000);
    expect(elapsedMs("")).toBeNull();
    expect(elapsedMs("soon")).toBeNull();
  });

  it("tells when a process started; `unknown` for one that is gone", async () => {
    const started = Date.parse(await processStartedAt(process.pid));
    expect(Math.abs(Date.now() - process.uptime() * 1000 - started)).toBeLessThan(5_000);
    // Past macOS's highest pid.
    expect(await processStartedAt(999_999)).toBe("unknown");
  });

  it("in a keeper: reachable, unreachable with the exit status, unknown when it does not end in time — its session forgotten each time", async () => {
    const { keeper, socketPath } = await keeperInProcess();
    const { k } = await connect(socketPath);
    expect(await checkKeychain(k, { command: "exit 0" })).toEqual({ status: "reachable" });
    expect(await checkKeychain(k, { command: "exit 50" })).toEqual({ status: "unreachable", detail: "exit 50" });
    expect(keeper.sessions()).toEqual([]);
    expect(await checkKeychain(k, { command: "exec sleep 30", timeoutMs: 200 })).toEqual({ status: "unknown", detail: "it did not end within 0.2 s" });
    expect(keeper.sessions()).toEqual([]);
  });

  it("could not run over a connection that may not spawn, or that closed", async () => {
    const { socketPath } = await keeperInProcess();
    const viewer = await connect(socketPath, "viewer");
    expect(await checkKeychain(viewer.k, { command: "exit 0" })).toMatchObject({ status: "unknown", detail: expect.stringMatching(/^the keeper did not start it: /) as string });
    const { k } = await connect(socketPath);
    const closed = new Promise<void>((resolve) => k.onClose(resolve));
    k.close();
    await closed;
    expect(await checkKeychain(k, { command: "exit 0" })).toEqual({ status: "unknown", detail: "the keeper did not start it: the keeper connection closed" });
  });
});
