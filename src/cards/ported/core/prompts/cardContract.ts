import { PANEL_READ_NAMES } from "../../shared/personal/manifest.js";
import { RISK_DIMENSIONS, RISK_WHY_MAX, RISK_WORDS } from "../../shared/risk.js";
import { SQL_VIEWS } from "../../shared/sql.js";
import { type AppToolWordsMode, appTool } from "../../../local/core/axi/appToolWords.js";

/**
 * The crewmate's `risk` (FI3-1127's plan; docs/card-authoring.md "The risk
 * chart"): a top-level parameter, so its words reach a Claude crewmate
 * whole, and the dimensions' level words come from the one table the card's
 * notes read (`RISK_WORDS`). Only a crewmate's schema carries it.
 */
const RISK_PARAM = [
  `Required on your own change's merge card, allowed on one naming a reviewed pull request, nowhere else: your assessment of the change's risk, drawn as a radar on the card and kept on the task.`,
  `Key each of the seven dimensions to {level, why}: a level - low, medium or high, rating the change itself, never how careful you were - and why: one plain line of at most ${RISK_WHY_MAX} characters naming the concrete reason.`,
  "The app adds no measurements; the body never repeats the assessment. Read your standing directions against it first, as your care guidance says.",
  ...RISK_DIMENSIONS.map((dimension) => {
    const { label, ask, levels } = RISK_WORDS[dimension];
    return `${dimension} (${label}, ${ask}): low ${levels.low}; medium ${levels.medium}; high ${levels.high}.`;
  }),
].join(" ");

/**
 * The one parameter table both runtimes' schemas are built from, so the
 * typebox (Pi) and zod (Claude) shapes cannot drift: same fields, same
 * words. `task_id` and `related` exist only in the Firstmate's schema,
 * and `risk` only in a crewmate's.
 *
 * Only TOP-LEVEL parameters are described (contract v4.59). The Claude
 * transport served no nested description until INF-744 (audit 4.3a finding
 * 2; the SDK's own tool server dropped them), so since v4.13 each rule of
 * `action`, `settle` and `open` has been carried by `actions` or by
 * `CARD_MECHANICS`; the nested copies a Pi seat also read
 * said nothing those do not, and they are gone. A row here states what the
 * description above it does not: `claudeToolSurface.test.ts` holds that no
 * app tool describes a nested parameter at all.
 */
/** The effects every role's actions may declare, up to the open effect. */
function actionsEffects(mode?: AppToolWordsMode): string {
  return `Action buttons: id (stable, kebab-case), label (sentence case), default true on exactly one, optional effect, danger and declines. declines true marks your own way to say no to every choice, such as Not now or Abandon; without one the app adds Decline, reaching you as that no. effect is kind merge with after close (ends the task once nothing else is open) or continue, review (${appTool("check_change", mode)} pull's id; omit for your current change) and asks_first (why a standing direction leaves this merge to the captain); or kind settle with mode discard and confirm; proceed_with_open true settles a task with open children, keeping them planned, when a refusal names it;`;
}
const ACTIONS_EFFECTS = actionsEffects("tools");
const ACTIONS_OPEN_TARGETS =
  " or kind open with target settings|subscriptions|projects and sign_in naming the host whose sign-in the projects section starts, exactly as a not-signed-in refusal's way names it; section and item with target settings open one Settings row with its control ringed, such as integrations and inbox for the Crew command switch";
/** A crewmate's reader for an account's allowance reader sheet (docs/quota.md, "Offering a reader"). */
const ACTIONS_OPEN_READER = `${ACTIONS_OPEN_TARGETS}; reader_account (an account id) and reader_command with target subscriptions open that account's allowance reader sheet filled in, which only the captain's Save sets.`;
/**
 * The Firstmate's open effect also makes a Choose folder button (docs/fleet.md,
 * "A folder that is not there") and opens Wrapped (docs/usage.md, "The December door").
 */
const ACTIONS_OPEN_FOLDER = `${ACTIONS_OPEN_TARGETS}; folder true with target projects makes a Choose folder button, adding the folder the captain picks as a project; target wrapped opens the captain's Wrapped picture; an ask to see it gets a decision defaulting to Open Wrapped.`;

/**
 * A put-off choice ("Not until…", INF-3846 piece 3): the app keeps the card
 * and raises the same card again, so its author sets no reminder of its own.
 */
const ACTIONS_UNTIL =
  " until on an action with no effect offers Not until: kind close with task (a task key; back when that task closes, merged or not), date with at (an ISO time), event with integration, event and filter (any event an automation rule can wait for) or word (back when the captain asks). A rule raises the same card then; set no reminder.";

export function crewCardActionsDescription(mode?: AppToolWordsMode): string {
  return `${actionsEffects(mode)} or kind request_write with ask naming the id a ${appTool("github_write", mode)} answer said it kept;${ACTIONS_OPEN_READER}${ACTIONS_UNTIL}`;
}

export const CARD_PARAMS = {
  title: "Short sentence-case title",
  body: "Raw HTML fragment",
  /**
   * The first mate's body, which `CARD_MECHANICS` already says is a raw
   * HTML fragment, so its row says only what leaving it out does: a reply
   * alone, the card kept as it is (INF-6128: with a body required, a
   * placeholder sent beside an answer replaced the card's own). The id it
   * writes under is the about line's; the refusal names it when missing.
   */
  firstmateBody: "Leave it out to write only reply; the card stays as it is.",
  firstmateSignsOff:
    "With reply alone and answers_message on your own card: ends it as read, as Done does, so the message it answers counts it. close_card withdraws it and answers nothing.",
  firstmateSettles:
    "With reply alone and answers_message on your own decision whose choices the captain's words settled: what they decided, in a few words. Its choices go, and their message is its answer.",
  /**
   * Served to the first mate before any call, with the rule its refusal
   * carries (`ANSWERS_MESSAGE_REFUSAL_HINT`): a message's id written here
   * unquoted makes the whole call unreadable, and every runtime's model client
   * refuses that before the app's tool or its refusal runs, so only words
   * served before the call reach it; the no-card answer retry
   * (`renderAnswerMissing`) says it again. Only the first mate is served
   * message ids (`open_asks`, `ask_id`) to put here.
   */
  firstmateAnswersMessage:
    "The captain's line number it answers, as a wake or the card's thread gives it, such as 5897; a message's id goes in ask_id. A message typed outside any card has none: leave this out.",
  id: "Stable kebab-case id",
  asks_again:
    "Only after a refusal for a question the captain already answered: card names the card it cited, why says what changed.",
  holds_place:
    "Leave unset unless the card needs continuous attention: true brings it forward on arrival. Choices close at once.",
  reply: "Your short answer in this card's thread, saying what changed where.",
  interim: "True when reply is a progress note; the captain's reply still waits.",
  width:
    "Body: short text narrow; wide 800 px; full ≤1,040 px; pass it only to require more room; it only widens.",
  actions: `${ACTIONS_EFFECTS}${ACTIONS_OPEN_FOLDER}${ACTIONS_UNTIL}`,
  risk: RISK_PARAM,
  asking: "True on a question card, not a ready plan.",
  design_only: "True only as the declared design-only fact.",
  continues: "True when its choice is not your answer.",
  answering:
    "True when the card delivers the requested result, even if it offers further work. Not for a prerequisite question or consent; repeat on each revision.",
  review_task_id: "Review task relayed here; must review task_id. The app labels its findings.",
  related: "Tasks it mentions, by id or key; each one's record links to it",
  firstmateValidationRequest:
    "With task_id, binds an ordinary approval action to that task's recorded gap requests by id (the rest of one version in gaps). The app draws each gap's check; the captain's click accepts the ticked gaps on that task, as its builder's gap card does. Never beside a merge or write.",
  /**
   * A crewmate card's live reads (docs/ui-plugins.md "A card's reads"): the
   * same reads a custom panel's manifest names, through the same bridge.
   * Top-level parameters, so a Claude crewmate reads them whole.
   */
  reads: `Optional: live app data this card's own script may read while the card is open, as a custom panel's manifest names it. inf.subscribe(read, args, onValue, onError?) answers only a read listed here, one of ${PANEL_READ_NAMES.join(", ")}. Write each value the script fills as static markup too, so a view that mounts the card without reads still shows it. Name only what the body draws. A revision passes the list again; a closed card keeps what it last drew.`,
  sql: `Optional: views of the app's record this card's script may query, from ${SQL_VIEWS.join(", ")}, through inf.subscribe("sql", { sql, params }, onValue). Passed again on each revision, as reads.`,
} as const;
