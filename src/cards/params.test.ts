// The parameters of `emit_card`: which fields each seat is served, and that what is served is plain JSON
// Schema. Their words are held equal to upstream by ported.test.ts.

import { describe, expect, expectTypeOf, it } from "vitest";

import {
  type CrewmateBrowserCardParams,
  type CrewmateCardParams,
  crewmateBrowserCardParamsFor,
  crewmateCardParamsFor,
  EMIT_CARD_TOOL_NAME,
  FIRSTMATE_CARD_PARAMS,
  type FirstmateCardParams,
  LIVE_ATTACHMENT_LABEL_MAX,
  RISK_DIMENSIONS,
  RISK_WHY_MAX,
  RISK_WORDS,
} from "./index.js";

const SHARED = [
  "actions",
  "answering",
  "answers_message",
  "asks_again",
  "body",
  "contribution_reason",
  "expected_revision",
  "holds_place",
  "id",
  "operation_id",
  "reply",
  "required_actions",
  "title",
  "width",
];
const CREWMATE = [
  ...SHARED,
  "allows",
  "asking",
  "body_file",
  "continues",
  "design_only",
  "files",
  "interim",
  "parts",
  "presentation",
  "reads",
  "risk",
  "since_seen",
  "sql",
  "standing",
  "validation_request",
].sort();
const BROWSER = ["browser_button", "browser_handoff", "browser_page", "browser_sign_in"];
const FIRSTMATE = [...SHARED, "related", "review_task_id", "settles", "signs_off", "task_id", "validation_request"].sort();

type Served = { type: string; required: string[]; properties: Record<string, { description?: string }> };
const servedOf = (schema: object): Served => JSON.parse(JSON.stringify(schema)) as Served;
const wordsOf = (schema: object, field: string): string => servedOf(schema).properties[field]?.description ?? "";
const targetsOf = (schema: object): string[] =>
  [...JSON.stringify(servedOf(schema).properties.actions).matchAll(/"enum":(\["settings"[^\]]*\])/g)].flatMap((match) => JSON.parse(match[1] ?? "[]") as string[]);

describe("the parameters of emit_card", () => {
  it.each([
    ["a crewmate", crewmateCardParamsFor(), CREWMATE],
    ["a crewmate with a browser", crewmateBrowserCardParamsFor(), [...CREWMATE, ...BROWSER].sort()],
    ["the first mate", FIRSTMATE_CARD_PARAMS, FIRSTMATE],
  ])("give %s its own fields, only the title required", (_seat, schema, fields) => {
    const served = servedOf(schema);
    expect(served.type).toBe("object");
    expect(served.required).toEqual(["title"]);
    expect(Object.keys(served.properties).sort()).toEqual(fields);
    // Nothing is lost on the way to a tool server: the schema is plain JSON.
    expect(schema).toEqual(served);
  });

  it("offer each seat its own places to open", () => {
    expect(targetsOf(crewmateCardParamsFor())).toEqual(["settings", "subscriptions", "projects"]);
    expect(targetsOf(crewmateBrowserCardParamsFor())).toEqual(["settings", "subscriptions", "projects", "browser"]);
    expect(targetsOf(FIRSTMATE_CARD_PARAMS)).toEqual(["settings", "subscriptions", "projects", "wrapped"]);
  });

  it("name every risk dimension and level in the words of the card", () => {
    const words = wordsOf(crewmateCardParamsFor(), "risk");
    expect(words).toContain(`at most ${RISK_WHY_MAX} characters`);
    for (const dimension of RISK_DIMENSIONS) {
      const { label, ask, levels } = RISK_WORDS[dimension];
      expect(words).toContain(`${dimension} (${label}, ${ask}): low ${levels.low}; medium ${levels.medium}; high ${levels.high}.`);
    }
    expect(wordsOf(crewmateBrowserCardParamsFor(), "browser_button")).toContain(`label (<=${LIVE_ATTACHMENT_LABEL_MAX} chars)`);
  });

  it("name the app's tools by name, or by command to an agent that runs commands", () => {
    expect(EMIT_CARD_TOOL_NAME).toBe("emit_card");
    expect(wordsOf(crewmateCardParamsFor(), "body_file")).toContain("Call emit_card with the same id");
    expect(wordsOf(crewmateCardParamsFor("tools"), "body_file")).toBe(wordsOf(crewmateCardParamsFor(), "body_file"));
    expect(wordsOf(crewmateCardParamsFor("commands"), "body_file")).toContain("Call crew-card-axi emit with the same id");
  });

  it("carry none of Infinitary's names", () => {
    for (const schema of [crewmateBrowserCardParamsFor(), crewmateBrowserCardParamsFor("commands"), FIRSTMATE_CARD_PARAMS])
      expect(JSON.stringify(schema)).not.toMatch(/infinitary/i);
  });

  it("have matching types", () => {
    expectTypeOf<CrewmateCardParams["title"]>().toEqualTypeOf<string>();
    expectTypeOf<CrewmateCardParams["body"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<CrewmateBrowserCardParams>().toHaveProperty("browser_handoff");
    expectTypeOf<CrewmateCardParams>().not.toHaveProperty("browser_handoff");
    expectTypeOf<FirstmateCardParams["related"]>().toEqualTypeOf<string[] | undefined>();
  });
});
