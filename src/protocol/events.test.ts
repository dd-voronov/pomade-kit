import { describe, expect, it } from "vitest";
import {
  checkEventPayload,
  checkHasSubscribers,
  checkPublish,
  checkSubscribe,
  checkUnsubscribe,
  EVENT_PAYLOAD_MAX_BYTES,
  isAppEventName,
  isBusEventName,
  isUnknownPlatformEventName,
  parseBusEventName,
  PLATFORM_EVENTS,
  qualifiedEventName,
  type ManifestEvents,
} from "./events.js";
import { parseHostMessage } from "./guards.js";
import { parseManifest } from "./manifest.js";

const BASE = { id: "pomade-runner", name: "Runner", version: "0.1.0", hostApi: 0, capabilities: [] };
const DECLARED: ManifestEvents = { publish: ["run.started", "run.finished"], subscribe: ["project.renamed", "pomade-agents:session.closed"] };

describe("event names", () => {
  it("platform events are the documented twenty", () => {
    expect(PLATFORM_EVENTS).toEqual([
      "pomade.ready",
      "project.created",
      "project.renamed",
      "project.removed",
      "project.opened",
      "project.changed",
      "project.updated",
      "theme.changed",
      "agentTab.exited",
      "agentTab.changed",
      "agentTab.promptDropped",
      "attachedTab.action",
      "power.sleep",
      "power.wake",
      "app.backend",
      "browsers.changed",
      "browsers.returned",
      "browsers.slotFree",
      "browsers.unanswered",
      "workspaceRow.changed",
    ]);
  });

  it.each([
    ["run.started", true],
    ["run", true],
    ["session.statusChanged", true],
    ["a1.b2", true],
    ["Run.started", false],
    ["run..started", false],
    ["run.", false],
    [".run", false],
    ["run-started", false],
    ["run:started", false],
    ["", false],
    ["a".repeat(64), true],
    ["a".repeat(65), false],
  ])("app event name %j → %s", (name, ok) => {
    expect(isAppEventName(name)).toBe(ok);
  });

  it("splits bus names: platform, qualified app events, nothing else", () => {
    expect(parseBusEventName("project.renamed")).toEqual({ kind: "platform", name: "project.renamed" });
    expect(parseBusEventName("pomade-runner:run.finished")).toEqual({ kind: "app", appId: "pomade-runner", event: "run.finished" });
    expect(parseBusEventName(qualifiedEventName("hello", "pinged"))).toEqual({ kind: "app", appId: "hello", event: "pinged" });
    for (const bad of ["project.deleted", "run.finished", "Pomade:run", "x:run", "pomade-runner:", ":run", "a:b:c", 3, null]) {
      expect(parseBusEventName(bad)).toBeNull();
      expect(isBusEventName(bad)).toBe(false);
    }
  });
});

describe("payloads", () => {
  it("accepts plain JSON up to 64 KiB", () => {
    expect(checkEventPayload(null)).toBeNull();
    expect(checkEventPayload({ id: "r1", ok: true, steps: [1, 2] })).toBeNull();
    expect(checkEventPayload("é".repeat(EVENT_PAYLOAD_MAX_BYTES / 2))).toMatch(/at most 65536 bytes/);
    expect(checkEventPayload({ when: new Date(0) })).toMatch(/plain JSON/);
    expect(checkEventPayload(Number.NaN)).toMatch(/plain JSON/);
    expect(checkEventPayload(undefined)).toMatch(/plain JSON/);
  });
});

describe("manifest events", () => {
  it("parses publish and subscribe lists", () => {
    const r = parseManifest({ ...BASE, events: DECLARED });
    expect(r.ok && r.manifest.events).toEqual(DECLARED);
    expect(r.ok && r.unsupportedKeys).toEqual([]);
  });

  it("either list may be missing", () => {
    const r = parseManifest({ ...BASE, events: { subscribe: ["pomade.ready"] } });
    expect(r.ok && r.manifest.events).toEqual({ publish: [], subscribe: ["pomade.ready"] });
  });

  it("a manifest without events has none", () => {
    const r = parseManifest(BASE);
    expect(r.ok && r.manifest.events).toBeUndefined();
  });

  it("reports every invalid entry by index, and repeats on the later one", () => {
    const r = parseManifest({
      ...BASE,
      events: { publish: ["run.started", "Bad", "run.started"], subscribe: ["Project.Deleted", "pomade-agents:session.closed", 7] },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field)).toEqual(["events.publish[1]", "events.publish[2]", "events.subscribe[0]", "events.subscribe[2]"]);
    expect(r.errors[1]!.message).toBe('"events.publish[2]" repeats "run.started"');
    expect(r.errors[2]!.message).toContain('(got "Project.Deleted")');
  });

  it("drops a platform event this kit does not know, with a warning", () => {
    const r = parseManifest({
      ...BASE,
      events: { publish: ["run.started"], subscribe: ["project.purged", "pomade.ready", "workspace.switched", "pomade-agents:session.closed"] },
    });
    expect(r).toMatchObject({ ok: true, unsupportedKeys: [] });
    expect(r.ok && r.manifest.events).toEqual({
      publish: ["run.started"],
      subscribe: ["pomade.ready", "pomade-agents:session.closed"],
      unknown: ["project.purged", "workspace.switched"],
    });
  });

  it("an only-unknown subscribe list subscribes to nothing; known events leave no unknown list", () => {
    const r = parseManifest({ ...BASE, events: { subscribe: ["project.purged"] } });
    expect(r.ok && r.manifest.events).toEqual({ publish: [], subscribe: [], unknown: ["project.purged"] });
    const known = parseManifest({ ...BASE, events: DECLARED });
    expect(known.ok && known.manifest.events).not.toHaveProperty("unknown");
  });

  it("an unknown platform event repeated is reported on the later entry", () => {
    const r = parseManifest({ ...BASE, events: { subscribe: ["project.purged", "project.purged"] } });
    expect(!r.ok && r.errors.map((e) => e.message)).toEqual(['"events.subscribe[1]" repeats "project.purged"']);
  });

  it("an app event keeps its check: malformed is an error, never dropped", () => {
    for (const bad of ["Pomade-Agents:session.closed", "pomade-agents:Session", "pomade-agents:", ":session.closed", "a:b:c"]) {
      const r = parseManifest({ ...BASE, events: { subscribe: [bad] } });
      expect(!r.ok && r.errors.map((e) => e.field), bad).toEqual(["events.subscribe[0]"]);
    }
  });

  it("publish never drops: an unknown platform-shaped name there is the app's own event", () => {
    const r = parseManifest({ ...BASE, events: { publish: ["project.purged"] } });
    expect(r.ok && r.manifest.events).toEqual({ publish: ["project.purged"], subscribe: [] });
  });

  it("names a platform event this kit does not know by shape", () => {
    expect(isUnknownPlatformEventName("project.purged")).toBe(true);
    expect(isUnknownPlatformEventName("session")).toBe(true);
    expect(isUnknownPlatformEventName("project.removed")).toBe(false);
    expect(isUnknownPlatformEventName("pomade-agents:session.closed")).toBe(false);
    expect(isUnknownPlatformEventName("Project.Purged")).toBe(false);
    expect(isUnknownPlatformEventName("a".repeat(65))).toBe(false);
    expect(isUnknownPlatformEventName(7)).toBe(false);
  });

  it("rejects a non-object and non-array lists", () => {
    const bad = parseManifest({ ...BASE, events: ["run"] });
    expect(!bad.ok && bad.errors.map((e) => e.field)).toEqual(["events"]);
    const lists = parseManifest({ ...BASE, events: { publish: "run", subscribe: {} } });
    expect(!lists.ok && lists.errors.map((e) => e.field)).toEqual(["events.publish", "events.subscribe"]);
  });
});

describe("call checks", () => {
  it("publish: a declared own event, payload default null", () => {
    expect(checkPublish(DECLARED, { name: "run.started" })).toEqual({ ok: true, name: "run.started", payload: null });
    expect(checkPublish(DECLARED, { name: "run.finished", payload: { ok: true } })).toEqual({
      ok: true,
      name: "run.finished",
      payload: { ok: true },
    });
    expect(checkPublish(DECLARED, { name: "run.paused" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(checkPublish(undefined, { name: "run.started" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(checkPublish(DECLARED, { name: "pomade-runner:run.started" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkPublish(DECLARED, { name: "run.started", payload: () => 1 })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("subscribe: a declared bus event", () => {
    expect(checkSubscribe(DECLARED, { name: "project.renamed" })).toEqual({ ok: true, name: "project.renamed" });
    expect(checkSubscribe(DECLARED, { name: "pomade-agents:session.closed" })).toEqual({ ok: true, name: "pomade-agents:session.closed" });
    expect(checkSubscribe(DECLARED, { name: "pomade.ready" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(checkSubscribe(DECLARED, { name: "session.closed" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkSubscribe(DECLARED, { name: "Session.Closed" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkSubscribe(DECLARED, { name: "pomade-agents:Bad" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkSubscribe(DECLARED, { name: "pomade-agents:session.opened" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(checkSubscribe(DECLARED, {})).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("subscribe: a platform event this kit does not know is accepted when the manifest declared it", () => {
    const withUnknown: ManifestEvents = { ...DECLARED, unknown: ["project.purged"] };
    expect(checkSubscribe(withUnknown, { name: "project.purged" })).toEqual({ ok: true, name: "project.purged" });
    expect(checkSubscribe(withUnknown, { name: "project.renamed" })).toEqual({ ok: true, name: "project.renamed" });
    expect(checkSubscribe(withUnknown, { name: "workspace.switched" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkSubscribe(DECLARED, { name: "project.purged" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
    expect(checkSubscribe(undefined, { name: "project.purged" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("unsubscribe: any string", () => {
    expect(checkUnsubscribe({ name: "anything" })).toEqual({ ok: true, name: "anything" });
    expect(checkUnsubscribe({ name: 1 })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("hasSubscribers: a declared own event", () => {
    expect(checkHasSubscribers(DECLARED, { name: "run.finished" })).toEqual({ ok: true, name: "run.finished" });
    expect(checkHasSubscribers(DECLARED, { name: "run.paused" })).toMatchObject({ ok: false, error: { code: "capability-denied" } });
    expect(checkHasSubscribers(DECLARED, { name: "x:y" })).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });
});

describe("bus events on the wire", () => {
  const ev = (name: string, payload: unknown) => parseHostMessage({ channel: "pomade", type: "event", name, payload });
  const project = { id: "p1", kind: "project", name: "Alpha", root: "Projects/alpha" };

  it("parses platform events by shape", () => {
    expect(ev("pomade.ready", { startId: "s1", extra: 1 })).toEqual({ channel: "pomade", type: "event", name: "pomade.ready", payload: { startId: "s1" } });
    expect(ev("pomade.ready", {})).toBeNull();
    expect(ev("pomade.ready", { startId: 7 })).toBeNull();
    expect(ev("project.created", project)).toMatchObject({ name: "project.created", payload: project });
    expect(ev("project.opened", project)).toMatchObject({ name: "project.opened" });
    expect(ev("project.removed", project)).toEqual({ channel: "pomade", type: "event", name: "project.removed", payload: project });
    expect(ev("project.removed", { id: "p1" })).toBeNull();
    expect(ev("project.renamed", { project, previous: { ...project, name: "Old" } })).toMatchObject({
      payload: { project, previous: { ...project, name: "Old" } },
    });
    const info = { ...project, groupId: "g1", groupPath: ["Tools"], icon: null };
    expect(ev("project.updated", { project: info, changes: ["group", "agents"] })).toMatchObject({
      name: "project.updated",
      payload: { project: info, changes: ["group", "agents"] },
    });
    expect(ev("project.updated", { project: { ...info, groupId: null, groupPath: [], extra: 1 }, changes: ["settings"] })).toEqual({
      channel: "pomade",
      type: "event",
      name: "project.updated",
      payload: { project: { ...info, groupId: null, groupPath: [] }, changes: ["settings"] },
    });
    expect(ev("project.updated", { project: info, changes: [] })).toBeNull();
    expect(ev("project.updated", { project: info, changes: ["name"] })).toBeNull();
    expect(ev("project.updated", { project: info, changes: ["group", "group"] })).toBeNull();
    expect(ev("project.updated", { project, changes: ["group"] })).toBeNull();
    expect(ev("project.updated", { project: { ...info, kind: "workspace" }, changes: ["group"] })).toBeNull();
    // The icon: emoji, picture or none, each carried as it is; extra keys dropped; a malformed one refuses the event.
    const emoji = { ...info, icon: { kind: "emoji", text: "🚀" } };
    const picture = { ...info, icon: { kind: "picture", url: "data:image/webp;base64,AAAA", tint: false } };
    expect(ev("project.updated", { project: emoji, changes: ["icon"] })).toMatchObject({ payload: { project: emoji, changes: ["icon"] } });
    expect(ev("project.updated", { project: { ...picture, icon: { ...picture.icon, size: 9 } }, changes: ["icon"] })).toMatchObject({
      payload: { project: picture, changes: ["icon"] },
    });
    // A Pomade that doesn't send icons: the project is accepted, its icon absent (not null).
    const { icon: _none, ...older } = info;
    const fromOlder = ev("project.updated", { project: older, changes: ["group"] });
    expect(fromOlder).toEqual({ channel: "pomade", type: "event", name: "project.updated", payload: { project: older, changes: ["group"] } });
    expect("icon" in (fromOlder as { payload: { project: object } }).payload.project).toBe(false);
    for (const icon of [
      "🚀",
      { kind: "emoji", text: "" },
      { kind: "emoji" },
      { kind: "picture", url: "data:x" },
      { kind: "picture", url: "", tint: false },
      { kind: "library", id: "lib:x" },
    ]) {
      expect(ev("project.updated", { project: { ...info, icon }, changes: ["icon"] })).toBeNull();
    }
    const exited = { tabId: "t1", projectId: "p1", agentId: "claude", sessionId: null, reason: "tab-closed" };
    expect(ev("agentTab.exited", exited)).toMatchObject({ payload: exited });
    expect(ev("agentTab.exited", { ...exited, reason: "killed" })).toBeNull();
    const dropped = { tabId: "t1", projectId: "p1", agentId: "claude" };
    expect(ev("agentTab.promptDropped", { ...dropped, extra: 1 })).toEqual({ channel: "pomade", type: "event", name: "agentTab.promptDropped", payload: dropped });
    expect(ev("agentTab.promptDropped", { tabId: "t1", projectId: "p1" })).toBeNull();
    expect(ev("agentTab.promptDropped", { ...dropped, tabId: 1 })).toBeNull();
    expect(ev("agentTab.promptDropped", null)).toBeNull();
    expect(ev("workspaceRow.changed", { hidden: true, extra: 1 })).toEqual({ channel: "pomade", type: "event", name: "workspaceRow.changed", payload: { hidden: true } });
    expect(ev("workspaceRow.changed", { hidden: "yes" })).toBeNull();
    expect(ev("workspaceRow.changed", null)).toBeNull();
    expect(ev("project.created", { id: "p1" })).toBeNull();
    expect(ev("pomade.ready", null)).toBeNull();
  });

  it("parses another app's event with any JSON payload, and the publisher's subscriber news", () => {
    expect(ev("pomade-runner:run.finished", { ok: [1, "x"] })).toMatchObject({ name: "pomade-runner:run.finished", payload: { ok: [1, "x"] } });
    expect(ev("events.subscribersChanged", { name: "run.finished", subscribed: true })).toMatchObject({
      payload: { name: "run.finished", subscribed: true },
    });
    expect(ev("events.subscribersChanged", { name: "run.finished" })).toBeNull();
    expect(ev("pomade-runner:Bad", 1)).toBeNull();
    expect(ev("run.finished", 1)).toBeNull();
  });
});
