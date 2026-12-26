// A stand-in for Claude Code in a keeper session: its window titles, its empty input box between two
// rules, its footer. It works until `<dir>/finish` exists, then ends its turn. `/exit` + Enter ends
// it — or, with ASKS=1, is first answered with the background-work question; Escape closes that, and
// the background work ends in the same moment, so the agent takes a short turn of its own.
const { existsSync } = require("node:fs");
const { join } = require("node:path");

const dir = process.argv[2];
let asks = process.env.ASKS === "1";
let asking = false;
let typed = "";
const RULE = "─".repeat(80);
const out = (text) => process.stdout.write(text);
const row = (n, text) => `\x1b[${n};1H\x1b[2K${text}`;
const title = (text) => `\x1b]0;${text}\x07`;
const box = (footer) => row(20, RULE) + row(21, `❯ ${typed}`) + row(22, RULE) + row(23, footer);

const work = () => out(`${title("◐ Notes")}\x1b[2J${row(1, "Sorting the notes")}${box("  esc to interrupt")}`);
const rest = () => out(`${title("✳ Notes")}\x1b[2J${row(1, "The notes are sorted.")}${box("  ? for shortcuts")}`);
const question = () =>
  out(`${title("✳ Notes")}\x1b[2J${row(2, RULE)}${row(3, " Background work is running")}${row(5, " ❯ 1. Exit and stop tasks")}${row(6, "   2. Stay")}${row(8, " Enter to confirm · Esc to cancel")}`);

function key(char) {
  if (asking) {
    if (char !== "\x1b") return;
    asking = asks = false;
    work();
    setTimeout(rest, 200);
    return;
  }
  if (char !== "\r") {
    typed += char;
    out(row(21, `❯ ${typed}`));
    return;
  }
  const line = typed;
  typed = "";
  if (line !== "/exit") return rest();
  if (!asks) {
    out(`${title("")}\x1b[2J\x1b[HBye.\r\n`);
    process.exit(0);
  }
  asking = true;
  question();
}

process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdin.on("data", (data) => [...data].forEach(key));
work();
const timer = setInterval(() => {
  if (!existsSync(join(dir, "finish"))) return;
  clearInterval(timer);
  rest();
}, 20);
