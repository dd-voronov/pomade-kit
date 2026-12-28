// A program that asks its terminal about the theme, as an agent CLI does, and writes all it hears to the file
// `THEME_LOG`, a JSON string a line; the first line is its pid. It switches the reports of a change on (mode 2031)
// and asks for the colours and light or dark, last for the device attributes. A line `a` asks again.
const { appendFileSync } = require("node:fs");

const ASK = "\x1b]10;?\x1b\\\x1b]11;?\x07\x1b]12;?\x07\x1b[?996n\x1b[?2031$p\x1b[c";
const note = (v) => appendFileSync(process.env.THEME_LOG, `${JSON.stringify(v)}\n`);

note(process.pid);
process.stdin.setRawMode(true);
process.stdin.on("data", (bytes) => {
  for (const heard of bytes.toString("latin1").split(/(?=\x1b[[\]])/)) {
    if (heard === "a") process.stdout.write(ASK);
    else note(heard);
  }
});
process.stdout.write(`\x1b[?2031h${ASK}`);
