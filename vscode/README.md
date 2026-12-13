# Codeweir for VS Code

Codeweir's task panel for VS Code, and for the editors built on it, such as
Cursor, Windsurf and VSCodium. The extension is not a chat agent. It shows
what to build: the task's request, its stories and acceptance criteria, the
regulations it must meet, and the gates people decide in the Codeweir console.
It then passes the writing to the assistant you choose:

- **Claude Code**, in the editor's terminal;
- **Copilot**, or any assistant in VS Code's chat, through the Codeweir MCP
  server, which the extension hands to the chat;
- **Codeweir's ai-coder**, which writes the draft on the server.

The extension talks only to your organisation's Codeweir MCP server, signed
in as you. It sends no code. Your own git pushes the branch, and Codeweir
links the pushed branch to the task as a Draft MR. Nothing is approved from
the editor: the gates wait on people in the console.

![The Codeweir views: the task list, the task with its stories and gates, and the task in the status bar](https://raw.githubusercontent.com/Codeweir/codeweir-ide/main/vscode/images/1-tasks-and-gates.png)

## Install

- **From the Marketplace:** search for "Codeweir" in the Extensions view.
- **From a file:** your Codeweir admin gives you `codeweir-<version>.vsix`. In
  the Extensions view, open the **…** menu, choose **Install from VSIX…** and
  pick the file. From a terminal: `code --install-extension codeweir-<version>.vsix`.

It needs VS Code 1.90 or newer. Attach Current Branch and the status bar use
the built-in Git extension, which is on by default.

## Connect

1. Install the extension.
2. Press **Sign in**, in the Codeweir view or in the status bar (or run
   **Codeweir: Sign In** from the Command Palette). Type your company's name
   in Codeweir, for example `acme`, or your console's address, for example
   `acme.cloud.codeweir.com`.
3. Your browser opens on your Codeweir console. Sign in there if you are not
   already, check that the page shows the same code as VS Code, and press
   **Allow**.

![Sign in: the Tasks view offers Sign in, and VS Code asks for your company's name](https://raw.githubusercontent.com/Codeweir/codeweir-ide/main/vscode/images/4-sign-in.png)

![Allow in the browser: your console shows the code VS Code shows, and what the editor will be able to do](https://raw.githubusercontent.com/Codeweir/codeweir-ide/main/vscode/images/5-approve-in-browser.png)

That is all: the Tasks view fills, and VS Code's chat gets the Codeweir MCP
server. Sign In needs a Codeweir console of version 1.94 or later.

- **What the editor may do** follows your roles in the console: everyone can
  read, and creating tasks, delegating to ai-coder and attaching drafts need
  a role that may create tasks in the console. A changed role counts from your
  next sign-in.
- **The token** is kept in VS Code's secret storage (the operating system's
  keychain), never in settings, logs or an MCP configuration file. It lasts
  90 days. A signed-in token is sent only to the console it was issued for:
  if you change the address, sign in again.
- **Codeweir: Sign Out** revokes the sign-in at the console and deletes the
  token. You can also disconnect VS Code under **Connected editors** on your
  page in the console. When a sign-in ends that way, or expires, VS Code says
  "Your Codeweir sign-in has ended" and offers **Sign in again**.
- **Codeweir: Test Connection** calls `initialize` and then `tools/list`, and
  shows the server's name, its version and how many tools it offers, for
  example "Codeweir: connected to codeweir-knowledge 0.1.0 · 28 tools".

| setting | what goes in it |
|---|---|
| `codeweir.address` | Your company's name, the console's address, or the MCP URL your admin gave you. `acme` and `acme.cloud.codeweir.com` both become `https://mcp-acme.cloud.codeweir.com/mcp`. Sign In asks for it when it is empty. This is a user setting only: a workspace cannot change it. |

**Network.** The extension uses VS Code's proxy settings (`http.proxy`,
`http.proxySupport`) and the certificates VS Code trusts
(`http.systemCertificates`), so it connects wherever the editor does.

### For CI

Where no one can sign in in a browser, use a token an admin issued on the
console's **Users** page (tick "Create tasks and attach drafts" for
`tasks.write`):

- **Codeweir: Set Token…** stores it in secret storage. It asks for the
  address first if none is set.
- Or, with neither the address nor a token set, the extension uses
  `CODEWEIR_MCP_URL` and `CODEWEIR_MCP_TOKEN` from the environment.

## The Codeweir views

The Codeweir icon in the Activity Bar opens two views.

- **Tasks** (`list_tasks`): one row per task, with the id, title and risk,
  who the task waits on, and the draft MR if there is one. The toolbar has:
  - **Refresh**;
  - **New Task…**: a project and a request, sent to `create_task`. The new task
    goes through intake and G1 (PO approval) before any code is written;
  - **Project Filter…**: the projects of the tasks seen so far;
  - **State Filter…**: Open, Mine, Needs a draft, or All.
- **Task** (`get_task`), for the task selected in the list:
  - the action buttons;
  - the review-gate card, for example "G5 Code review (human) — Jake H.
    decides in the console";
  - the draft link and the draft step;
  - the request;
  - the stories with their acceptance criteria. If G2 has not run, the view
    says so. If the stories did not parse, it shows the analyst's raw text;
  - the regulations, when the task has a compliance record: the frameworks,
    each obligation with its acceptance criterion, and the gaps;
  - the gates in order, each with its status and who decided it or who it
    waits on;
  - a link to the console.

The selected task refreshes every 30 seconds while the Task view is visible.
Nothing polls while it is hidden.

## Actions on a task

![Implement with Claude Code: the task goes to Claude Code in the terminal, which reads it from Codeweir and attaches the draft](https://raw.githubusercontent.com/Codeweir/codeweir-ide/main/vscode/images/2-hand-off-to-claude-code.png)

Each action is a button in the Task view, an item in the task's context menu
in the list, and a command in the Command Palette (where it acts on the task
in the Task view). An action the console would refuse is greyed out, with the
console's reason under the draft and on the button; run from a menu anyway, it
shows that reason and does nothing.

| action | what it does |
|---|---|
| **Implement with Claude Code** | Opens a terminal in the workspace folder and runs `claude "/codeweir:implement <id>"`. This needs the Codeweir plugin for Claude Code. If `claude` is not on the PATH, you get a link to install Claude Code and **Copy Prompt** instead. |
| **Implement with Copilot** | Opens VS Code's chat in agent mode with a prompt that names the Codeweir MCP tools in order. You read it and press Enter. Shown only when the editor has that chat. |
| **Copy Prompt** | Copies the same prompt, for any assistant that has the Codeweir MCP server. |
| **Let Codeweir Write It** | After you confirm, calls `delegate_task`, with an optional note for ai-coder. ai-coder writes the draft on the server, which usually takes 2–5 minutes. Do not also write it yourself. |
| **Attach Current Branch** | Takes the current branch from the Git extension. If it has no upstream, or has commits that are not pushed, it offers **Push First…**, runs VS Code's own push and waits for it (up to 2 minutes). It then calls `attach_draft`, which opens or links a Draft MR on the task. |
| **Open in Console** | Opens the task's page in the Codeweir console. |

## VS Code's chat and the Codeweir MCP server

![VS Code's chat answering from the Codeweir knowledge base](https://raw.githubusercontent.com/Codeweir/codeweir-ide/main/vscode/images/3-knowledge-in-chat.png)

In VS Code 1.101 and newer, the extension offers the Codeweir MCP server to
VS Code's chat as "Codeweir", at the MCP URL above, with your signed-in token.
The token is added only when the chat starts the server, and it is not
written into any file. A new sign-in or address is picked up at once. An
editor without that API, such as an older VS Code, needs the server in its own
MCP settings; for Cursor, `npx codeweir init --cursor` writes them.

## The status bar

When the current branch names a task, the status bar shows it, for example
<code>Codeweir&nbsp;#482 · G5 waits on Jake H.</code> A click opens the task. It is read when
the branch changes, never by polling. When you are signed out, the status bar
shows **Codeweir: Sign in** instead.

A branch names a task when it is:

- `codeweir/482-…`, the branch the prompts propose;
- or `#482`, `nx-482`, `feature-482` or `task-482`, not glued to a letter or
  digit before it (the console's own rule).

## Errors

Every failure is shown as the server wrote it. The console's message is shown
verbatim, for example "ai-coder writes the draft automatically when BA story
review is decided.".

## Privacy

- The extension connects only to the Codeweir MCP server you set and the
  console it names for signing in, and only with your own token.
- It reads tasks and, when you ask, creates a task, delegates one, or attaches
  a branch by its name. It never sends your code or your files: your own git
  pushes the branch.
- It has no telemetry.

## License

Apache-2.0, see [LICENSE](https://github.com/Codeweir/codeweir-ide/blob/main/vscode/LICENSE). The license covers this extension's code;
it grants no right to the name or the marks of Codeweir, Inc. Source:
<https://github.com/Codeweir/codeweir-ide/tree/main/vscode>.
