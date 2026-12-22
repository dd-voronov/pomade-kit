// What the kit ports from Infinitary, and what it holds a stand-in for. The rest follows from these
// two lists: render.ts keeps an upstream statement only when an entry reads it.

import type { WidenedMember } from "./render.ts";
import type { TokenMap } from "./tokenMap.ts";

/**
 * The entries: per upstream file, the names the kit itself imports from its ported copy. A file is
 * ported when an entry names it or a kept statement of another ported file reads it. Every top-level
 * statement that no entry reads, directly or through other statements, is cut. To port more, add the
 * name here and run `npm run cards:port`.
 */
export const ENTRIES: Readonly<Record<string, readonly string[]>> = {
  "src/shared/cards.ts": [
    "CARD_PRESENTATIONS",
    "Card",
    "CardAction",
    "CardAuthor",
    "CardMessage",
    "CardMessageWho",
    "CardPicture",
    "CardPresentation",
    "CardProject",
    "CardThread",
    "FIRSTMATE_CARD_META",
    "LIVE_ATTACHMENT_LABEL_MAX",
    "LiveAttachment",
    "MERGE_NOT_NOW_ID",
    "RISK_DIMENSIONS",
    "RISK_LEVELS",
    "RISK_WHY_MAX",
    "RiskAssessment",
    "RiskDeclaration",
    "RiskDimension",
    "RiskLevel",
    "RiskRating",
    "cardMessageSchema",
    "cardPresentation",
    "cardSchema",
    "cardThreadSchema",
    "cardWord",
    "requestWriteEffectOf",
    "riskAssessmentSchema",
    "riskDeclarationSchema",
    "riskRatingSchema",
    "settleEffectOf",
  ],
  "src/shared/cardAnswers.ts": ["CARD_REPLY_MAX_CHARS", "CardAnswer", "cardAnswersSchema"],
  "src/shared/cardDecline.ts": ["withAppDecline"],
  "src/shared/cardEffects.ts": ["AgentEffect", "CardEffect", "MergeEffect", "isMergeDecision", "mergeEffectOf"],
  "src/shared/cardFiles.ts": ["CardFile"],
  "src/shared/cardLeave.ts": ["NOTE_DONE_ACTION_ID"],
  "src/shared/cardSize.ts": ["cardSizeRefusal"],
  "src/shared/choiceCarriedRecord.ts": ["ChoiceCarriedRecord", "choiceCarriedRecordSchema"],
  "src/shared/requiredActions.ts": [
    "CaptainAction",
    "REQUIRED_ACTION_TEXT_FIELDS",
    "RequiredAction",
    "RequiredActionCompletion",
    "RequiredActionRevisionInput",
    "RequiredActionStatus",
    "StepWayBack",
    "captainActionResult",
    "captainActionSchema",
    "copiedRequiredActionsSchema",
    "declaredRequiredActionsSchema",
    "newRequiredActionsSchema",
    "requiredActionRevisionInputSchema",
    "requiredActionSchema",
    "requiredActionStatusSchema",
    "requiredActionsSchema",
    "stepWayBackWords",
  ],
  "src/shared/risk.ts": ["RISK_LABELS", "RISK_WORDS", "riskStep", "riskTone"],
  "src/shared/vocabulary.ts": ["MERGE_NOT_NOW_WORDS", "MERGE_WORDS", "sendWriteWords"],
  "src/shared/zodRefusal.ts": ["parseWithZodRefusal", "zodRefusal"],
  "src/core/axi/appToolRegistry.ts": ["BridgedAppToolName", "appCommandForTool"],
  "src/core/browser/browserPolicy.ts": ["withoutBrowserActions"],
  "src/core/orchestrator/cardEmit.ts": ["buildEmittedCard", "crewmateCardId"],
  "src/core/orchestrator/cardSteps.ts": ["checkStepsNow"],
  "src/core/pi/cardBodyFile.ts": ["MAX_CARD_BODY_LENGTH"],
  "src/core/pi/cardLint.ts": [
    "CardChoiceQuestion",
    "CardLintContext",
    "cardChoiceQuestions",
    "lintCardShape",
    "lintCrewmateCard",
    "lintFirstmateCard",
    "recommendedAnswers",
  ],
  "src/core/pi/cardTool.ts": [
    "ANSWERS_MESSAGE_REFUSAL_HINT",
    "EMIT_CARD_TOOL_NAME",
    "EmitCardRole",
    "EmitCardParams",
    "FIRSTMATE_SIGN_OFF_BODY_REFUSAL",
    "REPLY_ALONE_REFUSAL",
    "RISK_ELSEWHERE_REFUSAL",
    "RISK_MISSING_REFUSAL",
    "cardReadsOf",
    "crewmateBrowserCardParamsFor",
    "crewmateCardParamsFor",
    "emittedAction",
    "firstmateCardParams",
    "parseStableCardId",
    "relatedOf",
    "resolveFirstmateCardId",
    "riskDeclarationOf",
    "savedStoryCopies",
    "savedStoryRefusal",
    "savedStoryRefusedFields",
    "sharedCardParams",
    "stepsNowOf",
  ],
  "src/core/session/tools.ts": ["DeclaredCardInput", "EmittedAction", "EmittedCardInput", "labeledActions"],
  "src/core/tasks/planChain.ts": ["parsePlanParts"],
  "src/renderer/src/design/cards/RiskChart.tsx": ["RiskChart", "riskBodyInset", "riskChartBox"],
  "src/renderer/src/design/cards/riskRadar.ts": [
    "RISK_CHART_GAP",
    "RISK_CHART_HEIGHT",
    "RiskAxis",
    "RiskRadarGeometry",
    "radarPoint",
    "riskRadarGeometry",
  ],
};

/**
 * The stand-ins: upstream modules that are mechanism, each with a small module of the kit's own at the
 * same path under `src/cards/local/` (a JSON file's as `.ts`). A ported file's import of one points there.
 */
export const STAND_INS: Readonly<Record<string, string>> = {
  "src/core/axi/appToolWords.ts":
    "Finds how to name a tool in Node's async storage, which a browser has not; the kit's caller says it.",
  "src/shared/appParts.generated.json":
    "The code of the parts a body may name, 130 KB of Infinitary's window; the checks read the parts' names alone.",
  "src/shared/cardBodyMarkup.ts":
    "Draws a body as Infinitary's window does; the kit measures the body as written, since the app's own view draws it.",
  "src/shared/cardParts.ts": "Finds where a drawn body gets its change bars, which only the drawing above reads.",
  "src/shared/integrations.ts":
    "The catalog of Infinitary's integrations and how each signs in; the kit knows none, so it passes a sign_in as given.",
  "src/shared/settingsPlaces.ts":
    "The catalog of Infinitary's settings; the kit does not know the app's own, so it passes a place as given.",
  "src/shared/i18n/messages.generated.ts":
    "Built by Infinitary from its catalog in ten languages; the kit holds the messages the port reads, in English.",
};

/**
 * Optional members of upstream types that the kit's compiler needs wider: each is a member found once in
 * its file, which also allows `undefined` (the kit compiles with `exactOptionalPropertyTypes`, which
 * Infinitary does not), or is written as the pair's second text (zod types a bound as `number | bigint`).
 */
export const WIDENED: Readonly<Record<string, readonly WidenedMember[]>> = {
  "src/shared/terminalStep.ts": ["folder?: string", "version?: string"],
  "src/shared/zodRefusal.ts": [
    "origin?: string",
    ["maximum?: number", "maximum?: any"],
    ["minimum?: number", "minimum?: any"],
    "inclusive?: boolean",
    "exact?: boolean",
    "expected?: string",
    "format?: string",
    "pattern?: string",
    "values?: readonly unknown[]",
    "options?: readonly unknown[]",
    "keys?: readonly string[]",
    "errors?: readonly (readonly RawIssue[])[]",
  ],
};

/**
 * The files whose CSS variables are mapped, each with its map onto Pomade's tokens (src/tokens/tokens.css).
 * A variable the map leaves out, and a mapped one the file does not read, fail the port.
 */
export const TOKEN_MAPS: Readonly<Record<string, TokenMap>> = {
  "src/renderer/src/design/cards/RiskChart.tsx": {
    names: {
      "line-1": "border",
      "fg-1": "text",
      "fg-2": "text-muted",
      "bg-2": "panel-raised",
      accent: "accent",
      // See-through, as upstream's: the rings show under the shape. Pomade's `accent-soft` is opaque.
      "accent-dim": "selection",
      "font-mono": "font-mono",
      "text-xs": "fs-xs",
      "text-sm": "fs-sm",
      "radius-m": "radius-md",
      "shadow-2": "shadow-2",
      "space-2": "space-2",
      "space-3": "space-3",
    },
    computed: {
      // Upstream's `ok` is its accent, a calm cyan; Pomade's `ok` is a green.
      "riskTone(point.level)": { ok: "accent", warn: "warning", danger: "danger" },
    },
  },
};

/** The English message catalogs the messages stand-in is held equal to: copied from upstream, not ported. */
export const CATALOGS: readonly string[] = ["card", "feed", "merge", "risk", "task"].map(
  (name) => `src/shared/i18n/messages/en/${name}.json`,
);

/** Data the stand-in for the parts is held equal to: copied from upstream, not ported. */
export const PARTS_DATA = "src/shared/appParts.generated.json";

/** Upstream files the kit holds words of (`src/cards/refusals.ts`), written inside code it does not port. */
export const WORD_SOURCES: readonly string[] = ["src/core/orchestrator/crewmateCards.ts"];

/** Every upstream copy that is not ported. */
export const UNPORTED: readonly string[] = [...CATALOGS, PARTS_DATA, ...WORD_SOURCES];
