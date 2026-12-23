import { describe, expect, it } from "vitest";
import {
  checkReportAgentParams,
  checkReportSessionsParams,
  mergeUsageQuarters,
  PROVIDER_REPORT_AGENT_METHOD,
  PROVIDER_REPORT_SESSIONS_METHOD,
  SESSIONS_APP_ID,
  usageQuarterAt,
  type JsonValue,
  type ProviderAgent,
  type ProviderSession,
} from "../protocol/index.js";
import { connect, HostError, type ApiHandler } from "../sdk/index.js";
import { createFakeHost, createTestProvider } from "./index.js";

/** What an agents app keeps, in a few lines on the kit's checks: the app under test, and the stand-in
 *  a provider's own tests script with `apps`. */
function agentsApp() {
  const agents = new Map<string, ProviderAgent>();
  const sessions = new Map<string, ProviderSession>();
  const handlers: Record<string, ApiHandler> = {
    [PROVIDER_REPORT_AGENT_METHOD]: (params, { from }) => {
      const checked = checkReportAgentParams(params);
      if (!checked.ok) throw new HostError("invalid-params", checked.message);
      agents.set(from, checked.value);
      return {};
    },
    [PROVIDER_REPORT_SESSIONS_METHOD]: (params, { from }) => {
      const checked = checkReportSessionsParams(params);
      if (!checked.ok) throw new HostError("invalid-params", checked.message);
      for (const s of checked.value.sessions) {
        const key = `${from}/${s.id}`;
        const known = sessions.get(key)?.own?.usage ?? [];
        sessions.set(key, s.own ? { ...s, own: { ...s.own, usage: mergeUsageQuarters(known, s.own.usage) } } : s);
      }
      return { refused: checked.value.refused.map((r) => ({ ...r })) };
    },
  };
  return { agents, sessions, handlers };
}

async function serving() {
  const app = agentsApp();
  const fake = createFakeHost({
    manifest: { id: SESSIONS_APP_ID, name: "Agents", version: "0.1.0", hostApi: 0, capabilities: [], api: Object.keys(app.handlers) },
  });
  const r = await connect({ transport: fake.createTransport({ surface: "backend" }), keySource: null });
  if (r.status !== "connected") throw new Error(r.status);
  await r.host.api.serve(app.handlers);
  return { fake, ...app };
}

describe("the test provider", () => {
  it("is deterministic, and every report passes the kit's checks unchanged", () => {
    const provider = createTestProvider();
    expect(createTestProvider().reports).toEqual(provider.reports);
    expect(checkReportAgentParams(provider.agent)).toStrictEqual({ ok: true, value: provider.agent });
    expect(provider.agent).not.toHaveProperty("settings");
    for (const sessions of Object.values(provider.reports) as ProviderSession[][]) {
      expect(checkReportSessionsParams({ sessions })).toStrictEqual({ ok: true, value: { sessions, refused: [] } });
    }
  });

  it("starts as a chain of three, one of them without a transcript", () => {
    const [mate, crew, lookout] = createTestProvider().reports.started;
    expect([mate?.startedBy, crew?.startedBy, lookout?.startedBy]).toEqual([undefined, mate?.id, crew?.id]);
    expect([mate?.own, crew?.own, lookout?.own?.usage.length]).toEqual([undefined, undefined, 3]);
    expect(lookout?.own?.usage.map((q) => q.quarter)).toEqual([0, 1, 3].map((n) => usageQuarterAt(Date.UTC(2026, 2, 2, 9)) + n));
  });

  it("its three run now: one that changes no folder, one in a folder with its processes, one without a transcript", () => {
    const [mate, crew, lookout] = createTestProvider().reports.started;
    expect(mate?.live).toStrictEqual({ state: "idle" });
    expect(crew?.live).toStrictEqual({ state: "working", cwd: "/fake/workspace/Projects/alpha", pids: [424242] });
    expect(lookout?.live).toStrictEqual({ state: "working" });
    const own = createTestProvider({ cwd: "/ws/quiz", pids: [7, 8] }).reports.taskReopened[0];
    expect(own?.live).toStrictEqual({ state: "working", cwd: "/ws/quiz", pids: [7, 8] });
  });

  it("takes its ids, places and times from its options", () => {
    const startedAt = Date.UTC(2030, 0, 1);
    const p = createTestProvider({ appId: "quay", projectId: "p1", groupId: "g1", startedAt, sessionIds: { crewmate: "c-9" } });
    const [mate, crew, lookout] = p.reports.started;
    expect([p.appId, mate?.id, crew?.id, lookout?.startedBy]).toEqual(["quay", "harbor-mate-1", "c-9", "c-9"]);
    expect([mate?.place, crew?.place, lookout?.place]).toEqual([{ group: "g1" }, { project: "p1" }, { project: "p1" }]);
    expect([lookout?.own?.startedAt, lookout?.own?.usage[0]?.quarter]).toEqual(["2030-01-01T00:00:00.000Z", usageQuarterAt(startedAt)]);
  });

  it("reports to the app under test through the broker: the whole story", async () => {
    const { fake, agents, sessions } = await serving();
    const provider = createTestProvider();
    const ids = provider.sessionIds;
    const kept = (id: string) => sessions.get(`harbor/${id}`);

    await expect(provider.reportAgent(fake)).resolves.toEqual({});
    expect([...agents]).toEqual([["harbor", provider.agent]]);

    await expect(provider.reportSessions(fake, provider.reports.started)).resolves.toEqual([]);
    expect([...sessions.values()]).toEqual(provider.reports.started);
    await provider.reportSessions(fake, provider.reports.started);
    expect([...sessions.values()]).toEqual(provider.reports.started);

    await provider.reportSessions(fake, provider.reports.firstMateRenewed);
    expect(kept(ids.firstMateRenewed)?.member).toBe(kept(ids.firstMate)?.member);
    expect([kept(ids.firstMate)?.live, kept(ids.firstMateRenewed)?.live]).toEqual([undefined, { state: "idle" }]);
    expect(kept(ids.crewmate)).toMatchObject({ startedBy: ids.firstMate, task: { closed: false } });

    await provider.reportSessions(fake, provider.reports.taskClosed);
    expect(kept(ids.crewmate)?.task?.closed).toBe(true);
    // The answer has come: neither session runs any more.
    expect([kept(ids.crewmate)?.live, kept(ids.lookout)?.live]).toEqual([undefined, undefined]);
    const first = usageQuarterAt(Date.UTC(2026, 2, 2, 9));
    expect(kept(ids.lookout)?.own?.usage.map((q) => [q.quarter - first, q.spent.map((s) => s.costUsd)])).toEqual([[0, [0.12, 0.01]], [1, []], [3, [0.07]], [4, [0.02]]]);

    await provider.reportSessions(fake, provider.reports.taskReopened);
    expect(kept(ids.crewmate)?.task?.closed).toBe(false);
    expect(kept(ids.crewmate)?.live?.state).toBe("working");
  });

  it("two providers do not meet; a refusal and a malformed answer reach the test", async () => {
    const { fake, sessions } = await serving();
    const harbor = createTestProvider();
    const quay = createTestProvider({ appId: "quay" });
    await harbor.reportSessions(fake, harbor.reports.started);
    await quay.reportSessions(fake, quay.reports.started);
    expect(sessions.size).toBe(6);
    const bad = { ...harbor.reports.started[0], member: "" } as ProviderSession;
    await expect(harbor.reportSessions(fake, [bad])).resolves.toMatchObject([{ index: 0, id: "harbor-mate-1" }]);
    await expect(harbor.reportAgent(fake, { ...harbor.agent, icon: "x" })).rejects.toMatchObject({ code: "invalid-params" });
    const wrong = { callApi: () => Promise.resolve({}) };
    await expect(harbor.reportSessions(wrong, [])).rejects.toThrow("provider.reportSessions must answer { refused: [...] }, not {}");
  });
});

describe("a stand-in agents app", () => {
  it("checks and records what the app under test, a provider, reports", async () => {
    const agents = agentsApp();
    const fake = createFakeHost({
      manifest: { id: "harbor", name: "Harbor", version: "0.1.0", hostApi: 0, capabilities: [], calls: [SESSIONS_APP_ID] },
      apps: { [SESSIONS_APP_ID]: agents.handlers },
    });
    const r = await connect({ transport: fake.transport, keySource: null });
    if (r.status !== "connected") throw new Error(r.status);
    const { started } = createTestProvider().reports;
    const answer = await r.host.apps.call(SESSIONS_APP_ID, PROVIDER_REPORT_SESSIONS_METHOD, { sessions: started } as unknown as JsonValue);
    expect(answer).toEqual({ refused: [] });
    expect([...agents.sessions.keys()]).toEqual(started.map((s) => `harbor/${s.id}`));
  });
});
