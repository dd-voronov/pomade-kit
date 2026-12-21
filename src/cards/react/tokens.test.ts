// The chart's colors, sizes and shadow are tokens of tokens.css, in every theme it has.

import { describe, expect, it } from "vitest";

import { filesUnder, read } from "../../../scripts/port/files.ts";
import { TOKEN_MAPS } from "../../../scripts/port/manifest.ts";
import { placeOf, PORTED_ROOT } from "../../../scripts/port/render.ts";

const CHART = "src/renderer/src/design/cards/RiskChart.tsx";
const map = TOKEN_MAPS[CHART]!;
const levels = map.computed!["riskTone(point.level)"]!;

/** Each rule of tokens.css by its selector: `:root` and one per further theme. */
const rules = new Map(
  [...read("src/tokens/tokens.css")!.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [
    selector!.trim(),
    new Map([...body!.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name!, value!.trim()])),
  ]),
);
/** What a token is in a theme: the theme's own value, else the root's, through any token it names. */
function valueOf(theme: string, token: string): string | undefined {
  const value = rules.get(theme)?.get(token) ?? rules.get(":root")?.get(token);
  const named = /^var\(--([\w-]+)\)$/.exec(value ?? "")?.[1];
  return named ? valueOf(theme, named) : value;
}
const themes = [...rules.keys()];

describe("the chart's tokens", () => {
  it("finds a theme at the root of tokens.css", () => {
    expect(themes).toContain(":root");
  });

  it("maps the variables of every ported file that has any", () => {
    const reading = filesUnder(`${PORTED_ROOT}/renderer`).filter((path) => read(`${PORTED_ROOT}/renderer/${path}`)!.includes("var(--"));
    expect(reading.map((path) => `${PORTED_ROOT}/renderer/${path}`)).toEqual(Object.keys(TOKEN_MAPS).map((path) => placeOf(PORTED_ROOT, path)));
  });

  describe.each(themes)("in %s", (theme) => {
    it.each([...new Set([...Object.values(map.names), ...Object.values(levels)])])("has --%s", (token) => {
      expect(valueOf(theme, token)).toBeTruthy();
    });

    it("gives low, medium and high a color each", () => {
      expect(new Set(["ok", "warn", "danger"].map((tone) => valueOf(theme, levels[tone]!))).size).toBe(3);
    });

    it("keeps the shape see-through, so the rings show under it", () => {
      const alpha = /^rgba\([^)]*,\s*([\d.]+)\)$/.exec(valueOf(theme, map.names["accent-dim"]!) ?? "")?.[1];
      expect(Number(alpha)).toBeGreaterThan(0);
      expect(Number(alpha)).toBeLessThan(0.5);
    });
  });
});
