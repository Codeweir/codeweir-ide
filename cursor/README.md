# Codeweir for Cursor

The same workflow as the Claude Code plugin, for Cursor's agent. Codeweir
supplies the task, its stories and acceptance criteria, the regulatory
obligations that apply to it, and the project's conventions. Cursor and you write the code on your own branch, and your git
pushes it. Codeweir links the branch to the task as a Draft MR, and its gates
decide. Codeweir never pushes your code or writes your files. The diff you
send for the self-review (`review_changes`) has its secrets masked, is read
by Codeweir's reviewer model through your Codeweir server's model gateway, and
is stored on that server with the review.

Two files:

| file | goes to | what it is |
|---|---|---|
| `mcp.json.example` | `~/.cursor/mcp.json` (all projects) or `<repo>/.cursor/mcp.json` (one project) | connects Cursor to the Codeweir MCP server |
| `rules/codeweir.mdc` | `<repo>/.cursor/rules/codeweir.mdc` | tells the agent how to work on a Codeweir task |

Neither file contains a secret, so both can be committed for the team.
Nobody issues you a token: you sign in in the browser with your own Codeweir
account (step 3).

## 1. Set your address

Your company's Codeweir address: if you open Codeweir at
`yourcompany.cloud.codeweir.com`, it is
`https://mcp-yourcompany.cloud.codeweir.com/mcp`. On your own server, your
admin gives you the address, such as `https://mcp.example.com/mcp`. Always
use `https://`. Either:

- **In one repository:** `npx codeweir init --cursor --address yourcompany`
  writes `<repo>/.cursor/mcp.json` with the address in it; or
- **For all projects:** copy `mcp.json.example` to `~/.cursor/mcp.json` (or
  merge its `codeweir` entry into the file you have) and put the address in
  your shell profile (`~/.zshrc`, `~/.bashrc`):

  ```sh
  export CODEWEIR_MCP_URL="https://mcp-yourcompany.cloud.codeweir.com/mcp"   # your company's address
  ```

  `mcp.json.example` reads it with Cursor's `${env:NAME}` syntax, which
  Cursor expands in `url` (Cursor docs, "MCP", "Config interpolation"). If
  Cursor does not see the variable, quit it and start it from that shell with
  `cursor .`, or write the address in place of `${env:CODEWEIR_MCP_URL}`.

## 2. Install the rule

```sh
# in each repository you work on
mkdir -p <repo>/.cursor/rules
cp rules/codeweir.mdc <repo>/.cursor/rules/
```

## 3. Sign in

The first time Cursor connects, the Codeweir server asks it to sign in, and
Cursor opens your browser to your Codeweir console. Sign in there if it asks,
check what Cursor will be able to do, and press **Allow**. If the browser
does not open, sign in to `codeweir` in the MCP section of Cursor's settings.

**Check it works:** open Cursor Settings and find the MCP section (its name
varies between Cursor versions). `codeweir` must be listed as connected, with
tools such as `list_tasks`, `get_task` and `attach_draft`.
`npx codeweir doctor` checks the sign-in from a terminal and names the
console you sign in to.

**What your sign-in can do.** Everyone can read. Creating tasks, attaching
drafts and delegating to ai-coder need a console role that can create tasks.
A role changed later takes effect the next time you sign in. The sign-in
lasts 90 days; then Cursor asks you to sign in again. You can disconnect it at
any time under **Connected editors** on your own page in the console.

## Use it

Cursor has no plugin commands. Ask the agent in plain words. The rule loads
when the request is about a Codeweir task. Mention `@codeweir` to force it.

- "List my Codeweir tasks" / "List open Codeweir tasks in payments-api"
- "Show Codeweir task 482"
- "Implement Codeweir task 482", or "… only story 2"
- "Attach my current branch to Codeweir task 482"
- "Delegate Codeweir task 482 to ai-coder: use the existing refund service"
- "Create a Codeweir task in payments-api: merchants need partial refunds"

For an implementation, the agent reads the task and the conventions, creates
`codeweir/<id>-<slug>` from the target branch, implements, runs the tests,
commits, has Codeweir's reviewer check the diff (`review_changes`, a minute or
two) and fixes what it finds, **asks you before `git push`**, and then
attaches the branch.

## Regulations

A client can enable the regulations it must follow: GDPR, HIPAA, SOC 2, PCI
DSS, a regulation it uploaded, and others. A task then carries
**obligations**, each with a tag such as `[gdpr:Art. 32(1)(b)]`, a title and
an acceptance criterion.

- The agent treats each obligation's acceptance criterion like a story's,
  and names the code and the test that meet it.
- Its self-review fixes the critical, blocker and major findings and every
  compliance flag, in at most two rounds. It shows you what is left, the
  minor findings, and **every PCI and compliance flag, fixed or not**.
- The Draft MR gets one line on each obligation:
  `Compliance: [tag] addressed in <file>; [tag] not addressed — <why>`.

The compliance officer decides, at G10 in the console, which obligations
apply and what a flag means for the task. The agent never says a regulation
is met.

## Who decides what

- **Codeweir, and the people on its gates in the console:** whether the task
  goes ahead (G1), the stories and acceptance criteria (G2), the regulatory
  obligations (G10), the conventions, the risk and gates, who reviews, and
  whether the change is approved.
- **You:** how to implement it and how the code meets each obligation, the
  branch and commits, whether and when to push, when to attach, and whether
  to write it yourself or hand it to ai-coder.

The rule tells the agent never to push to the target branch, never to
force-push, never to push without asking, and never to say a change is
approved. A rule is guidance to the model, not a lock. Keep Cursor asking
before it runs terminal commands and MCP tools, so that `git push` and the
three tools that change state (`create_task`, `delegate_task`,
`attach_draft`) always reach you first.

Before it attaches a branch, Codeweir scans the branch's changes for secrets.
A critical hit blocks the attach, but by then the branch is already in
GitLab. Keep secrets out of commits before you push.

## For CI

Where no browser can open, use a token instead. An admin issues it on the
**Users** page of the Codeweir console, and ticks **"Create tasks and attach
drafts"** for `tasks.write`. Give the entry a header, and set
`CODEWEIR_MCP_TOKEN` in that environment:

```json
"headers": { "Authorization": "Bearer ${env:CODEWEIR_MCP_TOKEN}" }
```

The token is shown once; treat it like a password.

## Troubleshooting

| you see | it means |
|---|---|
| `codeweir` asks you to sign in, or HTTP 401 | you have not signed in yet, or the sign-in ended (after 90 days, or it was disconnected in the console). Sign in again from the MCP section of Cursor's settings |
| `codeweir` not connected | the address is wrong or not set in Cursor's environment. Start Cursor from the shell that has `CODEWEIR_MCP_URL`, or run `npx codeweir doctor` to see which step fails |
| "Your Codeweir token can read but not change tasks" | your console role cannot create tasks. Ask an admin for a role that can, then sign in again. With a CI token, the admin issues one with "Create tasks and attach drafts" |
| "The Codeweir console is unreachable" | the MCP server is up but the console behind it is not. Try later, or tell your admin |
