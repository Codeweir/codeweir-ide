import * as vscode from 'vscode';
import { branchTaskId } from '../core/branchTask';
import { TaskDetail } from '../core/model';
import { statusLine } from '../core/prompts';
import { Codeweir } from './codeweir';
import { API, gitApi, Repository } from './git';

export const SIGN_IN_TEXT = '$(sign-in) Codeweir: Sign in';

/**
 * "Codeweir #482 · G5 waits on Jake H." for the task the current branch names;
 * hidden when the branch names none. A click shows that task. It reads the
 * branch on the git repository's state-change event and asks the server only
 * when the branch changed; otherwise it reuses what the Task view loads. It
 * never polls. With several repositories it uses the first, as the IntelliJ
 * plugin does. When Codeweir is not set up, it offers "Sign in" instead.
 */
export class TaskStatus implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly repoListeners = new Map<Repository, vscode.Disposable>();
  private git?: API;
  private branch?: string;
  private taskId?: number;
  private task?: TaskDetail;
  private shown = false;

  constructor(private readonly codeweir: Codeweir) {
    this.item = vscode.window.createStatusBarItem('codeweir.task', vscode.StatusBarAlignment.Right, 100);
    this.item.name = 'Codeweir Task';
    this.disposables.push(
      this.item,
      codeweir.onDidChangeConnection(() => this.branchChanged(true)),
      codeweir.onDidLoadTask((t) => {
        if (t.id === this.taskId) this.show(t);
      }),
    );
  }

  /** The item's text while it is shown, for the extension-host tests. */
  get text(): string {
    return this.shown ? this.item.text : '';
  }

  async start(): Promise<void> {
    this.update();
    const git = await gitApi();
    if (!git) return;
    this.git = git;
    for (const repo of git.repositories) this.watch(repo);
    this.disposables.push(
      git.onDidOpenRepository((repo) => {
        this.watch(repo);
        this.branchChanged(false);
      }),
      git.onDidCloseRepository((repo) => {
        this.repoListeners.get(repo)?.dispose();
        this.repoListeners.delete(repo);
        this.branchChanged(false);
      }),
    );
    this.branchChanged(false);
  }

  private watch(repo: Repository): void {
    if (this.repoListeners.has(repo)) return;
    this.repoListeners.set(
      repo,
      repo.state.onDidChange(() => this.branchChanged(false)),
    );
  }

  private branchChanged(force: boolean): void {
    const current = this.git?.repositories[0]?.state.HEAD?.name;
    if (current === this.branch && !force) return;
    this.branch = current;
    const id = branchTaskId(current);
    if (id !== this.taskId || force) {
      this.taskId = id;
      this.task = undefined;
      this.update();
    }
    if (id === undefined || !this.codeweir.configured) return;
    void this.load(id);
  }

  private async load(id: number): Promise<void> {
    try {
      const task = await (await this.codeweir.api()).getTask(id);
      if (task.id === this.taskId) this.show(task);
    } catch {
      // The item keeps "Codeweir #482"; the Task view says what went wrong.
    }
  }

  private show(task: TaskDetail): void {
    this.task = task;
    this.update();
  }

  private update(): void {
    const id = this.taskId;
    if (!this.codeweir.configured) {
      this.item.text = SIGN_IN_TEXT;
      this.item.tooltip = 'Sign in to your Codeweir console. Your browser opens, and you approve the sign-in there.';
      this.item.command = { title: 'Sign In', command: 'codeweir.signIn' };
      this.setShown(true);
      return;
    }
    if (id === undefined) {
      this.setShown(false);
      return;
    }
    this.item.text = statusLine(id, this.task);
    this.item.tooltip = `Branch ${this.branch} names Codeweir task #${id}. Click to open it.`;
    this.item.command = { title: 'Show Task', command: 'codeweir.showTask', arguments: [id] };
    this.setShown(true);
  }

  private setShown(shown: boolean): void {
    this.shown = shown;
    if (shown) this.item.show();
    else this.item.hide();
  }

  dispose(): void {
    for (const d of this.repoListeners.values()) d.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
