import * as vscode from 'vscode';
import { CodeweirApi } from '../core/api';
import { Connection, resolveConnection, SET_TOKEN } from '../core/connection';
import { McpClient } from '../core/mcpClient';
import { TaskDetail } from '../core/model';

/** The secret storage key of the token. Nothing else stores it. */
export const TOKEN_KEY = 'codeweir.token';
export const ADDRESS = 'codeweir.address';

/**
 * The connection to the Codeweir MCP server: the address setting, the token
 * in secret storage, or the environment's CODEWEIR_MCP_URL and
 * CODEWEIR_MCP_TOKEN. Keeps one client until either changes, and tells the
 * views when a task changed on the server.
 */
export class Codeweir implements vscode.Disposable {
  private cached?: { key: string; api: CodeweirApi };
  private readonly disposables: vscode.Disposable[] = [];
  private readonly connectionChanged = new vscode.EventEmitter<void>();
  private readonly taskChanged = new vscode.EventEmitter<number>();
  private readonly taskLoaded = new vscode.EventEmitter<TaskDetail>();

  /** The address or the token changed. */
  readonly onDidChangeConnection = this.connectionChanged.event;
  /** A task changed on the server (created, delegated, a draft attached): reload it. */
  readonly onDidChangeTask = this.taskChanged.event;
  /** A fresh get_task arrived; the status bar reuses it instead of asking again. */
  readonly onDidLoadTask = this.taskLoaded.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    readonly version: string,
  ) {
    this.disposables.push(
      this.connectionChanged,
      this.taskChanged,
      this.taskLoaded,
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(ADDRESS)) this.changed();
      }),
      context.secrets.onDidChange((e) => {
        if (e.key === TOKEN_KEY) this.changed();
      }),
    );
    void this.updateConfigured();
  }

  private changed(): void {
    this.cached = undefined;
    void this.updateConfigured();
    this.connectionChanged.fire();
  }

  address(): string {
    return (vscode.workspace.getConfiguration().get<string>(ADDRESS) ?? '').trim();
  }

  async token(): Promise<string | undefined> {
    return this.context.secrets.get(TOKEN_KEY);
  }

  async storeToken(token: string): Promise<void> {
    await this.context.secrets.store(TOKEN_KEY, token.trim());
  }

  async deleteToken(): Promise<void> {
    await this.context.secrets.delete(TOKEN_KEY);
  }

  /** Throws a CodeweirError that says what to set when nothing usable is set. */
  async connection(): Promise<Connection> {
    return resolveConnection(this.address(), await this.token(), process.env);
  }

  async api(): Promise<CodeweirApi> {
    const c = await this.connection();
    const key = c.url + '\n' + c.token;
    if (this.cached?.key === key) return this.cached.api;
    const api = this.client(c);
    this.cached = { key, api };
    return api;
  }

  client(c: Connection): CodeweirApi {
    const env = c.source === 'environment';
    return new CodeweirApi(
      new McpClient(c.url, c.token, {
        clientName: 'codeweir-vscode',
        clientVersion: this.version,
        tokenHint: env
          ? 'Check CODEWEIR_MCP_TOKEN, or ask an admin for a new one.'
          : `Run "${SET_TOKEN}" with a new one, or ask an admin for one.`,
        addressHint: env ? 'put that URL in CODEWEIR_MCP_URL' : 'put that URL in the codeweir.address setting',
      }),
    );
  }

  fireTaskChanged(id: number): void {
    this.taskChanged.fire(id);
  }

  fireTaskLoaded(task: TaskDetail): void {
    this.taskLoaded.fire(task);
  }

  private async updateConfigured(): Promise<void> {
    let configured = false;
    try {
      await this.connection();
      configured = true;
    } catch {
      configured = false;
    }
    await vscode.commands.executeCommand('setContext', 'codeweir.configured', configured);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
