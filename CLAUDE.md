# pomade-kit — instructions for agents

`pomade-kit` is the shared library of the Pomade family — the app SDK, shared pure logic and the
keeper; the platform is the sibling repo `../Pomade`. Personal working rules come from the workspace
`CLAUDE.md`, loaded automatically.

**No session of its own.** Pomade's orchestrating session runs this repo — its tickets, workers,
merges and releases — so a session that is not Pomade's never works here; an app's need from the kit
goes into `../Pomade/private/PLATFORM-INTAKE.md`. The rule: `../Pomade/private/WORKING-AGREEMENT.md`
"The Pomade family".

**Pomade's orchestrating session, working here,** reads this repo's `private/WORKING-AGREEMENT.md`
and `private/SESSION-HANDOFF.md` once it takes up a kit ticket.

**A worker** — a sub-agent briefed by an orchestrating session — reads only what your brief names.
