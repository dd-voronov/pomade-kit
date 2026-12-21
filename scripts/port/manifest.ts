// What the kit ports from Infinitary, and what it holds a stand-in for. The rest follows from these
// two lists: render.ts keeps an upstream statement only when an entry reads it.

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
    "LIVE_ATTACHMENT_LABEL_MAX",
    "LiveAttachment",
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
  "src/shared/cardAnswers.ts": ["CardAnswer"],
  "src/shared/cardEffects.ts": ["AgentEffect", "CardEffect", "MergeEffect", "isMergeDecision", "mergeEffectOf"],
  "src/shared/cardFiles.ts": ["CardFile"],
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
  "src/core/axi/appToolRegistry.ts": ["BridgedAppToolName", "appCommandForTool"],
  "src/core/pi/cardTool.ts": [
    "EMIT_CARD_TOOL_NAME",
    "EmitCardRole",
    "EmitCardParams",
    "crewmateBrowserCardParamsFor",
    "crewmateCardParamsFor",
    "firstmateCardParams",
    "sharedCardParams",
  ],
};

/**
 * The stand-ins: upstream modules that are mechanism, each with a small module of the kit's own at the
 * same path under `src/cards/local/`. A ported file's import of one points there.
 */
export const STAND_INS: Readonly<Record<string, string>> = {
  "src/core/axi/appToolWords.ts":
    "Finds how to name a tool in Node's async storage, which a browser has not; the kit's caller says it.",
  "src/shared/i18n/messages.generated.ts":
    "Built by Infinitary from its catalog in ten languages; the kit holds the messages the port reads, in English.",
};

/**
 * Optional members of upstream types that also need to allow `undefined`: the kit compiles with
 * `exactOptionalPropertyTypes`, which Infinitary does not. Each is a member found once in its file.
 */
export const WIDENED: Readonly<Record<string, readonly string[]>> = {
  "src/shared/terminalStep.ts": ["folder?: string", "version?: string"],
};

/** The English message catalogs the messages stand-in is held equal to: copied from upstream, not ported. */
export const CATALOGS: readonly string[] = ["feed", "risk", "task"].map(
  (name) => `src/shared/i18n/messages/en/${name}.json`,
);
