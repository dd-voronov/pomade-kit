// The hello example's always-on backend as an installed copy runs it: the app built
// (`examples/hello/build.ts`) into a folder with no `node_modules` of this repo above it, its
// backend started from there against the fake host's socket. It starts the app's keeper with a
// ticking demo service, serves the app's `status` with the ticker's state, tells the keeper Pomade's theme, for
// the programs that ask, and the service keeps
// running after the backend is gone — as it does when Pomade quits.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { FIXTURES, TEST_ENV, connect, isAliveForTest, killKeepers, sleep, tmpDir, track, waitFor } from "./test-helpers.js";
import { connectKeeper } from "../node/keeper.js";
import { createFakeHost } from "../fake-host/fake-host.js";
import { serveFakeHost } from "../fake-host/node/socket.js";
import type { Theme, ThemeInfo } from "../protocol/index.js";

const themeNamed = (base: Theme): ThemeInfo => ({ id: base, name: base, base, tokens: { "--text": "#808080", "--panel-raised": "#101418", "--accent": "#4fb8d8" } });

const BUILD = resolve(FIXTURES, "../../../examples/hello/build.ts");

/** Every `node_modules` folder Node would search from `dir` up. */
function nodeModulesAbove(dir: string): string[] {
  const found: string[] = [];
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, "node_modules"))) found.push(join(d, "node_modules"));
    if (dirname(d) === d) return found;
  }
}

describe("hello's always-on backend, installed", { timeout: 60_000 }, () => {
  it("runs from its build folder alone: a ticker in the keeper that takes input and outlives the backend", async () => {
    const dir = tmpDir();
    const app = join(dir, "apps/hello");
    execFileSync(process.execPath, [BUILD, app], { stdio: "ignore" });
    // Only the app's own packages are within reach: nothing resolves from the kit's checkout.
    expect(nodeModulesAbove(join(app, "backend"))).toEqual([join(app, "node_modules")]);
    const socketPath = join(dir, "run/keepers/hello.sock");
    const stateDir = join(dir, "app-state/hello/keeper");
    const manifest = JSON.parse(readFileSync(join(app, "manifest.json"), "utf8")) as unknown;
    const fake = createFakeHost({ manifest, theme: themeNamed("light") });
    const pomade = await serveFakeHost(fake, { userData: dir });
    const env = pomade.env("backend");
    expect(env.POMADE_KEEPER_SOCKET).toBe(socketPath);
    const backend = spawn(process.execPath, [join(app, "backend/main.mjs")], { cwd: app, stdio: "ignore", env: { ...TEST_ENV, ...env } });
    try {
      const keeperPid = await waitFor(async () => {
        const r = await connectKeeper({ socketPath, app: "test", timeoutMs: 300 });
        if (r.status !== "connected") return 0;
        r.keeper.close();
        return r.keeper.keeper.pid;
      }, "the keeper");
      track(stateDir, "keeper", keeperPid);
      const viewer = await connect(socketPath, "viewer");
      const ticker = await waitFor(async () => (await viewer.k.list()).find((s) => s.id === "ticker"), "the ticker");
      track(stateDir, "session", ticker.pid);
      expect(ticker).toMatchObject({ title: "Ticker", state: "running", actions: [{ id: "restart", title: "Restart" }] });
      const status = await waitFor(() => fake.callApi("status").catch(() => null), "the backend to serve its API");
      expect(status).toEqual({ pid: backend.pid, ticker: "running" });
      await viewer.k.attach("ticker");
      await waitFor(() => viewer.output("ticker").includes("tick"), "a tick");
      viewer.k.input("ticker", "hi\r");
      await waitFor(() => viewer.output("ticker").includes("you typed: hi"), "the echo");

      const owner = await connect(socketPath, "owner", readFileSync(env.POMADE_APP_KEY_FILE ?? "", "utf8").trim());
      const heard = join(dir, "heard");
      const listener = await owner.k.spawn({ title: "listener", argv: [process.execPath, join(FIXTURES, "theme-listener.cjs")], cwd: dir, env: { THEME_LOG: heard } });
      track(stateDir, "session", listener.pid);
      await waitFor(() => existsSync(heard) && readFileSync(heard, "utf8").includes("[?997;2n"), "the program to hear the light theme");
      fake.setTheme(themeNamed("dark"));
      await waitFor(() => readFileSync(heard, "utf8").includes("[?997;1n"), "the program to hear of the dark theme");

      backend.kill("SIGKILL");
      await waitFor(() => backend.exitCode !== null || backend.signalCode !== null, "the backend to die");
      const before = viewer.output("ticker").length;
      await sleep(1500);
      expect(viewer.output("ticker").length).toBeGreaterThan(before);
      expect(isAliveForTest(keeperPid)).toBe(true);
    } finally {
      backend.kill("SIGKILL");
      killKeepers(stateDir);
      await pomade.close();
    }
  });
});
