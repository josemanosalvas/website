# Working in this repository

Read `README.md` first, for commands and reasons.

## Done

- Always: `./tools/build.py --check` passes.
- When `index.html` changed: `./tools/frames.mjs REF` passes, REF being the commit your change
  started from. `--fast` is only a first answer: it compares no pixels while the
  greeting changes.
- A change meant to be seen fails it: run it with `--diff DIR`, look at the first pair of each
  range, and report each range that differs and why the task asked for it. If it shows at
  rest, every frame differs: check the motion by eye, or against a commit with the at-rest
  change.

Report what each command printed.

## Keep the arithmetic

With WebGL the frame check allows no pixel to differ. Move an expression whole, cut code only
between statements, and keep the draw calls and shader operations in order. Keep
`3.14`, `1.414`, `.1992` and `.8008` as typed.

A greeting change requests its first frame without waiting on a timer: the frame check runs
due timers first, so only a visitor sees the delay.

## Stop for José

When your task's change stops the build on a font's characters, report its message and stop.
`FACES` in `tools/build.py` is José's to change: only he can look at new fonts on an iPhone.

## What no command proves

Report as untested each item your change touches in the list under "Check" in `README.md`.

## Comments and prose

A comment says what the code cannot: why a value is what it is, what breaks if it changes,
which browser forced it, which file repeats it. One line. If a better name can say it, rename.
The page shows the motion.

Docs and tool messages: ordinary words, short sentences, each fact once, only claims a command
here checks.

## Commits

Subject: an imperative sentence, no prefix. Body: the reason.
