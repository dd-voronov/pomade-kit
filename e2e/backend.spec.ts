// Hello with its real backend, both against one fake host: the backend (a Node process) connects
// to the fake host's socket as to Pomade, the UI runs in the frame relay's page with its frames on
// the same fake host in this test process — so the UI's `apps.call` goes through the fake host's
// broker to the backend and back, and the app's own tabs open, focus and change route as in Pomade.
// The backend runs from a copy of the built app folder (`npm run hello:build`, run by the e2e's web
// server) outside this repo, as from an installed copy.

import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import { connectSocket } from "../src/node/index.js";
import { createFakeHost, type FakeHost } from "../src/fake-host/index.js";
import { checkQuickActionChoices, checkQuickActionRun, quickActionRunParams } from "../src/protocol/index.js";
import { serveFakeHost, serveFrameRelay, type FakeSocket, type FrameRelay } from "../src/fake-host/node/index.js";
import manifest from "../examples/hello/public/manifest.json" with { type: "json" };
import { APP_ORIGIN } from "./ports.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const APP = APP_ORIGIN;

/** The relay's page runs dist/: it must be built from the current sources. */
function requireFreshDist(): void {
  const built = join(ROOT, "dist/node/socket.js");
  if (!existsSync(built)) throw new Error("run `npm run build` first: the relay's page runs dist/");
  const newest = (dir: string): number =>
    Math.max(...readdirSync(dir).map((f) => (f.endsWith(".ts") && !f.endsWith(".test.ts") ? statSync(join(dir, f)).mtimeMs : 0)));
  for (const dir of ["src/node", "src/sdk", "src/protocol", "src/fake-host"]) {
    if (newest(join(ROOT, dir)) > statSync(built).mtimeMs) throw new Error(`dist/ is older than ${dir}: run \`npm run build\``);
  }
}

interface World {
  fake: FakeHost;
  server: FakeSocket;
  relay: FrameRelay;
  userData: string;
  backend: ChildProcess | null;
}

let world: World;
/** The installed copy of hello's build folder. */
let installed = "";

/** A socket client of the app, as a second backend connection would be. */
async function socketClient() {
  const r = await connectSocket({ env: world.server.env("backend"), timeoutMs: 2000 });
  if (r.status !== "connected") throw new Error(`socket client: ${r.status}`);
  return r.host;
}

/** A frame of the relay's page: `panel` (hello's panel) or an app tab's frame (`tab-<tabId>`). */
function frame(page: Page, frameId: string) {
  return page.frameLocator(`[data-testid="${frameId === "panel" ? "panel-frame-hello" : `tab-frame-${frameId.slice("tab-".length)}`}"]`);
}

/** Start hello's backend with the environment Pomade gives it — without a keeper socket: the
 *  keeper is covered by the keeper's own tests, and the status says the keeper is not running. */
function startBackend(): ChildProcess {
  const { POMADE_KEEPER_SOCKET: _keeper, ...env } = world.server.env("backend");
  const child = spawn(process.execPath, [join(installed, "backend/main.mjs")], { cwd: installed, stdio: "ignore", env: { ...process.env, ...env } });
  world.backend = child;
  return child;
}

async function stopBackend(): Promise<void> {
  const child = world.backend;
  world.backend = null;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((r) => child.once("exit", r));
  child.kill("SIGKILL");
  await gone;
}

test.beforeAll(() => {
  requireFreshDist();
  installed = mkdtempSync("/tmp/pk-hello-");
  cpSync(join(ROOT, "examples/hello/dist"), installed, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  const userData = mkdtempSync("/tmp/pk-e2e-");
  const fake = createFakeHost({
    manifest,
    pomadeVersion: "0.0.0-e2e",
    projects: [
      { id: "alpha", name: "Alpha", root: "Projects/alpha" },
      { id: "beta", name: "Beta", root: "Projects/beta" },
    ],
    activeProject: "alpha",
    files: { "Projects/alpha/docs/roadmap/E-001-first.md": "---\nid: E-001\nstatus: planned\ntitle: First\n---\n" },
  });
  const server = await serveFakeHost(fake, { userData });
  const relay = await serveFrameRelay(fake, { app: APP });
  world = { fake, server, relay, userData, backend: null };
  await page.goto(relay.url);
  await expect(frame(page, "panel").getByTestId("state")).toHaveText("Project: Alpha");
});

test.afterEach(async () => {
  await stopBackend();
  await world.relay.close();
  await world.server.close();
  rmSync(world.userData, { recursive: true, force: true });
});

test.afterAll(() => {
  if (installed) rmSync(installed, { recursive: true, force: true });
});

test("the UI asks its backend through the broker and shows the answer; without the backend it says so", async ({ page }) => {
  const panel = frame(page, "panel");
  await panel.getByTestId("ask-backend").click();
  await expect(panel.getByTestId("backend-status")).toHaveText("Backend: not running");

  const backend = startBackend();
  await expect.poll(() => world.server.clients()).toEqual([{ role: "backend" }]);
  // The backend serves the app's API once connected.
  await expect.poll(() => world.fake.callApi("status").then(() => true, () => false)).toBe(true);
  await panel.getByTestId("ask-backend").click();
  await expect(panel.getByTestId("backend-status")).toHaveText(`Backend: pid ${backend.pid} · keeper not running`);
  await page.screenshot({ path: process.env.KIT_SCREENSHOT_DIR ? join(process.env.KIT_SCREENSHOT_DIR, "backend-status.png") : test.info().outputPath("backend-status.png") });

  // The backend's process ends: its server is withdrawn, the UI falls back.
  await stopBackend();
  await expect.poll(() => world.server.clients()).toEqual([]);
  await panel.getByTestId("ask-backend").click();
  await expect(panel.getByTestId("backend-status")).toHaveText("Backend: not running");
});

test("the backend reconnects when the fake host comes back, and serves again", async ({ page }) => {
  startBackend();
  await expect.poll(() => world.server.clients()).toEqual([{ role: "backend" }]);
  await world.server.close();
  world.server = await serveFakeHost(world.fake, { userData: world.userData });
  await expect.poll(() => world.server.clients(), { timeout: 10_000 }).toEqual([{ role: "backend" }]);
  const panel = frame(page, "panel");
  await panel.getByTestId("ask-backend").click();
  await expect(panel.getByTestId("backend-status")).toHaveText(/^Backend: pid \d+ · keeper not running$/);
});

test("the app's own tab: opened from the UI, focused again, and moved to a new route from a socket client", async ({ page }) => {
  const panel = frame(page, "panel");
  await panel.getByTestId("open-tab").click();
  await expect.poll(() => world.fake.appTabs).toEqual([{ tabId: "app-tab-1", projectId: "alpha", route: "roadmap" }]);
  const tab = frame(page, "tab-app-tab-1");
  await expect(tab.getByTestId("route")).toHaveText("Route: roadmap");

  await panel.getByTestId("open-tab").click();
  await expect.poll(() => world.fake.appTabChanges.map((c) => c.change)).toEqual(["open", "focus"]);

  // A socket client opens the app at another route in that project: the open tab follows.
  const host = await socketClient();
  await host.tabs.openApp({ route: "today", projectId: "alpha" });
  await expect(tab.getByTestId("route")).toHaveText("Route: today");
  expect(world.fake.appTabChanges.map((c) => c.change)).toEqual(["open", "focus", "route", "focus"]);
  // Without a project, a socket client's tab is the Workspace's.
  await host.tabs.openApp({ route: "today" });
  expect(world.fake.appTabs.map((t) => t.projectId)).toEqual(["alpha", "__workspace__"]);
  await expect(frame(page, "tab-app-tab-2").getByTestId("route")).toHaveText("Route: today");
  host.close();
});

test("quick actions: Pomade reads the choices and runs the action; the backend answers with the message, or why not", async () => {
  startBackend();
  await expect.poll(() => world.fake.callApi("greetings").then(checkQuickActionChoices, () => null)).toEqual({
    ok: true,
    choices: [
      { value: "hello", label: "Hello" },
      { value: "good-morning", label: "Good morning" },
    ],
  });
  const answer = await world.fake.callApi("greet", quickActionRunParams("beta", "good-morning"));
  expect(checkQuickActionRun(answer)).toEqual({ ok: true, answer: { message: "Good morning, Beta" } });
  expect(world.fake.published).toEqual([{ name: "greeted", payload: { from: "backend", greeting: "good-morning" } }]);
  await expect(world.fake.callApi("greet", quickActionRunParams("beta", "ahoy"))).rejects.toThrow("This greeting is gone. Choose another in Settings.");
});

test("the About view opens in its own tab, beside the main one", async ({ page }) => {
  await frame(page, "panel").getByTestId("open-tab").click();
  // The page asks for its tab after the click; the other one is opened second.
  await expect.poll(() => world.fake.appTabs).toHaveLength(1);
  world.fake.openAppTab({ route: "about" });
  await expect.poll(() => world.fake.appTabs).toEqual([
    { tabId: "app-tab-1", projectId: "alpha", route: "roadmap" },
    { tabId: "app-tab-2", projectId: "alpha", route: "about", key: "about", kind: "about", title: "About Hello" },
  ]);
  const about = frame(page, "tab-app-tab-2");
  await expect(about.getByTestId("about")).toBeVisible();
  await expect(about.getByTestId("keyed")).toBeHidden();
  await page.screenshot({ path: process.env.KIT_SCREENSHOT_DIR ? join(process.env.KIT_SCREENSHOT_DIR, "T-435-about-own-tab.png") : test.info().outputPath("about-own-tab.png") });
  await frame(page, "panel").getByTestId("open-tab").click();
  await expect.poll(() => world.fake.appTabInFront?.tabId).toBe("app-tab-1");
});

test("keyed output tabs: one per run, retitled and closed from inside the tab", async ({ page }) => {
  const panel = frame(page, "panel");
  await panel.getByTestId("open-output-scraper").click();
  await panel.getByTestId("open-output-deploy").click();
  await panel.getByTestId("open-output-scraper").click();
  await expect.poll(() => world.fake.appTabs).toEqual([
    { tabId: "app-tab-1", projectId: "alpha", route: "output/scraper", key: "output:scraper", kind: "output", title: "Scraper · output" },
    { tabId: "app-tab-2", projectId: "alpha", route: "output/deploy", key: "output:deploy", kind: "output", title: "Deploy · output" },
  ]);
  await expect.poll(() => world.fake.appTabChanges.map((c) => c.change)).toEqual(["open", "open", "focus"]);
  // Deploy's tab to the front again.
  await panel.getByTestId("open-output-deploy").click();
  await expect.poll(() => world.fake.appTabChanges.at(-1)).toMatchObject({ change: "focus", tab: { tabId: "app-tab-2" } });
  const deploy = frame(page, "tab-app-tab-2");
  await expect(deploy.getByTestId("tab-key")).toHaveText("Keyed tab output:deploy · kind output");
  await expect(frame(page, "panel").getByTestId("keyed")).toBeHidden();
  await deploy.getByTestId("retitle-tab").click();
  await expect.poll(() => world.fake.appTabs[1]?.title).toBe("Deploy · done");
  await deploy.getByTestId("close-tab").click();
  await expect.poll(() => world.fake.appTabs.map((t) => t.key)).toEqual(["output:scraper"]);
});
