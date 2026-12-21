// pomade-kit/cards — the card an agent writes and an app shows: its schema and kinds, the captain's own
// steps on it (required actions), a merge card's risk ratings, and the parameters of `emit_card`. Ported
// from Infinitary (`ported/`, with its MIT notice; scripts/port/ says how). Pure: runs in Node and in
// the browser.

// The card
export {
  CARD_PRESENTATIONS,
  cardPresentation,
  cardSchema,
  cardWord,
  type Card,
  type CardAction,
  type CardAuthor,
  type CardPicture,
  type CardPresentation,
  type CardProject,
  type LiveAttachment,
  LIVE_ATTACHMENT_LABEL_MAX,
  requestWriteEffectOf,
  settleEffectOf,
} from "./ported/shared/cards.js";
export { type AgentEffect, type CardEffect, type MergeEffect, mergeEffectOf } from "./ported/shared/cardEffects.js";
export { type CardFile } from "./ported/shared/cardFiles.js";
export { CARD_KINDS, cardKind, type CardKind } from "./kinds.js";

// Its thread
export {
  cardMessageSchema,
  cardThreadSchema,
  type CardMessage,
  type CardMessageWho,
  type CardThread,
} from "./ported/shared/cards.js";
export { type CardAnswer } from "./ported/shared/cardAnswers.js";

// Required actions
export {
  type CaptainAction,
  captainActionResult,
  captainActionSchema,
  copiedRequiredActionsSchema,
  declaredRequiredActionsSchema,
  newRequiredActionsSchema,
  REQUIRED_ACTION_TEXT_FIELDS,
  type RequiredAction,
  type RequiredActionCompletion,
  type RequiredActionRevisionInput,
  requiredActionRevisionInputSchema,
  requiredActionSchema,
  requiredActionsSchema,
  type RequiredActionStatus,
  requiredActionStatusSchema,
  type StepWayBack,
  stepWayBackWords,
} from "./ported/shared/requiredActions.js";

// Risk ratings
export {
  RISK_DIMENSIONS,
  RISK_LEVELS,
  RISK_WHY_MAX,
  type RiskAssessment,
  riskAssessmentSchema,
  type RiskDeclaration,
  riskDeclarationSchema,
  type RiskDimension,
  type RiskLevel,
  type RiskRating,
  riskRatingSchema,
} from "./ported/shared/cards.js";
export { RISK_LABELS, RISK_WORDS, riskStep, riskTone } from "./ported/shared/risk.js";

// The parameters of emit_card
export { type AppToolWordsMode } from "./local/core/axi/appToolWords.js";
export {
  crewmateBrowserCardParamsFor,
  crewmateCardParamsFor,
  EMIT_CARD_TOOL_NAME,
  type EmitCardParams,
  type EmitCardRole,
} from "./ported/core/pi/cardTool.js";
export {
  type CrewmateBrowserCardParams,
  type CrewmateCardParams,
  FIRSTMATE_CARD_PARAMS,
  type FirstmateCardParams,
} from "./params.js";
