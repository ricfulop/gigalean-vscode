import * as v from 'vscode'
import {dirname} from 'node:path'
import {GigaLean, Hit, Options, Paper, PreferCslibOption, isCslibCore, isFoundationCore, isMathlibCore, sourceUrl} from 'gigalean-js'
import {compiler, available, detectLakeManifest, detectToolchainVersion, goalAt, Goal, prove, safeName} from './lean'
import {Entry, Preview} from './preview'

type Context = {doc: v.TextDocument; version: number; goal: Goal}
type Row = {entry: Entry; context?: Context} | {paper: Paper} | {title: string; command: string; icon: string}
const config = () => v.workspace.getConfiguration('gigalean')
const client = () => {
  const apiKey = config().get<string>('apiKey')?.trim()
  return new GigaLean(config().get<string>('server'), apiKey ? {apiKey} : 30000)
}
const searchOpts = (signal: AbortSignal, repo?: string, docFolder?: string): Options => {
  const repoFilter = repo || config().get<string>('repository') || undefined
  const lvCfg = config().get<string>('leanVersion')?.trim()
  const leanVersion = lvCfg === 'auto' ? detectToolchainVersion(docFolder) : lvCfg || undefined
  const preferCslibCfg = (config().get<string>('preferCslib', 'auto') || 'auto') as PreferCslibOption
  const detectedManifest = preferCslibCfg === 'auto' ? detectLakeManifest(docFolder) : undefined
  const opts: Options = {
    signal,
    repo: repoFilter,
    excludePrivate: config().get<boolean>('excludePrivate', true),
    preferMathlib: repoFilter ? false : config().get<boolean>('preferMathlib', true),
    preferCslib: preferCslibCfg,
    sorryFree: config().get<boolean>('sorryFree', true),
    t0Only: config().get<boolean>('t0Only', false),
    includeCompiled: config().get<boolean>('includeCompiled', true),
    deduplicate: config().get<boolean>('deduplicate', true),
    leanVersion,
  }
  if (detectedManifest?.hasCslib) {
    opts.lakeManifest = detectedManifest.manifest
  }
  return opts
}

const formatSpecAudit = (res: Record<string, unknown>): string => {
  const status = String(res.alignment_status || 'unknown')
  const reading = String(res.english_reading || res.english || '')
  const findings = Array.isArray(res.findings) ? res.findings as Record<string, unknown>[] : []
  const lines = [
    'Alignment status: ' + status,
    ...(reading ? ['English reading: ' + reading] : []),
    'Findings:',
    ...(findings.length
      ? findings.map(f => '- [' + String(f.severity || 'info') + '] ' + String(f.code || 'flag') + ': ' + String(f.message || ''))
      : ['- (no alignment flags)']),
  ]
  return lines.join('\n')
}

const desc = (e: Entry) => {
  if (e.verified) return 'Verified locally'
  if (e.local) return 'In project'
  if (e.hit.impact_score != null) return 'Impact ' + e.hit.impact_score
  const scope = isMathlibCore(e.hit)
    ? 'Mathlib/Core'
    : isCslibCore(e.hit)
      ? 'CSLib'
      : isFoundationCore(e.hit)
        ? 'Core'
        : 'External'
  const t0 = e.hit.t0_verified === true ? ' · ✓T0' : ''
  return scope + t0 + ' · ' + e.hit.kind
}
const explain = (e: unknown) => e instanceof Error ? e.message : String(e)

class List implements v.TreeDataProvider<Row> {
  changed = new v.EventEmitter<void>()
  onDidChangeTreeData = this.changed.event
  constructor(public rows: Row[] = []) {}
  getChildren() { return this.rows }
  getTreeItem(row: Row) {
    if ('command' in row) {
      const item = new v.TreeItem(row.title)
      item.iconPath = new v.ThemeIcon(row.icon)
      item.command = {title: row.title, command: row.command}
      return item
    }
    const e = 'entry' in row ? row.entry : undefined
    const p = 'paper' in row ? row.paper : undefined
    const name = e?.hit.name ?? p!.paper_id
    const item = new v.TreeItem(name)
    item.description = e ? desc(e) + ' · ' + e.hit.repo : p!.repo + ' · ' + p!.file_count + ' files'
    item.tooltip = e ? e.hit.type_sig + '\n' + e.hit.repo + ' / ' + e.hit.path : p!.url
    item.iconPath = new v.ThemeIcon(
      e ? (e.verified ? 'verified' : e.local ? 'check' : e.hit.t0_verified ? 'shield' : e.hit.impact_score != null ? 'issues' : 'symbol-method') : 'book',
    )
    item.command = {command: 'gigalean.select', title: name, arguments: [row]}
    return item
  }
}

async function local(doc: v.TextDocument, signal: AbortSignal) {
  if (!v.workspace.isTrusted || doc.uri.scheme !== 'file' || !doc.fileName.endsWith('.lean'))
    throw new Error('Open a saved Lean file in a trusted workspace to run Lean locally.')
  return compiler(dirname(doc.fileName), config().get<string>('leanPath'), signal)
}
function current(ctx: Context) {
  if (ctx.doc.isClosed || ctx.doc.version !== ctx.version || ctx.doc.getText() !== ctx.goal.text)
    throw new Error('The proof changed. Find matching lemmas again.')
}
async function apply(ctx: Context, name: string, tactic: string, signal: AbortSignal) {
  current(ctx)
  const run = await local(ctx.doc, signal)
  const checked = await prove(run, ctx.goal, name)
  if (checked?.tactic !== tactic) throw new Error('Lean did not validate this replacement again.')
  const editor = await v.window.showTextDocument(ctx.doc)
  current(ctx)
  const start = ctx.doc.positionAt(ctx.goal.offset)
  if (!await editor.edit(edit => edit.replace(new v.Range(start, start.translate(0, 5)), tactic)))
    throw new Error('The edit could not be applied. Run the search again.')
}

export function activate(ext: v.ExtensionContext) {
  const commands = ext.extension.packageJSON.contributes.commands as {title: string; command: string; icon: string}[]
  const nav = new List(commands.map(c => ({...c, icon: c.icon.slice(2, -1)})))
  const results = new List()
  const view = v.window.createTreeView('gigalean.results', {treeDataProvider: results, showCollapseAll: false})
  const preview = new Preview()
  ext.subscriptions.push(nav.changed, results.changed, view, preview, v.window.registerTreeDataProvider('gigalean.search', nav))
  let selected: Row | undefined
  let active: AbortController | undefined
  let remembered: v.TextEditor | undefined
  const remember = (ed?: v.TextEditor) => { if (ed?.document.fileName.endsWith('.lean')) remembered = ed }
  ext.subscriptions.push(v.workspace.onDidChangeTextDocument(({document}) => {
    if (!results.rows.some(row => 'entry' in row && row.context?.doc === document && row.context.version !== document.version)) return
    for (const row of results.rows) if ('entry' in row && row.context?.doc === document) {
      row.entry.verified = undefined
      row.entry.local = undefined
    }
    results.changed.fire()
    if (selected && 'entry' in selected && selected.context?.doc === document)
      detail(selected, {title: 'Buffer changed', body: 'Run Find Matching Lemmas again to check this proof.'})
  }))
  remember(v.window.activeTextEditor)
  ext.subscriptions.push(v.window.onDidChangeActiveTextEditor(remember), {dispose: () => active?.abort()})
  const editor = () => {
    const ed = v.window.activeTextEditor ?? remembered
    if (!ed || ed.document.isClosed) throw new Error('Open a Lean file first.')
    return ed
  }
  const task = async (fn: (signal: AbortSignal) => Promise<void>) => {
    active?.abort()
    const control = new AbortController()
    active = control
    await v.window.withProgress({location: v.ProgressLocation.Notification, title: 'GigaLean', cancellable: true}, async (_, token) => {
      const sub = token.onCancellationRequested(() => control.abort())
      try { await fn(control.signal) }
      catch (err) { if (!control.signal.aborted) void v.window.showErrorMessage('GigaLean · ' + explain(err)) }
      finally { sub.dispose(); if (active === control) active = undefined }
    })
  }
  const show = async (rows: Row[], title: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    results.rows = rows
    selected = rows[0]
    results.changed.fire()
    view.message = rows.length ? title + ' · ' + rows.length : 'No matches. Try a different name or signature.'
    await v.commands.executeCommand('gigalean.results.focus')
    signal.throwIfAborted()
    if (rows[0] && 'entry' in rows[0]) detail(rows[0])
  }
  async function search(mode: string, signal: AbortSignal, repo?: string) {
    const api = client()
    const type = mode === 'type'
    const prompt = mode === 'paper' ? 'arXiv ID or topic' : mode === 'missing' ? 'Topic or blank for top open problems' : type ? 'Lean signature or conclusion' : 'Declaration name'
    const ed = v.window.activeTextEditor
    const value = type && ed?.document.fileName.endsWith('.lean') ? ed.document.getText(ed.selection) : ''
    const q = (await v.window.showInputBox({title: 'GigaLean · ' + prompt, value, prompt: 'Enter sends this query to ' + api.base + (repo ? ' in ' + repo : ''), ignoreFocusOut: true}))?.trim()
    if (q === undefined || (!q && mode !== 'missing')) return
    if (mode === 'paper') {
      const papers = await api.papers(q.replace(/^(?:https?:\/\/arxiv\.org\/abs\/|arxiv:)/i, '').replace(/^(\d{4}\.\d+)v\d+$/, '$1'), {signal})
      await show(papers.map(paper => ({paper})), q, signal)
      return
    }
    const docFolder = ed?.document.uri.scheme === 'file' ? dirname(ed.document.fileName) : v.workspace.workspaceFolders?.[0]?.uri.fsPath
    const localToolchain = detectToolchainVersion(docFolder)
    const opts = searchOpts(signal, repo, docFolder)
    const hits = mode === 'missing'
      ? await api.missing(q, {signal, repo: opts.repo})
      : await api.search(mode === 'theorems' && safeName(q) ? '"' + q + '"' : q, opts)
    await show(hits.map(hit => ({entry: {hit, localToolchain}})), q || 'Downstream impact', signal)
  }
  function detail(row: Extract<Row, {entry: Entry}>, extra?: {title: string; body: string; repos?: string[]}) {
    preview.show(row.entry, (op, arg) => task(signal => op === 'repo' ? search('theorems', signal, arg) : act(row, op, signal, arg)), extra)
  }
  async function act(row: Extract<Row, {entry: Entry}>, op: string, signal: AbortSignal, arg?: string) {
    const e = row.entry, h = e.hit, api = client()
    if (op === 'source') {
      if (!await v.env.openExternal(v.Uri.parse(sourceUrl(h)))) throw new Error('Could not open source.')
    } else if (op === 'receipt' && arg) {
      if (!await v.env.openExternal(v.Uri.parse(arg))) throw new Error('Could not open T0 receipt.')
    } else if (op === 'inspect') {
      const data = await api.declaration(h, signal)
      detail(row, {title: 'Source header · ' + data.header_status, body: data.source_header})
    } else if (op === 'dependencies') {
      const imports = await api.imports(h, signal)
      detail(row, {
        title: 'Direct imports',
        body: imports.map(i => i.module + '  →  ' + (i.resolved_repo || 'unresolved')).join('\n') || 'No direct imports',
        repos: [...new Set(imports.flatMap(i => i.resolved_repo ? [i.resolved_repo] : []))],
      })
    } else if (op === 'assumptions') {
      const scan = await api.assumptions(h, signal)
      detail(row, {
        title: 'File syntax scan',
        body: [String(scan.axioms ?? 'Unknown') + ' axioms · ' + String(scan.sorry ?? 'Unknown') + ' sorry occurrences',
          ...scan.flags.map(f => 'L' + f.line + '  ' + f.kind + ' ' + f.name)].join('\n'),
      })
    } else if (op === 'verify') {
      const doc = row.context?.doc ?? editor().document
      const run = await local(doc, signal)
      if (row.context) current(row.context)
      if (!safeName(h.name)) throw new Error('This name requires manual Lean inspection.')
      const text = doc.getText()
      const info = await run(text + '\n\n#check ' + h.name + '\n#print axioms ' + h.name)
      const msgs = info.messages.filter(m => m.pos.line > text.split('\n').length)
      const localType = msgs.find(m => m.severity === 'information' && m.data.startsWith(h.name + ' '))
      if (!localType) throw new Error(info.error || 'Lean could not resolve this name with the current imports.')
      e.local = localType.data
      if (row.context) e.verified = await prove(run, row.context.goal, h.name)
      if (doc.getText() !== text) throw new Error('File changed. Verify again.')
      results.changed.fire()
      detail(row, {title: 'Local name check · ' + (info.ok ? 'compiled' : 'file has errors'), body: msgs.map(m => m.data).join('\n') + '\nThis checks the local name, not equivalence with the indexed definition.'})
    } else if (op === 'translate') {
      const src = h.source_header || (h.kind + ' ' + h.name + ' : ' + h.type_sig)
      const res = await api.translate({source: src, register: 'est'}, signal) as Record<string, unknown>
      const body = String(res.english || res.translation || JSON.stringify(res, null, 2))
      detail(row, {title: 'Lean → English (deterministic EST)', body})
    } else if (op === 'specAudit') {
      const src = h.source_header || (h.kind + ' ' + h.name + ' : ' + h.type_sig)
      const res = await api.specAudit({source: src}, signal) as Record<string, unknown>
      detail(row, {title: 'Statement Alignment Audit', body: formatSpecAudit(res)})
    } else if (op === 'apply' && e.verified && row.context) {
      await apply(row.context, h.name, e.verified.tactic, signal)
      e.verified = undefined
      results.changed.fire()
      detail(row, {title: 'Applied', body: 'Lean accepted the replacement. Review the unsaved edit.'})
    }
  }
  async function goal(signal: AbortSignal) {
    const ed = editor(), doc = ed.document, version = doc.version
    const range = doc.getWordRangeAtPosition(ed.selection.start, /\bsorry\b/)
    if (!range) throw new Error('Place the caret on sorry in a tactic proof.')
    const text = doc.getText(), offset = doc.offsetAt(range.start)
    const run = await local(doc, signal)
    const g = await goalAt(run, text, offset)
    const ctx = {doc, version, goal: g}
    current(ctx)
    const name = g.hint?.split(' ')[0]
    const api = client()
    const choice = await v.window.showQuickPick([
      {label: 'Keep local', description: 'No network access'},
      {label: 'Review a search query', description: api.base},
    ], {title: 'GigaLean · ' + g.target, placeHolder: 'Choose how to find a proof', ignoreFocusOut: true})
    if (!choice) return
    const offline = async () => {
      if (!name) throw new Error('Lean exact? found no simple local application. Try a type search.')
      const proof = await prove(run, g, name)
      current(ctx)
      if (!proof) throw new Error('Lean could not verify a complete replacement. Check for other holes or errors.')
      const confirm = await v.window.showQuickPick([{label: 'Leave unchanged'}, {label: 'Apply replacement', detail: proof.ax}], {title: proof.tactic, ignoreFocusOut: true})
      if (confirm?.label === 'Apply replacement') await apply(ctx, name, proof.tactic, signal)
    }
    if (choice.label === 'Keep local') return offline()
    const suggested = name && safeName(name) ? JSON.stringify(name) : '|- ' + g.target
    const q = await v.window.showInputBox({title: 'Review the outgoing query', prompt: 'Enter sends only this query to ' + api.base, value: suggested, ignoreFocusOut: true})
    if (!q?.trim()) return
    current(ctx)
    const docFolder = doc.uri.scheme === 'file' ? dirname(doc.fileName) : undefined
    const localToolchain = detectToolchainVersion(docFolder)
    const sOpts = {...searchOpts(signal, undefined, docFolder), limit: 20}
    const hits = await api.search(q, sOpts)
    if (name && q !== JSON.stringify(name) && !hits.some(h => h.name === name)) {
      const send = await v.window.showQuickPick(['Keep the name local', 'Search "' + name + '"'], {title: 'Send Lean’s suggested name to ' + api.base + '?'})
      if (send?.startsWith('Search ')) hits.unshift(...await api.search('"' + name + '"', {...sOpts, limit: 8}))
    }
    if (!hits.length) { await show([], 'Matching lemmas', signal); if (name) await offline(); return }
    const known = await available(run, text, hits.map(h => h.name))
    const entries: Entry[] = hits.map(hit => ({hit, local: known.get(hit.name), localToolchain}))
    const score = (e: Entry) =>
      Number(!!e.local) * 10 +
      Number(e.hit.name === name) * 5 +
      Number(isFoundationCore(e.hit)) * 3 +
      Number(e.hit.t0_verified === true) * 2 +
      Number(e.hit.sorry_free === true)
    entries.sort((a, b) => score(b) - score(a))
    const tested = new Set<string>()
    for (const e of entries) {
      if (!e.local || tested.has(e.hit.name)) continue
      tested.add(e.hit.name)
      e.verified = await prove(run, g, e.hit.name)
      if (e.verified || tested.size === 3) break
    }
    current(ctx)
    entries.sort((a, b) => Number(!!b.verified) - Number(!!a.verified))
    await show(entries.map(entry => ({entry, context: ctx})), 'Matching lemmas', signal)
  }
  ext.subscriptions.push(v.commands.registerCommand('gigalean.select', (row: Row) => task(async signal => {
    if (!results.rows.includes(row)) return
    selected = row
    if ('entry' in row) detail(row)
    if ('paper' in row) {
      const p = row.paper
      const op = await v.window.showQuickPick(['Search declarations in ' + p.repo, 'Open formalization'], {title: p.paper_id + ' · ' + p.file_count + ' files'})
      if (op === 'Open formalization') {
        if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:tree|blob)\/[a-f\d]{40}(?:\/[^\s]*)?$/i.test(p.url)) throw new Error('No pinned formalization link.')
        await v.env.openExternal(v.Uri.parse(p.url))
      } else if (op) await search('theorems', signal, p.repo)
    }
  })))
  for (const c of commands) ext.subscriptions.push(v.commands.registerCommand(c.command, () => task(async signal => {
    const op = c.command.split('.')[1]
    if (['theorems', 'type', 'paper', 'missing'].includes(op)) return search(op, signal)
    if (op === 'goal') return goal(signal)
    if (op === 'translate') {
      const ed = v.window.activeTextEditor
      const sel = ed && !ed.selection.isEmpty ? ed.document.getText(ed.selection).trim() : ''
      if (sel) {
        const res = await client().translate({source: sel, register: 'est'}, signal) as Record<string, unknown>
        const doc = await v.workspace.openTextDocument({content: String(res.english || res.translation || JSON.stringify(res, null, 2)), language: 'markdown'})
        await v.window.showTextDocument(doc, {viewColumn: v.ViewColumn.Beside, preserveFocus: true})
        return
      }
      if (selected && 'entry' in selected) return act(selected, 'translate', signal)
      throw new Error('Select Lean 4 code or choose a GigaLean declaration in Results first.')
    }
    if (op === 'specAudit') {
      const ed = v.window.activeTextEditor
      const sel = ed && !ed.selection.isEmpty ? ed.document.getText(ed.selection).trim() : ''
      if (sel) {
        const informal = (await v.window.showInputBox({
          title: 'GigaLean · Optional informal statement',
          prompt: 'Leave blank to run formal-only alignment checks (Nat subtraction, division by zero, vacuous hypotheses)',
          ignoreFocusOut: true,
        }))?.trim()
        const res = await client().specAudit({source: sel, informalStatement: informal || undefined}, signal) as Record<string, unknown>
        const doc = await v.workspace.openTextDocument({content: formatSpecAudit(res), language: 'markdown'})
        await v.window.showTextDocument(doc, {viewColumn: v.ViewColumn.Beside, preserveFocus: true})
        return
      }
      if (selected && 'entry' in selected) return act(selected, 'specAudit', signal)
      throw new Error('Select a Lean 4 statement or choose a GigaLean declaration in Results first.')
    }
    if (!selected || !('entry' in selected)) throw new Error('Choose a GigaLean declaration in Results first.')
    await act(selected, op, signal)
  })))
}
