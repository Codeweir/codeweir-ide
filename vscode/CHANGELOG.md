# Changelog

## 0.1.2

The same extension as 0.1.1. On Open VSX, 0.1.1 was removed by mistake, and
a version number there can never be used again, so this release carries the
next one. The first release on Open VSX.

## 0.1.1

- The `publisher` field is now `Codeweir`, spelt as the VS Code Marketplace
  and Open VSX hold it. The extension id stays `codeweir.codeweir`: VS Code
  compares ids without case, so nothing changes for an installed copy.
- Published from GitHub Actions with trusted publishing: no token is stored
  anywhere.

## 0.1.0

The first release.

- The **Codeweir** Activity Bar container, with the **Tasks** list
  (project and state filters) and the **Task** view (gate card, draft,
  request, stories with acceptance criteria, regulations, gates).
- Actions on a task: **Implement with Claude Code**, **Implement with
  Copilot**, **Copy Prompt**, **Let Codeweir Write It**, **Attach Current
  Branch** (push first when the branch is not pushed) and **Open in Console**;
  **New Task…** in the list's toolbar.
- The status bar shows the task the current branch names.
- **Codeweir: Set Token…**, **Sign Out** and **Test Connection**. The token
  is kept in VS Code's secret storage; `CODEWEIR_MCP_URL` and
  `CODEWEIR_MCP_TOKEN` are used when nothing is set.
- In VS Code 1.101 and newer, the Codeweir MCP server is offered to VS Code's
  chat.
