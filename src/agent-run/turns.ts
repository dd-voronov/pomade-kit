// Following an agent's turns in a keeper session: the app's backend attaches as a viewer and
// replays the session's output into the agent-state scanner (`pomade-kit/scanners`), which reads the
// provider's own screen and window title. `turnTracker` is the pure part, from the scanner's states to
// what the run is told; `createAgentTurns` holds the attachments.
//
// The scanner is made afresh on every snapshot (an attach, a reconnect after a keeper update, a
// resync, a restarted backend), so it reads the screen as the session shows it: a prompt on it is a
// wait, a screen without one ends a wait the run still had. The output arrives as text the keeper
// decoded as a stream, so a character split across two reads reaches the scanner whole.

import { followSession, type Follower } from "../node/keeper.js";
import { AgentStateScanner, type AgentKind, type AgentPrompt, type AgentState } from "../scanners/agent-state.js";

/** Between the exit command's text and its Enter: a CLI that reads text and Enter arriving in one
 *  chunk as a paste would not submit it. */
export const ENTER_AFTER_MS = 300;

/** How long the agent works on after the exit command before it counts as working again: the
 *  command's own moment of work (Claude sets its working title as it exits) is shorter. */
export const WORKS_AGAIN_MS = 3000;

/** How long an agent that stayed after its background-work question rests at its empty prompt, no
 *  background work counted on its screen, before its turn is told as done again. Work that ended
 *  starts the agent's next turn within a moment; work its screen does not count would answer an
 *  exit command typed at once with the same question. */
export const EXIT_AGAIN_MS = 30_000;

/** How long the agent has to end once its exit command is typed; past it, the app stops the
 *  session — the turn was done, so the run is done all the same. */
export const AGENT_EXIT_WAIT_MS = 15_000;

/** How long an agent has to start working: past it, at a screen the scanner does not name — a
 *  login, an onboarding step — the run waits for the person. */
export const NOT_STARTED_MS = 20_000;

/** A prompt that waits for the person: the scanner's prompts but the background-work question,
 *  which answers the app's own exit command. */
export type PersonPrompt = Exclude<AgentPrompt, "background">;

/** What a followed agent run is told. */
export interface TurnHandlers {
  /** The agent works: once per following. */
  onWorking(): void;
  /** Its turn completed — idle at its empty prompt with no background work: once, until its turn is
   *  followed afresh. The moment to type the exit command. */
  onTurnDone(): void;
  /** It waits at a prompt for the person (`prompt`), or no longer does (`null`); told on a change
   *  only — but every question of its question form, with the option the form highlights
   *  (`highlighted`; `null` when none is). A following's first screen without a prompt is told
   *  (`null`) even with no wait known: the run may keep one from before the backend restarted. */
  onWaiting(prompt: PersonPrompt | null, highlighted: string | null): void;
  /** The rows of the screen it is stopped at, as the screen shows them, when they change — before
   *  the `onWaiting` that comes with them; `[]` while there are none to show. */
  onPromptLines(lines: string[]): void;
  /** Its turn ended with background work going, or it stayed after its background-work question
   *  (`true`: an exit command typed before is void, and the turn's end is told afresh); it works again
   *  (`false`). */
  onBackground(going: boolean): void;
  /** It answered the exit command with its background-work question: decline it with Escape. */
  onBackgroundQuestion(): void;
  /** After the exit command it works on `WORKS_AGAIN_MS` (`working`: it may still be exiting, as a
   *  slow exit hook does), or waits at a prompt for the person (`prompt`: it did not take the
   *  command). Its turn is followed afresh either way. */
  onWorksAgain(by: "working" | "prompt"): void;
}

export interface TurnTrackerOptions {
  /** The app saw this agent work before — its backend restarted since. The turn may have ended
   *  meanwhile: an agent idle at its empty prompt is then done, though no work is seen. Default
   *  `false`: an idle agent has not started yet. */
  worked?: boolean;
  /** Whether the agent's input box is empty now, asked before a turn's end that no change of the
   *  screen brings (`EXIT_AGAIN_MS`): a command typed there would join the person's text. Default:
   *  it is. */
  promptEmpty?: () => boolean;
}

export interface TurnTracker {
  /** Every state the scanner reports. */
  onState(state: AgentState): void;
  /** The state of a fresh snapshot's screen, once read. */
  onScreen(state: AgentState): void;
  /** The state after further output: tells only the prompt's rows. */
  onOutput(state: AgentState): void;
  /** Whether the agent is known to have worked. */
  readonly worked: boolean;
  /** Tell nothing more. */
  close(): void;
}

/** Where a followed agent's turn is: not yet seen working (`before`), working (`turn`), idle with
 *  background work going or after its background-work question (`background`), done, the exit command
 *  expected (`exit`), or answering that command with its background-work question (`asked`). */
type Phase = "before" | "turn" | "background" | "exit" | "asked";

/**
 * A turn's progress from the scanner's states.
 *
 * - The turn is done once the agent went from working to idle with no background work — at once, or
 *   once that work ended. A prompt pending is never idle.
 * - A prompt is a wait until the agent works or idles again, or a screen shows none. A screen the
 *   scanner does not name is a wait only once the agent has worked.
 * - After the exit command, the agent's moment of work is the command's, not a new turn — unless it
 *   works on `WORKS_AGAIN_MS`, or a prompt for the person comes: the command did not reach its prompt,
 *   and the turn is followed afresh.
 * - The command answered with the background-work question, Escape closes it. Claude shows no work of
 *   its own for that key: its idle title stays, and the footer counts the work again. So work seen
 *   after the question is a turn the agent began itself because its background work ended, and the
 *   idle after it is that turn's end. Idle with no work seen and none counted is told as done once it
 *   lasted `EXIT_AGAIN_MS`.
 */
export function turnTracker(handlers: TurnHandlers, options: TurnTrackerOptions = {}): TurnTracker {
  const { promptEmpty = () => true } = options;
  let phase: Phase = options.worked === true ? "turn" : "before";
  let worked = options.worked === true;
  let toldWorking = false;
  let waiting: PersonPrompt | null = null;
  let screened = false;
  let closed = false;
  /** Work was seen after the background-work question. */
  let workedAfterQuestion = false;
  /** The prompt's rows last told; `null` before the first. */
  let told: string | null = null;
  /** Runs while the agent works after the exit command. */
  let again: ReturnType<typeof setTimeout> | undefined;
  /** Runs while the agent that stayed after its question rests with no work counted. */
  let exitAgain: ReturnType<typeof setTimeout> | undefined;

  const stopTimers = (): void => {
    clearTimeout(again);
    clearTimeout(exitAgain);
    again = exitAgain = undefined;
  };
  /** Tell the rows of the screen a state shows the agent stopped at. Idle before it ever worked is
   *  its empty prompt: no rows. Any other state says nothing of them, and the last ones stand. */
  const show = (state: AgentState): void => {
    if (closed) return;
    const lines = state.kind === "waiting" && state.prompt !== "background" ? state.lines : state.kind === "idle" && !worked ? [] : null;
    if (lines === null || lines.join("\n") === told) return;
    told = lines.join("\n");
    handlers.onPromptLines(lines);
  };
  const wait = (prompt: PersonPrompt | null): void => {
    if (prompt === waiting) return;
    waiting = prompt;
    handlers.onWaiting(prompt, null);
  };
  const worksAgain = (by: "working" | "prompt"): void => {
    phase = "turn";
    handlers.onWorksAgain(by);
  };
  const done = (): void => {
    phase = "exit";
    handlers.onTurnDone();
  };
  /** The agent stayed after its question, and began a turn of its own. */
  const ownTurn = (): void => {
    phase = "turn";
    handlers.onBackground(true);
    handlers.onBackground(false);
  };
  const doneAfterRest = (): void => {
    exitAgain = setTimeout(() => {
      if (promptEmpty()) done();
      else doneAfterRest();
    }, EXIT_AGAIN_MS);
  };

  const onWorking = (): void => {
    worked = true;
    if (!toldWorking) {
      toldWorking = true;
      handlers.onWorking();
    }
    if (phase === "exit" || phase === "asked") {
      if (phase === "asked") workedAfterQuestion = true;
      again ??= setTimeout(() => {
        again = undefined;
        if (phase === "asked") ownTurn();
        else worksAgain("working");
      }, WORKS_AGAIN_MS);
      return;
    }
    if (phase === "background") handlers.onBackground(false);
    phase = "turn";
  };

  const onIdle = (background: boolean): void => {
    if (phase === "asked") {
      if (!workedAfterQuestion || background) {
        phase = "background";
        handlers.onBackground(true);
        if (!background) doneAfterRest();
        return;
      }
      ownTurn();
    }
    if (phase !== "turn" && phase !== "background") return;
    if (!background) return done();
    if (phase === "background") return;
    phase = "background";
    handlers.onBackground(true);
  };

  return {
    get worked() {
      return worked;
    },
    onOutput: show,
    onState(state) {
      if (closed) return;
      show(state);
      if (state.kind !== "working") {
        clearTimeout(again);
        again = undefined;
      }
      if (state.kind === "unknown") return;
      clearTimeout(exitAgain);
      exitAgain = undefined;
      if (state.kind === "waiting" && state.prompt !== "background") {
        // An unnamed screen after the exit command is the command's: the exit wait ends it.
        const commands = phase === "exit" || (phase === "asked" && !workedAfterQuestion);
        if (state.prompt === "unknown" && (!worked || commands)) return;
        if (phase === "exit" || phase === "asked") worksAgain("prompt");
        if (state.prompt !== "question") return wait(state.prompt);
        waiting = state.prompt;
        return handlers.onWaiting(state.prompt, state.highlighted ?? null);
      }
      wait(null);
      if (state.kind === "waiting") {
        if (phase !== "exit") return;
        phase = "asked";
        workedAfterQuestion = false;
        return handlers.onBackgroundQuestion();
      }
      if (state.kind === "working") return onWorking();
      onIdle(state.background);
    },
    onScreen(state) {
      if (closed) return;
      const first = !screened;
      screened = true;
      if (state.kind === "waiting" && state.prompt !== "background") return;
      if (first && waiting === null) handlers.onWaiting(null, null);
      else wait(null);
    },
    close() {
      closed = true;
      stopTimers();
    },
  };
}

export interface AgentTurns {
  /** Follow a running agent's session and tell it its waits and its turn's end. A session followed
   *  already is left as it is; one that ended is told nothing. `worked`: the app saw this agent work
   *  before its backend restarted. */
  watch(session: string, provider: AgentKind, handlers: TurnHandlers, options?: { worked?: boolean }): void;
  /** Type `text` and then Enter into a followed session. */
  type(session: string, text: string): void;
  /** Press a key — its bytes as they are, no Enter (Escape: `"\x1b"`) — in a followed session. */
  press(session: string, key: string): void;
  /** Stop following a session (it ended, or its run is recorded); the session runs on. */
  unwatch(session: string): void;
  /** Sessions followed now. */
  watched(): string[];
  /** Stop following every session. */
  close(): void;
}

export interface AgentTurnsOptions {
  /** The keeper's socket (`POMADE_KEEPER_SOCKET`). */
  socketPath: string;
  /** The app's id. */
  app: string;
  /** A line for the app's log on everything told but the prompt's rows. */
  log?: (line: string) => void;
}

interface Followed {
  follower: Follower;
  tracker: TurnTracker;
  /** Reads the session's screen since the last snapshot; `null` before one, and once it ended. */
  scanner: AgentStateScanner | null;
}

export function createAgentTurns(options: AgentTurnsOptions): AgentTurns {
  const { log = () => undefined } = options;
  const followed = new Map<string, Followed>();

  const dropScanner = (entry: Pick<Followed, "scanner">): void => {
    entry.scanner?.dispose();
    entry.scanner = null;
  };

  const unwatch = (session: string): void => {
    const entry = followed.get(session);
    if (entry === undefined) return;
    followed.delete(session);
    entry.tracker.close();
    dropScanner(entry);
    entry.follower.close();
  };

  /** The handlers, each call but the prompt's rows with its line in the log. */
  const logged = (session: string, handlers: TurnHandlers): TurnHandlers => {
    const say = (what: string): void => log(`session ${session}: ${what}`);
    return {
      onWorking() {
        say("the agent works");
        handlers.onWorking();
      },
      onTurnDone() {
        say("the agent's turn is done");
        handlers.onTurnDone();
      },
      onWaiting(prompt, highlighted) {
        say(prompt === null ? "no prompt waits any more" : `the agent waits at a ${prompt} prompt${highlighted === null ? "" : ` (highlighted: ${highlighted})`}`);
        handlers.onWaiting(prompt, highlighted);
      },
      onPromptLines: (lines) => handlers.onPromptLines(lines),
      onBackground(going) {
        say(going ? "the agent stays, idle, for its background work" : "the agent works again");
        handlers.onBackground(going);
      },
      onBackgroundQuestion() {
        say("the agent answers the exit command with its background-work question");
        handlers.onBackgroundQuestion();
      },
      onWorksAgain(by) {
        say(`${by === "working" ? "the agent works on after the exit command" : "the agent waits at a prompt after the exit command"}; following its turn afresh`);
        handlers.onWorksAgain(by);
      },
    };
  };

  return {
    watch(session, provider, handlers, { worked = false } = {}) {
      if (followed.has(session)) return;
      const screen: Pick<Followed, "scanner"> = { scanner: null };
      const tracker = turnTracker(logged(session, handlers), { worked, promptEmpty: () => screen.scanner?.inputBox()?.typed === false });
      /** Push into the scanner, and once read tell `then` its state, unless another took its place. */
      const push = (data: string, then: (state: AgentState) => void): void => {
        const { scanner } = screen;
        if (scanner === null) return;
        scanner.push(data);
        void scanner.settled().then(() => {
          if (screen.scanner === scanner) then(scanner.state);
        });
      };
      const feed = (data: string): void => push(data, tracker.onOutput);
      const follower = followSession(
        { socketPath: options.socketPath, app: options.app, session },
        {
          onSnapshot(data, info) {
            dropScanner(screen);
            screen.scanner = new AgentStateScanner({ agent: provider, cols: info.cols, rows: info.rows, sawWorking: tracker.worked }, tracker.onState);
            push(data, tracker.onScreen);
          },
          onDelta: feed,
          onOutput: feed,
          onResized: (cols, rows) => screen.scanner?.resize(cols, rows),
          // Told right after the snapshot of a session that ended before, too: its last screen, which
          // may be the agent's empty prompt, is then no turn's end.
          onExit() {
            tracker.close();
            dropScanner(screen);
          },
        },
      );
      followed.set(session, Object.assign(screen, { follower, tracker }));
    },
    type(session, text) {
      const entry = followed.get(session);
      if (entry === undefined) return;
      entry.follower.input(text);
      setTimeout(() => entry.follower.input("\r"), ENTER_AFTER_MS);
    },
    press(session, key) {
      followed.get(session)?.follower.input(key);
    },
    unwatch,
    watched: () => [...followed.keys()],
    close() {
      for (const session of [...followed.keys()]) unwatch(session);
    },
  };
}
