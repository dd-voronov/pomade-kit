// The lifted words: refusals Infinitary writes inside code the kit does not port, each a function of the
// blanks it fills. refusals.test.ts holds every one equal to a text of the verbatim upstream copy named
// above it. The refusals that upstream keeps by name are ported (`ported/`) and are not here.

type Text = string | number;

export const REFUSALS = {
  // src/core/pi/cardTool.ts
  /** Around a check's own words. */
  refused: ({ why }: { why: Text }) => `Card refused: ${why}`,
  bodyOrBodyFile: ({ story }: { story: Text }) => `Card refused: give exactly one of body or body_file.${story}`,
  /** What `bodyOrBodyFile` adds on a merge card. */
  mergeWithoutBody: ({ prepare, open }: { prepare: Text; open: Text }) =>
    ` A saved-story merge card gives presentation: the newest revision ${prepare} returned at the committed version. Publish it with ${open} before the card, except on local-only work, which skips publication. After a push the host republishes the published story; a story whose words changed needs a new revision.`,
  firstmateBodyFile: () => "Card refused: the first mate's cards use inline body, not body_file.",
  bodyTooLarge: ({ length, limit }: { length: Text; limit: Text }) =>
    `Card body too large: ${length} characters, over the ${limit}-character (64 KB) limit; emit a smaller card.`,
  keepsOpen: ({ action }: { action: Text }) =>
    `Card refused: action "${action}" passes keeps_open, which is retired. Every action closes the card, and the captain asks for changes by reply: drop keeps_open, and drop an action that only asked for a revision.`,

  // src/core/orchestrator/crewmateCards.ts
  staleRevision: ({ title, id, read, now }: { title: Text; id: Text; read: Text; now: Text }) =>
    `Nothing changed on card "${title}" (${id}): you read revision ${read}, and it is at ${now} now. Read it again before revising it.`,
  storyNotPublished: () => "The current story has not been published or completed for this destination.",
  /** The names `savedStoryRefusal` gives a copy that differs from the story. */
  riskDiffers: () => "risk (differs from the saved revision's)",
  requiredActionsDiffer: () => "required_actions (differ from the saved revision's)",
  oneMerge: () => "Card refused: a merge card offers one merge. Put each pull request's merge on its own merge card.",
  requiredActionsMissing: () =>
    "Card refused: declare required_actions, including [] when none. Name every action the captain must take after merging.",
  oneWrite: () => "Card refused: a card that asks to send a write asks for exactly one, and carries no merge or discard.",

  // src/core/orchestrator/cardEmit.ts
  writeIsCrewmates: ({ action }: { action: Text }) =>
    `Action "${action}" asks to send a crewmate's write, which only that crewmate's card may.`,
  putOffWithEffect: ({ action }: { action: Text }) =>
    `Card refused: action "${action}" carries both until and an effect. A put-off is an ordinary choice the app keeps; give it no effect. Nothing was shown.`,
  putOffNoTime: ({ action }: { action: Text }) =>
    `Card refused: action "${action}"'s until at is not a time. Give an ISO time with its offset, such as 2026-11-20T09:00:00-08:00. Nothing was shown.`,
  putOffPassed: ({ action }: { action: Text }) =>
    `Card refused: action "${action}"'s until at has already passed. Name a time still to come. Nothing was shown.`,
  putOffUnknownTask: ({ action, task }: { action: Text; task: Text }) =>
    `Card refused: action "${action}"'s until task "${task}" names no task. Give the key of the task it waits for. Nothing was shown.`,
  putOffClosedTask: ({ task }: { task: Text }) =>
    `Card refused: ${task} has already closed, so there is nothing to wait for. Ask the question now, or name another task. Nothing was shown.`,
  putOffEvent: ({ action, why }: { action: Text; why: Text }) =>
    `Card refused: action "${action}"'s until event cannot be waited for. ${why} Nothing was shown.`,
  settleNeedsTask: ({ action }: { action: Text }) =>
    `Action "${action}" carries a merge or discard effect, so the card must pass task_id; without it the host cannot tell which task to merge or discard and the button does nothing.`,
  taskClosed: ({ task }: { task: Text }) =>
    `Task ${task} is closed, so a choice on a card about it cannot be taken; a card with actions needs an open task.`,
  notItsReview: () => "Card refused: review_task_id must name an independent review of task_id. The card is unchanged.",
  unknownCard: ({ id }: { id: Text }) =>
    `Card refused: "${id}" names no card on the record, so there is nothing to update. Read the card's id again, or give a short id of your own for a new card. Nothing was shown.`,
  someoneElses: ({ id }: { id: Text }) =>
    `Card refused: card "${id}" is someone else's, so this write is a contribution. Read the card, then pass expected_revision with the revision you read to revise it, or give reply alone to write on its thread. Nothing was shown.`,
  noteRead: ({ id, title, report }: { id: Text; title: Text; report: Text }) =>
    `Card refused: the captain closed your note "${id}" ("${title}"), so it stays closed and nothing was shown. Their close is their read of it, and a closed note is never raised again. When nothing is left, ${report} finished. Only something new that they must see goes on a new card, with an id and title of its own.`,
  answered: ({ id, title, choice }: { id: Text; title: Text; choice: Text }) =>
    `Card refused: the captain already answered card "${id}" ("${title}") by choosing ${choice}, so a card with actions under its id would ask them that question again. Ask a new question on a new card, without this id and under a title of its own; a revision without actions, which only tells them something, shows as a note. The card stays closed.`,
  replyWaits: ({ id, emit }: { id: Text; emit: Text }) =>
    `Card refused: the captain's reply under card "${id}" waits on your answer, and a revision alone does not give it. Call ${emit} again with the same id and the same card plus reply: one to three sentences answering them and saying what you changed on the card and under which heading, with answers_message naming their message when it answers it. The card and its thread are unchanged.`,
  replyTooLong: ({ limit }: { limit: Text }) =>
    `Card refused: reply is at most ${limit} characters; say it shorter. The card and its thread are unchanged.`,
  replyNamesNone: ({ message, id, emit, answers }: { message: Text; id: Text; emit: Text; answers: Text }) =>
    `Card refused: the captain's message ${message} under card "${id}" waits on your answer, and this reply does not name it, so the card would keep showing them the version they replied under. Call ${emit} again with the same id and the same card plus answers_message ${answers} when the reply answers them, or interim true when it is a progress note and you answer later. The card and its thread are unchanged.`,
} as const;
