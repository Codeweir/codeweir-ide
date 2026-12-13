# Codeweir for IDE

Codeweir brings a task into your editor and keeps its rules with it. You pick a
task; your coding agent reads its stories, acceptance criteria, the
regulatory obligations your company enabled (GDPR, HIPAA, SOC 2, PCI DSS, …)
and the project's conventions, then writes the code on your own branch.
Before anything is pushed, Codeweir's reviewer checks the diff against those
regulations and the agent fixes what it finds. Your own git pushes the branch
after you say yes, and Codeweir attaches it to the task as a Draft MR. People
decide at the gates in the Codeweir console; the agent never approves anything.
If you prefer, "Let Codeweir write it" hands the draft to Codeweir's ai-coder on
the server instead.

**Before you start**, for every editor: your Codeweir account and your
company's Codeweir address. If you open Codeweir at
`yourcompany.cloud.codeweir.com`, your company's name is `yourcompany` and
its MCP address is `https://mcp-yourcompany.cloud.codeweir.com/mcp`. On your
own server, your admin gives you the address, such as
`https://mcp.example.com/mcp`.

In Claude Code, Codex, Cursor and VS Code there is no token to copy. You add
the address, and the first time your editor uses Codeweir you sign in in the
browser with your own account and press **Allow**. Reading is open to
everyone who signs in; creating tasks, attaching drafts and delegating to
ai-coder need a console role that can create tasks. A sign-in lasts 90 days,
and you can disconnect an editor at any time under **Connected editors** on
your own page in the console.

`npx codeweir init --address yourcompany` writes the address into Claude
Code's, Cursor's (`--cursor`) or Codex's (`--codex`) config for you, and
`npx codeweir doctor` checks that the sign-in works: [cli/README.md](cli/README.md).

## Claude Code

```sh
export CODEWEIR_MCP_URL="https://mcp-yourcompany.cloud.codeweir.com/mcp"
```

Then, inside Claude Code:

```
/plugin marketplace add Codeweir/codeweir-ide
/plugin install codeweir@codeweir
/mcp
```

In `/mcp`, choose `codeweir` and sign in in the browser. Commands,
regulations and troubleshooting: [claude-code/README.md](claude-code/README.md).

## OpenAI Codex

In `~/.codex/config.toml` (or `npx codeweir init --codex --address yourcompany`):

```toml
[mcp_servers.codeweir]
url = "https://mcp-yourcompany.cloud.codeweir.com/mcp"
```

```sh
codex mcp login codeweir
codex plugin marketplace add Codeweir/codeweir-ide
codex plugin add codeweir@codeweir
```

`codex mcp login codeweir` opens the browser to sign in, once. Usage
(`$codeweir-task`), regulations and troubleshooting: [codex/README.md](codex/README.md).

## Cursor

```sh
npx codeweir init --cursor --address yourcompany --dir <repo>   # or: cp cursor/mcp.json.example ~/.cursor/mcp.json (reads CODEWEIR_MCP_URL)
mkdir -p <repo>/.cursor/rules && cp cursor/rules/codeweir.mdc <repo>/.cursor/rules/
```

The first time Cursor connects, it opens the browser to sign in. Then ask
Cursor's agent "implement Codeweir task 482". Details: [cursor/README.md](cursor/README.md).

## IntelliJ IDEA and other JetBrains IDEs

A task panel: the task list, a task's stories, regulations and gates, and
buttons to implement it with Claude Code, copy a prompt for Junie or AI
Assistant, let Codeweir write it, or attach your branch.

- **Install:** from [JetBrains Marketplace](https://plugins.jetbrains.com/plugin/36604-codeweir):
  search for "Codeweir" in **Settings › Plugins › Marketplace**.
- **Connect:** **Settings › Tools › Codeweir**, with your server's address and
  the token from your admin (Users page; tick "Create tasks and attach
  drafts" for `tasks.write`).

Details: [intellij/README.md](intellij/README.md).

## VS Code, and Cursor or Windsurf

The same task panel for VS Code 1.90 and newer, and the editors built on it.
In VS Code 1.101 and newer it also hands the Codeweir MCP server to VS Code's
chat, so Copilot can implement a task.

- **Install:** search for "Codeweir" in the Extensions view, or install the
  `codeweir-<version>.vsix` your admin gives you (**Install from VSIX…**).
- **Connect:** run **Codeweir: Sign In**, give your company's name or
  address, and approve the code in the browser.

Details: [vscode/README.md](vscode/README.md).

## For CI

Where no browser can open, use a token: an admin issues it on the **Users**
page of the Codeweir console (tick **"Create tasks and attach drafts"** for
`tasks.write`). Each editor's README shows where it goes, under "For CI":
an `Authorization: Bearer ${CODEWEIR_MCP_TOKEN}` header, or Codex's
`bearer_token_env_var = "CODEWEIR_MCP_TOKEN"`. VS Code keeps **Codeweir: Set
Token…** for the same purpose.

## License

Apache-2.0, see [LICENSE](LICENSE). The license covers this repository's
code; it grants no right to the name or the marks of Codeweir, Inc.
