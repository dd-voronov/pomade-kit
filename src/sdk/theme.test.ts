import { describe, expect, it } from "vitest";
import type { ThemeInfo } from "../protocol/index.js";
import { createClient } from "./client.js";
import { mockTransport, WELCOME } from "./test-helpers.js";
import { applyTheme, followTheme, THEME_ATTRIBUTE, type ThemeRoot } from "./theme.js";

function root(): ThemeRoot & { attrs: Record<string, string>; props: Record<string, string> } {
  const attrs: Record<string, string> = {};
  const props: Record<string, string> = {};
  return {
    attrs,
    props,
    setAttribute: (name, value) => void (attrs[name] = value),
    style: { setProperty: (name, value) => void (props[name] = value), removeProperty: (name) => void delete props[name] },
  };
}

const NEON: ThemeInfo = { id: "neon-club", name: "Neon club", base: "dark", tokens: { "--bg": "#120b1f", "--glow": "#ff4fb0" } };
const PAPER: ThemeInfo = { id: "paper", name: "Paper", base: "light", tokens: { "--bg": "#f8f2e7" } };

function client(theme: "light" | "dark" = "light", themeInfo?: ThemeInfo) {
  const mock = mockTransport();
  const { hostApi, pomadeVersion, appId, surface, route, project } = WELCOME;
  const host = createClient(mock.transport, { hostApi, pomadeVersion, appId, surface, route, project, theme, ...(themeInfo ? { themeInfo } : {}) });
  const changed = (payload: unknown) => mock.deliver({ channel: "pomade", type: "event", name: "theme.changed", payload });
  return { host, changed };
}

describe("host.theme", () => {
  it("starts at the welcome's theme and follows theme.changed", () => {
    const { host, changed } = client("dark");
    const seen: string[] = [];
    const off = host.theme.onChange((t) => seen.push(t));
    expect(host.theme.get()).toBe("dark");
    changed({ theme: "light" });
    expect(host.theme.get()).toBe("light");
    expect(seen).toEqual(["light"]);
    off();
    changed({ theme: "dark" });
    expect(host.theme.get()).toBe("dark");
    expect(seen).toEqual(["light"]);
  });

  it("gives the theme itself, and says every change, the base the same or not", () => {
    const { host, changed } = client("light", PAPER);
    expect(host.theme.info()).toEqual(PAPER);
    const seen: unknown[] = [];
    host.theme.onChange((theme, info) => seen.push([theme, info?.id ?? null, host.theme.info()?.id ?? null]));
    changed({ theme: "dark", themeInfo: NEON });
    changed({ theme: "dark", themeInfo: { ...NEON, id: "espresso" } });
    changed({ theme: "dark" });
    expect(seen).toEqual([["dark", "neon-club", "neon-club"], ["dark", "espresso", "espresso"], ["dark", null, null]]);
  });

  it("is null in a Pomade that says only light or dark", () => {
    expect(client("dark").host.theme.info()).toBeNull();
  });

  it("ignores a malformed theme.changed", () => {
    const { host, changed } = client();
    changed({ theme: "blue" });
    changed("dark");
    expect(host.theme.get()).toBe("light");
  });
});

describe("applyTheme / followTheme", () => {
  it("applyTheme writes data-theme on the root", () => {
    const r = root();
    applyTheme("dark", r);
    expect(THEME_ATTRIBUTE).toBe("data-theme");
    expect(r.attrs).toEqual({ "data-theme": "dark" });
  });

  it("followTheme puts the host's theme on the root now and on every change, until stopped", () => {
    const { host, changed } = client();
    const r = root();
    const stop = followTheme(host, r);
    expect(r.attrs["data-theme"]).toBe("light");
    changed({ theme: "dark" });
    expect(r.attrs["data-theme"]).toBe("dark");
    stop();
    changed({ theme: "light" });
    expect(r.attrs["data-theme"]).toBe("dark");
  });

  it("a theme's own colours go onto the root, and none of the theme before is left", () => {
    const { host, changed } = client("dark", NEON);
    const r = root();
    followTheme(host, r);
    expect(r.attrs).toEqual({ "data-theme": "dark" });
    expect(r.props).toEqual({ "--bg": "#120b1f", "--glow": "#ff4fb0", "color-scheme": "dark" });
    changed({ theme: "light", themeInfo: PAPER });
    expect(r.attrs).toEqual({ "data-theme": "light" });
    expect(r.props).toEqual({ "--bg": "#f8f2e7", "color-scheme": "light" });
    changed({ theme: "dark" });
    expect(r.attrs).toEqual({ "data-theme": "dark" });
    expect(r.props).toEqual({});
  });

  it("leaves what the app itself set on its root", () => {
    const r = root();
    r.style?.setProperty("--app-width", "20px");
    applyTheme(NEON, r);
    applyTheme("light", r);
    expect(r.props).toEqual({ "--app-width": "20px" });
  });

  it("a root that takes no style gets the attribute", () => {
    const attrs: Record<string, string> = {};
    applyTheme(NEON, { setAttribute: (name, value) => void (attrs[name] = value) });
    expect(attrs).toEqual({ "data-theme": "dark" });
  });

  it("without a document, the root must be given", () => {
    expect(() => applyTheme("light")).toThrow(/no document/);
  });
});
