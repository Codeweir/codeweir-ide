import * as vscode from 'vscode';
import { mcpUrl } from '../core/address';
import { userMessage } from '../core/errors';
import { findExecutable } from '../core/executableLookup';
import { TASK_FILTERS, TaskDetail, TaskRow } from '../core/model';
import { claudeCommand, forAssistant, reviewCard } from '../core/prompts';
import { isWebUrl, NO_CONSOLE_URL, refusal } from '../core/taskHtml';
import { ADDRESS, Codeweir } from './codeweir';
import { currentRepository, gitApi, pushState, PushState, Repository } from './git';
import { openSettings, openUrl, showError } from './notify';
import { ALL_PROJECTS, TasksView } from './tasksView';
import { TaskView } from './taskView';

export const CLAUDE_CODE_INSTALL = 'https://code.claude.com/docs/en/setup';
export const CHAT_OPEN = 'workbench.action.chat.open';
const MAX_REQUEST = 8000;
const PUSH_WAIT_MS = 120_000;
const PUSH_CHECK_MS = 2_000;

export class Actions {
  /** Whether VS Code's chat can be opened with a prompt; set once at activation. */
  chatAvailable = false;
  /** Whether the MCP provider is registered (VS Code 1.101 and later). */
  mcpProvided = false;

  constructor(
    private readonly codeweir: Codeweir,
    private readonly tasks: TasksView,
    private readonly detail: TaskView,
  ) {}

  /**
   * The task an action acts on: the tree row it was invoked on, else the task
   * in the Task view. A row is first shown in the Task view, so the action
   * reads its stories, its `can` and its draft as the console says now.
   */
  private async target(arg: unknown): Promise<TaskDetail | undefined> {
    const id = taskIdOf(arg);
    if (id !== undefined && id !== this.detail.task?.id) {
      await this.detail.select(id);
      if (this.detail.task?.id !== id) {
        void vscode.window.showWarningMessage(`Codeweir could not load #${id}; the Task view says why.`);
        return undefined;
      }
    }
    const task = this.detail.task;
    if (!task) void vscode.window.showInformationMessage('Select a task in the Codeweir Tasks view first.');
    return task;
  }

  /** A greyed action, run anyway from a menu: the console's reason, and nothing else happens. */
  private refused(what: string, task: TaskDetail, check: { ok: boolean; reason?: string; message?: string }): boolean {
    const why = refusal(check);
    if (why === undefined) return false;
    void vscode.window.showWarningMessage(`${what} #${task.id}: ${why}`);
    return true;
  }

  async implementWithClaude(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (!task) return;
    if (findExecutable('claude', process.env.PATH, process.platform === 'win32', process.env.PATHEXT) === undefined) {
      const choice = await vscode.window.showWarningMessage(
        'Claude Code is not on PATH: the editor cannot find the claude command. Install Claude Code, or copy the prompt for another assistant.',
        'Install Claude Code',
        'Copy Prompt',
      );
      if (choice === 'Install Claude Code') openUrl(CLAUDE_CODE_INSTALL);
      else if (choice === 'Copy Prompt') await this.copy(task);
      return;
    }
    const folder = workspaceFolder();
    const terminal = vscode.window.createTerminal({ name: `Codeweir #${task.id}`, cwd: folder });
    terminal.show();
    terminal.sendText(claudeCommand(task.id));
  }

  async implementWithCopilot(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (!task) return;
    if (!this.chatAvailable) {
      void vscode.window.showWarningMessage('This editor has no chat to open. Copy Prompt gives the same prompt for another assistant.');
      return;
    }
    // isPartialQuery puts the prompt in the chat's input for the developer to send; agent mode can call MCP tools.
    await vscode.commands.executeCommand(CHAT_OPEN, { query: forAssistant(task), isPartialQuery: true, mode: 'agent' });
    if (!this.mcpProvided) {
      void vscode.window.showInformationMessage(
        "The prompt is in the chat. The chat reaches Codeweir through its MCP server, and this editor cannot take it from the extension: add the server to the editor's own MCP settings.",
      );
    }
  }

  async copyPrompt(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (task) await this.copy(task);
  }

  private async copy(task: TaskDetail): Promise<void> {
    await vscode.env.clipboard.writeText(forAssistant(task));
    void vscode.window.showInformationMessage(
      `Prompt for #${task.id} copied. Paste it into Copilot or another assistant. The assistant needs the Codeweir MCP server in its MCP settings.`,
    );
  }

  /** delegate_task, after a confirmation, with an optional note for ai-coder. */
  async delegate(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (!task || this.refused('Let Codeweir write', task, task.canDelegate)) return;
    const go = 'Let Codeweir Write It';
    const withNote = 'Add a Note…';
    const choice = await vscode.window.showInformationMessage(
      `Let Codeweir write #${task.id}?`,
      { modal: true, detail: "Codeweir's ai-coder writes the draft on the server; it usually takes 2–5 minutes. Do not also write it yourself." },
      go,
      withNote,
    );
    if (choice === undefined) return;
    let note: string | undefined;
    if (choice === withNote) {
      note = await vscode.window.showInputBox({
        title: `Let Codeweir Write #${task.id}`,
        prompt: 'A note for ai-coder (optional)',
        ignoreFocusOut: true,
      });
      if (note === undefined) return;
    }
    try {
      const answer = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Asking Codeweir to write #${task.id}…` },
        async () => (await this.codeweir.api()).delegateTask(task.id, note),
      );
      void vscode.window.showInformationMessage(`Codeweir is writing #${task.id}. ${answer.next ?? 'ai-coder is writing the draft.'}`);
      this.codeweir.fireTaskChanged(task.id);
    } catch (error) {
      await showError(`Let Codeweir write #${task.id}`, error);
    }
  }

  /**
   * The current branch becomes the task's Draft MR through attach_draft.
   * Codeweir links what GitLab has, so an unpushed branch (no upstream, or
   * commits ahead) is offered "Push First…", which runs VS Code's own push and
   * attaches once the push has landed: checked every 2 s for up to 2 minutes.
   */
  async attachBranch(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (!task || this.refused('Attach to', task, task.canAttach)) return;
    const title = `Attach to #${task.id}`;
    const git = await gitApi();
    const repo = git ? currentRepository(git) : undefined;
    if (!repo) {
      void vscode.window.showWarningMessage(`${title}: this workspace has no Git repository (or the Git extension is off).`);
      return;
    }
    const branch = repo.state.HEAD?.name;
    if (!branch) {
      void vscode.window.showWarningMessage(`${title}: HEAD is detached. Check out the branch you want to attach.`);
      return;
    }
    const state = await pushState(repo);
    if (state.kind !== 'pushed' && !(await this.pushFirst(task, repo, branch, state))) return;
    try {
      const a = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Attaching ${branch} to #${task.id}…` },
        async () => (await this.codeweir.api()).attachDraft(task.id, branch),
      );
      const mr = a.mrIid !== undefined ? `!${a.mrIid}` : 'The draft';
      const headline =
        a.result === 'opened'
          ? `Draft ${mr} opened for #${task.id}.`
          : a.result === 'already_attached'
            ? `${mr} was already attached to #${task.id}.`
            : `Draft ${mr} linked to #${task.id}.`;
      const text = a.next ?? (a.reviewGate ? reviewCard(a.reviewGate) : '');
      this.codeweir.fireTaskChanged(task.id);
      const open = isWebUrl(a.webUrl) ? ['Open the Draft'] : [];
      const choice = await vscode.window.showInformationMessage(`${headline} ${text}`.trim(), ...open);
      if (choice === 'Open the Draft') openUrl(a.webUrl);
    } catch (error) {
      await showError(title, error);
    }
  }

  /** True once the branch is pushed. */
  private async pushFirst(task: TaskDetail, repo: Repository, branch: string, state: PushState): Promise<boolean> {
    const why =
      state.kind === 'ahead'
        ? `${branch} has ${state.commits} commit(s) that are not pushed to ${state.upstream}.`
        : `${branch} has not been pushed: it has no upstream branch.`;
    const push = 'Push First…';
    const choice = await vscode.window.showWarningMessage(
      `Attach to #${task.id}`,
      { modal: true, detail: `${why}\n\nCodeweir attaches what GitLab has, so push the branch first.` },
      push,
    );
    if (choice !== push) return false;
    try {
      // VS Code's own push: it offers to publish a branch with no upstream.
      await vscode.commands.executeCommand('git.push', repo.rootUri);
    } catch (error) {
      void vscode.window.showErrorMessage(`Attach to #${task.id}: the push failed. ${userMessage(error)}`);
      return false;
    }
    const pushed = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Waiting for ${branch} to be pushed…`, cancellable: true },
      async (_progress, cancel) => {
        const deadline = Date.now() + PUSH_WAIT_MS;
        for (;;) {
          if ((await pushState(repo)).kind === 'pushed') return true;
          if (cancel.isCancellationRequested || Date.now() >= deadline) return false;
          await new Promise((r) => setTimeout(r, PUSH_CHECK_MS));
        }
      },
    );
    if (!pushed) void vscode.window.showWarningMessage(`Attach to #${task.id}: ${branch} is still not pushed. Attach it once the push has finished.`);
    return pushed;
  }

  async openInConsole(arg?: unknown): Promise<void> {
    const task = await this.target(arg);
    if (!task) return;
    if (!isWebUrl(task.url)) {
      void vscode.window.showWarningMessage(`Open #${task.id} in the console: ${NO_CONSOLE_URL}`);
      return;
    }
    openUrl(task.url);
  }

  /** A project and a request, sent to create_task. The task then goes through intake and G1. */
  async newTask(): Promise<void> {
    const preselected = this.tasks.project ?? this.detail.task?.project?.name;
    const project = await pickProject(this.tasks.projects, preselected);
    if (project === undefined) return;
    const request = await vscode.window.showInputBox({
      title: `New Codeweir Task in ${project}`,
      prompt: 'What the business needs, in plain words. Intake sets the risk and the gates; G1 (PO approval) comes before any code.',
      ignoreFocusOut: true,
      validateInput: (v) => {
        const r = v.trim();
        if (r === '') return 'Describe the request.';
        if (r.length > MAX_REQUEST) return `The request is ${r.length} characters; the console takes at most ${MAX_REQUEST}.`;
        return undefined;
      },
    });
    if (request === undefined || request.trim() === '') return;
    try {
      const created = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Creating the Codeweir task…' },
        async () => (await this.codeweir.api()).createTask(project, request.trim()),
      );
      this.codeweir.fireTaskChanged(created.id);
      void this.detail.select(created.id);
      const open = isWebUrl(created.url) ? ['Open in Console'] : [];
      const choice = await vscode.window.showInformationMessage(`Task #${created.id} created. ${created.next ?? ''}`.trim(), ...open);
      if (choice === 'Open in Console') openUrl(created.url);
    } catch (error) {
      await showError('New Codeweir task', error);
    }
  }

  async filterProject(): Promise<void> {
    const items: vscode.QuickPickItem[] = [ALL_PROJECTS, ...this.tasks.projects].map((label) => ({
      label,
      description: (label === ALL_PROJECTS ? this.tasks.project === undefined : label === this.tasks.project) ? 'current' : undefined,
    }));
    const pick = await vscode.window.showQuickPick(items, {
      title: 'Codeweir: Project Filter',
      placeHolder: 'The projects of the tasks seen so far',
    });
    if (!pick) return;
    await this.tasks.setFilters(this.tasks.filter, pick.label === ALL_PROJECTS ? undefined : pick.label);
  }

  async filterState(): Promise<void> {
    const pick = await vscode.window.showQuickPick(
      TASK_FILTERS.map((f) => ({ label: f.label, description: f.wire === this.tasks.filter.wire ? 'current' : undefined, filter: f })),
      { title: 'Codeweir: State Filter' },
    );
    if (!pick) return;
    await this.tasks.setFilters(pick.filter, this.tasks.project);
  }

  /** initialize, then tools/list. Returns the text it shows, for the tests. */
  async testConnection(): Promise<string> {
    try {
      const api = this.codeweir.client(await this.codeweir.connection());
      const server = await api.server();
      const tools = await api.toolNames();
      const text = `Codeweir: connected to ${`${server.name} ${server.version}`.trim()} · ${tools.length} tools`;
      void vscode.window.showInformationMessage(text);
      return text;
    } catch (error) {
      void showError('Codeweir: Test Connection', error);
      return `Codeweir: ${userMessage(error)}`;
    }
  }

  /**
   * For CI and advanced use: stores a token an admin issued in secret
   * storage; asks for the address first when none is set. People sign in.
   */
  async setToken(): Promise<void> {
    if (this.codeweir.address() === '') {
      const address = await vscode.window.showInputBox({
        title: 'Codeweir: Set Token… (1/2)',
        prompt: "Your Codeweir console's address, for example acme.cloud.codeweir.com, or the MCP URL your admin gave you.",
        value: process.env.CODEWEIR_MCP_URL ?? '',
        ignoreFocusOut: true,
        validateInput: (v) => (mcpUrl(v) === undefined ? 'Not a web address.' : undefined),
      });
      if (address === undefined) return;
      await vscode.workspace.getConfiguration().update(ADDRESS, address.trim(), vscode.ConfigurationTarget.Global);
    }
    const token = await vscode.window.showInputBox({
      title: 'Codeweir: Set Token…',
      prompt: "Your token, issued on your Codeweir console's Users page. It is kept in the editor's secret storage, never in settings.",
      placeHolder: 'nxm_…',
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim() === '' ? 'Paste the token.' : undefined),
    });
    if (token === undefined || token.trim() === '') return;
    await this.codeweir.storeToken(token);
    const test = 'Test Connection';
    const choice = await vscode.window.showInformationMessage("The Codeweir token is stored in the editor's secret storage.", test);
    if (choice === test) await vscode.commands.executeCommand('codeweir.testConnection');
  }

  /** A signed-in token is revoked at the console (best effort, 5 s), then deleted. Returns what it showed, for the tests. */
  async signOut(): Promise<string> {
    const outcome = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Signing out of Codeweir…' },
      () => this.codeweir.signOut(),
    );
    const text = {
      revoked: 'Signed out of Codeweir. The console has revoked the sign-in.',
      not_revoked:
        'Signed out of Codeweir. The console could not be reached to revoke the sign-in: disconnect VS Code under Connected editors on your page in the console.',
      deleted: "The Codeweir token is deleted from the editor's secret storage.",
      none: 'You are not signed in to Codeweir.',
    }[outcome];
    void vscode.window.showInformationMessage(text);
    return text;
  }

  openSettings(): Thenable<unknown> {
    return openSettings();
  }
}

/** A tree row (from the context menu), a task id (status bar), or nothing (the command palette). */
export function taskIdOf(arg: unknown): number | undefined {
  if (typeof arg === 'number' && Number.isInteger(arg) && arg > 0) return arg;
  if (typeof arg === 'object' && arg !== null && typeof (arg as TaskRow).id === 'number') return (arg as TaskRow).id;
  return undefined;
}

function workspaceFolder(): string | undefined {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const folder = (uri && vscode.workspace.getWorkspaceFolder(uri)) ?? vscode.workspace.workspaceFolders?.[0];
  return folder && folder.uri.scheme === 'file' ? folder.uri.fsPath : undefined;
}

/** The known projects, plus whatever name is typed: the console's project name. */
function pickProject(projects: string[], preselected: string | undefined): Promise<string | undefined> {
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick();
    qp.title = 'New Codeweir Task';
    qp.placeholder = "The console's project name, for example payments-api";
    qp.ignoreFocusOut = true;
    const known = projects.map((label) => ({ label }));
    const refresh = () => {
      const typed = qp.value.trim();
      const exact = projects.some((p) => p.toLowerCase() === typed.toLowerCase());
      qp.items = typed !== '' && !exact ? [{ label: typed, description: 'use this name' }, ...known] : known;
    };
    refresh();
    if (preselected !== undefined) qp.value = preselected;
    refresh();
    let done = false;
    qp.onDidChangeValue(refresh);
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0]?.label ?? qp.value.trim();
      if (picked === '') return;
      done = true;
      resolve(picked);
      qp.hide();
    });
    qp.onDidHide(() => {
      if (!done) resolve(undefined);
      qp.dispose();
    });
    qp.show();
  });
}

