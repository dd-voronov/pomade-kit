import { describe, expect, it } from "vitest";

import { agentArgv, lookupWindow, pickSession } from "./session.js";

describe("an agent run's session", () => {
  it("runs the line in the shell, interactive and login", () => {
    expect(agentArgv("/bin/zsh", "claude 'hi'")).toEqual(["/bin/zsh", "-l", "-i", "-c", "claude 'hi'"]);
  });

  it("is looked up around its start, up to now", () => {
    const start = "2026-11-18T11:00:00.000Z";
    expect(lookupWindow(start, new Date("2026-11-18T11:00:30.000Z"))).toEqual({ startedFrom: "2026-11-18T10:59:50.000Z", startedTo: "2026-11-18T11:00:40.000Z" });
    // A clock set back: the window never ends before the start.
    expect(lookupWindow(start, new Date("2026-11-18T10:00:00.000Z")).startedTo).toBe("2026-11-18T11:00:10.000Z");
  });

  it("is the found one that started nearest it", () => {
    const start = "2026-11-18T11:00:00.000Z";
    const found = [
      { id: "a", startedAt: "2026-11-18T10:59:55.000Z" },
      { id: "b", startedAt: "2026-11-18T11:00:01.000Z" },
      { id: "c", startedAt: "garbage" },
    ];
    expect(pickSession(found, start)?.id).toBe("b");
    expect(pickSession([{ id: "c", startedAt: "garbage" }], start)).toBeNull();
    expect(pickSession([], start)).toBeNull();
  });
});
