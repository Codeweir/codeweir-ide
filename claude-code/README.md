# Codeweir for Claude Code

Take a task from Codeweir, implement it with Claude Code on your own branch, and
attach the branch to the task as a Draft merge request. Codeweir's gates then
review it.

- **Codeweir supplies what to build:** the task, its stories and acceptance
  criteria, the regulatory obligations that apply to it, the project's
  conventions, and the knowledge vault.
- **Claude Code and you write the code.** Your own git pushes it. Codeweir
  never pushes your code or writes your files. The diff you send for the
  self-review (`review_changes`) has its secrets masked, is read by Codeweir's
  reviewer model through your Codeweir server's model gateway, and is stored
  on that server with the review.
- **Codeweir's gates decide.** The plugin cannot approve anything.

This folder is the Claude Code plugin. The marketplace that lists it is
`.claude-plugin/marketplace.json` at the repository's root. The same
workflow exists for OpenAI Codex, Cursor and IntelliJ: see the
[repository's README](../README.md).

Or, if you prefer, ask Codeweir's ai-coder to write the draft on the server
(`/codeweir:delegate`).

## What you need

- Claude Code 2.1.284 or later. This plugin was checked against 2.1.284.
- A local clone of the project's repository, with permission to push
  branches.
- Your Codeweir account (the one you sign in to the console with) and your
  company's Codeweir address. Nobody issues you a token: you sign in in the
  browser (step 3).

## 1. Set your address

Put this in your shell profile (`~/.zshrc`, `~/.bashrc`). It is not a secret:

```sh
export CODEWEIR_MCP_URL="https://mcp-yourcompany.cloud.codeweir.com/mcp"   # your company's address
```

If you open Codeweir at `yourcompany.cloud.codeweir.com`, your address is
`https://mcp-yourcompany.cloud.codeweir.com/mcp`. On your own server, your
admin gives you the address, such as `https://mcp.example.com/mcp`. Start
`claude` from a shell that has the variable; the plugin reads it when Claude
Code starts. Always use `https://`.

Without the plugin, `npx codeweir init --address yourcompany` writes the
server into the repository's `.mcp.json` instead: you get the tools, but not
this plugin's commands. Use one or the other, so that Claude does not see
every tool twice.

## 2. Install

**From the marketplace** (inside Claude Code):

```
/plugin marketplace add Codeweir/codeweir-ide
/plugin install codeweir@codeweir
```

The plugin is published at <https://github.com/Codeweir/codeweir-ide>. A local
clone works as a marketplace too, for example inside a network that cannot
reach GitHub:

```
/plugin marketplace add /path/to/codeweir-ide
/plugin install codeweir@codeweir
```

The same works from a terminal: `claude plugin marketplace add …`, then
`claude plugin install codeweir@codeweir`.

**For one session only**, without installing:

```sh
claude --plugin-dir /path/to/codeweir-ide/claude-code
```

## 3. Sign in

The first time, Claude Code shows that the Codeweir server needs you to sign
in. Inside Claude Code, run `/mcp`, choose the `codeweir` server, and sign in.
Your browser opens your Codeweir console: sign in there if it asks, check
what Claude Code will be able to do, and press **Allow**. If the browser does
not open, copy the address Claude Code shows into it.

**Check it works:**

```sh
claude mcp list
```

The list must contain a line like this:

```
plugin:codeweir:codeweir: https://mcp-yourcompany.cloud.codeweir.com/mcp (HTTP) - ✔ Connected
```

Before you sign in, the same line ends with `! Needs authentication`. Inside
Claude Code, `/mcp` shows the same. `npx codeweir doctor` checks the sign-in
from a terminal and names the console you sign in to.

**What your sign-in can do.** Everyone can read: list tasks, read a task,
read conventions, search the vault. Creating tasks, attaching drafts and
delegating to ai-coder need a console role that can create tasks. A role
changed later takes effect the next time you sign in.

**How long it lasts.** 90 days. Then Claude Code shows `! Needs authentication`
again, and you sign in the same way. You can disconnect it at any time under
**Connected editors** on your own page in the console; to sign out on this
machine, use **Clear authentication** in the `/mcp` menu.

If you already added the Codeweir bridge (`codeweir-mcp-bridge`) for the same
server by hand, remove one of the two, so that Claude does not see every
tool twice.

## Commands

| command | what it does | changes anything? |
|---|---|---|
| `/codeweir:tasks [project]` | Lists open tasks: risk, status, which gate waits on whom, and the draft MR. Say "mine", "needs draft" or "all" for other lists. | no |
| `/codeweir:task <id>` | Shows one task: its gates, its stories with their acceptance criteria, its regulatory obligations, the draft, and what can be done now. | no |
| `/codeweir:implement <id> [story <n>] [extra instructions]` | Reads the task and the project's conventions, searches the code and the vault, and creates `codeweir/<id>-<slug>` from the target branch. Then it implements, runs the tests, commits, has Codeweir's reviewer check the diff and fixes what it finds, **asks you before pushing**, and attaches the branch as a Draft MR. | your branch; a Draft MR |
| `/codeweir:delegate <id> [note]` | Asks Codeweir's ai-coder to write the draft on the server. It takes 2 to 5 minutes. Your note goes to ai-coder. | queues ai-coder |
| `/codeweir:new <project> <request>` | Creates a new task. It goes through intake and G1 (PO approval) before anyone writes code. It checks for an existing open task first. | a new task |
| `/codeweir:attach <id> [branch]` | Has Codeweir's reviewer check the branch (by default the current one), then attaches it to the task as a Draft MR. It asks before changing your code and before pushing. `!12` instead of a branch links an existing MR, without a review. | a Draft MR |

You do not need a command to start. Saying "implement Codeweir task 482" also
works, through the plugin's `codeweir-task` skill. Claude cannot run `new`,
`delegate`, `attach` or `implement` on its own. Only you can type them.

## Regulations

A client can enable the regulations it must follow: GDPR, HIPAA, SOC 2, PCI
DSS, a regulation it uploaded, and others. A task then carries
**obligations**. Each has a tag such as `[gdpr:Art. 32(1)(b)]`, a title, and
an acceptance criterion.

**What you see:**
- `/codeweir:task` lists the obligations under **Regulations**, with the gaps
  (obligations no story covers) and G10's state.
- `/codeweir:implement` treats each obligation's acceptance criterion like a
  story's. It names the code and the test that meet it, and writes the test
  when there is none.
- **Before pushing, it runs a self-review.** Codeweir's reviewer reads the diff
  against the project and its regulations, which takes a minute or two.
  Claude fixes the critical,
  blocker and major findings and every compliance flag, in at most two
  rounds. Then it shows you what it fixed, what is left and why, the minor
  findings, and **every PCI and compliance flag, fixed or not**.
- The Draft MR gets one line on each obligation, for example
  `Compliance: [gdpr:Art. 32(1)(b)] addressed in src/export/Encrypt.java; [gdpr:Art. 30] not addressed — <why>`.
  When Codeweir opens the MR, the line goes under "Compliance" in its
  description. Either way, the console counts it as evidence for each
  obligation it names.

**What the compliance officer decides, at G10 in the console:** which
obligations apply to the task (accepted, edited or removed), and what a PCI
or compliance flag means for it. Until G10 is approved, the obligations are
proposals and can change. Claude never says a regulation is met, and never
hides a flag.

## Who decides what

| Codeweir, and the people on its gates in the console | You |
|---|---|
| Whether the task goes ahead (G1) | How to implement it |
| The stories and their acceptance criteria (G2) | The branch, the commits and their messages |
| The regulatory obligations, and what a flag means for the task (G10) | How the code meets each obligation |
| The project's conventions | Whether and when to push. Claude asks every time |
| The risk, and which gates the task passes | When to attach the branch |
| Who reviews the code, and whether it is approved | Whether to write it yourself or hand it to ai-coder |

`attach_draft` only opens or links a Draft MR. Codeweir uses the project's own
GitLab credential for that, so your sign-in never touches GitLab. The review
gate then waits on the people who hold it. Later pushes to the same branch
update the same MR, so you do not need to attach again.

## What the plugin never does

- Commit to, push to or attach the target branch.
- Force-push, or rewrite history that is already pushed.
- Push without asking you first.
- Say that a change is approved. It tells you which gate waits, and on whom.
- Say that a regulation is met, or hide a PCI or compliance flag from you.
- Merge an MR or take it out of Draft.
- Write a draft itself while ai-coder is writing one for the same task.
- Create a task that already exists.

Before it attaches a branch, Codeweir scans the branch's changes for secrets. A
critical hit blocks the attach, but by then the branch is already in GitLab.
Keep secrets out of commits before you push.

## Permissions

The read-only tools are pre-approved inside the commands that use them:
`list_tasks`, `get_task`, `get_conventions`, `ask_vault`, `search_code`,
`search_vault`, `get_document`, `review_changes` and `get_status` (the
self-review), and read-only git (`status`, `log`, `diff`, `fetch`, …). `create_task`, `delegate_task` and `attach_draft` always ask
for permission, and so do file edits and `git push`, unless you have allowed
them yourself.

## For CI

Where no browser can open (CI, `claude -p` on a server), use a token instead.
An admin issues it on the **Users** page of the Codeweir console, and ticks
**"Create tasks and attach drafts"** for `tasks.write`. Give the server a
header in the MCP config your CI uses, and set `CODEWEIR_MCP_TOKEN` there:

```json
{
  "mcpServers": {
    "codeweir": {
      "type": "http",
      "url": "${CODEWEIR_MCP_URL}",
      "headers": { "Authorization": "Bearer ${CODEWEIR_MCP_TOKEN}" }
    }
  }
}
```

With a header configured, Claude Code sends it and does not sign in in the
browser. The token is shown once; treat it like a password.

## Troubleshooting

| you see | it means |
|---|---|
| `Missing environment variables: CODEWEIR_MCP_URL` | `CODEWEIR_MCP_URL` is not set in the shell that started `claude`. |
| `! Needs authentication` | You have not signed in yet, or the sign-in ended (after 90 days, or it was disconnected in the console). Run `/mcp`, choose `codeweir`, and sign in. |
| The sign-in fails, or the browser shows an error | Run `npx codeweir doctor` with the same address: it says which step fails. |
| "Your Codeweir token can read but not change tasks" | Your console role cannot create tasks. Ask an admin for a role that can, then sign in again (`/mcp`, **Clear authentication**, sign in). With a CI token, the admin issues one with "Create tasks and attach drafts". |
| `Server rejected the configured Authorization header (HTTP 401)` | Only with a token header (For CI): the token is wrong, expired or revoked, **or `CODEWEIR_MCP_TOKEN` is not set**. Claude Code does not report a missing token variable: it sends the placeholder text instead. Check `echo $CODEWEIR_MCP_TOKEN`. |
| "The Codeweir console is unreachable" | The MCP server is up but the console behind it is not. Try again later, or tell your admin. |
| `draft_open` when attaching | The task already has an open draft. The message says which branch to continue on, or close that MR in GitLab first. |
| `summary_too_long` when attaching | The compliance summary is over 4000 characters. Claude shortens it, keeps every tag, and attaches again. |
