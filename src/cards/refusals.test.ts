// The lifted words stand in the verbatim upstream copy, under the word map, as a whole string or template.

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { read } from "../../scripts/port/files.ts";
import { UPSTREAM_ROOT } from "../../scripts/port/render.ts";
import { applyWordMap } from "../../scripts/port/wordMap.ts";
import { REFUSALS } from "./refusals.js";

const SOURCES = ["src/core/pi/cardTool.ts", "src/core/orchestrator/crewmateCards.ts", "src/core/orchestrator/cardEmit.ts"];

/** Every string and template of the sources, each blank written `{}`. */
const texts = new Set<string>();
for (const path of SOURCES) {
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) texts.add(applyWordMap(node.text));
    if (ts.isTemplateExpression(node)) {
      texts.add(applyWordMap([node.head.text, ...node.templateSpans.map(({ literal }) => literal.text)].join("{}")));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, read(`${UPSTREAM_ROOT}/${path}`) ?? "", ts.ScriptTarget.ES2022, true));
}
const blanks = new Proxy({}, { get: () => "{}" });

describe("the lifted words", () => {
  it.each(Object.entries(REFUSALS))("%s is upstream's", (_name, words) => {
    expect(texts).toContain((words as (fills: object) => string)(blanks));
  });
});
