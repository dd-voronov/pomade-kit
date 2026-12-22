import { describe, expect, it } from "vitest";
import type { GitRepoState, HostToAppMessage, ProjectRef } from "../protocol/index.js";
import { connect, type HostClient } from "../sdk/index.js";
import { createFakeHost, type FakeHost, type FakeHostOptions } from "./fake-host.js";

const MANIFEST = { id: "crew", name: "Crew", version: "1.0.0", hostApi: 0, capabilities: ["project.read", "project.create", "files.read"], events: { subscribe: ["project.created"] } };

function fake(options: FakeHostOptions = {}): FakeHost {
  return createFakeHost({
    manifest: MANIFEST,
    files: { "Projects/alpha/README.md": "# Alpha", "Notes/todo.md": "- a", "Loose.md": "x" },
    groups: [{ id: "tools", name: "Tools" }, { id: "inner", name: "Inner", parent: "tools" }],
    projects: [{ id: "alpha", name: "Alpha", root: "Projects/alpha", group: "tools" }],
    activeProject: "alpha",
    ...options,
  });
}

async function client(host: FakeHost): Promise<HostClient> {
  const r = await connect({ transport: host.createTransport(), keySource: null });
  if (r.status !== "connected") throw new Error(`not connected: ${r.status}`);
  return r.host;
}

function raw(host: FakeHost, options?: Parameters<FakeHost["attach"]>[1]) {
  const got: HostToAppMessage[] = [];
  const frame = host.attach((m) => got.push(m), options);
  let id = 0;
  frame.receive({ channel: "pomade", type: "hello", hostApi: 0 });
  const errorOf = (params?: unknown) => {
    const callId = String(++id);
    frame.receive({ channel: "pomade", type: "call", id: callId, method: "project.create", params });
    const reply = [...got].reverse().find((m) => m.type === "result" && m.id === callId);
    if (!reply || reply.type !== "result") throw new Error("no result");
    return reply.ok ? null : reply.error.code;
  };
  return { got, errorOf };
}

const repo = (root: string): GitRepoState => ({
  name: root === "" ? "workspace" : root.slice(root.lastIndexOf("/") + 1),
  root,
  absPath: `/ws/${root}`,
  remoteUrl: null,
  branch: "main",
  upstream: null,
  ahead: 0,
  behind: 0,
  hasCommits: true,
  changes: [],
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("project.create", () => {
  it("a new folder: created with its parents, the project joins its group, every agent visible, a repository asked; project.created fires; the active project stays", async () => {
    const host = fake();
    const app = await client(host);
    const created: ProjectRef[] = [];
    await app.events.subscribe("project.created", (p) => created.push(p));
    const { project, gitProblem } = await app.project.create({ name: " QuizLab ", groupId: "inner", folder: { new: "Projects/new/quizlab" } });
    await flush();
    expect(project).toEqual({ id: expect.any(String) as string, kind: "project", name: "QuizLab", root: "Projects/new/quizlab" });
    expect(gitProblem).toBeUndefined();
    expect(created).toEqual([project]);
    expect(await app.files.readFolder({ path: "Projects/new" })).toMatchObject({ entries: [{ path: "Projects/new/quizlab", kind: "dir" }] });
    const list = await app.project.list();
    expect(list.projects.find((p) => p.id === project.id)).toEqual({ ...project, groupId: "inner", groupPath: ["Tools", "Inner"], icon: null });
    expect(await app.project.getAgents({ projectId: project.id })).toEqual({ visibleAgents: ["*"] });
    expect(host.startedRepos).toEqual([{ root: "Projects/new/quizlab", message: "Start QuizLab" }]);
    expect(host.activeProject.id).toBe("alpha");
  });

  it("an existing folder: added as it is, ungrouped, no repository unless asked", async () => {
    const host = fake();
    const app = await client(host);
    const { project } = await app.project.create({ name: "Notes", folder: { existing: "Notes" } });
    expect((await app.project.list()).projects.find((p) => p.id === project.id)).toMatchObject({ root: "Notes", groupId: null, groupPath: [] });
    expect(host.startedRepos).toEqual([]);
    await app.project.create({ name: "Notes 2", groupId: null, folder: { existing: "Projects", git: true } });
    expect(host.startedRepos).toEqual([{ root: "Projects", message: "Start Notes 2" }]);
    await app.project.create({ name: "Plain", folder: { new: "Plain", git: false } });
    expect(host.startedRepos).toHaveLength(1);
  });

  it("refusals, each before anything is written", () => {
    const host = fake({ git: [repo("")] });
    const f = raw(host);
    const cases: [unknown, string][] = [
      [{ name: "X", folder: { new: "Projects/alpha" } }, "already-exists"],
      [{ name: "X", folder: { existing: "Projects/missing" } }, "not-found"],
      [{ name: "X", folder: { existing: "Loose.md" } }, "io-error"],
      [{ name: "X", folder: { new: "Loose.md/x" } }, "io-error"],
      [{ name: "alpha", folder: { new: "Projects/x" } }, "already-exists"],
      [{ name: "Workspace", folder: { new: "Projects/x" } }, "already-exists"],
      [{ name: "X", folder: { existing: "Projects/alpha" } }, "already-exists"],
      [{ name: "X", groupId: "ghost", folder: { new: "Projects/x" } }, "not-found"],
      [{ name: "X", folder: { new: "../x" } }, "outside-workspace"],
      [{ name: "X", folder: { new: "/tmp/x" } }, "outside-workspace"],
      [{ name: "X", folder: { new: ".pomade/x" } }, "capability-denied"],
      [{ name: "X", folder: { existing: "." } }, "already-exists"],
      [{ name: "X", folder: { existing: "Notes", git: true } }, "invalid-params"],
      [{ name: "", folder: { new: "Projects/x" } }, "invalid-params"],
      [{ name: "X", folder: { new: "a", existing: "b" } }, "invalid-params"],
      [undefined, "invalid-params"],
    ];
    for (const [params, code] of cases) expect(f.errorOf(params), JSON.stringify(params)).toBe(code);
    expect(host.startedRepos).toEqual([]);
    expect(f.got.some((m) => m.type === "event")).toBe(false);
    const ids = (f: FakeHost) => (f as unknown as { projects: { id: string }[] }).projects.map((p) => p.id);
    expect(ids(host)).toEqual(["alpha"]);
  });

  it("a folder inside a scripted repository can still be added without git, or with it when it is that repository", async () => {
    const host = fake({ git: [repo(""), repo("Notes")] });
    const app = await client(host);
    await app.project.create({ name: "Notes", folder: { existing: "Notes", git: true } });
    await app.project.create({ name: "Alpha 2", folder: { existing: "Projects" } });
    expect(host.startedRepos).toEqual([{ root: "Notes", message: "Start Notes" }]);
  });

  it("needs project.create: project.write does not give it", () => {
    const host = fake({ manifest: { ...MANIFEST, id: "writer", capabilities: ["project.read", "project.write"] } });
    expect(raw(host).errorOf({ name: "X", folder: { new: "Projects/x" } })).toBe("capability-denied");
  });

  it("answers a backend over the socket surface too", () => {
    const host = fake({ manifest: { ...MANIFEST, backend: { entry: "b.mjs", mode: "with-pomade" } } });
    expect(raw(host, { surface: "backend" }).errorOf({ name: "X", folder: { new: "Projects/x" } })).toBeNull();
  });
});
