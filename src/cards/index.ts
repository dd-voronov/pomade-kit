// pomade-kit/cards — the card an agent writes and an app shows: its schema and kinds, the captain's own
// steps on it (required actions), a merge card's risk ratings, the parameters of `emit_card`, the checks
// that refuse an incomplete card, creating one, and the card file with its thread. The words and checks are
// ported from Infinitary (`ported/`, with its MIT notice; scripts/port/ says how). Pure: runs in Node and in
// the browser; `node/` keeps the files.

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
export { CARD_REPLY_MAX_CHARS, type CardAnswer } from "./ported/shared/cardAnswers.js";
export { type ChoiceCarriedRecord, choiceCarriedRecordSchema } from "./ported/shared/choiceCarriedRecord.js";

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

// The checks
export { withAppDecline } from "./ported/shared/cardDecline.js";
export { NOTE_DONE_ACTION_ID } from "./ported/shared/cardLeave.js";
export { MAX_CARD_BODY_LENGTH } from "./ported/core/pi/cardBodyFile.js";
export {
  type CardChoiceQuestion,
  cardChoiceQuestions,
  type CardLintContext,
  lintCardShape,
  lintCrewmateCard,
  lintFirstmateCard,
  recommendedAnswers,
} from "./ported/core/pi/cardLint.js";
export { ANSWERS_MESSAGE_REFUSAL_HINT, cardReadsOf, riskDeclarationOf } from "./ported/core/pi/cardTool.js";

// Creating a card
export {
  type CardFacts,
  type CardWriter,
  createCard,
  type CreatedCard,
  type EmittedCard,
  namedCardId,
  type NewCard,
  type ResolvedCardInput,
} from "./create.js";

// The card file
export {
  answerCard,
  CARD_FORMAT,
  CARD_STATES,
  type CardAnswered,
  type CardChange,
  cardFileText,
  type CardIndexEntry,
  cardIndexEntry,
  type CardOwner,
  cardOwnerFolder,
  cardOwnerSchema,
  cardPaths,
  type CardPlace,
  cardPlaceOf,
  type CardProblem,
  type CardState,
  type CardWithdrawn,
  type NewAnswer,
  parseCardFile,
  type ReadCard,
  type SavedCard,
  savedCardSchema,
  withdrawCard,
  WORKSPACE_OWNER_ID,
} from "./savedCard.js";
export { type NewCardMessage, parseThread, type ThreadEntry, type ThreadLine, threadLineText } from "./thread.js";
