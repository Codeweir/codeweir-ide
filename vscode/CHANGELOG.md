# Changelog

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
