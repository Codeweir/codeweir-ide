import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { userMessage } from '../core/errors';
import { TaskDetail } from '../core/model';
import { esc, isWebUrl, message, render } from '../core/taskHtml';
import { Codeweir } from './codeweir';
import { openUrl } from './notify';

export const TASK_VIEW = 'codeweir.task';
const REFRESH_MS = 30_000;

/** The buttons the view's script may run, by the name it sends. */
const COMMANDS = new Set(['implementWithClaude', 'implementWithCopilot', 'copyPrompt', 'delegate', 'attachBranch', 'openInConsole']);

/**
 * The Task view: `get_task` for the selected task. The selected task
 * refreshes every 30 s while the view is visible; nothing polls while it is
 * hidden. The page is set once; each render is sent to its script, which
 * puts the HTML (escaped by taskHtml) in place and runs the buttons.
 */
export class TaskView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view?: vscode.WebviewView;
  private selectedId?: number;
  private taskCall = 0;
  private timer?: ReturnType<typeof setInterval>;
  private content = message('Select a task to see its stories, gates and draft.');
  private readonly disposables: vscode.Disposable[] = [];

  /** The task on screen, once get_task answered. The task actions act on it. */
  task?: TaskDetail;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly codeweir: Codeweir,
    private readonly chatAvailable: () => boolean,
    /** Called when the view becomes visible again: the list and the task are refreshed. */
    private readonly onShown: () => void,
  ) {}

  get shownId(): number | undefined {
    return this.selectedId;
  }

  /** The HTML on screen, for the extension-host tests. */
  get html(): string {
    return this.content;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, enableCommandUris: false, localResourceRoots: [media] };
    view.webview.html = this.page(view.webview, media);
    this.disposables.push(
      view.webview.onDidReceiveMessage((m) => this.received(m)),
      view.onDidChangeVisibility(() => this.visibilityChanged()),
      view.onDidDispose(() => {
        this.view = undefined;
        this.stopPolling();
      }),
    );
    if (view.visible) this.startPolling();
  }

  private page(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = randomBytes(16).toString('base64');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'task.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'task.js'));
    const csp = [`default-src 'none'`, `style-src ${webview.cspSource}`, `script-src 'nonce-${nonce}'`].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${esc(css.toString())}">
<title>Codeweir task</title>
</head>
<body>
<div id="root">${this.content}</div>
<script nonce="${nonce}" src="${esc(js.toString())}"></script>
</body>
</html>`;
  }

  private received(m: unknown): void {
    if (typeof m !== 'object' || m === null) return;
    const msg = m as { type?: unknown; command?: unknown; task?: unknown; url?: unknown };
    if (msg.type === 'ready') {
      this.post();
    } else if (msg.type === 'command' && typeof msg.command === 'string' && COMMANDS.has(msg.command)) {
      // A button acts on the task it was drawn for, never on one shown since.
      const id = Number(msg.task);
      if (this.task !== undefined && id === this.task.id) void vscode.commands.executeCommand(`codeweir.${msg.command}`);
    } else if (msg.type === 'open' && typeof msg.url === 'string' && isWebUrl(msg.url)) {
      openUrl(msg.url);
    }
  }

  private show(html: string): void {
    this.content = html;
    this.post();
  }

  private post(): void {
    void this.view?.webview.postMessage({ type: 'render', html: this.content });
  }

  private setTask(task: TaskDetail | undefined): void {
    this.task = task;
    void vscode.commands.executeCommand('setContext', 'codeweir.taskShown', task !== undefined);
  }

  /**
   * Shows task `id`. `reveal` brings the view forward: 'focus' moves the
   * keyboard focus into it, 'keep' leaves the focus where it is (a row
   * selected in the Tasks list), 'none' does not touch the view.
   */
  async select(id: number, reveal: 'focus' | 'keep' | 'none' = 'focus'): Promise<void> {
    if (reveal !== 'none') await this.reveal(reveal === 'keep');
    if (id === this.selectedId) {
      if (this.task?.id !== id) await this.refresh();
      return;
    }
    this.selectedId = id;
    this.setTask(undefined);
    this.show(message(`Loading #${id}…`));
    await this.refresh();
  }

  private async reveal(keepFocus: boolean): Promise<void> {
    if (this.view) {
      if (!this.view.visible) this.view.show(keepFocus);
      return;
    }
    // Never shown yet: only its focus command creates it, so give the focus back after.
    await vscode.commands.executeCommand(`${TASK_VIEW}.focus`);
    if (keepFocus) await vscode.commands.executeCommand('codeweir.tasks.focus');
  }

  /** get_task for the selected task. A failed poll keeps what is on screen; a failed first load says why. */
  async refresh(): Promise<void> {
    const id = this.selectedId;
    if (id === undefined) return;
    const call = ++this.taskCall;
    try {
      const api = await this.codeweir.api();
      const fresh = await api.getTask(id);
      if (call !== this.taskCall || id !== this.selectedId) return;
      this.setTask(fresh);
      this.show(render(fresh, { chat: this.chatAvailable() }));
      this.codeweir.fireTaskLoaded(fresh);
    } catch (error) {
      if (call !== this.taskCall || id !== this.selectedId) return;
      if (this.task?.id !== id) this.show(message(userMessage(error)));
    }
  }

  /** The connection changed: whatever is on screen came from the old one. */
  reset(): void {
    this.taskCall++;
    if (this.selectedId !== undefined) {
      const id = this.selectedId;
      this.selectedId = undefined;
      void this.select(id, 'none');
    }
  }

  private visibilityChanged(): void {
    if (this.view?.visible) {
      this.startPolling();
      this.post();
      this.onShown();
    } else {
      this.stopPolling();
    }
  }

  private startPolling(): void {
    if (this.timer === undefined) this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
  }

  private stopPolling(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  dispose(): void {
    this.stopPolling();
    for (const d of this.disposables) d.dispose();
  }
}
