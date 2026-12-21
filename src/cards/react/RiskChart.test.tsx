// What the chart draws before anyone touches it: Infinitary's own cases, on the ported copy. Hover, focus,
// Esc and the scrolling body are the e2e's (e2e/chart.spec.ts), in React 18 and 19.

import { parseDocument } from "htmlparser2";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RISK_DIMENSIONS, RISK_LABELS, type RiskAssessment } from "../index.js";
import { RiskChart } from "./index.js";

type Node = { name?: string; attribs?: Record<string, string>; children?: Node[] };

function all(node: Node, attribute: string, found: Node[] = []): Node[] {
  if (node.attribs && attribute in node.attribs) found.push(node);
  for (const child of node.children ?? []) all(child, attribute, found);
  return found;
}

const RISK: RiskAssessment = {
  declared: {
    blast: { level: "high", why: "The shelf, the store and every test that counts jars" },
    behavior: { level: "high", why: "Every shelf opens sorted by date" },
    undo: { level: "medium", why: "Saved shelf orders are rewritten once" },
    evidence: { level: "medium", why: "Tests pass; an empty shelf was not tried" },
    sensitivity: { level: "medium", why: "Rewrites saved shelf orders" },
    novelty: { level: "medium", why: "A new sorting rule beside the old" },
    deps: { level: "low", why: "Nothing added" },
  },
};

describe("the risk chart", () => {
  const root = parseDocument(renderToStaticMarkup(<RiskChart risk={RISK} />)) as unknown as Node;

  it("draws one dot per dimension in the radar's order, each named by its level in words", () => {
    const dots = all(root, "data-risk-dot");
    expect(dots.map((dot) => dot.attribs?.["data-risk-dot"])).toEqual([...RISK_DIMENSIONS]);
    expect(dots.map((dot) => dot.attribs?.["data-risk-level"])).toEqual(RISK_DIMENSIONS.map((dimension) => RISK.declared[dimension].level));
    // Each is a stop the keyboard reaches, with its words for a screen reader.
    expect(dots.every((dot) => dot.name === "button")).toBe(true);
    expect(dots[0]?.attribs?.["aria-label"]).toBe(`${RISK_LABELS.blast.label}: ${RISK_LABELS.blast.levels.high}`);
  });

  it("shows no note and no label at rest, and no word sums it up", () => {
    expect(all(root, "data-risk-note")).toEqual([]);
    const labels = all(root, "data-risk-axis");
    expect(labels).toHaveLength(RISK_DIMENSIONS.length);
    expect(labels.every((label) => /opacity:\s*0/.test(label.attribs?.style ?? ""))).toBe(true);
    expect(all(root, "data-lit")).toEqual([]);
  });
});
