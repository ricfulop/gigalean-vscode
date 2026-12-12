# Other editors and agents

The hosted Streamable HTTP endpoint is https://api.gigalean.org/mcp/v1. Review calls before sending any project context. These MCP settings expose the server’s tool catalog, including tools that can submit data. Keep approval prompts enabled. The VSIX uses anonymous GET requests only.

- Zed — merge the entry from [zed.json](zed.json) into context_servers in user settings.
- JetBrains AI Assistant — in Tools → AI Assistant → Model Context Protocol, add the [JSON block](jetbrains.json). Enable only the discovery tools you intend to use.
- Cursor — install the VSIX. For agent tools, the JetBrains JSON block also works in Cursor’s MCP configuration.
- Codex — run `codex mcp add gigalean --url https://api.gigalean.org/mcp/v1` or merge [codex.toml](codex.toml) into your configuration.
- Claude Code — run `claude mcp add --transport http --scope user gigalean https://api.gigalean.org/mcp/v1`.
- Emacs 29+ — load [gigalean.el](gigalean.el) and run M-x gigalean-search. Requires curl. The region preloads the confirmation prompt. Customize gigalean-server for self-hosting. Select a result to open its pinned source.

Use the equivalent /mcp/v1 endpoint on your own server to keep requests internal.
