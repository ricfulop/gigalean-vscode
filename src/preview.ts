import * as v from 'vscode'
import {randomBytes} from 'node:crypto'
import {Hit, isCslibCore, isFoundationCore, isMathlibCore, sourceUrl} from 'gigalean-js'
import {extractVersionTag, toolchainCompatible} from './lean'

export type Entry = {
  hit: Hit
  local?: string
  localToolchain?: string
  verified?: {tactic: string; ax: string}
}

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')

function safeReceiptUrl(raw?: string): string | undefined {
  if (!raw) return undefined
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) {
      return u.href
    }
  } catch {
    return undefined
  }
  return undefined
}

export class Preview {
  private panel?: v.WebviewPanel
  private actions = new Map<string, () => Promise<void>>()
  dispose() { this.panel?.dispose() }

  show(
    entry: Entry,
    action: (op: string, arg?: string) => Promise<void>,
    extra?: {title: string; body: string; repos?: string[]},
  ) {
    const {hit: h, verified, local, localToolchain} = entry
    if (!this.panel) {
      const panel = v.window.createWebviewPanel(
        'gigalean.details',
        'GigaLean',
        {viewColumn: v.ViewColumn.Beside, preserveFocus: true},
        {enableScripts: true, localResourceRoots: []},
      )
      this.panel = panel
      panel.onDidDispose(() => { this.panel = undefined; this.actions.clear() })
      panel.webview.onDidReceiveMessage(async key => {
        const cb = this.actions.get(key)
        if (cb) await cb()
      })
    } else this.panel.reveal(undefined, true)

    const panel = this.panel
    panel.title = 'GigaLean · ' + h.name
    const nonce = randomBytes(16).toString('hex')
    this.actions.clear()
    const button = (op: string, label: string, arg?: string) => {
      const id = nonce + this.actions.size
      this.actions.set(id, () => action(op, arg))
      return '<button data-id="' + id + '">' + esc(label) + '</button>'
    }
    let pinned = false
    try { sourceUrl(h); pinned = true } catch { pinned = false }
    const receiptUrl = safeReceiptUrl(h.t0_receipt_url)

    const section = (title: string, text: string) => '<h2>' + esc(title) + '</h2><pre>' + esc(text) + '</pre>'
    const file = h.repo + ' • ' + h.path + '#L' + h.line
    const status = h.sorry_free === false
      ? 'sorry detected near declaration'
      : h.sorry_free === true
        ? 'No sorry detected in indexed window'
        : 'Scan unavailable'

    const scopeLabel = local
      ? 'Directly Callable (In Project)'
      : isMathlibCore(h)
        ? 'Directly Callable (Mathlib / Core)'
        : isCslibCore(h)
          ? 'Directly Callable (CSLib)'
          : isFoundationCore(h)
            ? 'Directly Callable (Foundation Core)'
            : 'External Reference (Blueprint / Not in Core)'

    const badges: string[] = ['<span class="badge">' + esc(scopeLabel) + '</span>']
    if (h.t0_verified === true || h.assurance_level === 'T0_kernel_verified') {
      badges.push('<span class="badge ok">✓ T0 Kernel Verified</span>')
    } else if (h.assurance_level) {
      badges.push('<span class="badge">' + esc(h.assurance_level) + '</span>')
    } else if (h.transitive_status) {
      badges.push('<span class="badge">' + esc(h.transitive_status) + '</span>')
    }
    if (h.type_match_mode === 'compiled_olean' || h.source === 'gigalean_compiled_olean') {
      badges.push('<span class="badge">Compiled .olean</span>')
    }
    if (h.lean_toolchain) {
      const compat = toolchainCompatible(h.lean_toolchain, localToolchain)
      const tag = extractVersionTag(h.lean_toolchain) || h.lean_toolchain
      badges.push(
        compat
          ? '<span class="badge">Lean ' + esc(tag) + '</span>'
          : '<span class="badge warn">⚠ Toolchain ' + esc(tag) + ' (local ' + esc(localToolchain) + ')</span>',
      )
    }

    const headerBlock = h.source_header || h.type_sig
    const compiledSection = h.elaborated_type && h.elaborated_type.trim() !== headerBlock.trim()
      ? section('Compiled .olean elaborated type', h.elaborated_type)
      : ''

    const alsoInLines = (h.also_in || []).map(loc =>
      loc.repo + ' · ' + loc.path + (loc.line ? '#L' + loc.line : '') + (loc.name ? ' (' + loc.name + ')' : ''),
    )
    const dupCount = h.duplicate_count ?? (alsoInLines.length ? alsoInLines.length + 1 : 1)
    const dedupSection = dupCount > 1 || alsoInLines.length > 0
      ? section(
        'Canonical duplicates (' + dupCount + ' locations)',
        alsoInLines.length ? alsoInLines.join('\n') : 'Collapsed across ' + dupCount + ' repositories.',
      )
      : ''

    const assuranceSummary = h.t0_verified === true
      ? 'T0 cryptographically kernel-verified' + (h.cone_sha256 ? ' · cone ' + h.cone_sha256.slice(0, 12) : '')
      : h.transitive_status
        ? 'Transitive status: ' + h.transitive_status
        : h.assurance_level
          ? 'Assurance: ' + h.assurance_level
          : 'Static syntax scan (T0 receipt not attached)'

    panel.webview.html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src ' + "'none'; style-src 'nonce-" + nonce + "'; script-src 'nonce-" + nonce + "'" + '"><style nonce="' + nonce + '">' +
      'body{max-width:780px;margin:auto;padding:30px 22px 60px;line-height:1.55;overflow-wrap:anywhere}header,small{color:var(--vscode-descriptionForeground)}header,h2{font-weight:600;font-size:11px;letter-spacing:1.2px;text-transform:uppercase}h1{font:600 22px var(--vscode-editor-font-family);margin:10px 0}h2{margin:24px 0 7px}pre{white-space:pre-wrap;padding:14px;border-radius:5px;background:var(--vscode-textCodeBlock-background);font:14px/1.65 var(--vscode-editor-font-family)}button{cursor:pointer;font:inherit;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);padding:5px 11px;margin:4px 6px 4px 0;border-radius:3px}button:hover{background:var(--vscode-button-secondaryHoverBackground)}button:focus-visible{outline:2px solid var(--vscode-focusBorder)}.primary button{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.ok{color:var(--vscode-testing-iconPassed)}.warn{color:var(--vscode-editorWarning-foreground)}.badges{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:11px;border:1px solid var(--vscode-panel-border)}p{white-space:pre-wrap}footer{margin-top:22px;border-top:1px solid var(--vscode-panel-border);padding-top:12px}</style></head><body>' +
      '<header>GigaLean &nbsp; / &nbsp; ' + esc(h.kind) + ' &nbsp; / &nbsp; ' + esc(h.repo) + '</header><h1>' + esc(h.name) + '</h1>' +
      '<div class="badges">' + badges.join('') + '</div>' +
      '<small>' + esc(file) + '</small><pre>' + esc(headerBlock) + '</pre>' +
      compiledSection +
      (verified ? '<div class="ok">✓ Checked by local Lean</div><pre>' + esc(verified.tactic) + '</pre><p>' + esc(verified.ax) + '</p><div class="primary">' + button('apply', 'Apply verified replacement') + '</div>' : '') +
      (local ? section('Local environment', local) : '') +
      button('inspect', 'Declaration') +
      button('dependencies', 'Imports') +
      button('assumptions', 'Assumptions') +
      button('translate', 'Translate to English') +
      button('specAudit', 'Spec Audit') +
      button('verify', 'Verify locally') +
      (extra ? section(extra.title, extra.body) + (extra.repos || []).map(repo => button('repo', 'Search ' + repo, repo)).join('') : '') +
      dedupSection +
      (h.impact_score != null ? section('Downstream impact', 'Score ' + h.impact_score + ' · ' + h.downstream_corollaries + ' corollaries · ' + h.downstream_refs + ' references') : '') +
      (h.doc ? '<p>' + esc(h.doc) + '</p>' : '') +
      '<footer>' + esc(status) + ' · ' + esc(assuranceSummary) + '<br><small>' + esc(h.head_sha || 'Unpinned') + '</small><br>' +
      (pinned ? button('source', 'Open pinned source') : '') +
      (receiptUrl ? button('receipt', 'Open T0 receipt', receiptUrl) : '') +
      button('repo', 'Search this repository', h.repo) + '</footer>' +
      '<script nonce="' + nonce + '">const api=acquireVsCodeApi(); document.querySelectorAll("button").forEach(b=>b.onclick=()=>api.postMessage(b.dataset.id))</script></body></html>'
  }
}
