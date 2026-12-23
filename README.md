# GigaLean Code

Find Lean 4 declarations across repositories, follow formalized papers to their source, and check proof suggestions with your installed Lean compiler. Runs independently of the official Lean extension.

## Try it

Download [GigaLean Code 1.0.1](https://github.com/ricfulop/gigalean-vscode/releases/download/v1.0.1/gigalean-1.0.1.vsix) (extension ID `MITGigaLean.gigalean`). Install the VSIX in VS Code, Cursor or VSCodium with **Extensions → Install from VSIX…**. If you installed `ricfulop.gigalean` or `gigalean.gigalean`, uninstall that earlier extension and reload the window to avoid duplicate commands.

Open the GigaLean activity bar. Search for `Nat.add_comm` or look up paper `2501.03234`. Select a result to preview it beside your code. Open **Declaration** for the pinned header, **Imports** to follow a dependency, or **Assumptions** for a syntax scan. A repository can have multiple formalizations. A stale revision blocks inspection instead of mixing snapshots.

Open a saved Lean file in a trusted workspace and put the cursor on `sorry`.

```lean
theorem example_theorem (a b : Nat) : a + b = b + a := by
  sorry
```

Choose **GigaLean → Find Matching Lemmas** from the command palette or right-click menu. The default keeps the goal local. You can instead review the suggested name or goal, edit it, and press Enter to search the configured index. Lean may suggest `exact Nat.add_comm a b`. Review the local axiom report. Applying a suggestion rechecks the file, rejects changed buffers, and leaves the edit unsaved and undoable.

## Commands

| GigaLean command | Result |
| --- | --- |
| Search Theorems | Name matches and source previews |
| Search by Type | A selected expression, signature or conclusion such as `\|- _ + _ = _ + _` |
| Find Formalized Paper | Repository links by arXiv identifier or topic |
| Find Matching Lemmas | Local goal extraction, optional remote search, ranked candidates |
| Inspect Declaration | Header at the exact indexed location |
| Explore Dependencies | Direct imports and links to search resolved repositories |
| Inspect Assumptions | File-level axiom and sorry counts, flagged declarations |
| Explore Missing Lemmas | Impact-ranked open problems, including megatheorems |
| Verify Locally | Check the selected name and print its local axioms |
| Translate Lean to English | Deterministic zero-LLM EST English translation of selected Lean code or declaration |
| Open Pinned Source | Open GitHub at the indexed commit and line |

## Trust and limits

Search uses anonymous GET requests. Queries, filters and requested public identifiers go to the selected server. No telemetry, proof uploads or automatic dependency installation. Upstream Loogle forwarding is off. Local compilation executes project code, so use it only with trusted projects. Use a dedicated compiler binary or recent elan with an installed toolchain. Existing Lake build directories are added to the Lean path. Projects with custom build environments may require setup. The extension never runs lake update or adds imports.

Verification checks the full in-memory buffer with Lean on stdin. It tries simple applications of up to three locally available candidates. Remaining sorry warnings or compiler errors prevent a verified edit. Name resolution does not establish equivalence to another repository's declaration. File syntax scans do not prove axiom independence. The local axiom report refers to the candidate used by Lean. Complex proofs, non-tactic holes and unsupported identifiers may need manual work.

## Settings and development

- `gigalean.server` defaults to https://api.gigalean.org. HTTPS and loopback HTTP are supported.
- `gigalean.repository` optionally restricts declaration searches to owner/repository.
- `gigalean.preferMathlib` (default `true`) prioritizes directly importable Mathlib 4 and Lean 4 core lemmas ahead of external repositories, and labels results as **Mathlib/Core** vs **External**.
- `gigalean.excludePrivate` (default `true`) hides private/internal declarations in type search results.
- `gigalean.leanVersion` optionally filters results to a specific Lean 4 toolchain (or `'auto'` to read the workspace `lean-toolchain`).
- `gigalean.apiKey` optionally sends `X-GigaLean-Key` (`glk_...`) for higher rate limits and authenticated endpoints.
- `gigalean.leanPath` optionally selects an installed compiler by absolute path.

Use Node 22. Run `npm ci`, `npm test` and `npm run package` here. The lockfile pins the [TypeScript client](https://github.com/ricfulop/gigalean-js) release by integrity hash. Tests launch an isolated extension host and require local Lean 4.36. See the [integrations directory](https://github.com/ricfulop/gigalean-vscode/tree/main/integrations) for Zed, Emacs, JetBrains, Claude and Codex examples.

Apache-2.0. GigaLean artwork from the MIT CBA GigaLean directory retains its original license in NOTICE.

[Neovim plugin](https://github.com/ricfulop/gigalean.nvim) · [Native Lean 4 library](https://github.com/ricfulop/gigalean-lean4) · [GigaLean directory](https://gigalean.org)
