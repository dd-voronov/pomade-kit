// What an app with working agents says to Pomade and hears from it, against the fake host: the backend
// and the command connect over the real socket, the frame in memory.

import { mkdtempSync, rmSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { connectSocket } from "../node/socket.js";
import { connect, type HostClient } from "../sdk/index.js";
import { createFakeHost, type FakeHost } from "./index.js";
import { serveFakeHost, type FakeSocket } from "./node/index.js";

const MANIFEST = {
  id: "quiz-lab",
  name: "QuizLab",
  version: "0.1.0",
  hostApi: 0,
  capabilities: [],
  api: ["cards.answer"],
  calls: ["pomade-agents"],
  events: { subscribe: ["power.sleep", "power.wake", "app.backend"] },
  backend: { entry: "backend/main.mjs", mode: "with-pomade", update: "next-start", stopGraceMs: 10_000 },
  commands: [{ name: "quiz-lab", entry: "cli/main.mjs" }],
};
const CREW = { place: { project: "alpha" }, label: "crewmate", labelMany: "crewmates" };

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function serve(): Promise<{ fake: FakeHost; server: FakeSocket }> {
  const userData = mkdtempSync("/tmp/pk-life-");
  cleanups.push(() => rmSync(userData, { recursive: true, force: true }));
  const fake = createFakeHost({
    manifest: MANIFEST,
    apps: { "pomade-agents": { whoCalls: (_params, caller) => ({ ...caller }) } },
  });
  const server = await serveFakeHost(fake, { userData });
  cleanups.push(() => server.close());
  return { fake, server };
}

async function client(server: FakeSocket, role: "backend" | "command"): Promise<HostClient> {
  const r = await connectSocket({ env: server.env(role), timeoutMs: 2000 });
  if (r.status !== "connected") throw new Error(r.status);
  cleanups.push(() => r.host.close());
  return r.host;
}

async function frame(fake: FakeHost): Promise<HostClient> {
  const r = await connect({ transport: fake.createTransport(), keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  return r.host;
}

describe("work.report", () => {
  it("each report replaces the one before; the end of the connection clears it", async () => {
    const { fake, server } = await serve();
    const backend = await client(server, "backend");
    await backend.work.report({ agents: [CREW, CREW] });
    expect(fake.workingAgents).toEqual([CREW, CREW]);
    await expect(backend.work.report({ agents: [{ ...CREW, label: "" }] })).rejects.toMatchObject({ code: "invalid-params" });
    expect(fake.workingAgents).toHaveLength(2);
    await backend.work.report({ agents: [CREW] });
    expect(fake.workingAgents).toEqual([CREW]);
    backend.close();
    await expect.poll(() => fake.workingAgents).toEqual([]);
  });
});

describe("power", () => {
  it("holds the Mac awake until released or the connection ends; a second hold gives the reason anew", async () => {
    const { fake, server } = await serve();
    const backend = await client(server, "backend");
    expect(fake.powerHold).toBeNull();
    await backend.power.release();
    await backend.power.hold({ reason: "One crewmate at work" });
    await backend.power.hold({ reason: "Two crewmates at work" });
    expect(fake.powerHold).toBe("Two crewmates at work");
    await backend.power.release();
    expect(fake.powerHold).toBeNull();
    await backend.power.hold({ reason: "One crewmate at work" });
    backend.close();
    await expect.poll(() => fake.powerHold).toBeNull();
  });

  it("a connection that ends takes only its own hold and report", async () => {
    const { fake, server } = await serve();
    const old = await client(server, "backend");
    await old.power.hold({ reason: "old" });
    await old.work.report({ agents: [CREW, CREW] });
    const next = await client(server, "backend");
    await next.power.hold({ reason: "new" });
    await next.work.report({ agents: [CREW] });
    old.close();
    await expect.poll(() => server.clients().length).toBe(1);
    expect([fake.powerHold, fake.workingAgents.length]).toEqual(["new", 1]);
  });

  it("a hold the system refuses is io-error, and the caller may try again; one that is there stays", async () => {
    const { fake, server } = await serve();
    const backend = await client(server, "backend");
    fake.refusePowerHold(true);
    await expect(backend.power.hold({ reason: "Work" })).rejects.toMatchObject({ code: "io-error" });
    expect(fake.powerHold).toBeNull();
    fake.refusePowerHold(false);
    await backend.power.hold({ reason: "Work" });
    fake.refusePowerHold(true);
    await backend.power.hold({ reason: "More work" });
    expect(fake.powerHold).toBe("More work");
  });

  it("the backend hears the Mac sleep and wake, and another app's backend end", async () => {
    const { fake, server } = await serve();
    const backend = await client(server, "backend");
    const heard: unknown[] = [];
    await backend.events.subscribe("power.sleep", (p) => heard.push(["sleep", p]));
    await backend.events.subscribe("power.wake", (p) => heard.push(["wake", p]));
    await backend.events.subscribe("app.backend", (p) => heard.push(p));
    fake.emitEvent("power.sleep", {});
    fake.emitEvent("power.wake", {});
    fake.emitEvent("app.backend", { app: "pomade-agents", state: "stopped" });
    await expect.poll(() => heard).toEqual([["sleep", {}], ["wake", {}], { app: "pomade-agents", state: "stopped" }]);
  });
});

describe("who may call, and who called", () => {
  it("work and power are the backend's alone", async () => {
    const { fake, server } = await serve();
    for (const host of [await frame(fake), await client(server, "command")]) {
      await expect(host.work.report({ agents: [] })).rejects.toMatchObject({ code: "capability-denied" });
      await expect(host.power.hold({ reason: "Work" })).rejects.toMatchObject({ code: "capability-denied" });
      await expect(host.power.release()).rejects.toMatchObject({ code: "capability-denied" });
    }
  });

  it("the same method from a frame, a command, a backend and Pomade arrives with four kinds", async () => {
    const { fake, server } = await serve();
    const backend = await client(server, "backend");
    await backend.api.serve({ "cards.answer": (_params, caller) => ({ ...caller }) });
    const ask = (host: HostClient) => host.apps.call("quiz-lab", "cards.answer", { client: "frame" });
    expect(await ask(await frame(fake))).toEqual({ from: "quiz-lab", client: "frame" });
    expect(await ask(await client(server, "command"))).toEqual({ from: "quiz-lab", client: "command" });
    expect(await ask(backend)).toEqual({ from: "quiz-lab", client: "backend" });
    expect(await fake.callApi("cards.answer")).toEqual({ from: "pomade", client: "pomade" });
    expect(await fake.callApi("cards.answer", {}, { from: "other-app" })).toEqual({ from: "other-app", client: "backend" });
    expect(await fake.callApi("cards.answer", {}, { from: "other-app", client: "frame" })).toEqual({ from: "other-app", client: "frame" });
    // An older Pomade says nothing: the handler gets no kind at all.
    expect(await fake.callApi("cards.answer", {}, { client: null })).toEqual({ from: "pomade" });
  });

  it("a scripted other app hears the kind too", async () => {
    const { fake, server } = await serve();
    expect(await (await frame(fake)).apps.call("pomade-agents", "whoCalls")).toEqual({ from: "quiz-lab", client: "frame" });
    expect(await (await client(server, "command")).apps.call("pomade-agents", "whoCalls")).toEqual({ from: "quiz-lab", client: "command" });
  });
});
