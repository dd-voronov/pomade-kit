import { describe, expect, it } from "vitest";

import {
  BACKEND_ONLY_METHODS,
  checkPowerHold,
  checkWorkReport,
  CLIENT_KINDS,
  clientKindOf,
  FRAME_ONLY_METHODS,
  METHOD_CAPABILITY,
  parseAppCall,
  parseHostMessage,
  type WorkingAgent,
} from "./index.js";

const mate: WorkingAgent = { place: { group: "g-tools" }, label: "first mate", labelMany: "first mates" };
const crew: WorkingAgent = { place: { project: "__workspace__" }, label: "crewmate", labelMany: "crewmates" };

describe("work.report params", () => {
  it("takes nobody, several, and the same place twice; trims labels, drops unknown fields", () => {
    expect(checkWorkReport({ agents: [] })).toEqual({ ok: true, value: { agents: [] } });
    expect(checkWorkReport({ agents: [mate, crew, crew], extra: 1 })).toStrictEqual({ ok: true, value: { agents: [mate, crew, crew] } });
    const sent = { place: { group: "g-tools", x: 1 }, label: " first mate ", labelMany: "first mates\n", x: 1 };
    expect(checkWorkReport({ agents: [sent] })).toStrictEqual({ ok: true, value: { agents: [mate] } });
  });

  it.each<[unknown, string]>([
    [undefined, "params must be an object"],
    [[mate], "params must be an object"],
    [{}, '"agents" must be a list'],
    [{ agents: 2 }, '"agents" must be a list'],
    [{ agents: [mate, null] }, '"agents[1]" must be an object'],
    [{ agents: [{ ...mate, place: undefined }] }, '"agents[0].place" must be an object'],
    [{ agents: [{ ...mate, place: { project: "p", group: "g" } }] }, '"agents[0].place" must have "project" or "group", exactly one'],
    [{ agents: [{ ...mate, place: { project: "" } }] }, '"agents[0].place.project" must be a project id'],
    [{ agents: [{ ...mate, label: " " }] }, '"agents[0].label" must not be empty'],
    [{ agents: [{ ...mate, labelMany: undefined }] }, '"agents[0].labelMany" must be a string'],
  ])("refuses %j whole", (params, message) => {
    expect(checkWorkReport(params)).toEqual({ ok: false, message });
  });
});

describe("power.hold params", () => {
  it("takes one line, trimmed", () => {
    expect(checkPowerHold({ reason: " Two crewmates at work ", x: 1 })).toStrictEqual({ ok: true, value: { reason: "Two crewmates at work" } });
  });
  it.each<[unknown, string]>([
    [undefined, "params must be an object"],
    [{}, '"reason" must be a string'],
    [{ reason: "" }, '"reason" must not be empty'],
    [{ reason: "a\nb" }, '"reason" must be one line'],
  ])("refuses %j", (params, message) => {
    expect(checkPowerHold(params)).toEqual({ ok: false, message });
  });
});

describe("the backend's own methods", () => {
  it("need no capability, and none of them is a frame's own", () => {
    expect(BACKEND_ONLY_METHODS).toEqual(["work.report", "power.hold", "power.release"]);
    for (const m of ["work.report", "power.hold", "power.release"] as const) {
      expect(METHOD_CAPABILITY[m]).toBeNull();
      expect(FRAME_ONLY_METHODS).not.toContain(m);
    }
  });
});

describe("events", () => {
  const event = (name: string, payload: unknown) => parseHostMessage({ channel: "pomade", type: "event", name, payload });

  it("power.sleep and power.wake say nothing more", () => {
    for (const name of ["power.sleep", "power.wake"]) {
      expect(event(name, { extra: 1 })).toStrictEqual({ channel: "pomade", type: "event", name, payload: {} });
      expect(event(name, null)).toBeNull();
    }
  });

  it("app.backend names the app and what its backend did", () => {
    for (const state of ["started", "stopped"]) {
      expect(event("app.backend", { app: "quiz-lab", state, pid: 3 })).toStrictEqual({ channel: "pomade", type: "event", name: "app.backend", payload: { app: "quiz-lab", state } });
    }
    for (const payload of [null, {}, { app: "quiz-lab" }, { app: "Quiz Lab", state: "started" }, { app: "quiz-lab", state: "crashed" }]) {
      expect(event("app.backend", payload)).toBeNull();
    }
  });
});

describe("the kind of client behind a request", () => {
  it("comes from the surface: a socket client is never a frame", () => {
    expect(CLIENT_KINDS).toEqual(["frame", "backend", "command", "pomade"]);
    expect((["tab", "panel", "overlay", "screen", "backend", "command"] as const).map(clientKindOf)).toEqual(["frame", "frame", "frame", "frame", "backend", "command"]);
  });

  it("a request carries it; one that is absent or not known is left out, and the request still arrives", () => {
    const request = { channel: "pomade", type: "request", id: "q1", from: "quiz-lab", method: "cards.answer", params: {} };
    for (const client of CLIENT_KINDS) expect(parseHostMessage({ ...request, client })).toStrictEqual({ ...request, client });
    expect(parseHostMessage(request)).toStrictEqual(request);
    for (const client of ["phone", null, 1]) expect(parseHostMessage({ ...request, client })).toStrictEqual(request);
  });

  it("a caller has no say in it", () => {
    const parsed = parseAppCall({ app: "quiz-lab", method: "cards.answer", client: "frame", from: "pomade" });
    expect(parsed.ok && Object.keys(parsed.call)).toEqual(["app", "method", "params", "timeoutMs"]);
  });
});
