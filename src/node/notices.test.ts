import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseQueuedNotice, parseQueueFile } from "../protocol/index.js";
import { pomadeUserData, postNotice, withdrawNotice } from "./index.js";
import { HostError, type HostClient } from "../sdk/index.js";

let userData: string;
beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "kit-notices-"));
});
afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("pomadeUserData", () => {
  it("userData, then POMADE_USER_DATA, then the installed folder, or the dev one with stable: false", () => {
    const base = join(homedir(), "Library", "Application Support");
    expect(pomadeUserData({ userData: "/x", env: { POMADE_USER_DATA: "/y" } })).toBe("/x");
    expect(pomadeUserData({ env: { POMADE_USER_DATA: "/y" } })).toBe("/y");
    expect(pomadeUserData({ env: { POMADE_USER_DATA: "/y" }, stable: false })).toBe("/y");
    expect(pomadeUserData({ env: {} })).toBe(join(base, "Pomade"));
    expect(pomadeUserData({ env: {}, stable: true })).toBe(join(base, "Pomade"));
    expect(pomadeUserData({ env: {}, stable: false })).toBe(join(base, "pomade-dev"));
    expect(pomadeUserData({ env: { POMADE_USER_DATA: "  " } })).toBe(join(base, "Pomade"));
    expect(pomadeUserData({ env: { POMADE_USER_DATA: "  " }, stable: false })).toBe(join(base, "pomade-dev"));
  });
});

describe("postNotice", () => {
  it("queues one JSON file Pomade can read, named by time, with no leftovers", async () => {
    const at = new Date("2026-11-10T08:30:00.000Z");
    const { path } = await postNotice(
      { title: "  Commit & push failed ", body: "Knowledge: conflict", action: { kind: "openFile", path: "Projects/x/./log.md" } },
      { source: "pomade-git", userData, now: () => at, env: {} },
    );
    const dir = join(userData, "notices", "queue");
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(path).toBe(join(dir, files[0]!));
    expect(files[0]).toMatch(/^001794299400000-[0-9a-f]{12}\.json$/);
    const parsed = parseQueuedNotice(JSON.parse(await readFile(path!, "utf8")));
    expect(parsed).toEqual({
      ok: true,
      notice: {
        title: "Commit & push failed",
        body: "Knowledge: conflict",
        action: { kind: "openFile", path: "Projects/x/log.md" },
        source: "pomade-git",
        postedAt: "2026-11-10T08:30:00.000Z",
      },
    });
  });

  it("a command in one of Pomade's terminals names its tab in the queued file; a backend never does", async () => {
    const tab = { POMADE_TAB_ID: "t1", POMADE_PROJECT_ID: "p1" };
    const read = async (path: string | null): Promise<unknown> => JSON.parse(await readFile(path!, "utf8"));
    const command = await postNotice({ title: "From a tab" }, { source: "pomade-git", userData, env: { ...tab, POMADE_CLIENT: "command" } });
    expect(await read(command.path)).toMatchObject({ title: "From a tab", tabId: "t1", projectId: "p1" });
    const backend = await postNotice({ title: "From a backend" }, { source: "pomade-runner", userData, env: { ...tab, POMADE_CLIENT: "backend" } });
    expect(await read(backend.path)).not.toHaveProperty("tabId");
    const outside = await postNotice({ title: "From Terminal.app" }, { source: "pomade-git", userData, env: {} });
    expect(await read(outside.path)).not.toHaveProperty("tabId");
  });

  it("two notices in the same millisecond are two files, in posting order by name", async () => {
    const at = new Date(1000);
    await postNotice({ title: "a" }, { source: "pomade-runner", userData, now: () => at });
    await postNotice({ title: "b" }, { source: "pomade-runner", userData, now: () => at });
    expect(await readdir(join(userData, "notices", "queue"))).toHaveLength(2);
  });

  it("refuses an invalid notice or source and writes nothing", async () => {
    await expect(postNotice({ title: "" }, { source: "pomade-runner", userData })).rejects.toThrow(/"title"/);
    await expect(postNotice({ title: "x", action: { kind: "openFile", path: "../out" } }, { source: "pomade-runner", userData })).rejects.toThrow(
      /outside the workspace/,
    );
    await expect(postNotice({ title: "x" }, { source: "Runner!", userData })).rejects.toThrow(/"source"/);
    await expect(readdir(join(userData, "notices", "queue"))).rejects.toThrow();
  });
});

describe("postNotice with Pomade running", () => {
  it("posts over the caller's client with its source; nothing is queued", async () => {
    const posted: unknown[] = [];
    const host = { notices: { post: async (n: unknown) => void posted.push(n) } } as unknown as HostClient;
    const r = await postNotice({ title: " Hi " }, { source: "pomade-runner", userData, host });
    expect(r).toEqual({ delivered: "pomade", path: null });
    expect(posted).toEqual([{ title: "Hi", source: "pomade-runner" }]);
    await expect(readdir(join(userData, "notices", "queue"))).rejects.toThrow(/ENOENT/);
  });

  it("queues when the identity is set but Pomade is not running", async () => {
    const env = { POMADE_APP_ID: "pomade-runner", POMADE_SOCKET: join(userData, "none.sock"), POMADE_APP_KEY_FILE: join(userData, "k") };
    await writeFile(join(userData, "k"), "key\n");
    const r = await postNotice({ title: "Later" }, { source: "pomade-runner", userData, env });
    expect(r.delivered).toBe("queue");
    expect(r.path).toMatch(/notices\/queue\/.+\.json$/);
  });
});

describe("postNotice when the post over the connection fails", () => {
  const hostWith = (post: (n: unknown) => Promise<void>): HostClient => ({ notices: { post } }) as unknown as HostClient;
  const queued = async (): Promise<string[]> => readdir(join(userData, "notices", "queue")).catch(() => []);

  it("queues it when the connection closed before the answer (Pomade quitting mid-post)", async () => {
    let attempts = 0;
    const host = hostWith(async () => {
      attempts++;
      throw new Error("pomade-kit: client is closed");
    });
    const r = await postNotice({ title: "Run failed" }, { source: "pomade-runner", userData, host });
    expect(r.delivered).toBe("queue");
    expect(attempts).toBe(1);
    expect(await queued()).toHaveLength(1);
    const parsed = parseQueuedNotice(JSON.parse(await readFile(r.path!, "utf8")));
    expect(parsed).toMatchObject({ ok: true, notice: { title: "Run failed", source: "pomade-runner" } });
  });

  it("a delivered post is never also queued", async () => {
    const host = hostWith(async () => undefined);
    const r = await postNotice({ title: "Once" }, { source: "pomade-runner", userData, host });
    expect(r).toEqual({ delivered: "pomade", path: null });
    expect(await queued()).toEqual([]);
  });

  it("an error Pomade answered with is thrown, not queued", async () => {
    const host = hostWith(async () => {
      throw new HostError("capability-denied", "no");
    });
    await expect(postNotice({ title: "x" }, { source: "pomade-runner", userData, host })).rejects.toThrow(/no/);
    expect(await queued()).toEqual([]);
  });
});

describe("withdrawNotice", () => {
  const by = (): { source: string; userData: string; env: Record<string, string> } => ({ source: "pomade-crew", userData, env: {} });
  const drained = async (): Promise<unknown[]> => {
    const dir = join(userData, "notices", "queue");
    const names = (await readdir(dir)).sort();
    return Promise.all(names.map(async (n) => parseQueueFile(JSON.parse(await readFile(join(dir, n), "utf8")))));
  };

  it("with Pomade closed queues a withdrawal after the post, also in the same millisecond and without waiting", async () => {
    const at = { ...by(), now: () => new Date(1000) };
    const calls: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i++) {
      calls.push(postNotice({ title: "Card", key: "card-7" }, at));
      calls.push(withdrawNotice({ key: "card-7" }, at));
    }
    await Promise.all(calls);
    const files = await drained();
    expect(files).toHaveLength(40);
    expect(files.map((f) => ("withdrawal" in (f as object) ? "withdraw" : "post"))).toEqual(Array.from({ length: 20 }, () => ["post", "withdraw"]).flat());
    expect(files[1]).toEqual({ ok: true, withdrawal: { withdraw: "card-7", source: "pomade-crew", postedAt: "1970-01-01T00:00:01.000Z" } });
  });

  it("with Pomade running goes over the client with its source, after the post it takes back", async () => {
    const heard: unknown[] = [];
    const host = {
      notices: {
        post: async (n: unknown) => {
          await new Promise((r) => setTimeout(r, 20));
          heard.push(n);
        },
        withdraw: async (w: unknown) => void heard.push(w),
      },
    } as unknown as HostClient;
    const [, r] = await Promise.all([
      postNotice({ title: "Card", key: "card-7" }, { ...by(), host }),
      withdrawNotice({ key: "card-7" }, { ...by(), host }),
    ]);
    expect(r).toEqual({ delivered: "pomade", path: null });
    expect(heard).toEqual([{ title: "Card", key: "card-7", source: "pomade-crew" }, { key: "card-7", source: "pomade-crew" }]);
  });

  it("a lost call is queued, and a refused one is thrown; neither holds up the next call for the key", async () => {
    const failing = (error: Error): HostClient => ({ notices: { withdraw: async () => Promise.reject(error) } }) as unknown as HostClient;
    const refused = withdrawNotice({ key: "k" }, { ...by(), host: failing(new HostError("not-ready", "no")) });
    const lost = withdrawNotice({ key: "k" }, { ...by(), host: failing(new Error("pomade-kit: client is closed")) });
    await expect(refused).rejects.toThrow(/no/);
    expect((await lost).delivered).toBe("queue");
    expect(await drained()).toHaveLength(1);
  });

  it("refuses an invalid key or source and writes nothing", async () => {
    await expect(withdrawNotice({ key: "" }, by())).rejects.toThrow(/"key"/);
    await expect(withdrawNotice({ key: "k" }, { ...by(), source: "Crew!" })).rejects.toThrow(/"source"/);
    await expect(readdir(join(userData, "notices", "queue"))).rejects.toThrow();
  });
});
