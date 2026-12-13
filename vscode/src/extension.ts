// Codeweir for VS Code: the task panel of the Codeweir IntelliJ plugin, and
// the Codeweir MCP server handed to VS Code's chat. It talks only to your
// organisation's Codeweir MCP server, sends no code, and has no telemetry.

import * as vscode from 'vscode';
import { Actions, CHAT_OPEN } from './vscode/actions';
import { Codeweir, TOKEN_KEY } from './vscode/codeweir';
import { registerMcpProvider } from './vscode/mcpProvider';
import { SignIn } from './vscode/signIn';
import { TaskStatus } from './vscode/statusBar';
import { TasksView } from './vscode/tasksView';
import { TASK_VIEW, TaskView } from './vscode/taskView';

/** What the extension-host tests read; returned only when VS Code runs the extension's tests. */
export interface TestApi {
  taskRows(): Promise<Array<{ label: string; description: string; tooltip: string }>>;
  reloadTasks(): Promise<void>;
  statusText(): string;
  shownTaskId(): number | undefined;
  shownHtml(): string;
  mcpProvided: boolean;
  chatAvailable: boolean;
  /** Whether a usable connection is set (the welcome content shows when it is not). */
  configured(): boolean;
  /** Whether a token is in secret storage, and whether it came from a sign-in. The token itself is never returned. */
  stored(): Promise<{ token: boolean; signedIn: boolean }>;
  /** Replaces the browser opener of Sign In; returns the links it was asked to open. */
  captureOpener(): string[];
  /** The MCP provider's two calls, as VS Code makes them; undefined when the editor has no such API. */
  mcp?: {
    provide(): Promise<Array<{ label: string; uri: string; headers: Record<string, string> }>>;
    resolveFirst(): Promise<{ uri: string; headers: Record<string, string> } | undefined>;
  };
}

export async function activate(context: vscode.ExtensionContext): Promise<TestApi | undefined> {
  const version = String((context.extension?.packageJSON as { version?: unknown } | undefined)?.version ?? 'dev');
  const codeweir = new Codeweir(context, version);
  const tasks = new TasksView(codeweir);
  let actions: Actions | undefined;
  const detail = new TaskView(
    context.extensionUri,
    codeweir,
    () => actions?.chatAvailable === true,
    () => void tasks.reload(),
  );
  actions = new Actions(codeweir, tasks, detail);
  const a = actions;
  const status = new TaskStatus(codeweir);
  const signIn = new SignIn(codeweir);
  context.subscriptions.push(codeweir, tasks, detail, status);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(TASK_VIEW, detail));

  // A row selected in the list is shown in the Task view; the keyboard stays in the list.
  context.subscriptions.push(
    tasks.view.onDidChangeSelection((e) => {
      const row = e.selection[0];
      if (row) void detail.select(row.id, 'keep');
    }),
    codeweir.onDidChangeConnection(() => {
      detail.reset();
      void tasks.reload();
    }),
    codeweir.onDidChangeTask((id) => {
      void tasks.reload();
      if (id === detail.shownId) void detail.refresh();
    }),
  );

  const commands: Record<string, (...args: unknown[]) => unknown> = {
    'codeweir.refresh': () => Promise.all([tasks.reload(), detail.refresh()]),
    'codeweir.newTask': () => a.newTask(),
    'codeweir.filterProject': () => a.filterProject(),
    'codeweir.filterState': () => a.filterState(),
    'codeweir.showTask': (arg) => showTask(arg, tasks, detail),
    'codeweir.implementWithClaude': (arg) => a.implementWithClaude(arg),
    'codeweir.implementWithCopilot': (arg) => a.implementWithCopilot(arg),
    'codeweir.copyPrompt': (arg) => a.copyPrompt(arg),
    'codeweir.delegate': (arg) => a.delegate(arg),
    'codeweir.attachBranch': (arg) => a.attachBranch(arg),
    'codeweir.openInConsole': (arg) => a.openInConsole(arg),
    'codeweir.testConnection': () => a.testConnection(),
    'codeweir.signIn': () => signIn.run(),
    'codeweir.setToken': () => a.setToken(),
    'codeweir.signOut': () => a.signOut(),
    'codeweir.openSettings': () => a.openSettings(),
  };
  for (const [id, run] of Object.entries(commands)) context.subscriptions.push(vscode.commands.registerCommand(id, run));

  // Newer editors only: the MCP provider (VS Code 1.101+) and the chat to open with a prompt.
  const mcp = registerMcpProvider(codeweir);
  if (mcp) context.subscriptions.push(mcp.disposable);
  a.mcpProvided = mcp !== undefined;
  a.chatAvailable = (await vscode.commands.getCommands(true)).includes(CHAT_OPEN);
  await vscode.commands.executeCommand('setContext', 'codeweir.chatAvailable', a.chatAvailable);

  await codeweir.ready;
  void tasks.reload();
  void status.start();

  if (context.extensionMode !== vscode.ExtensionMode.Test) return undefined;
  return {
    async taskRows() {
      return tasks.getChildren().map((row) => {
        const item = tasks.getTreeItem(row);
        return { label: String(item.label), description: String(item.description ?? ''), tooltip: String(item.tooltip ?? '') };
      });
    },
    reloadTasks: () => tasks.reload(),
    statusText: () => status.text,
    shownTaskId: () => detail.task?.id,
    shownHtml: () => detail.html,
    mcpProvided: a.mcpProvided,
    chatAvailable: a.chatAvailable,
    configured: () => codeweir.configured,
    async stored() {
      return { token: (await context.secrets.get(TOKEN_KEY)) !== undefined, signedIn: codeweir.signInRecord() !== undefined };
    },
    captureOpener() {
      const opened: string[] = [];
      signIn.opener = async (url) => {
        opened.push(url);
        return true;
      };
      return opened;
    },
    mcp: mcp && {
      async provide() {
        const defs = (await mcp.provider.provideMcpServerDefinitions(new vscode.CancellationTokenSource().token)) ?? [];
        return defs.map((d) => ({ label: d.label, uri: d.uri.toString(), headers: { ...d.headers } }));
      },
      async resolveFirst() {
        const token = new vscode.CancellationTokenSource().token;
        const [first] = (await mcp.provider.provideMcpServerDefinitions(token)) ?? [];
        const resolved = first && (await mcp.provider.resolveMcpServerDefinition?.(first, token));
        return resolved ? { uri: resolved.uri.toString(), headers: { ...resolved.headers } } : undefined;
      },
    },
  };
}

/** The status bar's click, or "Codeweir: Show Task…" from the palette, which asks for the id. */
async function showTask(arg: unknown, tasks: TasksView, detail: TaskView): Promise<void> {
  let id = typeof arg === 'number' ? arg : undefined;
  if (id === undefined) {
    const typed = await vscode.window.showInputBox({
      title: 'Codeweir: Show Task…',
      prompt: 'The task id, for example 482',
      validateInput: (v) => (/^#?\d{1,9}$/.test(v.trim()) ? undefined : 'A task id is a number.'),
    });
    if (typed === undefined) return;
    id = Number.parseInt(typed.trim().replace(/^#/, ''), 10);
  }
  const row = tasks.row(id);
  if (row) {
    try {
      await tasks.view.reveal(row, { select: true, focus: false });
    } catch {
      // The tree may be hidden; the Task view still shows the task.
    }
  }
  await detail.select(id);
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}

