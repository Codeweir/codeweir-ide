# Changelog

## 0.2.1

- The listing shows Sign In: two new screenshots, the company name in VS Code
  and Allow in the browser. The token screenshot is gone; Set Token… stays,
  for CI.

## 0.2.0

Sign in to Codeweir from VS Code: no token to copy.

- **Codeweir: Sign In** asks for your company's name (`acme` means
  `acme.cloud.codeweir.com`) or your console's address, opens your browser,
  and you approve the sign-in there. The progress notification shows the code
  the page shows, and it can be cancelled. The token goes into VS Code's secret
  storage, as before.
- The extension finds your console from the MCP server itself, and signs in
  only when the console's metadata names the same console the MCP server does.
- **Signed out**, the Tasks view and the status bar offer **Sign in**.
- **Codeweir: Sign Out** now also revokes the sign-in at the console (if the
  console does not answer within 5 seconds, the token is deleted anyway).
- **When a sign-in ends** (revoked in the console, expired, or the account
  disabled), VS Code says "Your Codeweir sign-in has ended" and offers
  **Sign in again**. The old token is deleted.
- A signed-in token is sent only to the server it was issued for. If you
  change the address, sign in again.
- **Codeweir: Set Token…** stays, for CI and other uses where no one can sign
  in in a browser. `CODEWEIR_MCP_URL` and `CODEWEIR_MCP_TOKEN` still work when
  nothing is set.
- VS Code's chat gets the Codeweir MCP server with the signed-in token.

Sign In needs a Codeweir console of version 1.94 or later.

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
