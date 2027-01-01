# GigaLean Code

Find Lean 4 declarations across repositories, inspect T0/T3 assurance receipts and CSLib/Mathlib foundation scopes, run deterministic Lean → English translations and statement-specification alignment audits, follow formalized papers to their source, and check proof suggestions with your installed Lean compiler. Runs independently of the official Lean extension.

## Try it

Download [GigaLean Code 1.2.0](https://github.com/ricfulop/gigalean-vscode/releases/download/v1.2.0/gigalean-1.2.0.vsix) (extension ID `MITGigaLean.gigalean`). Install the VSIX in VS Code, Cursor or VSCodium with **Extensions → Install from VSIX…**. If you installed `ricfulop.gigalean` or `gigalean.gigalean`, uninstall that earlier extension and reload the window to avoid duplicate commands.

Open the GigaLean activity bar. Search for `Nat.add_comm` or look up paper `2501.03234`. Select a result to preview it beside your code — including Mathlib/CSLib foundation scope badges, T0 cryptographic kernel verification badges & receipts, compiled `.olean` elaborated types, canonical duplicate locations, and Lean toolchain compatibility indicators. Open **Declaration** for the pinned header, **Imports** to follow a dependency, **Assumptions** for a syntax scan, **Translate to English**, or **Spec Audit** to catch `Nat` subtraction / division-by-zero / vacuous hypothesis bugs. A stale revision blocks inspection instead of mixing snapshots.

Open a saved Lean file in a trusted workspace and put the cursor on `sorry`.

```lean
theorem example_theorem (a b : Nat) : a + b = b + a := by
  sorry
```

Choose **GigaLean → Find Matching Lemmas** from the command palette or right-click menu. The default keeps the goal local. You can instead review the suggested name or goal, edit it, and press Enter to search the configured index. Lean may suggest `exact Nat.add_comm a b`. Review the local axiom report. Applying a suggestion rechecks the file, rejects changed buffers, and leaves the edit unsaved and undoable.

## Commands

| GigaLean command | Result |
| --- | --- |
| Search Theorems | Name matches and source previews with Mathlib/CSLib & T0 badges |
| Search by Type | A selected expression, signature or conclusion such as `\|- _ + _ = _ + _` |
| Find Formalized Paper | Repository links by arXiv identifier or topic |
| Find Matching Lemmas | Local goal extraction, optional remote search, foundation- & T0-ranked candidates |
| Inspect Declaration | Header at the exact indexed location |
| Explore Dependencies | Direct imports and links to search resolved repositories |
| Inspect Assumptions | File-level axiom and sorry counts, flagged declarations |
| Explore Missing Lemmas | Impact-ranked open problems, including megatheorems |
| Verify Locally | Check the selected name and print its local axioms |
| Translate Lean to English | Deterministic zero-LLM EST English translation of selected Lean code or declaration |
| Spec Audit Statement | Statement-specification alignment audit (formal-only or vs informal statement) |
| Open Pinned Source | Open GitHub at the indexed commit and line |

## Trust and limits

Search uses anonymous GET requests by default (and switches to `POST /api/v1/typesearch` only when sending a workspace `lake-manifest.json` that declares `cslib`, or for `Translate` / `Spec Audit`). Queries, filters and requested public identifiers go to the selected server. No telemetry, proof uploads or automatic dependency installation. Upstream Loogle forwarding is off. Local compilation executes project code, so use it only with trusted projects. Use a dedicated compiler binary or recent elan with an installed toolchain. Existing Lake build directories are added to the Lean path. Projects with custom build environments may require setup. The extension never runs `lake update` or adds imports.

Verification checks the full in-memory buffer with Lean on stdin. It tries simple applications of up to three locally available candidates. Remaining sorry warnings or compiler errors prevent a verified edit. Name resolution does not establish equivalence to another repository's declaration. File syntax scans do not prove axiom independence; inspect attached T0 kernel receipts when available. Complex proofs, non-tactic holes and unsupported identifiers may need manual work.

## Settings and development

- `gigalean.server` defaults to `https://api.gigalean.org`. HTTPS and loopback HTTP are supported.
- `gigalean.repository` optionally restricts declaration searches to `owner/repository`.
- `gigalean.preferMathlib` (default `true`) prioritizes directly importable Mathlib 4 and Lean 4 core lemmas ahead of external repositories.
- `gigalean.preferCslib` (`"auto"` | `"true"` | `"false"`, default `"auto"`) promotes `leanprover/cslib` into the foundation-core tier automatically when `lake-manifest.json` references `cslib` or in CS/verification domains.
- `gigalean.excludePrivate` (default `true`) hides private/internal declarations in type search results.
- `gigalean.sorryFree` (default `true`) excludes declarations containing `sorry`.
- `gigalean.t0Only` (default `false`) restricts results to T0 cryptographically kernel-verified declarations.
- `gigalean.includeCompiled` (default `true`) includes compiled `.olean` elaborated types.
- `gigalean.deduplicate` (default `true`) collapses canonical duplicates across forks and displays `also_in` locations.
- `gigalean.leanVersion` optionally filters results to a specific Lean 4 toolchain (or `'auto'` to read the workspace `lean-toolchain`).
- `gigalean.apiKey` optionally sends `X-GigaLean-Key` (`glk_...`) for higher rate limits and authenticated endpoints.
- `gigalean.leanPath` optionally selects an installed compiler by absolute path.

Use Node 22. Run `npm ci`, `npm test` and `npm run package` here. The lockfile pins the [TypeScript client](https://github.com/ricfulop/gigalean-js) release by integrity hash. Tests launch an isolated extension host and require local Lean 4. See the [integrations directory](https://github.com/ricfulop/gigalean-vscode/tree/main/integrations) for Zed, Emacs (`gigalean.el` v1.2.0), JetBrains, Claude and Codex examples.

Apache-2.0. GigaLean artwork from the MIT CBA GigaLean directory retains its original license in NOTICE.

[Neovim plugin](https://github.com/ricfulop/gigalean.nvim) · [Native Lean 4 library](https://github.com/ricfulop/gigalean-lean4) · [GigaLean directory](https://gigalean.org)
