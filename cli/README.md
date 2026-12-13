# codeweir

Connect your editor's AI assistant to your [Codeweir](https://codeweir.com)
workspace. Codeweir's agents prepare the work; people decide at its gates.
This command sets up the connection, so Claude Code, Cursor or Codex can read
your tasks, conventions and knowledge vault.

```sh
npx codeweir init --address yourcompany
```

Then your editor signs you in in the browser, with your own Codeweir account.
There is no token to copy.

## init

Writes your Codeweir server's address into your editor's config:

| flag | file |
|---|---|
| `--claude` (default) | `./.mcp.json` |
| `--cursor` | `./.cursor/mcp.json` |
| `--codex` | `~/.codex/config.toml` |

`--address` is your company's name in Codeweir (`acme` means
`acme.cloud.codeweir.com`), the address you open Codeweir at, or the MCP URL
your admin gave you. Other servers in the file are kept. If the file is not
valid JSON, init leaves it alone and tells you. An older `codeweir` entry
that sent a token is replaced by the address alone. In `config.toml`, an
existing `[mcp_servers.codeweir]` table is left as it is, and init prints
what it should read.

**Then sign in once:**

- **Claude Code:** run `/mcp`, choose `codeweir`, and sign in in the browser
  that opens.
- **Cursor:** the first time it connects, Cursor opens your browser to sign
  in. If it does not, sign in to `codeweir` in the MCP section of Cursor's
  settings.
- **Codex:** run `codex mcp login codeweir`.

In the browser, sign in to your Codeweir console if it asks, and press
**Allow**. The sign-in lasts 90 days. You can disconnect an editor at any
time under **Connected editors** on your own page in the console.

**Nothing secret is written.** `.mcp.json` and `.cursor/mcp.json` hold only
the address, so you can commit them for the whole team.

## doctor

```sh
npx codeweir doctor
```

Checks that your editor can sign in, starting from the server's address: the
server asks for a sign-in and says where, the console it names describes
itself with the same name (issuer), and it offers PKCE with S256. It ends
with the console your editor will sign in to:

```
Checked https://mcp-yourcompany.cloud.codeweir.com/mcp (from .mcp.json).
Signs in to https://yourcompany.cloud.codeweir.com
```

The address comes from `--address`, else `CODEWEIR_MCP_URL`, else the config
init wrote (`./.mcp.json`, `./.cursor/mcp.json`, then
`~/.codex/config.toml`). If a check fails, doctor says which one and why, and
exits 1.

## For CI

Where no browser can open, use a token instead: an admin issues one on the
**Users** page of your Codeweir console. Give your CI's MCP config an
`Authorization: Bearer …` header that reads the token from
`CODEWEIR_MCP_TOKEN` (for Codex, `bearer_token_env_var =
"CODEWEIR_MCP_TOKEN"`). With `CODEWEIR_MCP_TOKEN` set, `npx codeweir doctor`
also connects with the token and shows the server's name and how many tools
it offers; then only that check decides the exit code.

## Changes

- **0.2.0:** no token anywhere. init writes the address alone and prints how
  to sign in (no `export` lines); a bare company name is an address; doctor
  checks the sign-in without a token, and with `CODEWEIR_MCP_TOKEN` still
  checks the tools.
- **0.1.1:** reads only the `CODEWEIR_*` names.
- **0.1.0:** the first release.

## More

- The Codeweir plugins for Claude Code, Codex, Cursor, VS Code and IntelliJ:
  <https://github.com/Codeweir/codeweir-ide>
- Setup guide: <https://docs.codeweir.com/guides/mcp-setup>
- Contact: hello@codeweir.com

Requires Node 18 or later. No dependencies.
