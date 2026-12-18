# hide-diffs

Tired of long diffs filling your Claude Code screen? This mod swaps them for a short summary:

![Changed src/api/index.ts:42 (+12 −3)](docs/summary-line.svg)

**Click** a summary to open its diff, and click **▾ Hide diff** under it to close it again.

It also folds each shell command to one line, `● Bash(npm test -- --run src/api)  ⎿  24 lines`. Click the outcome to open the output.

**Without hide-diffs**

![An edit showing a 15-line diff](docs/without-hide-diffs.svg)

**With hide-diffs**

![The same edit as a one-line summary](docs/with-hide-diffs.svg)

**With compact mode** (turn it on in settings)

![Each edit on one line, with its counts after the file name](docs/with-compact-mode.svg)

**Without folded commands**

![Three shell commands, each with its output under it](docs/without-folded-commands.svg)

**With folded commands** (click one to open it)

![Each shell command on one line, with how many lines it printed or its error](docs/with-folded-commands.svg)

## What it does

- **Hides long diffs** from edits, new files, notebooks and shell commands, and shows the file, line and lines changed instead.
- **Easy to spot.** Every hidden diff starts with 🔶, so you can see at a glance where Claude changed something.
- **Keeps short diffs.** Changes of 5 lines or fewer still show in full.
- **Never hides what you need.** If Claude asks you to review an edit, you still see the whole diff.
- **Folds shell commands.** A finished Bash or PowerShell call takes one line: the command, cut to fit, then how many lines it printed (or its error in red, or what it changed in files). Click the outcome to open its output, and **▾ Hide output** to fold it.
- **Opens whole runs.** Where Claude Code folds several calls into one line, click the 🔶 or ▸ at its left to open the run, and **▾ Fold** under it to close it.
- **Compact mode.** Turn it on in settings to put the line counts right on the edit's own line, `● Update(src/api/index.ts)  🔶 (+12 −3)`, so each change takes one line.
- **Stays out of the way.** Nothing is drawn around the prompt.
- **Slash command too.** `/diffs show` opens every diff and `/diffs hide` closes them all. The choice is remembered next time.

> Clicks need Claude Code's fullscreen mode. Elsewhere, press ctrl+o to see everything in full, or use `/diffs show`.

## Install

Works on Windows, macOS and Linux.

**1. Add the mod.** In Claude Code, type these two commands:

```
/plugin marketplace add gixxy22/hide-diffs
/plugin install hide-diffs@gixxy22-plugins
```

**2. Restart Claude Code.** That's it.

## Settings

Type `/config` and look for **hide-diffs**.

| Setting | Default | What it does |
| --- | --- | --- |
| Show small diffs | `5` | Diffs with this many changed lines or fewer still show in full. Set it to `0` to hide every diff. |
| Icon | `🔶` | Shown at the start of each hidden diff. Use any emoji or symbol, or leave it empty for none. |
| Compact mode | off | Puts the line counts on an edit's own line, like `● Write(src/a.ts)  🔶 (+12 −0)`, and drops the summary line under it. Shell commands and notebooks keep their summary line. |

## Update

Run these in a terminal, then restart Claude Code:

```sh
claude plugin marketplace update gixxy22-plugins
claude plugin update hide-diffs@gixxy22-plugins
```

## Uninstall

Run this in a terminal, then restart Claude Code:

```sh
claude plugin uninstall hide-diffs@gixxy22-plugins
```

## License

MIT
