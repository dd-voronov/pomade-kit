import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";

import { createFakeHost, type FakeHost } from "../fake-host/fake-host.js";
import { serveFakeHost } from "../fake-host/node/socket.js";
import type { TerminalTheme, Theme, ThemeInfo } from "../protocol/index.js";
import { connectSocket, followTerminalTheme } from "./index.js";

const theme = (id: string, base: Theme, background: string): ThemeInfo => ({
  id,
  name: id,
  base,
  tokens: { "--text": "#808080", "--panel-raised": background, "--accent": "#4fb8d8" },
});

/** What a backend hears of the theme from a Pomade whose theme is `now`. */
async function follow(now: Theme | ThemeInfo): Promise<{ fake: FakeHost; told: TerminalTheme[] }> {
  const userData = mkdtempSync(join(tmpdir(), "kit-theme-"));
  const manifest = { id: "hello", name: "Hello", version: "1.0.0", hostApi: 0, capabilities: [], backend: { entry: "main.mjs", mode: "with-pomade" }, events: { subscribe: ["theme.changed"] } };
  const fake = createFakeHost({ manifest, theme: now });
  const pomade = await serveFakeHost(fake, { userData });
  const r = await connectSocket({ env: pomade.env("backend") });
  if (r.status !== "connected") throw new Error(r.status);
  onTestFinished(async () => {
    r.host.close();
    await pomade.close();
    rmSync(userData, { recursive: true, force: true });
  });
  const told: TerminalTheme[] = [];
  await followTerminalTheme(r.host, (t) => told.push(t));
  return { fake, told };
}

it("a backend hears Pomade's theme with the welcome and on every change", async () => {
  const { fake, told } = await follow(theme("paper", "light", "#ffffff"));
  const paper = { base: "light", colours: ["#808080", "#ffffff", "#4fb8d8"] };
  expect(told).toEqual([paper]);
  fake.setTheme(theme("graphite", "dark", "#101010"));
  fake.setTheme(theme("espresso", "dark", "#201010"));
  await vi.waitFor(() => expect(told).toHaveLength(3));
  expect(told).toEqual([paper, { base: "dark", colours: ["#808080", "#101010", "#4fb8d8"] }, { base: "dark", colours: ["#808080", "#201010", "#4fb8d8"] }]);
});

it("and nothing from a Pomade that says only light or dark", async () => {
  const { fake, told } = await follow("light");
  fake.setTheme("dark");
  fake.setTheme(theme("graphite", "dark", "#101010"));
  await vi.waitFor(() => expect(told).toHaveLength(1));
  expect(told[0]?.colours[1]).toBe("#101010");
});
