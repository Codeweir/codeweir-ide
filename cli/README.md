# codeweir

Connect your editor's AI assistant to your [Codeweir](https://codeweir.com)
workspace. Codeweir's agents prepare the work; people decide at its gates.
This command sets up the connection, so Claude Code, Cursor or Codex can read
your tasks, conventions and knowledge vault.

```sh
npx codeweir init --address yourcompany.cloud.codeweir.com
```

## init

Writes the Codeweir MCP server into your editor's config:

| flag | file |
|---|---|
| `--claude` (default) | `./.mcp.json` |
| `--cursor` | `./.cursor/mcp.json` |
| `--codex` | `~/.codex/config.toml` |

`--address` is the address you open Codeweir at, such as
`yourcompany.cloud.codeweir.com`, or the MCP URL your admin gave you. Other
servers in the file are kept. If the file is not valid JSON, init leaves it
alone and tells you.

**The token is never written to a file.** init prints two lines for your
shell profile (`~/.zshrc` or `~/.bashrc`):

```sh
export CODEWEIR_MCP_URL="https://mcp-yourcompany.cloud.codeweir.com/mcp"
export CODEWEIR_MCP_TOKEN="nxm_..."
```

An admin issues your token on the **Users** page of your Codeweir console.
`.mcp.json` and `.cursor/mcp.json` hold no secret, so you can commit them for
the whole team.

## doctor

```sh
npx codeweir doctor
```

Connects with `CODEWEIR_MCP_URL` and `CODEWEIR_MCP_TOKEN`, and shows the
server's name and how many tools it offers. If it cannot connect, it says why:
the variable is missing, the token was refused, the server is unreachable, or
the answer is not MCP.

## More

- The Codeweir plugins for Claude Code, Codex, Cursor and IntelliJ:
  <https://github.com/Codeweir/codeweir-ide>
- Setup guide: <https://docs.codeweir.com/v2/guides/mcp-setup>
- Contact: hello@codeweir.com

Requires Node 18 or later. No dependencies.
