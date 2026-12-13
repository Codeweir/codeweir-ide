import * as vscode from 'vscode';
import { CodeweirError, NOT_CONFIGURED, SETTINGS_CODES, SIGN_IN_ENDED, userMessage } from '../core/errors';
import { OPEN, TaskFilter, TaskRow } from '../core/model';
import { riskColor, rowDescription, rowLabel, rowTooltip } from '../core/rows';
import { Codeweir } from './codeweir';

export const TASKS_VIEW = 'codeweir.tasks';
export const ALL_PROJECTS = 'All projects';

/**
 * The Tasks view: the `list_tasks` rows under the two filters, project and
 * state. The project filter fills from the projects of the tasks seen so
 * far: no tool lists the console's projects.
 */
export class TasksView implements vscode.TreeDataProvider<TaskRow>, vscode.Disposable {
  private rows: TaskRow[] = [];
  private listCall = 0;
  private readonly known = new Map<string, string>();
  private readonly changed = new vscode.EventEmitter<TaskRow | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  readonly view: vscode.TreeView<TaskRow>;
  private readonly disposables: vscode.Disposable[] = [];

  filter: TaskFilter = OPEN;
  project: string | undefined;

  constructor(private readonly codeweir: Codeweir) {
    this.view = vscode.window.createTreeView(TASKS_VIEW, { treeDataProvider: this });
    this.disposables.push(this.view, this.changed);
    this.describe();
  }

  /** The project names seen so far, sorted without regard to case. */
  get projects(): string[] {
    return [...this.known.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  rememberProjects(names: Iterable<string | undefined>): void {
    for (const n of names) if (n !== undefined && !this.known.has(n.toLowerCase())) this.known.set(n.toLowerCase(), n);
  }

  row(id: number): TaskRow | undefined {
    return this.rows.find((r) => r.id === id);
  }

  getTreeItem(row: TaskRow): vscode.TreeItem {
    const item = new vscode.TreeItem(rowLabel(row), vscode.TreeItemCollapsibleState.None);
    item.id = String(row.id);
    item.description = rowDescription(row);
    item.tooltip = rowTooltip(row);
    const color = riskColor(row.risk);
    item.iconPath = color ? new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor(color)) : new vscode.ThemeIcon('circle-filled');
    item.contextValue = 'task';
    return item;
  }

  getChildren(element?: TaskRow): TaskRow[] {
    return element ? [] : this.rows;
  }

  getParent(): undefined {
    return undefined;
  }

  setFilters(filter: TaskFilter, project: string | undefined): Promise<void> {
    this.filter = filter;
    this.project = project;
    this.describe();
    return this.reload();
  }

  private describe(): void {
    this.view.description = [this.filter.label, this.project].filter((x) => x !== undefined).join(' · ');
  }

  /** Loads the rows under the current filters. A newer reload wins over an older one. */
  async reload(): Promise<void> {
    const call = ++this.listCall;
    const filter = this.filter;
    const project = this.project;
    this.view.message = this.rows.length === 0 ? 'Loading…' : undefined;
    try {
      const api = await this.codeweir.api();
      const answer = await api.listTasks(project, filter);
      if (call !== this.listCall) return;
      this.rows = answer.tasks;
      this.rememberProjects(answer.tasks.map((t) => t.project));
      if (answer.truncated) this.view.message = 'Showing the newest tasks only. Narrow the filters to see others.';
      else if (answer.tasks.length === 0) this.view.message = filter.wire === 'open' ? 'No open tasks.' : 'No tasks.';
      else this.view.message = undefined;
    } catch (error) {
      if (call !== this.listCall) return;
      this.rows = [];
      const code = error instanceof CodeweirError ? error.code : undefined;
      // Not set up, or the sign-in ended: the view's welcome content offers Sign in.
      if (code === NOT_CONFIGURED || code === SIGN_IN_ENDED) this.view.message = undefined;
      else {
        const fix = code !== undefined && SETTINGS_CODES.has(code) ? ' Use "Codeweir: Sign In" or "Codeweir: Open Settings" to fix it.' : '';
        this.view.message = `Could not load the tasks. ${userMessage(error)}${fix}`;
      }
    }
    this.changed.fire(undefined);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
