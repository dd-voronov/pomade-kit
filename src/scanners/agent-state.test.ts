// AgentStateScanner against real captures of claude and codex (./fixtures — each file records
// its provenance: CLI version, command, terminal, scenario and the scripted keystrokes), replayed
// with their recorded timing on a fake clock, plus synthetic screens for the edges.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentStateScanner, NEXT_QUESTION_MS, UNKNOWN_ROWS, type AgentKind, type AgentState } from "./agent-state.js";

interface Fixture {
  provenance: { captured: string; cli: string; command: string; how: string; scenario: string };
  cols: number;
  rows: number;
  /** [ms since spawn, key] — what the probe typed. */
  input: [number, string][];
  /** [ms since spawn, output chunk] — exactly as node-pty delivered it. */
  chunks: [number, string][];
}

function fixture(name: string): Fixture {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as Fixture;
}

const label = (s: AgentState): string =>
  s.kind === "waiting" ? `waiting:${s.prompt}` : s.kind === "idle" && s.background ? "idle:background" : s.kind;

/** Replays chunks at their recorded times (ms) and returns every reported state as "t label". */
async function replay(agent: AgentKind, fx: Pick<Fixture, "cols" | "rows" | "chunks">): Promise<string[]> {
  const events: string[] = [];
  const start = Date.now();
  const scanner = new AgentStateScanner({ agent, cols: fx.cols, rows: fx.rows }, (s) => events.push(`${Date.now() - start} ${label(s)}`));
  let now = 0;
  for (const [t, data] of fx.chunks) {
    if (t > now) await vi.advanceTimersByTimeAsync(t - now);
    now = t;
    scanner.push(data);
  }
  await vi.advanceTimersByTimeAsync(1000);
  scanner.dispose();
  return events;
}

/** Splits every chunk into pieces of `size` characters, all delivered at the chunk's time. */
function rechunk(chunks: [number, string][], size: number): [number, string][] {
  return chunks.flatMap(([t, d]) => {
    const pieces: [number, string][] = [];
    for (let i = 0; i < d.length; i += size) pieces.push([t, d.slice(i, i + size)]);
    return pieces;
  });
}

/** Merges chunks that arrive within `windowMs` of the first one into one read. */
function coalesce(chunks: [number, string][], windowMs: number): [number, string][] {
  const out: [number, string][] = [];
  for (const [t, d] of chunks) {
    const last = out[out.length - 1];
    if (last && t - last[0] <= windowMs) last[1] += d;
    else out.push([t, d]);
  }
  return out;
}

/** The input box as "empty" / "typed" with its stash, or "none", once everything pushed is parsed. */
async function boxOf(scanner: AgentStateScanner): Promise<string> {
  const settled = scanner.settled();
  await vi.advanceTimersByTimeAsync(20);
  await settled;
  const box = scanner.inputBox();
  return box === null ? "none" : `${box.typed ? "typed" : "empty"} ${box.stash}`;
}

const kinds = (events: string[]): string[] => events.map((e) => e.split(" ")[1] ?? "");
/** Without a repeat of the state before it (a wait reported again as its rows show). */
const changes = (labels: string[]): string[] => labels.filter((l, i) => l !== labels[i - 1]);

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

// Expected timelines, read against each fixture's `input`: trust is reported from the first draw
// of the trust screen until the Enter that accepts it; the permission prompt from its draw until
// the answer; idle 500 ms after the CLI's idle title, unless a prompt or more work follows first.
// None of the permission captures leaves background work: their idle is without it.
const REAL: { name: string; agent: AgentKind; timeline: string[] }[] = [
  {
    name: "claude-bash-reject",
    agent: "claude",
    // input: Down 2238, Enter 2940 (trust), Esc 10756 (no)
    timeline: ["245 waiting:trust", "2948 unknown", "3580 working", "5755 waiting:permission", "11342 idle"],
  },
  {
    name: "claude-bash-approve",
    agent: "claude",
    // input: Down 2525, Enter 3226 (trust), Enter 20097 (yes) — claude's own BEL at 12259 changes nothing
    timeline: ["527 waiting:trust", "3235 unknown", "3864 working", "6097 waiting:permission", "20126 working", "21592 idle"],
  },
  {
    name: "claude-write-reject",
    agent: "claude",
    // input: Down 2525, Enter 3226 (trust), Esc 9965 (no)
    timeline: ["527 waiting:trust", "3235 unknown", "3986 working", "5964 waiting:permission", "10553 idle"],
  },
  {
    name: "codex-exec-approve",
    agent: "codex",
    // input: Enter 1660 (trust), focus-out 3161, Enter 20340 (yes)
    // codex's Action Required title (8338) comes a read before its dialog (8339): the wait, then its rows.
    timeline: ["157 waiting:trust", "1680 unknown", "1912 working", "8338 waiting:permission", "8339 waiting:permission", "20352 working", "34778 idle"],
  },
  {
    name: "codex-exec-reject",
    agent: "codex",
    // input: Enter 3197 (trust), focus-out 4699, Esc 19906 (no)
    // The Action Required title and the dialog arrive in two reads at 14903: the wait, then its rows.
    timeline: ["1694 waiting:trust", "3259 unknown", "3758 working", "14903 waiting:permission", "14903 waiting:permission", "19909 working", "20428 idle"],
  },
  {
    name: "claude-background-exit",
    agent: "claude",
    // input: "/exit" + Enter 7049. The idle title comes at 6150 with the footer's "· 1 shell";
    // the command menu typing "/exit" opens over the turn's closing line changes nothing.
    timeline: ["300 working", "6650 idle:background", "7120 waiting:background"],
  },
  {
    name: "claude-background-stay",
    agent: "claude",
    // input: "/exit" 25002, Enter 26036, Esc 30052, "/exit" 80024, Enter 81014.
    // Enter on /exit: claude's working title for 15 ms (26055), then the dialog (26072). Esc: the
    // dialog goes at 30134, the footer's "· 1 shell" back at 30145 — idle with it 500 ms on. The
    // shell ends at 42840 and claude takes a new turn by itself; it ends without background work.
    // The second /exit ends claude: a working title, then its empty title.
    timeline: [
      "1150 working",
      "3981 idle:background",
      "26055 working",
      "26072 waiting:background",
      "30634 idle:background",
      "42840 working",
      "44078 idle",
      "81020 working",
      "81283 unknown",
    ],
  },
  {
    name: "claude-question-form",
    agent: "claude",
    // input: "/exit" 5710, Enter 6010 — the Enter picks the form's option 1. The idle title (5100)
    // comes over a frame of the working screen; the form (5105) is a wait at once, not idle. The
    // turn ends at the empty prompt (15785): idle 500 ms on.
    timeline: ["450 working", "5105 waiting:question", "6035 working", "16285 idle"],
  },
  {
    name: "claude-bypass-consent",
    agent: "claude",
    // No input: the run stopped at the screen. claude draws it before any title.
    timeline: ["0 waiting:consent"],
  },
  {
    name: "claude-message-draft",
    agent: "claude",
    // input: Down 434, Enter 736 (trust), a draft from 1869, the message 3276, one more 4781, Esc 8678 (no)
    timeline: ["119 waiting:trust", "743 unknown", "1359 idle", "3309 working", "6868 waiting:permission", "9255 idle"],
  },
  {
    name: "claude-trust-folder",
    agent: "claude",
    // input: Down 2000, Enter 2601 (trust), the message 5001 + Enter 5601, Esc 11001 (no)
    timeline: ["95 waiting:trust", "2602 unknown", "3154 idle", "5628 working", "6237 waiting:permission", "11573 idle"],
  },
  {
    name: "claude-trust-repository",
    agent: "claude",
    // input: Down 2001, Enter 2600 (trust), the message 5001 + Enter 5601, Enter 11001 (yes)
    timeline: ["135 waiting:trust", "2602 unknown", "3225 idle", "5623 working", "6236 waiting:permission", "11012 working", "12169 idle"],
  },
  {
    name: "claude-trust-home",
    agent: "claude",
    // input: Down 2000, Enter 2600 (trust), the message 5000 + Enter 5600
    timeline: ["70 waiting:trust", "2604 unknown", "3315 idle", "5626 working", "6736 idle"],
  },
  {
    name: "claude-question-ask",
    agent: "claude",
    // input: Down 2003, Enter 2602 (trust), the message 5003 + Enter 5603, Enter 10001 (picks JSON)
    timeline: ["86 waiting:trust", "2608 unknown", "3184 idle", "5641 working", "6257 waiting:question", "10025 working", "11147 idle"],
  },
  {
    name: "claude-question-ask-tabs",
    agent: "claude",
    // input: Down 2002, Enter 2602 (trust), the message 5001 + Enter 5602, Enter 10001 (JSON), 12002
    // (Small), 14002 (Submit answers): each question, and the form's review, is a wait of its own,
    // reported once the next question's rows hold for NEXT_QUESTION_MS.
    timeline: [
      "283 waiting:trust",
      "2608 unknown",
      "3168 idle",
      "5646 working",
      "6280 waiting:question",
      "10109 waiting:question",
      "12110 waiting:question",
      "14036 working",
      "15165 idle",
    ],
  },
  {
    name: "claude-consent-background",
    agent: "claude",
    // input: Down 2003, Enter 2603 (trust), Down 4003, Enter 4603 (Yes, I accept), the message 7003 +
    // Enter 7603, "/exit" 11003 + Enter 11603, Esc 14003 (stay). The composer's placeholder under
    // claude's cursor is the empty prompt: idle 500 ms after the idle title; the command menu
    // typing "/exit" opens keeps the idle with background work.
    timeline: [
      "81 waiting:trust",
      "2610 unknown",
      "2642 waiting:consent",
      "4607 unknown",
      "5170 idle",
      "7643 working",
      "9492 idle:background",
      "11622 waiting:background",
      "14583 idle:background",
    ],
  },
];

// An interrupt: Esc, the key both CLIs name for it ("esc to interrupt"), against claude 2.1.356 and
// codex-cli 0.153.2 talking to a stand-in API. The turn ends whether the agent works, asks for a
// permission or asks a question, and the agent rests at its prompt: idle 500 ms after claude's idle
// title, or a wait at `unknown` while its input box holds text.
const INTERRUPTS: { name: string; agent: AgentKind; timeline: string[] }[] = [
  // input: Esc 7001, while the Bash call runs.
  { name: "claude-interrupt-tool", agent: "claude", timeline: ["357 working", "7561 idle"] },
  // input: the message 3001, Esc 6001 (claude has shown nothing of its answer: the message goes back
  // into the input box), Esc 8001 and 8301 (the second clears the box).
  { name: "claude-interrupt-unanswered", agent: "claude", timeline: ["838 idle", "3025 working", "6560 waiting:unknown", "8856 idle"] },
  // input: Esc 6002, at the permission dialog.
  { name: "claude-interrupt-permission", agent: "claude", timeline: ["505 working", "1228 waiting:permission", "6591 idle"] },
  // input: Esc 6002, at the question form.
  { name: "claude-interrupt-question", agent: "claude", timeline: ["634 working", "1283 waiting:question", "6592 idle"] },
  // input: a message sent 3002 + 3501 while claude works (queued), Esc 6001 — claude starts the queued
  // message at once, so it never reads as idle — Esc 9002 (its text goes back into the box), Esc 9302.
  { name: "claude-interrupt-queued", agent: "claude", timeline: ["507 working", "9565 waiting:unknown"] },
  // input: text typed 3501, Esc 7000: the text stays.
  { name: "claude-interrupt-draft", agent: "claude", timeline: ["538 working", "7574 waiting:unknown"] },
  // input: Esc 5001, at the approval dialog.
  {
    name: "codex-interrupt-approval",
    agent: "codex",
    timeline: ["212 working", "246 waiting:permission", "247 waiting:permission", "5004 working", "5512 idle"],
  },
  // input: text typed 3002, Esc 6001: the text stays.
  { name: "codex-interrupt-draft", agent: "codex", timeline: ["248 working", "6513 waiting:unknown"] },
];
REAL.push(...INTERRUPTS);

// A turn that leaves a background shell, against claude 2.1.356 typed into an interactive zsh — the way
// it runs in a Pomade terminal — talking to a stand-in API. Input: "claude" + Enter 503, the prompt 6002
// + Enter 6402; the pty is killed at 16000 (Pomade's close of the tab), and nothing more is read.
REAL.push({ name: "claude-background-close", agent: "claude", timeline: ["1443 idle", "6428 working", "8239 idle:background"] });

// A lead with a background sub-agent, claude 2.1.358. Input: Down 1835, Enter 2439 (trust), "/exit"
// 65141 + Enter 65942. The sub-agent runs from 4638 to 27986; the lead has answered at 5287 and waits for
// it at its empty prompt, its title still the spinner: working until its last answer, idle once.
REAL.push({ name: "claude-subagent-background", agent: "claude", timeline: ["332 waiting:trust", "2445 unknown", "2563 working", "29154 idle", "66252 unknown"] });

// input: Esc 4001 (the turn ends), Esc 7001 and 7301 at the empty prompt: the second opens codex's
// transcript to edit a past message, a screen no rule names — read in pieces, a few ms later.
const CODEX_ESC_TWICE_AT_PROMPT = ["275 working", "4512 idle", "7801 waiting:unknown"];

describe("AgentStateScanner — real captures", () => {
  for (const { name, agent, timeline } of REAL) {
    it(`${name}: ${fixture(name).provenance.scenario}`, async () => {
      expect(await replay(agent, fixture(name))).toEqual(timeline);
    });
  }

  it(`codex-interrupt-working: ${fixture("codex-interrupt-working").provenance.scenario}`, async () => {
    expect(await replay("codex", fixture("codex-interrupt-working"))).toEqual(CODEX_ESC_TWICE_AT_PROMPT);
  });

  it("never reports idle between claude's idle title and its permission dialog (5–7 ms apart)", async () => {
    for (const name of ["claude-bash-reject", "claude-bash-approve", "claude-write-reject"]) {
      const events = kinds(await replay("claude", fixture(name)));
      const waiting = events.indexOf("waiting:permission");
      expect(events[waiting - 1]).toBe("working");
    }
  });

  for (const { name, agent, timeline } of REAL) {
    it(`${name}: the same timeline when every chunk is split into 3-character reads`, { timeout: 20_000 }, async () => {
      const fx = fixture(name);
      expect(await replay(agent, { ...fx, chunks: rechunk(fx.chunks, 3) })).toEqual(timeline);
    });
  }

  it("reports the same state changes in order when reads within 50 ms are merged into one", async () => {
    // A screen-only `unknown` that lasts less than the window — claude 2.1.355 clears the trust question
    // 32 ms before it draws the consent screen — is gone with the reads it showed in.
    const brief = (events: string[]): string[] =>
      events.filter((e, i) => !(e.endsWith(" unknown") && Number(events[i + 1]?.split(" ")[0]) - Number(e.split(" ")[0]) < 50));
    for (const { name, agent, timeline } of REAL) {
      const fx = fixture(name);
      expect(changes(kinds(await replay(agent, { ...fx, chunks: coalesce(fx.chunks, 50) })))).toEqual(changes(kinds(brief(timeline))));
    }
  });
});

describe("AgentStateScanner — the input box", () => {
  const row = (n: number, text: string): string => `\x1b[${n};1H\x1b[2K${text}`;
  const RULE = "─".repeat(60);
  const screen = async (agent: AgentKind, ...writes: string[]): Promise<string> => {
    const scanner = new AgentStateScanner({ agent, cols: 60, rows: 12 }, () => {});
    for (const w of writes) scanner.push(w);
    const box = await boxOf(scanner);
    scanner.dispose();
    return box;
  };
  const composer = (text: string, footer = ""): string => row(8, footer) + row(9, RULE) + row(10, `❯ ${text}`) + row(11, RULE);

  it("claude, a real session: none at the trust and permission dialogs; empty at the placeholder and while working; a draft typed, set aside, back after the message", async () => {
    const fx = fixture("claude-message-draft");
    const scanner = new AgentStateScanner({ agent: "claude", cols: fx.cols, rows: fx.rows }, () => {});
    const at = [430, 1860, 2270, 2670, 2970, 4470, 4780, 5180, 7770, 8270, 10_180];
    const seen: string[] = [];
    let i = 0;
    for (const t of at) {
      for (let c = fx.chunks[i]; c && c[0] <= t; c = fx.chunks[++i]) scanner.push(c[1]);
      seen.push(await boxOf(scanner));
    }
    scanner.dispose();
    expect(seen).toEqual(["none", "empty free", "typed free", "empty taken", "typed taken", "typed free", "empty free", "empty free", "none", "none", "empty free"]);
  });

  it("after an interrupt (Esc), real captures: empty once the turn ends; claude's unanswered message back in it, then cleared by two Esc; a typed draft kept; none over codex's transcript after two Esc at its empty prompt", async () => {
    const plan: [string, AgentKind, number[], string[]][] = [
      ["claude-interrupt-tool", "claude", [6900, 7500], ["empty free", "empty free"]],
      ["claude-interrupt-unanswered", "claude", [5900, 7900, 8200, 10_000], ["empty free", "typed free", "typed free", "empty free"]],
      ["claude-interrupt-queued", "claude", [5900, 8000, 9900], ["empty free", "empty free", "typed free"]],
      ["claude-interrupt-draft", "claude", [6900, 7900], ["typed free", "typed free"]],
      ["codex-interrupt-working", "codex", [3900, 5000, 7200, 7700], ["empty none", "empty none", "empty none", "none"]],
      ["codex-interrupt-draft", "codex", [5900, 6900], ["typed none", "typed none"]],
    ];
    for (const [name, agent, at, expected] of plan) {
      const fx = fixture(name);
      const scanner = new AgentStateScanner({ agent, cols: fx.cols, rows: fx.rows }, () => {});
      const seen: string[] = [];
      let i = 0;
      for (const t of at) {
        for (let c = fx.chunks[i]; c && c[0] <= t; c = fx.chunks[++i]) scanner.push(c[1]);
        seen.push(await boxOf(scanner));
      }
      scanner.dispose();
      expect([name, seen]).toEqual([name, expected]);
    }
  });

  it("claude 2.1.355, a real first start: none at the trust and consent screens; empty at the placeholder under the cursor; typed with the message and with a command; none at the background dialog", async () => {
    const fx = fixture("claude-consent-background");
    const scanner = new AgentStateScanner({ agent: "claude", cols: fx.cols, rows: fx.rows }, () => {});
    const at = [1000, 3000, 4800, 6990, 7300, 10_000, 11_300, 12_000, 14_800];
    const seen: string[] = [];
    let i = 0;
    for (const t of at) {
      for (let c = fx.chunks[i]; c && c[0] <= t; c = fx.chunks[++i]) scanner.push(c[1]);
      seen.push(await boxOf(scanner));
    }
    scanner.dispose();
    expect(seen).toEqual(["none", "none", "empty free", "empty free", "typed free", "empty free", "typed free", "none", "empty free"]);
  });

  it("claude: its cursor is an inverse cell — over a placeholder's first letter the box is empty; over typed text, or after it, typed", async () => {
    const INV = (c: string): string => `\x1b[7m${c}\x1b[27m`;
    expect(await screen("claude", composer(`${INV("T")}\x1b[38;5;240mry "edit <filepath> to…"\x1b[39m`))).toBe("empty free");
    expect(await screen("claude", composer(`${INV("T")}\x1b[2mry "fix lint errors"\x1b[22m`))).toBe("empty free");
    expect(await screen("claude", composer(INV(" ")))).toBe("empty free");
    expect(await screen("claude", composer(`hello${INV(" ")}`))).toBe("typed free");
    expect(await screen("claude", composer(`${INV("h")}ello`))).toBe("typed free");
    expect(await screen("claude", composer(`hell${INV("o")}`))).toBe("typed free");
    expect(await screen("claude", composer(INV("h")))).toBe("typed free");
    expect(await screen("claude", composer(`\x1b[38;5;153m${INV("h")}ello\x1b[39m`))).toBe("typed free");
  });

  it("claude: the command menu opened under the composer's closing rule is not the composer: the command typed is", async () => {
    const menu = composer("/ex") + row(12, "  ❯ /exit        Exit the CLI");
    expect(await screen("claude", menu)).toBe("typed free");
  });

  it("needs no title and no idle: what the screen shows counts, at once", async () => {
    expect(await screen("claude", composer(""))).toBe("empty free");
    expect(await screen("claude", composer("") + "\x1b]0;◐ x\x07")).toBe("empty free");
    expect(await screen("claude", composer("hello") + "\x1b]0;◐ x\x07")).toBe("typed free");
  });

  it("none before anything is drawn, and over a menu or a dialog no rule names", async () => {
    expect(await screen("claude")).toBe("none");
    expect(await screen("claude", row(5, RULE) + row(6, " Select model") + row(8, " ❯ 1. Default") + row(11, " enter to save · esc to cancel"))).toBe("none");
  });

  it("claude: a composer beside a permission dialog takes no message: its Enter answers the dialog", async () => {
    const beside = row(5, "   1. Yes") + row(7, "  Send or clear your message to answer · ctrl+s to stash") + row(9, RULE) + row(10, "❯ hello") + row(11, RULE);
    expect(await screen("claude", beside)).toBe("none");
  });

  it("claude: hints are faint or gray, in true color or the palette; typed text is in the terminal's own color, or a colored one", async () => {
    for (const hint of ["\x1b[2m", "\x1b[38;2;95;95;95m", "\x1b[38;5;241m", "\x1b[38;5;59m", "\x1b[90m"]) {
      expect(await screen("claude", composer(`${hint}Try "fix lint errors"\x1b[0m`))).toBe("empty free");
    }
    for (const typed of ["", "\x1b[38;2;87;105;247m", "\x1b[38;5;153m", "\x1b[34m", "\x1b[38;2;255;255;255m", "\x1b[38;2;0;0;0m"]) {
      expect(await screen("claude", composer(`${typed}/help\x1b[0m`))).toBe("typed free");
    }
  });

  it("claude: the stash is taken while its notice stands at the end of a row", async () => {
    expect(await screen("claude", composer("", "        limits · draft stashed"))).toBe("empty taken");
    expect(await screen("claude", composer("", "        draft restored"))).toBe("empty free");
  });

  it("codex: empty at its placeholder, typed with text, none at its approval; it has no stash", async () => {
    const codex = (text: string): string => row(10, `› ${text}`) + row(12, "  gpt-5 medium · ~/repo");
    expect(await screen("codex", codex("\x1b[2mAsk Codex to do anything\x1b[22m"))).toBe("empty none");
    expect(await screen("codex", codex("make it so"))).toBe("typed none");
    expect(await screen("codex", row(3, "› 1. Yes, proceed (y)") + row(4, "  Press enter to confirm or esc to cancel"))).toBe("none");
  });
});

/** Every state a replay reports, in order. */
async function states(agent: AgentKind, fx: Pick<Fixture, "cols" | "rows" | "chunks">): Promise<AgentState[]> {
  const out: AgentState[] = [];
  const scanner = new AgentStateScanner({ agent, cols: fx.cols, rows: fx.rows }, (s) => out.push(s));
  let now = 0;
  for (const [t, data] of fx.chunks) {
    if (t > now) await vi.advanceTimersByTimeAsync(t - now);
    now = t;
    scanner.push(data);
  }
  await vi.advanceTimersByTimeAsync(1000);
  scanner.dispose();
  return out;
}

/** Every waiting state a replay reports, in order. */
async function waits(agent: AgentKind, fx: Pick<Fixture, "cols" | "rows" | "chunks">): Promise<Extract<AgentState, { kind: "waiting" }>[]> {
  return (await states(agent, fx)).filter((s): s is Extract<AgentState, { kind: "waiting" }> => s.kind === "waiting");
}

describe("AgentStateScanner — background work (real captures)", () => {
  it("claude: the turn that leaves a background shell ends idle with background work; /exit then waits at the background dialog", async () => {
    expect(await states("claude", fixture("claude-background-exit"))).toEqual([
      { kind: "working" },
      { kind: "idle", background: true },
      {
        kind: "waiting",
        prompt: "background",
        lines: [
          "Background work is running",
          "The following will stop when you exit:",
          "",
          "shell · Wait 3 minutes",
          "",
          "❯ 1. Exit and stop tasks",
          "  2. Move to background and exit",
          "  3. Stay",
          "",
          "Enter to confirm · Esc to cancel",
        ],
      },
    ]);
  });

  it("claude: Esc on the background dialog stays; the shell's end starts a new turn by itself, which ends without background work", async () => {
    expect(await states("claude", fixture("claude-background-stay"))).toEqual([
      { kind: "working" },
      { kind: "idle", background: true },
      { kind: "working" },
      {
        kind: "waiting",
        prompt: "background",
        lines: [
          "Background work is running",
          "The following will stop when you exit:",
          "",
          "shell · Wait 40 seconds",
          "",
          "❯ 1. Exit and stop tasks",
          "  2. Stay",
          "",
          "Enter to confirm · Esc to cancel",
        ],
      },
      { kind: "idle", background: true },
      { kind: "working" },
      { kind: "idle", background: false },
      { kind: "working" },
      { kind: "unknown" },
    ]);
  });

  it("claude 2.1.356: its turn over and its background shell running, it is idle with background work at its empty input box", async () => {
    const fx = fixture("claude-background-close");
    const scanner = new AgentStateScanner({ agent: "claude", cols: fx.cols, rows: fx.rows }, () => {});
    let now = 0;
    for (const [t, data] of fx.chunks.filter(([t]) => t < 16000)) {
      if (t > now) await vi.advanceTimersByTimeAsync(t - now);
      now = t;
      scanner.push(data);
    }
    await vi.advanceTimersByTimeAsync(16000 - now);
    expect(scanner.state).toEqual({ kind: "idle", background: true });
    expect(await boxOf(scanner)).toBe("empty free");
    scanner.dispose();
  });

  it("every idle in the captures without background work is without it", async () => {
    // The consent capture never leaves its screen, and some interrupts end with text in the input box: no idle.
    for (const { name, agent } of REAL.filter((r) => !r.name.includes("background") && r.timeline.some((t) => t.endsWith(" idle")))) {
      const idles = (await states(agent, fixture(name))).filter((s) => s.kind === "idle");
      expect(idles.length).toBeGreaterThan(0);
      expect(idles).toEqual(idles.map(() => ({ kind: "idle", background: false })));
    }
  });
});

describe("AgentStateScanner — the prompt as the screen shows it (real captures)", () => {
  it("claude: the permission dialog's rows, from under its rule to its footer", async () => {
    const [trust, permission] = await waits("claude", fixture("claude-bash-reject"));
    expect(trust?.prompt).toBe("trust");
    expect(trust?.lines.slice(0, 2)).toEqual(["Accessing workspace:", ""]);
    expect(trust?.lines.slice(-4)).toEqual(["❯ No, exit", "  Yes, I trust this folder", "", "Enter to confirm · Esc to cancel"]);
    expect(permission?.prompt).toBe("permission");
    expect(permission?.lines[0]).toBe(" Bash command");
    expect(permission?.lines).toContain(" touch hello.txt");
    expect(permission?.lines.slice(-8)).toEqual([
      " Do you want to proceed?",
      " ❯ 1. Yes",
      "   2. Yes, and always allow access to /private/var/folders/qb/s1tx2twn79qd9xy_gfs1lzbh0000gn/T/pomade-probe-WfWEsS from",
      "      this project",
      "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
      "   4. No",
      "",
      " Esc to cancel · Tab to amend",
    ]);
  });

  it("claude 2.1.355: the trust question's rows, whether it asks about a folder, a repository or a repository that is the home folder", async () => {
    const asked = async (name: string): Promise<string[]> => {
      const [trust] = await waits("claude", fixture(name));
      expect(trust?.prompt).toBe("trust");
      return trust?.lines ?? [];
    };
    const path = "/private/var/folders/me/T/pomade-probe-xxxxxxxxxxxxxxx";
    const tail = (yes: string): string[] => ["❯ No, exit", `  ${yes}`, "", "enter to confirm · esc to cancel"];
    const folder = await asked("claude-trust-folder");
    expect(folder.slice(0, 3)).toEqual(["Trust this folder?", "", `${path}/plain`]);
    expect(folder.slice(-4)).toEqual(tail("Yes, I trust this folder"));
    const repository = await asked("claude-trust-repository");
    expect(repository.slice(0, 3)).toEqual(["Trust this repository?", "", `${path}/r2`]);
    expect(repository.slice(-4)).toEqual(tail("Yes, I trust this repository"));
    const home = await asked("claude-trust-home");
    expect(home.slice(0, 4)).toEqual(["Trust this repository and your home folder?", "", `${path}/h`, `Opened from ${path}/h/sub`]);
    expect(home.slice(-4)).toEqual(tail("Yes, I trust this repository and my home folder"));
  });

  it("codex: the title's wait comes first without rows, then the approval dialog's rows from its question", async () => {
    const [trust, titled, shown] = await waits("codex", fixture("codex-exec-approve"));
    expect(trust?.lines[0]).toBe("> You are in /private/var/folders/qb/s1tx2twn79qd9xy_gfs1lzbh0000gn/T/pomade-probe-rjIcfX");
    expect(trust?.lines.at(-1)).toBe("  Press enter to continue");
    expect(titled).toEqual({ kind: "waiting", prompt: "permission", lines: [] });
    expect(shown).toEqual({
      kind: "waiting",
      prompt: "permission",
      lines: [
        "  Would you like to run the following command?",
        "",
        "  Environment: local",
        "",
        "  Reason: Do you want to allow creating the requested empty hello.txt file?",
        "",
        "  $ touch hello.txt",
        "",
        "› 1. Yes, proceed (y)",
        "  2. Yes, and don't ask again for commands that start with `touch` (p)",
        "  3. No, and tell Codex what to do differently (esc)",
        "",
        "  Press enter to confirm or esc to cancel",
      ],
    });
  });
});

describe("AgentStateScanner — the question form (real capture)", () => {
  it("claude: the form is a wait at prompt question with its rows and highlighted option; never idle while it shows", async () => {
    const all = await states("claude", fixture("claude-question-form"));
    const question = all.find((s) => s.kind === "waiting");
    expect(question).toEqual({
      kind: "waiting",
      prompt: "question",
      highlighted: "Yes, append (Recommended)",
      lines: [
        " ☐ Permission",
        "",
        'May I append the line "asked" to notes.md (in Projects/delta) using echo?',
        "",
        "❯ 1. Yes, append (Recommended)",
        '     Run: echo "asked" >> notes.md',
        "  2. Append with timestamp",
        '     Append "asked" plus the current date/time instead',
        "  3. Show diff first",
        "     Preview what would change before writing",
        "  4. No, cancel",
        "     Leave notes.md untouched",
        "  5. Type something.",
        "─".repeat(80),
        "  6. Chat about this",
        "",
        "Enter to select · ↑/↓ to navigate · Esc to cancel",
      ],
    });
    expect(all.map((s) => s.kind)).toEqual(["working", "waiting", "working", "idle"]);
  });

  it("claude: held on the form for minutes, it stays a wait — no idle", async () => {
    const fx = fixture("claude-question-form");
    const until = fx.chunks.findIndex(([, d]) => d.includes("Enter to select"));
    const events = await replay("claude", { ...fx, chunks: [...fx.chunks.slice(0, until + 1), [fx.chunks[until]![0] + 180_000, ""]] });
    expect(kinds(events)).toEqual(["working", "waiting:question"]);
  });
});

describe("AgentStateScanner — the Bypass Permissions consent screen (real capture)", () => {
  it("claude: the screen is a wait at prompt consent with its rows and highlighted option, before any title", async () => {
    expect(await states("claude", fixture("claude-bypass-consent"))).toEqual([
      {
        kind: "waiting",
        prompt: "consent",
        highlighted: "No, exit",
        lines: [
          "WARNING: Claude Code running in Bypass Permissions mode",
          "",
          "In Bypass Permissions mode, Claude Code will not ask for your approval",
          "before running potentially dangerous commands.",
          "This mode should only be used in a sandboxed container/VM that has",
          "restricted internet access and can easily be restored if damaged.",
          "",
          "By proceeding, you accept all responsibility for actions taken while running",
          "in Bypass Permissions mode.",
          "",
          "https://code.claude.com/docs/en/security",
          "",
          "❯ No, exit",
          "  Yes, I accept",
          "",
          "Enter to confirm · Esc to cancel",
        ],
      },
    ]);
  });

  it("claude: held on the screen for minutes, it stays the one wait", async () => {
    const fx = fixture("claude-bypass-consent");
    expect(await replay("claude", { ...fx, chunks: [...fx.chunks, [180_000, ""]] })).toEqual(["0 waiting:consent"]);
  });
});

describe("AgentStateScanner — claude 2.1.355 (real captures)", () => {
  it("the question form: header \"Ask · Format\", footer \"↑/↓ to navigate · enter to select · esc to cancel\"", async () => {
    const all = await states("claude", fixture("claude-question-ask"));
    expect(all.find((s) => s.kind === "waiting" && s.prompt === "question")).toEqual({
      kind: "waiting",
      prompt: "question",
      highlighted: "JSON",
      lines: [
        "Ask · Format",
        "",
        "Which format?",
        "❯ 1. JSON",
        "     Plain JSON",
        "  2. YAML",
        "     Plain YAML",
        "  3. Type something else",
        "",
        "↑/↓ to navigate · enter to select · esc to cancel",
      ],
    });
  });

  it("the form of several questions: each question, and the review of the answers, is a wait of its own under the tab row", async () => {
    const questions = (await waits("claude", fixture("claude-question-ask-tabs"))).filter((s) => s.prompt === "question");
    expect(questions.map((s) => [s.lines[0], s.lines[2], s.highlighted, s.lines.at(-1)])).toEqual([
      ["Ask  Format   Size   Submit", "Which format?", "JSON", "↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel"],
      ["Ask  Format ✔   Size   Submit", "Which size?", "Small", "↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel"],
      ["Ask  Format ✔   Size ✔   Submit", "Format:  JSON", "Submit answers", "↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel"],
    ]);
  });

  it("the consent screen and the background dialog, their footers in lower case", async () => {
    const [, consent, background] = await waits("claude", fixture("claude-consent-background"));
    expect(consent?.prompt).toBe("consent");
    expect(consent?.highlighted).toBe("No, exit");
    expect(consent?.lines[0]).toBe("WARNING: Claude Code running in Bypass Permissions mode");
    expect(consent?.lines.slice(-4)).toEqual(["❯ No, exit", "  Yes, I accept", "", "enter to confirm · esc to cancel"]);
    expect(background).toEqual({
      kind: "waiting",
      prompt: "background",
      lines: [
        "Background work is running",
        "The following will stop when you exit:",
        "",
        "shell · Start the probe job",
        "",
        "❯ 1. Exit and stop tasks",
        "  2. Move to background and exit",
        "  3. Stay",
        "",
        "enter to confirm · esc to cancel",
      ],
    });
  });
});

// Synthetic screens: CUP-positioned rows on a 60×12 terminal.
const at = (row: number, text: string): string => `\x1b[${row};1H${text}`;
const title = (text: string): string => `\x1b]0;${text}\x07`;
const CLAUDE_DIALOG =
  at(4, " Do you want to proceed?") + at(5, " ❯ 1. Yes") + at(6, "   2. No") + at(8, " Esc to cancel · Tab to amend");
const CLAUDE_COMPOSER = at(10, "─".repeat(60)) + at(11, "❯ ") + at(12, "─".repeat(60));

async function run(agent: AgentKind, chunks: string[], size = { cols: 60, rows: 12 }): Promise<string[]> {
  const events: string[] = [];
  const scanner = new AgentStateScanner({ agent, ...size }, (s) => events.push(label(s)));
  for (const chunk of chunks) {
    scanner.push(chunk);
    await vi.advanceTimersByTimeAsync(10);
  }
  await vi.advanceTimersByTimeAsync(1000);
  scanner.dispose();
  return events;
}

describe("AgentStateScanner — claude", () => {
  it("is unknown before any title or dialog", async () => {
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, () => {});
    scanner.push("plain output\r\n");
    await vi.advanceTimersByTimeAsync(1000);
    expect(scanner.state).toEqual({ kind: "unknown" });
    scanner.dispose();
  });

  it("reads working and idle from the title glyph", async () => {
    expect(await run("claude", [CLAUDE_COMPOSER, title("◐ Fix the bug"), title("◑ Fix the bug"), title("✳ Fix the bug")])).toEqual(["working", "idle"]);
  });

  it("ignores titles it does not know", async () => {
    expect(await run("claude", [title("Claude Code")])).toEqual([]);
  });

  it("reports a permission dialog whose footer is the last non-blank row", async () => {
    expect(await run("claude", ["\x1b[2J", title("◐ x"), title("✳ x"), CLAUDE_DIALOG])).toEqual(["working", "waiting:permission"]);
  });

  it("does not read a quoted dialog as one when the composer is drawn below it", async () => {
    expect(await run("claude", ["\x1b[2J", title("✳ x"), CLAUDE_DIALOG + CLAUDE_COMPOSER])).toEqual(["idle"]);
  });

  it("ends waiting when the dialog is replaced by the composer", async () => {
    expect(await run("claude", ["\x1b[2J", title("✳ x"), CLAUDE_DIALOG, "\x1b[2J" + CLAUDE_COMPOSER])).toEqual([
      "waiting:permission",
      "idle",
    ]);
  });

  it("finds a dialog redrawn over matching cells (only the changed cells sent)", async () => {
    // First prompt, answered (screen cleared), then a second prompt whose rows a diff renderer
    // writes only where the cells differ: here "proceed?" stays from the first draw.
    const second = at(4, " Do you want to ") + "\x1b[4;17Hcreate a.txt?" + at(5, " ❯ 1. Yes") + at(8, " Esc to cancel");
    const first = at(4, " Do you want to proceed?") + at(5, " ❯ 1. Yes") + at(8, " Esc to cancel");
    expect(await run("claude", ["\x1b[2J", title("✳ x"), first, title("◐ x") + "\x1b[8;1H\x1b[2K", second])).toEqual([
      "waiting:permission",
      "working",
      "waiting:permission",
    ]);
  });

  it("gives the dialog's rows from under the rule above it, common indent removed; a moved selection updates state only", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => states.push(s));
    scanner.push("\x1b[2J" + at(1, "transcript") + at(2, "─".repeat(60)) + at(3, " Bash command") + CLAUDE_DIALOG);
    await vi.advanceTimersByTimeAsync(10);
    const lines = ["Bash command", "Do you want to proceed?", "❯ 1. Yes", "  2. No", "", "Esc to cancel · Tab to amend"];
    expect(states).toEqual([{ kind: "waiting", prompt: "permission", lines }]);
    scanner.push(at(5, "   1. Yes") + at(6, " ❯ 2. No"));
    await vi.advanceTimersByTimeAsync(10);
    expect(states).toHaveLength(1);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "permission", lines: ["Bash command", "Do you want to proceed?", "  1. Yes", "❯ 2. No", "", "Esc to cancel · Tab to amend"] });
    scanner.dispose();
  });

  it("without a rule above the dialog, its rows start at the option row", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => states.push(s));
    scanner.push(at(3, " Yes, I trust this folder") + at(5, " Enter to confirm · Esc to cancel"));
    await vi.advanceTimersByTimeAsync(10);
    expect(states).toEqual([{ kind: "waiting", prompt: "trust", lines: ["Yes, I trust this folder", "", "Enter to confirm · Esc to cancel"] }]);
    scanner.dispose();
  });

  it("reports the folder-trust dialog", async () => {
    const trust = at(3, " ❯ No, exit") + at(4, "   Yes, I trust this folder") + at(6, " Enter to confirm · Esc to cancel");
    expect(await run("claude", [trust])).toEqual(["waiting:trust"]);
  });

  it("reads the footers of claude 2.1.354: lower case, the permission's last after other hints", async () => {
    const scanner = new AgentStateScanner({ agent: "claude", cols: 80, rows: 12 }, () => {});
    scanner.push(at(1, " Do you want to proceed?") + at(2, " ❯ 1. Yes") + at(3, "   2. No") + at(5, " tab to amend · esc to cancel"));
    await vi.advanceTimersByTimeAsync(10);
    expect(label(scanner.state)).toBe("waiting:permission");
    scanner.push("\x1b[2J" + at(1, " Trust this folder?") + at(3, " ❯ No, exit") + at(4, "   Yes, I trust this folder") + at(6, " enter to confirm · esc to cancel"));
    await vi.advanceTimersByTimeAsync(10);
    expect(label(scanner.state)).toBe("waiting:trust");
    scanner.dispose();
  });

  it("requires the question row above the options for a permission dialog", async () => {
    expect(await run("claude", [at(5, " ❯ 1. Yes") + at(8, " Esc to cancel")])).toEqual([]);
  });

  it("reports a turn that starts and ends inside one read, idle after it holds", async () => {
    expect(await run("claude", [title("◐ x") + "output" + CLAUDE_COMPOSER + title("✳ x")])).toEqual(["working", "idle"]);
  });

  it("holds idle back for idleAfterMs and drops it when work resumes first", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(CLAUDE_COMPOSER + title("◐ x"));
    scanner.push(title("✳ x"));
    await vi.advanceTimersByTimeAsync(150);
    expect(events).toEqual(["working"]);
    scanner.push(title("◑ x"));
    await vi.advanceTimersByTimeAsync(300);
    expect(events).toEqual(["working"]);
    scanner.push(title("✳ x"));
    await vi.advanceTimersByTimeAsync(199);
    expect(events).toEqual(["working"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["working", "idle"]);
    expect(scanner.state).toEqual({ kind: "idle", background: false });
    scanner.dispose();
  });

  it("reports nothing after dispose, a pending idle included", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x") + title("✳ x"));
    await vi.advanceTimersByTimeAsync(10);
    scanner.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(events).toEqual(["working"]);
  });

  it("reads the screen at the size given by resize", async () => {
    // At 60×4 the rows below clamp onto row 4 and overwrite each other; at 60×12 they are a dialog.
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 4 }, (s) => events.push(label(s)));
    scanner.resize(60, 12);
    scanner.push(CLAUDE_DIALOG);
    await vi.advanceTimersByTimeAsync(10);
    expect(events).toEqual(["waiting:permission"]);
    scanner.dispose();

    const small: string[] = [];
    const unresized = new AgentStateScanner({ agent: "claude", cols: 60, rows: 4 }, (s) => small.push(label(s)));
    unresized.push(CLAUDE_DIALOG);
    await vi.advanceTimersByTimeAsync(10);
    expect(small).toEqual([]);
    unresized.dispose();
  });
});

// Synthetic claude screens on 60×12: idle only at the empty prompt; the question form.
describe("AgentStateScanner — claude: idle at the empty prompt, else a wait", () => {
  const row = (n: number, text: string): string => `\x1b[${n};1H\x1b[2K${text}`;
  const RULE = "─".repeat(60);
  const UNNAMED = "\x1b[2J" + row(2, "transcript") + row(5, RULE) + row(6, " Ready to code?") + row(8, " ❯ 1. Yes, auto-accept edits") + row(9, "   2. No, keep planning") + row(11, " ctrl-g to edit in Vim");
  const QUESTION = (selected: 1 | 2, ask = "Which format?"): string =>
    "\x1b[2J" +
    row(1, RULE) +
    row(2, " ☐ Format") +
    row(4, ask) +
    row(6, `${selected === 1 ? "❯" : " "} 1. Markdown (Recommended)`) +
    row(7, `${selected === 2 ? "❯" : " "} 2. Plain text`) +
    row(8, "  3. Type something.") +
    row(10, "Enter to select · ↑/↓ to navigate · Esc to cancel");
  async function play(steps: (string | number)[]): Promise<AgentState[]> {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => out.push(s));
    for (const step of steps) {
      if (typeof step === "number") await vi.advanceTimersByTimeAsync(step);
      else scanner.push(step);
    }
    await vi.advanceTimersByTimeAsync(1000);
    scanner.dispose();
    return out;
  }
  const labels = (states: AgentState[]): string[] => states.map(label);

  it("the title's idle over a dialog no rule names is a wait at unknown with the screen's last rows; the empty prompt after it is idle", async () => {
    const states = await play([title("◐ x"), UNNAMED + title("✳ x"), 600, "\x1b[2J" + CLAUDE_COMPOSER]);
    expect(labels(states)).toEqual(["working", "waiting:unknown", "idle"]);
    expect(states[1]).toEqual({
      kind: "waiting",
      prompt: "unknown",
      lines: ["transcript", "", "", RULE, " Ready to code?", "", " ❯ 1. Yes, auto-accept edits", "   2. No, keep planning", "", " ctrl-g to edit in Vim"],
    });
  });

  it("a wait at unknown carries at most the screen's last UNKNOWN_ROWS rows", async () => {
    const scanner = new AgentStateScanner({ agent: "claude", cols: 40, rows: 20 }, () => {});
    scanner.push(Array.from({ length: 20 }, (_, i) => row(i + 1, `row ${i + 1}`)).join("") + title("✳ x"));
    await vi.advanceTimersByTimeAsync(600);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "unknown", lines: Array.from({ length: UNKNOWN_ROWS }, (_, i) => `row ${i + 21 - UNKNOWN_ROWS}`) });
    scanner.dispose();
  });

  it("the title's idle over a blank screen is a wait at unknown with no rows", async () => {
    expect(await play([title("◐ x"), title("✳ x")])).toEqual([{ kind: "working" }, { kind: "waiting", prompt: "unknown", lines: [] }]);
  });

  it("a wait at unknown is held like idle: a redraw that reaches the empty prompt within idleAfterMs is idle alone", async () => {
    expect(labels(await play([title("◐ x"), UNNAMED + title("✳ x"), 300, "\x1b[2J" + CLAUDE_COMPOSER]))).toEqual(["working", "idle"]);
  });

  it("a redraw of the unnamed screen updates the wait's rows without a new event", async () => {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => out.push(s));
    scanner.push(title("◐ x") + UNNAMED + title("✳ x"));
    await vi.advanceTimersByTimeAsync(600);
    scanner.push(row(8, "   1. Yes, auto-accept edits") + row(9, " ❯ 2. No, keep planning"));
    await vi.advanceTimersByTimeAsync(600);
    expect(labels(out)).toEqual(["working", "waiting:unknown"]);
    expect(scanner.state.kind === "waiting" && scanner.state.lines.slice(-4, -2)).toEqual(["   1. Yes, auto-accept edits", " ❯ 2. No, keep planning"]);
    scanner.dispose();
  });

  it("text typed into the prompt keeps the idle reported; the empty prompt again changes nothing", async () => {
    const typed = row(11, "❯ /exit");
    expect(labels(await play([CLAUDE_COMPOSER + title("◐ x"), title("✳ x"), 600, typed, 600, row(11, "❯ "), 600]))).toEqual(["working", "idle"]);
  });

  it("before an idle, the prompt with text typed in it is a wait at unknown, not idle", async () => {
    expect(labels(await play([CLAUDE_COMPOSER + title("◐ x"), row(11, "❯ queued words") + title("✳ x")]))).toEqual(["working", "waiting:unknown"]);
  });

  it("that wait is marked as a draft; sent, it works; emptied, it is idle", async () => {
    const draft = CLAUDE_COMPOSER + title("◐ x") + row(11, "❯ queued words") + title("✳ x");
    const states = await play([draft, 600, row(11, "❯ ")]);
    expect(states).toEqual([
      { kind: "working" },
      { kind: "waiting", prompt: "unknown", lines: [RULE, "❯ queued words", RULE], draft: true },
      { kind: "idle", background: false },
    ]);
    expect(labels(await play([draft, 600, row(11, "❯ ") + title("◐ x")]))).toEqual(["working", "waiting:unknown", "working"]);
  });

  it("more text typed into the draft updates its rows without a new event", async () => {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => out.push(s));
    scanner.push(CLAUDE_COMPOSER + title("◐ x") + row(11, "❯ que") + title("✳ x"));
    await vi.advanceTimersByTimeAsync(600);
    scanner.push(row(11, "❯ queued words"));
    await vi.advanceTimersByTimeAsync(600);
    expect(out).toHaveLength(2);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "unknown", lines: [RULE, "❯ queued words", RULE], draft: true });
    expect(scanner.inputBox()).toEqual({ typed: true, stash: "free" });
    scanner.dispose();
  });

  it("a screen no rule names is no draft, and each of the two after the other is a new wait", async () => {
    const draft = "\x1b[2J" + CLAUDE_COMPOSER + row(11, "❯ queued words");
    const states = await play([title("◐ x") + UNNAMED + title("✳ x"), 600, draft, 600, UNNAMED, 600]);
    expect(states.map((s) => (s.kind === "waiting" ? s.draft === true : s.kind))).toEqual(["working", false, true, false]);
    expect(states[1]).not.toHaveProperty("draft");
  });

  it("text typed next to a permission dialog that still waits is no draft", async () => {
    const beside = "\x1b[2J" + CLAUDE_COMPOSER + row(8, "Send or clear your message to answer") + row(11, "❯ one more thing");
    const states = await play([title("◐ x"), beside + title("✳ x")]);
    expect(labels(states)).toEqual(["working", "waiting:unknown"]);
    expect(states[1]).not.toHaveProperty("draft");
  });

  it("codex: text in the prompt is a draft, a numbered option of a dialog no rule names is none", async () => {
    const at = async (text: string): Promise<AgentState | undefined> => {
      const out: AgentState[] = [];
      const scanner = new AgentStateScanner({ agent: "codex", cols: 60, rows: 12 }, (s) => out.push(s));
      scanner.push(title("⠋ x") + "\x1b[2J" + row(2, "› 1. an earlier message") + row(9, text) + row(11, "  footer") + title("x"));
      await vi.advanceTimersByTimeAsync(600);
      scanner.dispose();
      return out.at(-1);
    };
    expect(await at("› one more thing")).toMatchObject({ kind: "waiting", prompt: "unknown", draft: true });
    const option = await at("› 2. No, keep planning");
    expect(option).toMatchObject({ kind: "waiting", prompt: "unknown" });
    expect(option).not.toHaveProperty("draft");
  });

  it("a prompt of several typed lines between the rules is not empty", async () => {
    const twoLines = "\x1b[2J" + row(9, RULE) + row(10, "❯ first") + row(11, "  second") + row(12, RULE);
    expect(labels(await play([title("◐ x"), twoLines + title("✳ x")]))).toEqual(["working", "waiting:unknown"]);
  });

  it("faint text in the prompt is a placeholder: the prompt is empty", async () => {
    const ghost = row(11, "❯ \x1b[2mTry \"fix the lint errors\"\x1b[22m");
    expect(labels(await play([CLAUDE_COMPOSER + title("◐ x"), ghost + title("✳ x")]))).toEqual(["working", "idle"]);
  });

  it("a ❯ row that is not between two rules is not the prompt", async () => {
    const quoted = "\x1b[2J" + row(10, RULE) + row(11, "❯ ") + row(12, "  footer");
    expect(labels(await play([title("◐ x"), quoted + title("✳ x")]))).toEqual(["working", "waiting:unknown"]);
  });

  it("the question form is a wait at question with its rows and the highlighted option, at once", async () => {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => out.push(s));
    scanner.push(title("◐ x") + title("✳ x") + QUESTION(1));
    await vi.advanceTimersByTimeAsync(10);
    const lines = (selected: 1 | 2): string[] => [
      " ☐ Format",
      "",
      "Which format?",
      "",
      `${selected === 1 ? "❯" : " "} 1. Markdown (Recommended)`,
      `${selected === 2 ? "❯" : " "} 2. Plain text`,
      "  3. Type something.",
      "",
      "Enter to select · ↑/↓ to navigate · Esc to cancel",
    ];
    expect(out).toEqual([{ kind: "working" }, { kind: "waiting", prompt: "question", lines: lines(1), highlighted: "Markdown (Recommended)" }]);
    scanner.push(row(6, "  1. Markdown (Recommended)") + row(7, "❯ 2. Plain text"));
    await vi.advanceTimersByTimeAsync(600);
    expect(out).toHaveLength(2);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "question", lines: lines(2), highlighted: "Plain text" });
    scanner.dispose();
  });

  it("the form's next question is a new wait", async () => {
    const states = await play([title("◐ x") + title("✳ x") + QUESTION(1), 10, QUESTION(1, "Which file?")]);
    expect(states.map((s) => (s.kind === "waiting" ? s.lines[2] : s.kind))).toEqual(["working", "Which format?", "Which file?"]);
  });

  it("the next question drawn over two reads is one new wait, reported once its rows hold for NEXT_QUESTION_MS; state follows the screen meanwhile", async () => {
    const out: string[] = [];
    const start = Date.now();
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => out.push(`${Date.now() - start} ${s.kind === "waiting" ? s.lines[2] : s.kind}`));
    scanner.push(title("◐ x") + title("✳ x") + QUESTION(1));
    await vi.advanceTimersByTimeAsync(1000);
    scanner.push(row(4, "Which fi"));
    await vi.advanceTimersByTimeAsync(5);
    expect(scanner.state.kind === "waiting" && scanner.state.lines[2]).toBe("Which fi");
    scanner.push(row(4, "Which file?"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual(["0 working", "0 Which format?", `${1000 + NEXT_QUESTION_MS} Which file?`]);
    scanner.dispose();
  });

  it("a question form answered before its next question holds reports no wait for it", async () => {
    const states = await play([title("◐ x") + title("✳ x") + QUESTION(1), 1000, row(4, "Which file?"), NEXT_QUESTION_MS / 2, "\x1b[2J" + title("◐ x")]);
    expect(states.map((s) => (s.kind === "waiting" ? s.lines[2] : s.kind))).toEqual(["working", "Which format?", "working"]);
  });

  it("the form of several questions: its tab row is the header", async () => {
    const tabs = QUESTION(1) + row(2, " ←  ☐ Format  ☐ File  ✔ Submit  →");
    const states = await play([title("◐ x") + title("✳ x") + tabs]);
    expect(states[1]).toMatchObject({ kind: "waiting", prompt: "question", highlighted: "Markdown (Recommended)" });
    expect(states[1]?.kind === "waiting" && states[1].lines[0]).toBe(" ←  ☐ Format  ☐ File  ✔ Submit  →");
  });

  it("claude 2.1.355: the form's header \"Ask · <header>\" (several: \"Ask  <header>  …\"), and its footer in lower case, hints first", async () => {
    for (const [header, footer] of [
      ["  Ask · Format", "  ↑/↓ to navigate · enter to select · esc to cancel"],
      // The tabs' footer adds "←/→ to switch ·", wider than this screen: the real capture reads it.
      ["  Ask  Format ✔   File   Submit", "  ↑/↓ to navigate · enter to select · esc to cancel"],
    ] as const) {
      const form = QUESTION(1) + row(2, header) + row(10, footer);
      const states = await play([title("◐ x") + title("✳ x") + form]);
      expect(states[1]).toMatchObject({ kind: "waiting", prompt: "question", highlighted: "Markdown (Recommended)" });
      expect(states[1]?.kind === "waiting" && [states[1].lines[0], states[1].lines.at(-1)]).toEqual([header, footer]);
    }
  });

  it("a question that asks \"Do you want …?\" with a \"1. Yes\" is the question form, not a permission, whichever its footer", async () => {
    for (const [header, footer] of [
      [" ☐ Format", "Enter to select · ↑/↓ to navigate · Esc to cancel"],
      ["Ask · Format", "↑/↓ to navigate · enter to select · esc to cancel"],
    ] as const) {
      const form = "\x1b[2J" + row(1, RULE) + row(2, header) + row(4, "Do you want JSON?") + row(6, "❯ 1. Yes") + row(7, "  2. No") + row(10, footer);
      const states = await play([title("◐ x") + title("✳ x") + form]);
      expect(states[1]).toMatchObject({ kind: "waiting", prompt: "question", highlighted: "Yes" });
    }
  });

  it("a header row that only starts with \"Ask\" is no question form's", async () => {
    const form = QUESTION(1) + row(2, " Asking about formats");
    expect(labels(await play([title("◐ x"), form + title("✳ x")]))).toEqual(["working", "waiting:unknown"]);
  });

  it("options over the form's footer without its header are no question form", async () => {
    const bare = "\x1b[2J" + row(6, "❯ 1. Markdown") + row(7, "  2. Plain text") + row(10, "Enter to select · ↑/↓ to navigate · Esc to cancel");
    expect(labels(await play([title("◐ x"), bare + title("✳ x")]))).toEqual(["working", "waiting:unknown"]);
  });

  it("a quoted question form with the empty prompt below it is idle", async () => {
    const quoted = "\x1b[2J" + row(2, " ☐ Format") + row(3, "❯ 1. Markdown") + row(4, "Enter to select · ↑/↓ to navigate · Esc to cancel") + CLAUDE_COMPOSER;
    expect(labels(await play([title("◐ x"), quoted + title("✳ x")]))).toEqual(["working", "idle"]);
  });
});

// Synthetic claude screens on 80×16: the consent screen as the real capture draws it, shortened.
describe("AgentStateScanner — claude: the Bypass Permissions consent screen", () => {
  const SIZE = { cols: 80, rows: 16 };
  const row = (n: number, text: string): string => `\x1b[${n};1H\x1b[2K${text}`;
  const RULE = "─".repeat(80);
  const WARNING = "WARNING: Claude Code running in Bypass Permissions mode";
  const CONSENT = (selected: 1 | 2, numbered = false): string =>
    "\x1b[2J" +
    row(2, RULE) +
    row(3, `  ${WARNING}`) +
    row(5, "  In Bypass Permissions mode, Claude Code will not ask for your approval") +
    row(7, `  ${selected === 1 ? "❯" : " "} ${numbered ? "1. " : ""}No, exit`) +
    row(8, `  ${selected === 2 ? "❯" : " "} ${numbered ? "2. " : ""}Yes, I accept`) +
    row(10, "  Enter to confirm · Esc to cancel");
  const lines = (no: string, yes: string): string[] => [
    WARNING,
    "",
    "In Bypass Permissions mode, Claude Code will not ask for your approval",
    "",
    no,
    yes,
    "",
    "Enter to confirm · Esc to cancel",
  ];
  const COMPOSER = row(13, RULE) + row(14, "❯ ") + row(15, RULE) + row(16, "  ⏵⏵ bypass permissions on (shift+tab to cycle)");
  async function play(steps: (string | number)[]): Promise<AgentState[]> {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...SIZE }, (s) => out.push(s));
    for (const step of steps) {
      if (typeof step === "number") await vi.advanceTimersByTimeAsync(step);
      else scanner.push(step);
    }
    await vi.advanceTimersByTimeAsync(1000);
    scanner.dispose();
    return out;
  }

  it("is a wait at consent at once, before any title, with its rows from under the rule and the highlighted option", async () => {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...SIZE }, (s) => out.push(s));
    scanner.push(CONSENT(1));
    await vi.advanceTimersByTimeAsync(1);
    expect(out).toEqual([{ kind: "waiting", prompt: "consent", lines: lines("❯ No, exit", "  Yes, I accept"), highlighted: "No, exit" }]);
    scanner.dispose();
  });

  it("the highlight moving between the options updates the state's rows and highlighted option, without a new event", async () => {
    const out: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...SIZE }, (s) => out.push(s));
    scanner.push(CONSENT(1));
    await vi.advanceTimersByTimeAsync(10);
    scanner.push(row(7, "    No, exit") + row(8, "  ❯ Yes, I accept"));
    await vi.advanceTimersByTimeAsync(600);
    expect(out).toHaveLength(1);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "consent", lines: lines("  No, exit", "❯ Yes, I accept"), highlighted: "Yes, I accept" });
    scanner.push(row(7, "  ❯ No, exit") + row(8, "    Yes, I accept"));
    await vi.advanceTimersByTimeAsync(600);
    expect(out).toHaveLength(1);
    expect(scanner.state).toMatchObject({ prompt: "consent", highlighted: "No, exit" });
    scanner.dispose();
  });

  it("the screen replaced by the empty prompt after Yes, I accept is idle", async () => {
    const started = "\x1b[2J" + row(1, " ▐▛███▜▌   Claude Code") + COMPOSER + title("✳ Claude Code");
    expect((await play([CONSENT(2), 10, started])).map(label)).toEqual(["waiting:consent", "idle"]);
  });

  it("numbered options read the same, the highlighted one without its number", async () => {
    const out = await play([CONSENT(2, true)]);
    expect(out).toEqual([{ kind: "waiting", prompt: "consent", lines: lines("  1. No, exit", "❯ 2. Yes, I accept"), highlighted: "Yes, I accept" }]);
  });

  it("the warning inside a turn's output is not a wait: the transcript quoting the whole screen, with the empty prompt below", async () => {
    const quoted =
      "\x1b[2J" + row(2, `⏺ ${WARNING}`) + row(4, "  ❯ No, exit") + row(5, "    Yes, I accept") + row(7, "  Enter to confirm · Esc to cancel") + COMPOSER;
    expect((await play([title("◐ x"), quoted, title("✳ x")])).map(label)).toEqual(["working", "idle"]);
  });

  it("the warning inside a turn's output while it works is not a wait", async () => {
    const output = "\x1b[2J" + row(2, `⏺ The CLI prints "${WARNING}"`) + row(4, "  Yes, I accept") + row(6, "✻ Thinking…");
    expect((await play([title("◐ x"), output])).map(label)).toEqual(["working"]);
  });

  it("requires the warning: its options over the shared footer alone are no consent", async () => {
    const bare = "\x1b[2J" + row(7, "  ❯ No, exit") + row(8, "    Yes, I accept") + row(10, "  Enter to confirm · Esc to cancel");
    expect(await play([bare])).toEqual([]);
  });

  it("does not take the folder-trust dialog, which shares its footer and its No, exit, for consent", async () => {
    const trust = "\x1b[2J" + row(2, RULE) + row(3, " Accessing workspace:") + row(7, " ❯ No, exit") + row(8, "   Yes, I trust this folder") + row(10, " Enter to confirm · Esc to cancel");
    expect((await play([trust])).map(label)).toEqual(["waiting:trust"]);
  });

  it("codex does not read it", async () => {
    const out: string[] = [];
    const scanner = new AgentStateScanner({ agent: "codex", ...SIZE }, (s) => out.push(label(s)));
    scanner.push(CONSENT(1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual([]);
    scanner.dispose();
  });
});

// Synthetic claude screens at 80×12: transcript from the top, the composer on rows 9–11, the
// footer on row 12.
describe("AgentStateScanner — claude background work", () => {
  const WIDE = { cols: 80, rows: 12 };
  const row = (n: number, text: string): string => `\x1b[${n};1H\x1b[2K${text}`;
  const footer = (text: string): string => row(12, text);
  const COMPOSER = row(9, "─".repeat(80)) + row(10, "❯ ") + row(11, "─".repeat(80));
  const SHELL = "  ⏵⏵ bypass permissions on · 1 shell · ← for agents · ↓ to manage";
  const PLAIN = "  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents";
  const STILL_RUNNING = "✻ Cooked for 4s · done 10:14 PM · 1 shell still running";
  const turnEnd = (closing: string, foot: string): string =>
    "\x1b[2J" + row(1, "⏺ Timer's running.") + row(3, closing) + COMPOSER + footer(foot);
  /** Like `run`, where a number is that many ms passing (idle reported once it holds 500 ms). */
  async function play(steps: (string | number)[]): Promise<string[]> {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE }, (s) => events.push(label(s)));
    for (const step of steps) {
      if (typeof step === "number") await vi.advanceTimersByTimeAsync(step);
      else scanner.push(step);
    }
    await vi.advanceTimersByTimeAsync(1000);
    scanner.dispose();
    return events;
  }

  it("reads the footer's count of background shells, as an item of its hints, on the last non-blank row", async () => {
    const cases: [string, boolean][] = [
      [SHELL, true],
      ["  ⏵⏵ bypass permissions on · 1 shell", true],
      ["  1 shell · ↓ to manage", true],
      ["  ⏵⏵ accept edits on · 12 shells · ↓ to manage", true],
      ["  ⏵⏵ bypass permissions on · 1 shell       1 MCP server failed · /mcp", true],
      [PLAIN, false],
      ["  ? for shortcuts", false],
      ["  ⏵⏵ bypass permissions on · 1 shellfish", false],
      ["  1 MCP server failed · /mcp", false],
      ["  Ran 1 shell command", false],
      [STILL_RUNNING, false],
    ];
    for (const [foot, background] of cases) {
      const events = await run("claude", [title("◐ x"), "\x1b[2J" + COMPOSER + footer(foot), title("✳ x")], WIDE);
      expect(events, foot).toEqual(["working", background ? "idle:background" : "idle"]);
    }
  });

  it("does not read a count of shells above the last non-blank row", async () => {
    expect(await run("claude", [title("◐ x"), "\x1b[2J" + row(1, "  note · 1 shell · old") + COMPOSER + footer(PLAIN), title("✳ x")], WIDE)).toEqual([
      "working",
      "idle",
    ]);
  });

  it("does not take the turn's closing line for background work: the footer decides", async () => {
    // The closing line says a shell still runs; the footer, claude's live status, counts none.
    expect(await run("claude", [title("◐ x"), turnEnd(STILL_RUNNING, PLAIN), title("✳ x")], WIDE)).toEqual(["working", "idle"]);
  });

  it("holds idle with background work back for idleAfterMs, and reports the screen's latest when it is reported", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push(turnEnd("✻ Cooked for 4s", PLAIN) + title("✳ x"));
    await vi.advanceTimersByTimeAsync(100);
    scanner.push(footer(SHELL));
    await vi.advanceTimersByTimeAsync(99);
    expect(events).toEqual(["working"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["working", "idle:background"]);
    expect(scanner.state).toEqual({ kind: "idle", background: true });
    scanner.dispose();
  });

  it("background work that ends while idle, without a new turn: idle without it, once that holds", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push(turnEnd(STILL_RUNNING, SHELL) + title("✳ x"));
    await vi.advanceTimersByTimeAsync(200);
    expect(events).toEqual(["working", "idle:background"]);
    scanner.push(footer(PLAIN));
    await vi.advanceTimersByTimeAsync(199);
    expect(events).toEqual(["working", "idle:background"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["working", "idle:background", "idle"]);
    expect(scanner.state).toEqual({ kind: "idle", background: false });
    scanner.dispose();
  });

  it("a change of the footer that does not hold for idleAfterMs is not reported", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push(turnEnd(STILL_RUNNING, SHELL) + title("✳ x"));
    await vi.advanceTimersByTimeAsync(200);
    scanner.push(footer(PLAIN));
    await vi.advanceTimersByTimeAsync(150);
    scanner.push(footer(SHELL));
    await vi.advanceTimersByTimeAsync(150);
    scanner.push(footer(PLAIN));
    await vi.advanceTimersByTimeAsync(150);
    expect(events).toEqual(["working", "idle:background"]);
    await vi.advanceTimersByTimeAsync(50);
    expect(events).toEqual(["working", "idle:background", "idle"]);
    scanner.dispose();
  });

  it("a change of background work under way is reported once it holds, with text typed into the prompt meanwhile", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push(turnEnd(STILL_RUNNING, SHELL) + title("✳ x"));
    await vi.advanceTimersByTimeAsync(200);
    expect(events).toEqual(["working", "idle:background"]);
    scanner.push(footer(PLAIN));
    await vi.advanceTimersByTimeAsync(100);
    scanner.push(row(10, "❯ next, tidy the"));
    await vi.advanceTimersByTimeAsync(99);
    expect(events).toEqual(["working", "idle:background"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["working", "idle:background", "idle"]);
    expect(scanner.state).toEqual({ kind: "idle", background: false });
    scanner.dispose();
  });

  it("typed text over the prompt still drops a flash of an unnamed screen", async () => {
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE, idleAfterMs: 200 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push(turnEnd("✻ Worked for 2s", PLAIN) + title("✳ x"));
    await vi.advanceTimersByTimeAsync(200);
    scanner.push("\x1b[2J" + row(4, "  Something without a prompt"));
    await vi.advanceTimersByTimeAsync(100);
    scanner.push(turnEnd("✻ Worked for 2s", PLAIN) + row(10, "❯ typed"));
    await vi.advanceTimersByTimeAsync(500);
    expect(events).toEqual(["working", "idle"]);
    scanner.dispose();
  });

  it("a new turn after the background work ended ends idle without it, the old closing line still on screen", async () => {
    const newTurn = row(4, "⏺ こんにちは！") + row(6, "✻ Worked for 2s");
    expect(
      await play([title("◐ x"), turnEnd(STILL_RUNNING, SHELL), title("✳ x"), 600, title("◐ x") + footer(PLAIN), newTurn, title("✳ x")]),
    ).toEqual(["working", "idle:background", "working", "idle"]);
  });

  it("a turn that ends with no background work is idle without it, an earlier turn's closing line above", async () => {
    expect(await run("claude", [title("◐ x"), turnEnd(STILL_RUNNING, PLAIN) + row(5, "⏺ Done."), title("✳ x")], WIDE)).toEqual([
      "working",
      "idle",
    ]);
  });

  it("a turn that ends while an earlier turn's shell still runs is idle with background work", async () => {
    expect(await run("claude", [title("◐ x"), turnEnd("✻ Worked for 2s", SHELL), title("✳ x")], WIDE)).toEqual([
      "working",
      "idle:background",
    ]);
  });

  it("reads a turn that starts and ends inside one read with the screen's background work", async () => {
    expect(await run("claude", [title("◐ x") + turnEnd(STILL_RUNNING, SHELL) + title("✳ x")], WIDE)).toEqual([
      "working",
      "idle:background",
    ]);
  });

  const BACKGROUND_DIALOG =
    row(1, STILL_RUNNING) +
    row(2, "▔".repeat(80)) +
    row(3, "  Background work is running") +
    row(4, "  The following will stop when you exit:") +
    row(5, "  shell · Wait 3 minutes") +
    row(7, "  ❯ 1. Exit and stop tasks") +
    row(8, "    2. Move to background and exit") +
    row(9, "    3. Stay") +
    row(10, "") +
    row(11, "  Enter to confirm · Esc to cancel") +
    row(12, "");

  it("reads the background dialog after an exit asked while idle with background work; Esc back to the composer is idle with it again", async () => {
    expect(
      await play([title("◐ x"), turnEnd(STILL_RUNNING, SHELL), title("✳ x"), 600, BACKGROUND_DIALOG, 10, turnEnd(STILL_RUNNING, SHELL)]),
    ).toEqual(["working", "idle:background", "waiting:background", "idle:background"]);
  });

  it("gives the background dialog's rows from under its ▔ rule; a moved selection updates state only", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE }, (s) => states.push(s));
    scanner.push(BACKGROUND_DIALOG);
    await vi.advanceTimersByTimeAsync(10);
    const options = ["❯ 1. Exit and stop tasks", "  2. Move to background and exit", "  3. Stay"];
    const lines = (opts: string[]): string[] => [
      "Background work is running",
      "The following will stop when you exit:",
      "shell · Wait 3 minutes",
      "",
      ...opts,
      "",
      "Enter to confirm · Esc to cancel",
    ];
    expect(states).toEqual([{ kind: "waiting", prompt: "background", lines: lines(options) }]);
    scanner.push(row(7, "    1. Exit and stop tasks") + row(9, "  ❯ 3. Stay"));
    await vi.advanceTimersByTimeAsync(10);
    expect(states).toHaveLength(1);
    expect(scanner.state).toEqual({
      kind: "waiting",
      prompt: "background",
      lines: lines(["  1. Exit and stop tasks", "  2. Move to background and exit", "❯ 3. Stay"]),
    });
    scanner.dispose();
  });

  it("without the ▔ rule, the background dialog's rows start at its first option", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", ...WIDE }, (s) => states.push(s));
    scanner.push(row(3, " Background work is running") + row(5, " ❯ 1. Exit and stop tasks") + row(6, "   3. Stay") + row(8, " Enter to confirm · Esc to cancel"));
    await vi.advanceTimersByTimeAsync(10);
    expect(states).toEqual([
      { kind: "waiting", prompt: "background", lines: ["❯ 1. Exit and stop tasks", "  3. Stay", "", "Enter to confirm · Esc to cancel"] },
    ]);
    scanner.dispose();
  });

  it("requires the background dialog's question: its options over the shared footer alone are no dialog", async () => {
    expect(await run("claude", [row(5, " ❯ 1. Exit and stop tasks") + row(6, "   3. Stay") + row(8, " Enter to confirm · Esc to cancel")], WIDE)).toEqual([]);
  });

  it("does not read a quoted background dialog as one when the composer is drawn below it", async () => {
    const quoted = row(1, "  Background work is running") + row(2, "  ❯ 1. Exit and stop tasks") + row(3, "    3. Stay") + row(5, "  Enter to confirm · Esc to cancel");
    expect(await run("claude", [title("◐ x"), "\x1b[2J" + quoted + COMPOSER + footer(PLAIN), title("✳ x")], WIDE)).toEqual(["working", "idle"]);
  });
});

describe("AgentStateScanner — settled", () => {
  it("resolves once everything pushed has been evaluated", async () => {
    vi.useRealTimers();
    const events: string[] = [];
    const scanner = new AgentStateScanner({ agent: "claude", cols: 60, rows: 12 }, (s) => events.push(label(s)));
    scanner.push(title("◐ x"));
    scanner.push("\x1b[2J" + CLAUDE_DIALOG);
    await scanner.settled();
    expect(events).toEqual(["working", "waiting:permission"]);
    scanner.dispose();
  });
});

describe("AgentStateScanner — codex", () => {
  const spin = (c: string): string => title(`${c} repo`);
  const CODEX_APPROVAL =
    at(3, "  Would you like to run the following command?") +
    at(5, "› 1. Yes, proceed (y)") +
    at(6, "  3. No, and tell Codex what to do differently (esc)") +
    at(8, "  Press enter to confirm or esc to cancel");
  /** codex's empty prompt: "›", its faint placeholder, the footer under it. */
  const CODEX_COMPOSER = at(10, "› \x1b[2mAsk Codex to do anything\x1b[22m") + at(12, "  gpt-5 medium · ~/repo");

  it("reads working from the braille spinner and idle from the plain title", async () => {
    expect(await run("codex", [CODEX_COMPOSER, title("repo"), spin("⠋"), spin("⠙"), title("repo")])).toEqual(["working", "idle"]);
  });

  it("known to have worked, the plain title is idle from the first snapshot on; not known to, it stays unknown", async () => {
    const first = async (sawWorking: boolean): Promise<AgentState> => {
      const scanner = new AgentStateScanner({ agent: "codex", cols: 80, rows: 24, sawWorking }, () => {});
      scanner.push(CODEX_COMPOSER + title("repo"));
      await vi.advanceTimersByTimeAsync(1000);
      scanner.dispose();
      return scanner.state;
    };
    expect(await first(true)).toEqual({ kind: "idle", background: false });
    expect(await first(false)).toEqual({ kind: "unknown" });
  });

  it("stays unknown under a title without the spinner (a custom terminal_title)", async () => {
    expect(await run("codex", [title("repo"), title("repo · gpt"), "output"])).toEqual([]);
  });

  it("reports waiting from the Action Required title, blinking or not, without a screen", async () => {
    expect(
      await run("codex", [spin("⠋"), title("[ ! ] Action Required | repo"), title("[ . ] Action Required | repo"), spin("⠙")]),
    ).toEqual(["working", "waiting:permission", "working"]);
  });

  it("reports the title's wait without rows, again with the rows once the dialog shows; the blinking title keeps them", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "codex", cols: 60, rows: 12 }, (s) => states.push(s));
    scanner.push(spin("⠋"));
    scanner.push(title("[ ! ] Action Required | repo"));
    await vi.advanceTimersByTimeAsync(10);
    scanner.push("\x1b[2J" + CODEX_APPROVAL);
    await vi.advanceTimersByTimeAsync(10);
    scanner.push(title("[ . ] Action Required | repo"));
    await vi.advanceTimersByTimeAsync(10);
    const lines = [
      "  Would you like to run the following command?",
      "",
      "› 1. Yes, proceed (y)",
      "  3. No, and tell Codex what to do differently (esc)",
      "",
      "  Press enter to confirm or esc to cancel",
    ];
    expect(states).toEqual([
      { kind: "working" },
      { kind: "waiting", prompt: "permission", lines: [] },
      { kind: "waiting", prompt: "permission", lines },
    ]);
    expect(scanner.state).toEqual({ kind: "waiting", prompt: "permission", lines });
    scanner.dispose();
  });

  it("a title's wait and its dialog in one read are reported once, with the rows", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "codex", cols: 60, rows: 12 }, (s) => states.push(s));
    scanner.push(spin("⠋") + title("[ ! ] Action Required | repo") + "\x1b[2J" + CODEX_APPROVAL + title("[ . ] Action Required | repo"));
    await vi.advanceTimersByTimeAsync(10);
    expect(states.map((s) => (s.kind === "waiting" ? s.lines.length : s.kind))).toEqual(["working", 6]);
    scanner.dispose();
  });

  it("reports the approval dialog on screen when the title does not say so", async () => {
    expect(await run("codex", [spin("⠋"), "\x1b[2J" + CODEX_APPROVAL])).toEqual(["working", "waiting:permission"]);
  });

  it("never reads background work: idle is without it, whatever the last row says", async () => {
    const states: AgentState[] = [];
    const scanner = new AgentStateScanner({ agent: "codex", cols: 60, rows: 12 }, (s) => states.push(s));
    scanner.push(spin("⠋"));
    scanner.push(at(10, "› ") + at(12, "  ⏵⏵ bypass permissions on · 1 shell · ↓ to manage") + title("repo"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(states).toEqual([{ kind: "working" }, { kind: "idle", background: false }]);
    scanner.dispose();
  });

  it("idle only at its empty prompt: the title's idle with text typed in the prompt is a wait at unknown", async () => {
    const typed = at(10, "› make it so") + at(12, "  gpt-5 medium · ~/repo");
    expect(await run("codex", [spin("⠋"), "\x1b[2J" + typed + title("repo")])).toEqual(["working", "waiting:unknown"]);
  });

  it("the › row is not its prompt with more than its footer under it", async () => {
    const quoted = at(6, "› \x1b[2mAsk Codex to do anything\x1b[22m") + at(8, "• Ran ls") + at(10, "• Done") + at(12, "  gpt-5 medium · ~/repo");
    expect(await run("codex", [spin("⠋"), "\x1b[2J" + quoted + title("repo")])).toEqual(["working", "waiting:unknown"]);
  });

  it("does not read claude's background dialog", async () => {
    const dialog = at(2, " Background work is running") + at(4, " ❯ 1. Exit and stop tasks") + at(5, "   3. Stay") + at(7, " Enter to confirm · Esc to cancel");
    expect(await run("codex", [spin("⠋"), "\x1b[2J" + dialog])).toEqual(["working"]);
  });

  it("reports the trust screen", async () => {
    const trust =
      at(1, "> You are in /tmp/x") +
      at(3, "  Do you trust the contents of this directory?") +
      at(5, "› 1. Yes, continue") +
      at(6, "  2. No, quit") +
      at(8, "  Press enter to continue");
    expect(await run("codex", [trust, "\x1b[2J" + title("x")])).toEqual(["waiting:trust", "unknown"]);
  });
});
