import type { RenderElement } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

const SURFACES = ['terminal', 'desktop'] as const
function editOutput(filePath: string, added: number) {
  return {
    filePath,
    oldString: 'old',
    newString: 'new',
    originalFile: 'old',
    userModified: false,
    replaceAll: false,
    structuredPatch: [
      {
        oldStart: 10,
        oldLines: 3,
        newStart: 10,
        newLines: 2 + added,
        lines: [' context', ' context', '-old', ...Array.from({ length: added }, (_, i) => `+new ${i}`)],
      },
    ],
  }
}

for (const surface of SURFACES) {
  test(`${surface}: a large edit collapses to its path, line and counts`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolResult',
      props: { tool_use_id: 't1', tool: 'Edit', isErrored: false, output: editOutput('C:\\repo\\src\\a.ts', 6) },
    })

    expect(await ui.find({ text: '🔶 Changed src\\a.ts:12 (+6 −1)' })).toBeDefined()

    const texts = await ui.findAll({ type: 'Text' })
    expect(texts.find(t => t.text === '+6')?.props.color).toBe('success')
    expect(texts.find(t => t.text === '−1')?.props.color).toBe('error')
  })

  test(`${surface}: a small edit is drawn in full`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolResult',
      props: { tool_use_id: 't2', tool: 'Edit', isErrored: false, output: editOutput('C:/repo/a.ts', 1) },
    })

    expect(await ui.find({ text: 'full diff' })).toBeDefined()
  })

  test(`${surface}: smallDiffLines 0 hides even a one-line edit`, { options: { smallDiffLines: 0 } }, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolResult',
      props: { tool_use_id: 't3', tool: 'Edit', isErrored: false, output: editOutput('C:/repo/a.ts', 1) },
    })

    expect(await ui.find({ text: 'full diff' })).toBeUndefined()
  })
}

for (const surface of SURFACES) {
  const mountResult = ($: Engine, tool: string, output: unknown) =>
    $.ui.mount({ plugin: 'hide-diffs', surface, component: 'ToolResult', props: { tool_use_id: 'r', tool, isErrored: false, output } })

  test(`${surface}: a new file counts the lines it was written with`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const content = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n'
    const ui = await mountResult($, 'Write', { type: 'create', filePath: 'C:/repo/new.ts', content, structuredPatch: [], originalFile: null })

    expect(await ui.find({ text: '🔶 Created new.ts (+20 −0)' })).toBeDefined()
  })

  test(`${surface}: an edit held for review keeps its diff`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await mountResult($, 'Edit', { ...editOutput('C:/repo/a.ts', 20), staged: true })

    expect(await ui.find({ text: 'full diff' })).toBeDefined()
  })

  test(`${surface}: an empty patch falls back to git's counts`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await mountResult($, 'Write', {
      type: 'update',
      filePath: 'C:/repo/big.ts',
      content: 'x',
      structuredPatch: [],
      originalFile: null,
      gitDiff: { filename: 'big.ts', status: 'modified', additions: 40, deletions: 2, changes: 42, patch: '' },
    })

    expect(await ui.find({ text: '🔶 Changed big.ts (+40 −2)' })).toBeDefined()
  })

  test(`${surface}: paths stay relative to the project root, case-sensitive off Windows`, async ($, on) => {
    on('session.root', () => ({ value: '/home/me/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const inside = await mountResult($, 'Edit', editOutput('/home/me/repo/src/a.ts', 6))
    expect(await inside.find({ text: '🔶 Changed src/a.ts:12 (+6 −1)' })).toBeDefined()

    const other = await mountResult($, 'Edit', editOutput('/home/me/Repo/src/a.ts', 6))
    expect(await other.find({ text: '🔶 Changed /home/me/Repo/src/a.ts:12 (+6 −1)' })).toBeDefined()
  })
}

for (const surface of SURFACES) {
  test(`${surface}: an empty icon setting leaves the summary bare`, { options: { icon: '' } }, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const ui = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolResult',
      props: { tool_use_id: 'i', tool: 'Edit', isErrored: false, output: editOutput('C:/repo/a.ts', 6) },
    })
    expect((await ui.findAll({ type: 'Button' })).some(t => t.text.startsWith('Changed a.ts:12'))).toBe(true)
    expect((await ui.findAll({ type: 'Button' })).some(t => t.text.includes('🔶'))).toBe(false)
  })
}

test('terminal: a folded run of edits gets the icon, a run of reads does not', async ($, on) => {
  on('ui.render', { component: 'ToolGroup' }, ($, e) => h($.ui.resolve(e).Text, {}, '  Made 2 edits +3 -1') as RenderElement)
  const call = (tool: string) => ({ tool, input: {}, isRunning: false, isErrored: false, isInterrupted: false })

  const edits = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'ToolGroup',
    props: { calls: [call('Edit'), call('Edit')], isActive: false, isExpanded: false },
  })
  expect(await edits.find({ text: '🔶' })).toBeDefined()
  expect(await edits.find({ text: '  Made 2 edits +3 -1' })).toBeDefined()

  const reads = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'ToolGroup',
    props: { calls: [call('Read')], isActive: false, isExpanded: false },
  })
  expect(await reads.find({ text: '🔶' })).toBeUndefined()
})

for (const surface of SURFACES) {
  const toolUse = (output: unknown) => ({
    tool_use_id: 'c',
    tool: 'Write',
    input: { file_path: 'C:/repo/src/a.ts', content: '' },
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    output,
  })
  const created = { type: 'create', filePath: 'C:/repo/src/a.ts', content: 'x\n'.repeat(12), structuredPatch: [], originalFile: null }

  test(`${surface}: compact mode puts the counts on the call's line and drops the result line`, { options: { compact: true } }, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolUse' }, ($, e) => h($.ui.resolve(e).Text, {}, '● Write(src/a.ts)') as RenderElement)
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)

    const row = await $.ui.mount({ plugin: 'hide-diffs', surface, component: 'ToolUse', props: toolUse(created) })
    expect(await row.find({ text: '● Write(src/a.ts)' })).toBeDefined()
    expect((await row.findAll({ type: 'Button' })).some(t => t.text.includes('🔶 (+12 −0)'))).toBe(true)
    // Laid over the row's last line, 2 columns past `● Write(src/a.ts)`, leaving the row whole.
    const overlay = (await row.findAll({ type: 'Box' })).find(b => b.props.position === 'absolute')
    expect(overlay?.props.left).toBe('● Write(src/a.ts)'.length + 2)

    const result = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolResult',
      props: { tool_use_id: 'c', tool: 'Write', isErrored: false, output: created },
    })
    expect((await result.findAll({ type: 'Text' })).length).toBe(0)
  })

  test(`${surface}: without compact mode the call's line is left alone`, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolUse' }, ($, e) => h($.ui.resolve(e).Text, {}, '● Write(src/a.ts)') as RenderElement)

    const row = await $.ui.mount({ plugin: 'hide-diffs', surface, component: 'ToolUse', props: toolUse(created) })
    expect((await row.findAll({ type: 'Button' })).some(t => t.text.includes('(+12'))).toBe(false)
  })
}

for (const surface of SURFACES) {
  test(`${surface}: compact mode counts a live row that carries no result`, { options: { compact: true, smallDiffLines: 0 } }, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('tool.call', { tool: 'Edit' }, () => ({ result: editOutput('C:/repo/README.md', 2) }))
    on('ui.render', { component: 'ToolUse' }, ($, e) => h($.ui.resolve(e).Text, {}, 'Update(README.md)') as RenderElement)

    await $.tool.call({ tool: 'Edit', tool_use_id: 'live', file_path: 'C:/repo/README.md', old_string: 'old', new_string: 'new' })

    const row = await $.ui.mount({
      plugin: 'hide-diffs',
      surface,
      component: 'ToolUse',
      props: { tool_use_id: 'live', tool: 'Edit', input: { file_path: 'C:/repo/README.md', old_string: 'old' }, isRunning: false, isErrored: false, isInterrupted: false },
    })
    expect((await row.findAll({ type: 'Button' })).some(t => t.text.includes('🔶 (+2 −1)'))).toBe(true)
  })
}

{
  // On the terminal the folded command's own line carries its file changes.
  const surface = 'desktop'
  test(`${surface}: compact mode keeps a shell command's summary line`, { options: { compact: true, smallDiffLines: 0 } }, async ($, on) => {
    on('session.root', () => ({ value: 'C:/repo' }))
    on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'output') as RenderElement)

    const output = { stdout: '', stderr: '', bashEditDiff: { files: [{ filePath: 'C:/repo/a.ts', hunks: [{ lines: ['+x', '-y'] }] }], moreFiles: 0 } }
    const ui = await $.ui.mount({ plugin: 'hide-diffs', surface, component: 'ToolResult', props: { tool_use_id: 'b', tool: 'Bash', isErrored: false, output } })
    expect((await ui.findAll({ type: 'Button' })).some(t => t.text.includes('Changed 1 file'))).toBe(true)
  })
}

const bashUse = (input: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({
  tool_use_id: 'sh',
  tool: 'Bash',
  input: { command: 'ls', ...input },
  isRunning: false,
  isErrored: false,
  isInterrupted: false,
  ...rest,
})
const shellOutput = (stdout: string) => ({ stdout, stderr: '', interrupted: false })
// Stands for the engine: its row as `● Bash(<command it was handed>)`, its result block.
const drawCommand = (on: Parameters<TestBody>[1]) => {
  on('ui.render', { component: 'ToolUse' }, ($, e) =>
    h($.ui.resolve(e).Text, {}, `● Bash(${(e.props.input as { command: string }).command})`) as RenderElement,
  )
  on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full output') as RenderElement)
}
const texts = async (ui: { findAll: (query: { type: 'Text' }) => Promise<{ text: string; props: Record<string, unknown> }[]> }) =>
  (await ui.findAll({ type: 'Text' })).map(t => t.text)

test('terminal: a finished command folds to one line and drops its output', async ($, on) => {
  drawCommand(on)
  const props = bashUse({ command: 'cd C:/x &&\n  grep -rn "a" src' }, { output: shellOutput('a\nb\nc\n') })

  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props })
  const drawn = await texts(row)
  // The engine's own row stays, so its spacing from the text above does too.
  expect(drawn).toContain('● Bash(cd C:/x && grep -rn "a" src)')
  expect(drawn).toContain('3 lines')

  const result = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'ToolResult',
    props: { tool_use_id: 'sh', tool: 'Bash', isErrored: false, output: shellOutput('a\nb\nc\n') },
  })
  expect((await result.findAll({ type: 'Text' })).length).toBe(0)
})

test('terminal: a long command is cut to fit the line', async ($, on) => {
  drawCommand(on)
  const long = `grep -rn ${'x'.repeat(300)}`
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props: bashUse({ command: long }, { output: shellOutput('') }) })
  const drawn = await texts(row)
  const label = drawn.find(t => t.startsWith('● Bash(grep'))
  expect(label?.endsWith('…)')).toBe(true)
  // The dot, name, command and outcome fit in 80 columns, less the indent a group adds.
  expect(`${label}  ⎿  no output`.length).toBeLessThanOrEqual(74)
})

test('terminal: a failed command shows its first error line in red', async ($, on) => {
  drawCommand(on)
  const props = bashUse({}, { isErrored: true, output: 'Error: Exit code 1\nnot found\nstill not found' })
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props })
  const error = (await row.findAll({ type: 'Text' })).find(t => t.text === 'Exit code 1 (+2 lines)')
  expect(error?.props.color).toBe('error')
})

test('terminal: a running command keeps the engine row, cut to one line', async ($, on) => {
  drawCommand(on)
  const props = bashUse({ command: `cat <<'EOF'\n${'line\n'.repeat(40)}EOF` }, { isRunning: true })
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props })
  const drawn = (await texts(row))[0] ?? ''
  expect(drawn.startsWith("● Bash(cat <<'EOF' line line")).toBe(true)
  expect(drawn.includes('\n')).toBe(false)
  expect(drawn.length).toBeLessThanOrEqual(74)
})

test('terminal: a finished row with no result uses what the call recorded', async ($, on) => {
  drawCommand(on)
  on('tool.call', { tool: 'Bash' }, () => ({ result: shellOutput('one\ntwo\n') }))
  await $.tool.call({ tool: 'Bash', tool_use_id: 'live', command: 'ls' })

  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props: bashUse({}, { tool_use_id: 'live' }) })
  expect(await texts(row)).toContain('2 lines')
})

test('terminal: the files a command changed ride on its folded line', async ($, on) => {
  drawCommand(on)
  const output = { ...shellOutput(''), bashEditDiff: { files: [{ filePath: 'C:/repo/a.ts', hunks: [{ lines: ['+x', '+y', '-z'] }] }], moreFiles: 0 } }
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', props: bashUse({ command: "sed -i 's/z/x/' a.ts" }, { output }) })
  expect((await texts(row)).some(t => t.includes('🔶 1 file (+2 −1)'))).toBe(true)
})

test('desktop: commands are drawn as the engine draws them', async ($, on) => {
  drawCommand(on)
  const props = bashUse({ command: 'ls' }, { output: shellOutput('a\n') })
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'desktop', component: 'ToolUse', props })
  expect(await texts(row)).toContain('● Bash(ls)')
})

test('/diffs hide and /diffs show set the default and save it; bare /diffs reports it', async ($, on) => {
  on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)
  const registered: string[] = []
  on('command.register', ($, e) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })
  on('session.root', () => ({ value: 'C:/repo' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const store = new Map<string, unknown>()
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  await $.session.start({ cwd: 'C:/repo', surface: 'terminal', isInteractive: true })
  expect(registered).toEqual(['diffs'])

  const ui = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'ToolResult',
    props: { tool_use_id: 'd', tool: 'Edit', isErrored: false, output: editOutput('C:/repo/a.ts', 6) },
  })
  const isShown = async () => (await ui.find({ text: 'full diff' })) !== undefined
  const run = (args: string) =>
    $.command.run({
      command: 'diffs',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 80 },
    })

  // [args, reply, saved, diff drawn]: setting the state it already has just confirms it.
  const cases: [string, string, unknown, boolean][] = [
    ['show', 'Diffs shown', false, true],
    ['show', 'Diffs shown', false, true],
    [' Hide ', 'Diffs hidden', true, false],
    ['', 'Diffs hidden. Usage: /diffs hide or /diffs show', true, false],
    ['nope', 'Diffs hidden. Usage: /diffs hide or /diffs show', true, false],
  ]
  for (const [args, text, saved, shown] of cases) {
    expect((await run(args)).text).toBe(text)
    expect(store.get('diffsStartHidden')).toBe(saved)
    expect(await isShown()).toBe(shown)
  }

  // The command applies to every diff, over what single clicks set.
  await ui.press({ key: 'toggle-d' })
  expect(await isShown()).toBe(true)
  await run('hide')
  expect(await isShown()).toBe(false)
})

const FULLSCREEN = { columns: 80, rows: 24, isFullscreen: true }
const MAIN_SCREEN = { columns: 80, rows: 24, isFullscreen: false }

test('nothing is drawn above the prompt', async ($, on) => {
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => h($.ui.resolve(e).Text, {}, 'engine band') as RenderElement)
  const ui = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  })
  expect(await texts(ui)).toEqual(['engine band'])
})

for (const surface of SURFACES) {
  for (const compact of [false, true]) {
    test(`${surface}: a click opens one diff and another shuts it${compact ? ' (compact)' : ''}`, { options: { compact } }, async ($, on) => {
      on('session.root', () => ({ value: 'C:/repo' }))
      on('ui.render', { component: 'ToolUse' }, ($, e) => h($.ui.resolve(e).Text, {}, 'Update(a.ts)') as RenderElement)
      on('ui.render', { component: 'ToolResult' }, ($, e) => h($.ui.resolve(e).Text, {}, 'full diff') as RenderElement)
      const output = editOutput('C:/repo/a.ts', 6)
      const mountPair = async (id: string) => ({
        row: await $.ui.mount({
          plugin: 'hide-diffs',
          surface,
          component: 'ToolUse',
          props: { tool_use_id: id, tool: 'Edit', input: { file_path: 'C:/repo/a.ts', old_string: 'old' }, isRunning: false, isErrored: false, isInterrupted: false, output },
        }),
        result: await $.ui.mount({ plugin: 'hide-diffs', surface, component: 'ToolResult', props: { tool_use_id: id, tool: 'Edit', isErrored: false, output } }),
      })
      const a = await mountPair('a')
      const b = await mountPair('b')
      expect(await a.result.find({ text: 'full diff' })).toBeUndefined()

      await (compact ? a.row : a.result).press({ key: 'toggle-a' })
      expect(await a.result.find({ text: 'full diff' })).toBeDefined()
      expect(await a.row.find({ key: 'toggle-a' })).toBeUndefined()
      expect(await b.result.find({ text: 'full diff' })).toBeUndefined()

      await a.result.press({ key: 'toggle-a' })
      expect(await a.result.find({ text: 'full diff' })).toBeUndefined()
    })
  }
}

test('terminal: a click on a folded command opens its output, and another folds it', async ($, on) => {
  drawCommand(on)
  const output = shellOutput('a\n')
  const row = await $.ui.mount({ plugin: 'hide-diffs', surface: 'terminal', component: 'ToolUse', viewport: FULLSCREEN, props: bashUse({}, { output }) })
  const result = await $.ui.mount({
    plugin: 'hide-diffs',
    surface: 'terminal',
    component: 'ToolResult',
    viewport: FULLSCREEN,
    props: { tool_use_id: 'sh', tool: 'Bash', isErrored: false, output },
  })
  expect(await texts(row)).toContain('1 line')

  await row.press({ key: 'toggle-sh' })
  expect(await texts(row)).toEqual(['● Bash(ls)'])
  expect(await result.find({ text: 'full output' })).toBeDefined()

  await result.press({ key: 'toggle-sh' })
  expect(await texts(row)).toContain('1 line')
  expect(await result.find({ text: 'full output' })).toBeUndefined()
})

test('terminal: a click opens a run with edits or commands, and another folds it', async ($, on) => {
  on('ui.render', { component: 'ToolGroup' }, ($, e) =>
    h($.ui.resolve(e).Text, {}, e.props.isExpanded ? 'expanded' : 'folded') as RenderElement,
  )
  const call = (tool: string) => ({ tool_use_id: tool, tool, input: {}, isRunning: false, isErrored: false, isInterrupted: false })
  const mountRun = (tool: string) =>
    $.ui.mount({
      plugin: 'hide-diffs',
      surface: 'terminal',
      component: 'ToolGroup',
      viewport: FULLSCREEN,
      props: { calls: [call(tool), call('Read')], isActive: false, isExpanded: false },
    })
  for (const tool of ['Edit', 'Bash', 'PowerShell']) {
    const run = await mountRun(tool)
    const key = `toggle-group-${tool}`
    expect((await run.find({ key }))?.props.label).toBe(tool === 'Edit' ? '🔶' : '▸')
    await run.press({ key })
    expect(await run.find({ text: 'expanded' })).toBeDefined()
    await run.press({ key })
    expect(await run.find({ text: 'folded' })).toBeDefined()
  }
  expect(await (await mountRun('Read')).findAll({ type: 'Button' })).toEqual([])
})

test('terminal: off fullscreen no button is drawn, and an expanded view shows everything', async ($, on) => {
  drawCommand(on)
  on('session.root', () => ({ value: 'C:/repo' }))
  const mountEdit = (isExpanded: boolean) =>
    $.ui.mount({
      plugin: 'hide-diffs',
      surface: 'terminal',
      component: 'ToolResult',
      viewport: MAIN_SCREEN,
      props: { tool_use_id: 'm', tool: 'Edit', isErrored: false, isExpanded, output: editOutput('C:/repo/a.ts', 6) },
    })
  const mountCommand = (isExpanded: boolean) =>
    $.ui.mount({
      plugin: 'hide-diffs',
      surface: 'terminal',
      component: 'ToolUse',
      viewport: MAIN_SCREEN,
      props: bashUse({}, { output: shellOutput('a\n'), isExpanded }),
    })
  const edit = await mountEdit(false)
  expect(await edit.find({ text: '🔶 Changed a.ts:12 (+6 −1)' })).toBeDefined()
  expect(await edit.findAll({ type: 'Button' })).toEqual([])
  const command = await mountCommand(false)
  expect(await texts(command)).toContain('1 line')
  expect(await command.findAll({ type: 'Button' })).toEqual([])

  expect(await texts(await mountEdit(true))).toEqual(['full output'])
  expect(await texts(await mountCommand(true))).toEqual(['● Bash(ls)'])
})
