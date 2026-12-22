// The kit's stand-in for upstream `src/shared/i18n/messages.generated.ts`, which Infinitary builds from
// its message catalog in ten languages. It holds the messages the ported code reads, in English;
// ported.test.ts holds each one equal to the upstream catalog.

export const cardAnswerDone = (): string => "Done";
export const cardDecline = (): string => "Decline";
export const cardGotIt = (): string => "Got it";
export const cardHeadingWhy = (): string => "Why";
export const cardHeadingWhatChanged = (): string => "What changed";
export const cardHeadingBefore = (): string => "Before";
export const cardHeadingAfter = (): string => "After";

export const feedCarriedOnBy = ({ key }: { key: string }): string => `Carried on by ${key}`;

export const mergeButtonPullRequest = (): string => "Merge the pull request";
export const mergeButtonBranch = (): string => "Merge the branch";
export const mergeButtonBatch = (): string => "Merge in the next batch";
export const mergeButtonWhenChecksPass = (): string => "Merge when checks pass";
export const mergeButtonAfterFixing = (): string => "Merge after fixing errors";
export const mergeButtonOnceApproved = (): string => "Merge once approved";
export const mergeButtonSendForReview = (): string => "Send for review";

export const riskBehavior = (): string => "Behavior";
export const riskBehaviorHigh = (): string => "changes what happens by default";
export const riskBehaviorLow = (): string => "nothing, or a defect corrected";
export const riskBehaviorMedium = (): string => "adds something a person opts into";
export const riskBlast = (): string => "Blast radius";
export const riskBlastHigh = (): string => "wide: shared code or many areas";
export const riskBlastLow = (): string => "narrow: one area";
export const riskBlastMedium = (): string => "some: a few areas";
export const riskDeps = (): string => "Dependencies";
export const riskDepsHigh = (): string => "adds a package";
export const riskDepsLow = (): string => "none";
export const riskDepsMedium = (): string => "updates a package";
export const riskEvidence = (): string => "Evidence";
export const riskEvidenceHigh = (): string => "not shown";
export const riskEvidenceLow = (): string => "shown working end to end";
export const riskEvidenceMedium = (): string => "tests only";
export const riskNovelty = (): string => "Novelty";
export const riskNoveltyHigh = (): string => "a new subsystem";
export const riskNoveltyLow = (): string => "edits well-trodden code";
export const riskNoveltyMedium = (): string => "new code beside existing";
export const riskSensitivity = (): string => "Sensitivity";
export const riskSensitivityHigh = (): string => "sign-ins, keys, payments or a release";
export const riskSensitivityLow = (): string => "none";
export const riskSensitivityMedium = (): string => "saved data or settings";
export const riskUndo = (): string => "Undo";
export const riskUndoHigh = (): string => "hard: data rewritten, released or sent outside";
export const riskUndoLow = (): string => "revert and done";
export const riskUndoMedium = (): string => "needs a step: saved data or settings moved";

export const taskStatusStepBackOnAnyTag = (): string => "Its card comes up once a tag holds its work";
export const taskStatusStepBackOnEvent = ({ event }: { event: string }): string => `Its card comes up after ${event}`;
export const taskStatusStepBackOnTag = ({ tag }: { tag: string }): string =>
  `Its card comes up once a tag matching ${tag} holds its work`;
export const taskStatusStepBackOnWork = ({ tasks }: { tasks: string }): string =>
  `Its card comes up once this work is done: ${tasks}`;
