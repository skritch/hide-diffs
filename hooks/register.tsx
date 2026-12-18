import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CallChanges, CommandOutcome, CommandOutcomes, OpenedRows } from '../types'

type PatchHunk = { newStart?: number; lines: string[] }
type FileChangeOutput = {
  filePath: string
  structuredPatch?: PatchHunk[]
  type?: 'create' | 'update'
  content?: string
  gitDiff?: { additions: number; deletions: number }
  staged?: boolean
}
type NotebookOutput = { notebook_path: string; cell_id?: string; old_source?: string; new_source: string }
type BashEditDiff = { files: { filePath: string; hunks: PatchHunk[] }[]; moreFiles: number }
type BashOutput = { bashEditDiff?: BashEditDiff }
type ShellOutput = BashOutput & {
  stdout?: string
  stderr?: string
  interrupted?: boolean
  backgroundTaskId?: string
  returnCodeInterpretation?: string
}
type Change = { added: number; removed: number }
type Elements = ReturnType<EngineInterface['ui']['resolve']>
type TextElement = Elements['Text']

const DIFF_TOOLS = new Set(['Edit', 'Write', 'MultiEdit'])
// Tools whose runs the transcript folds into one line (`Made 3 edits +33 -5`).
const FILE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit'])

// The slash command that sets whether diffs start hidden, for a terminal that reports no clicks.
const COMMAND = 'diffs'
// Not `isHiding`, the key the old switch above the prompt saved under: a `false` left there
// would keep every diff open with no switch on screen to say so.
const STORE_KEY = 'diffsStartHidden'
const isHiding = atom({ plugin: 'hide-diffs', key: 'isHiding' } as const, true)
// The rows the person clicked open (true) or shut (false), by tool_use_id or a run's groupId;
// a row not listed follows its default.
const opened = atom({ plugin: 'hide-diffs', key: 'opened' } as const, {} as OpenedRows)
// Each finished shell call's one-line outcome: a finished row need not carry its result.
const outcomes = atom({ plugin: 'hide-diffs', key: 'outcomes' } as const, {} as CommandOutcomes)
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])
// The project root when the session started; paths stay relative to it after `/cd` or a worktree move.
const startRoot = atom({ plugin: 'hide-diffs', key: 'startRoot' } as const, null as string | null)
// Each finished call's counts, for the compact line: a live call row need not carry its result.
const changes = atom({ plugin: 'hide-diffs', key: 'changes' } as const, {} as CallChanges)

const diffsText = (hiding: boolean) => (hiding ? 'Diffs hidden' : 'Diffs shown')

// Sets the default for every diff, dropping what single clicks set so it applies to all of them.
async function setDiffs($: EngineInterface, hiding: boolean) {
  await update($, isHiding, () => hiding)
  await update($, opened, () => ({}))
  await $.store.set(STORE_KEY, hiding)
  return diffsText(hiding)
}

const setOpen = ($: EngineInterface, id: string, open: boolean) => update($, opened, current => ({ ...current, [id]: open }))

async function isDiffOpen($: EngineInterface, id: string) {
  return (await read($, opened))[id] ?? !(await read($, isHiding))
}

// A command starts folded, unless it changed files and diffs start shown.
async function isCommandOpen($: EngineInterface, id: string, output: ShellOutput | undefined) {
  return (await read($, opened))[id] ?? (!(await read($, isHiding)) && Boolean(output?.bashEditDiff?.files.length))
}

// Whether a press can land in the transcript: the terminal reports clicks only in fullscreen.
function isClickable(e: { surface: string; viewport?: { isFullscreen?: boolean } }) {
  return e.surface !== 'terminal' || e.viewport?.isFullscreen !== false
}

// A run's key in `opened`: its first call's id, which stays put as calls join the run.
function groupId(calls: readonly { tool_use_id?: string }[]) {
  const first = calls[0]?.tool_use_id
  return first && `group-${first}`
}

function countChangedLines(hunks: PatchHunk[] = []): Change {
  let added = 0
  let removed = 0
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.startsWith('+')) added += 1
      else if (line.startsWith('-')) removed += 1
    }
  }
  return { added, removed }
}

// The lines a finished Edit or Write added and removed; undefined for one held for
// review, which leaves the file unchanged and whose diff the person needs to see.
function fileChange(output: FileChangeOutput): Change | undefined {
  if (output.staged) return undefined
  // A new file's patch can be empty: count the lines it was written with.
  if (output.type === 'create') {
    return { added: output.content ? output.content.replace(/\n$/, '').split('\n').length : 0, removed: 0 }
  }
  // An empty patch means the diff timed out or the file was too large; git's counts stand in.
  if (!output.structuredPatch?.length && output.gitDiff) {
    return { added: output.gitDiff.additions, removed: output.gitDiff.deletions }
  }
  return countChangedLines(output.structuredPatch)
}

// The new-file line number of the first added or removed line.
function firstChangedLine(hunks: PatchHunk[] = []) {
  const hunk = hunks[0]
  if (!hunk?.newStart) return undefined
  let line = hunk.newStart
  for (const text of hunk.lines) {
    if (text.startsWith('+') || text.startsWith('-')) return line
    line += 1
  }
  return undefined
}

// Lines only in one side of a cell, counted as a multiset: close enough for a summary.
function countNotebookLines(output: NotebookOutput): Change {
  const before = output.old_source ? output.old_source.split('\n') : []
  const after = output.new_source ? output.new_source.split('\n') : []
  const remaining = new Map<string, number>()
  for (const line of before) remaining.set(line, (remaining.get(line) ?? 0) + 1)
  let added = 0
  for (const line of after) {
    const left = remaining.get(line) ?? 0
    if (left > 0) remaining.set(line, left - 1)
    else added += 1
  }
  let removed = 0
  for (const left of remaining.values()) removed += left
  return { added, removed }
}

function relativePath(filePath: string, projectRoot: string) {
  // Separators are folded only to find the root; the path keeps its own, as the row above shows
  // it. Folding changes no length, so the root's length cuts the original path.
  const fold = (text: string) => text.replace(/\\/g, '/')
  const path = fold(filePath)
  const root = fold(projectRoot).replace(/\/$/, '') + '/'
  // Windows paths ignore case; elsewhere a folder differing only in case is another folder.
  const isWindows = /^[a-z]:\//i.test(root)
  const isInside = isWindows ? path.toLowerCase().startsWith(root.toLowerCase()) : path.startsWith(root)
  return isInside ? filePath.slice(root.length) : filePath
}

function summarize(change: Change) {
  return `(+${change.added} −${change.removed})`
}

// `(+N −N)` with the added count green and the removed count red, in the theme's colours.
function coloredSummary(Text: TextElement, change: Change) {
  return (
    <Text>
      (<Text color="success">+{change.added}</Text> <Text color="error">−{change.removed}</Text>)
    </Text>
  )
}

// What a hidden diff's summary says: the file it changed and the lines it added and removed.
// Undefined for anything drawn in full: another tool, a missing output, a review, a small diff.
type HiddenChange = { what: string; change: Change }

function describeChange(tool: string, output: unknown, root: string, isSmall: (change: Change) => boolean): HiddenChange | undefined {
  if (tool === 'Bash') {
    const changes = (output as BashOutput | undefined)?.bashEditDiff
    if (!changes) return undefined
    const fileCount = changes.files.length + changes.moreFiles
    const change = countChangedLines(changes.files.flatMap(file => file.hunks))
    if (fileCount === 0 || isSmall(change)) return undefined
    return { what: `Changed ${fileCount} file${fileCount === 1 ? '' : 's'}`, change }
  }

  if (tool === 'NotebookEdit') {
    const notebook = output as NotebookOutput | undefined
    if (!notebook?.notebook_path) return undefined
    const change = countNotebookLines(notebook)
    if (isSmall(change)) return undefined
    const cell = notebook.cell_id ? ` cell ${notebook.cell_id}` : ''
    return { what: `Changed ${relativePath(notebook.notebook_path, root)}${cell}`, change }
  }

  if (!DIFF_TOOLS.has(tool)) return undefined
  const file = output as FileChangeOutput | undefined
  if (!file?.filePath) return undefined
  const change = fileChange(file)
  if (!change || isSmall(change)) return undefined
  const verb = file.type === 'create' ? 'Created' : 'Changed'
  const line = file.type === 'create' ? undefined : firstChangedLine(file.structuredPatch)
  return { what: `${verb} ${relativePath(file.filePath, root)}${line ? `:${line}` : ''}`, change }
}

// How the engine lays out an Edit or Write row, which no API reports (as akilin/claude-plugins'
// better-tool-rows measures it): a blank line, then `● Update(path)` as wide as the line,
// up to GROUP_INDENT columns further in inside a group, a result line opening with ROW_GUTTER.
const GROUP_INDENT = 6
const ROW_GUTTER = '  ⎿  '
// Tools whose row label is `● Name(file_path)`, so the counts can be laid just past it.
const LABELED_TOOLS = new Set(['Edit', 'Write'])

// The name the engine draws an Edit or Write row under.
function rowName(tool: string, input: { old_string?: unknown }) {
  return tool === 'Write' ? 'Write' : input.old_string === '' ? 'Create' : 'Update'
}

// The columns a string takes on a terminal: 2 for wide CJK characters and pictographs.
function textWidth(text: string) {
  let width = 0
  for (const char of text) {
    const c = char.codePointAt(0) ?? 0
    if (/^[\p{Mn}\p{Me}​-‍︀-️]$/u.test(char)) continue
    const isWide =
      (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff)
    width += isWide ? 2 : 1
  }
  return width
}

// Relative to `root` with its own separators, as the engine draws a path it is handed.
function shortPath(path: string, root: string) {
  const dir = /[\\/]$/.test(root) ? root : `${root}/`
  const head = path.slice(0, dir.length)
  const isWindows = /^([A-Za-z]:[\\/]|\\\\)/.test(root)
  const fold = (text: string) => text.replace(/\\/g, '/').toLowerCase()
  return (isWindows ? fold(head) === fold(dir) : head === dir) ? path.slice(dir.length) : path
}

// `text` cut to `width` columns, ending in `…` where it was cut.
function fitWidth(text: string, width: number) {
  if (textWidth(text) <= width) return text
  let fitted = ''
  for (const char of text) {
    if (textWidth(fitted + char) > width - 1) break
    fitted += char
  }
  return `${fitted}…`
}

function lineCount(text = '') {
  const trimmed = text.replace(/\s+$/, '')
  return trimmed ? trimmed.split('\n').length : 0
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

// What a folded command's line says of its result: `16 lines`, `no output`, or an
// error's first line (`Exit code 1 (+3 lines)`).
function commandOutcome(isErrored: boolean, output: unknown): CommandOutcome {
  if (isErrored) {
    const lines = (typeof output === 'string' ? output : '').split('\n').map(line => line.trim()).filter(Boolean)
    const first = fitWidth((lines[0] ?? 'Failed').replace(/^Error:\s*/, ''), 40)
    return { text: lines.length > 1 ? `${first} (+${plural(lines.length - 1, 'line')})` : first, isError: true }
  }
  const result = output as ShellOutput | undefined
  if (result?.backgroundTaskId) return { text: 'running in background', isError: false }
  const lines = lineCount(result?.stdout) + lineCount(result?.stderr)
  if (lines > 0) return { text: plural(lines, 'line'), isError: false }
  return { text: result?.returnCodeInterpretation || 'no output', isError: false }
}

// The line under an opened row that shuts it again.
function hideControl({ Box, Button }: Pick<Elements, 'Box' | 'Button'>, id: string, label: string, onPress: () => Promise<unknown>) {
  return (
    <Box marginLeft={ROW_GUTTER.length}>
      <Button dimColor key={`toggle-${id}`} label={`▾ ${label}`} onPress={onPress} plain />
    </Box>
  )
}

export const register: Register = (on, options) => {
  // Diffs with this many changed lines or fewer are drawn in full; 0 hides every diff.
  const smallDiffLines = Math.max(0, Number(options.smallDiffLines ?? 5))
  const isSmall = (change: Change) => change.added + change.removed <= smallDiffLines
  // Marks where a diff was hidden; empty for none.
  const icon = String(options.icon ?? '🔶').trim()
  const lead = icon ? `${icon} ` : ''
  // Puts the counts on the call's own line and drops the summary line under it.
  const compact = options.compact === true

  // Restore the last toggle from the store, so it survives restarts, and record the starting root.
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: 'Hide or show diffs',
      argumentHint: '<hide|show>',
      immediate: true,
    })
    if ((await read($, startRoot)) === null) {
      const root = await $.session.root()
      await update($, startRoot, () => root)
    }
    const saved = await $.store.get(STORE_KEY)
    if (typeof saved === 'boolean') await update($, isHiding, () => saved)
    return next(e)
  })

  // `/diffs hide` and `/diffs show` set the default and apply it to every diff; bare `/diffs` says what it is.
  on('command.run', { command: COMMAND }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const text =
      arg === 'hide' || arg === 'show'
        ? await setDiffs($, arg === 'hide')
        : `${diffsText(await read($, isHiding))}. Usage: /${COMMAND} hide or /${COMMAND} show`
    return { text, isTextDisplayOnly: true as const }
  })

  // Record each finished shell command's outcome for its folded line.
  on('tool.call', { tool: ['Bash', 'PowerShell'] }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined) return ran
    const outcome = commandOutcome(ran.isError === true, ran.isError ? ran.text : ran.result)
    await update($, outcomes, current => ({ ...current, [e.tool_use_id]: outcome }))
    return ran
  })

  // Record each finished edit's counts for the compact line.
  on('tool.call', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError) return ran
    const output = ran.result as FileChangeOutput | undefined
    const change = output?.filePath ? fileChange(output) : undefined
    if (change) await update($, changes, current => ({ ...current, [e.tool_use_id]: change }))
    return ran
  })

  // The transcript folds runs of calls into one line. A run with edits or shell calls gets a
  // mark in its blank indent that opens it, and a line under the open run that folds it again.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const hasFiles = e.props.calls.some(call => FILE_TOOLS.has(call.tool))
    const hasShell = e.props.calls.some(call => SHELL_TOOLS.has(call.tool))
    if (e.props.isExpanded || (!hasFiles && !hasShell)) return next(e)
    const id = groupId(e.props.calls)
    const canPress = id !== undefined && isClickable(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const open = (id !== undefined ? (await read($, opened))[id] : undefined) ?? (hasFiles && !(await read($, isHiding)))

    if (open) {
      const rows = await next({ ...e, props: { ...e.props, isExpanded: true } })
      if (!canPress) return rows
      return (
        <Box flexDirection="column">
          {rows}
          {hideControl({ Box, Button }, id, 'Fold', () => setOpen($, id, false))}
        </Box>
      )
    }

    // Folded: lay the mark over the indent, so the engine's text stays where it is.
    const row = await next(e)
    const mark = (hasFiles && icon) || (canPress ? '▸' : '')
    if (!mark || e.surface !== 'terminal') return row
    return (
      <Box>
        {row}
        <Box position="absolute" bottom={0} left={0}>
          {canPress ? <Button key={`toggle-${id}`} label={mark} onPress={() => setOpen($, id, true)} plain /> : <Text>{mark}</Text>}
        </Box>
      </Box>
    )
  })

  // Compact: the counts ride on the call's own line (`● Write(src/a.ts)  (+12 −0)`) and
  // the result line under it is dropped, so each hidden diff takes one line.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!compact || e.props.isExpanded || !LABELED_TOOLS.has(e.props.tool)) return next(e)
    if (e.props.isRunning || e.props.isErrored || e.props.isInterrupted) return next(e)
    const input = e.props.input as { file_path?: unknown; old_string?: unknown } | undefined
    const id = e.props.tool_use_id
    if (typeof input?.file_path !== 'string' || (await isDiffOpen($, id))) return next(e)

    // The row's own result when it carries one, else what the call recorded.
    const root = (await read($, startRoot)) ?? (await $.session.root())
    const recorded = (await read($, changes))[id]
    const change =
      describeChange(e.props.tool, e.props.output, root, isSmall)?.change ??
      (recorded && !isSmall(recorded) ? recorded : undefined)
    if (!change) return next(e)

    // Hand the engine the path relative to the root, so the label's width is known, and
    // leave its row whole (status dot and all): the counts are laid over its last line.
    const path = shortPath(input.file_path, root)
    const row = await next({ ...e, props: { ...e.props, input: { ...input, file_path: path } } })
    const { Box, Button, Text } = $.ui.resolve(e)
    const counts = isClickable(e) ? (
      <Button dimColor key={`toggle-${id}`} onPress={() => setOpen($, id, true)} plain>
        {lead}
        {coloredSummary(Text, change)}
      </Button>
    ) : (
      <Text dimColor>
        {lead}
        {coloredSummary(Text, change)}
      </Text>
    )
    const labelWidth = textWidth(`● ${rowName(e.props.tool, input)}(${path})`)
    const countsWidth = textWidth(`${lead}${summarize(change)}`)
    const columns = e.viewport?.columns ?? 80

    // A label too long for the line wraps; the counts go on a line of their own beneath it.
    if (labelWidth + 2 + countsWidth > columns - GROUP_INDENT) {
      return (
        <Box flexDirection="column">
          {row}
          <Box>
            <Text dimColor>{ROW_GUTTER}</Text>
            {counts}
          </Box>
        </Box>
      )
    }
    return (
      <Box>
        {row}
        <Box position="absolute" bottom={0} left={labelWidth + 2}>
          {counts}
        </Box>
      </Box>
    )
  })

  // Folded commands: a finished shell call is one line, `● Bash(cmd…)  ⎿  16 lines`, and its output
  // is dropped; a running one keeps the engine's row as is. Either way the command is cut to one line.
  // Clicking the outcome opens the command; one whose file changes are on show stays whole.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || !SHELL_TOOLS.has(e.props.tool) || e.props.isInterrupted || e.props.isExpanded) return next(e)
    const input = e.props.input as { command?: unknown } | undefined
    if (typeof input?.command !== 'string') return next(e)
    const output = e.props.isErrored ? undefined : (e.props.output as ShellOutput | undefined)
    const id = e.props.tool_use_id
    if (await isCommandOpen($, id, output)) return next(e)

    const width = (e.viewport?.columns ?? 80) - GROUP_INDENT
    const command = input.command.replace(/\s+/g, ' ').trim()
    const head = `● ${e.props.tool}()`
    const outcome =
      e.props.output !== undefined ? commandOutcome(e.props.isErrored, e.props.output) : (await read($, outcomes))[id]
    if (e.props.isRunning || !outcome) {
      const fitted = fitWidth(command, Math.max(12, width - textWidth(head)))
      return next({ ...e, props: { ...e.props, input: { ...input, command: fitted } } })
    }

    // What the command changed in files rides on the line too; its diff is never drawn.
    const edits = output?.bashEditDiff
    const change = edits?.files.length ? countChangedLines(edits.files.flatMap(file => file.hunks)) : undefined
    const files = edits ? plural(edits.files.length + edits.moreFiles, 'file') : ''
    const tail = `  ⎿  ${outcome.text}${change ? ` · ${lead}${files} ${summarize(change)}` : ''}`
    const fitted = fitWidth(command, Math.max(12, width - textWidth(head) - textWidth(tail)))
    // Keep the engine's row, so its spacing from the text above and its status dot stay; it is
    // handed no output, so a row in an unfolded group draws none inline. The tail is laid after it.
    const row = await next({ ...e, props: { ...e.props, input: { ...input, command: fitted }, output: undefined } })
    const { Box, Button, Text } = $.ui.resolve(e)
    const result = [
      outcome.isError ? <Text color="error">{outcome.text}</Text> : <Text dimColor>{outcome.text}</Text>,
      ...(change ? [<Text dimColor>{' · '}{lead}{files} {coloredSummary(Text, change)}</Text>] : []),
    ]
    return (
      <Box>
        {row}
        <Box position="absolute" bottom={0} left={textWidth(`● ${e.props.tool}(${fitted})`)}>
          <Text dimColor>{ROW_GUTTER}</Text>
          {isClickable(e) ? (
            <Button key={`toggle-${id}`} onPress={() => setOpen($, id, true)} plain>
              {result}
            </Button>
          ) : (
            result
          )}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (e.props.isExpanded) return next(e)
    const id = e.props.tool_use_id
    const { Box, Button, Text } = $.ui.resolve(e)
    // What was opened, drawn as the engine draws it, with a line under it that shuts it again.
    const drawOpen = async (label: string) => {
      const drawn = await next(e)
      if (!isClickable(e)) return drawn
      return (
        <Box flexDirection="column">
          {drawn}
          {hideControl({ Box, Button }, id, label, () => setOpen($, id, false))}
        </Box>
      )
    }

    // A folded command's row carries its outcome, so its result block is dropped.
    if (e.surface === 'terminal' && SHELL_TOOLS.has(e.props.tool)) {
      const output = e.props.isErrored ? undefined : (e.props.output as ShellOutput | undefined)
      if (output?.interrupted) return next(e)
      return (await isCommandOpen($, id, output)) ? drawOpen('Hide output') : <Box />
    }
    if (e.props.isErrored) return next(e)

    const root = (await read($, startRoot)) ?? (await $.session.root())
    const hidden = describeChange(e.props.tool, e.props.output, root, isSmall)
    if (!hidden) return next(e)
    if (await isDiffOpen($, id)) return drawOpen('Hide diff')

    // Compact: an Edit or Write row already carries the counts.
    if (compact && LABELED_TOOLS.has(e.props.tool)) return <Box />

    const summary = isClickable(e) ? (
      <Button dimColor key={`toggle-${id}`} onPress={() => setOpen($, id, true)} plain>
        {lead}
        {hidden.what} {coloredSummary(Text, hidden.change)}
      </Button>
    ) : (
      <Text dimColor>
        {lead}
        {hidden.what} {coloredSummary(Text, hidden.change)}
      </Text>
    )
    if (e.props.tool !== 'Bash') return summary

    // Bash: draw its own output, minus the per-file diff of what the command changed.
    const { bashEditDiff: _hidden, ...outputWithoutDiff } = e.props.output as BashOutput
    const drawn = await next({ ...e, props: { ...e.props, output: outputWithoutDiff } })
    return (
      <Box flexDirection="column">
        {drawn}
        {summary}
      </Box>
    )
  })
}
