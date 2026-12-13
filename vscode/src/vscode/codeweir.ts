import * as vscode from 'vscode';
import { CodeweirApi } from '../core/api';
import { Connection, resolveConnection, SET_TOKEN } from '../core/connection';
import { CodeweirError, SIGN_IN_ENDED } from '../core/errors';
import { isObj } from '../core/json';
import { McpClient } from '../core/mcpClient';
import { TaskDetail } from '../core/model';
import { revokeToken } from '../core/signIn';

/** The secret storage key of the token. Nothing else stores it. */
export const TOKEN_KEY = 'codeweir.token';
export const ADDRESS = 'codeweir.address';
/** Where the stored token came from a sign-in (global state; nothing secret in it). */
export const SIGN_IN_KEY = 'codeweir.signIn';
export const SIGN_IN_AGAIN = 'Sign in again';

/** What a sign-in leaves besides the token: the MCP URL it is for, and where Sign Out revokes it. */
export interface SignInRecord {
  mcpUrl: string;
  issuer: string;
  revocationEndpoint?: string;
}

/**
 * The connection to the Codeweir MCP server: the address setting, the token
 * in secret storage (from a sign-in or "Set Token…"), or the environment's
 * CODEWEIR_MCP_URL and CODEWEIR_MCP_TOKEN. Keeps one client until either
 * changes, and tells the views when a task changed on the server.
 */
export class Codeweir implements vscode.Disposable {
  private cached?: { key: string; api: CodeweirApi };
  private readonly disposables: vscode.Disposable[] = [];
  private readonly connectionChanged = new vscode.EventEmitter<void>();
  private readonly taskChanged = new vscode.EventEmitter<number>();
  private readonly taskLoaded = new vscode.EventEmitter<TaskDetail>();
  private changeNo = 0;
  private lastKey?: string;
  /** The signed-in token whose end is being handled, so several refused calls say it once. */
  private ending?: string;

  /** The address, the token or the sign-in changed. */
  readonly onDidChangeConnection = this.connectionChanged.event;
  /** A task changed on the server (created, delegated, a draft attached): reload it. */
  readonly onDidChangeTask = this.taskChanged.event;
  /** A fresh get_task arrived; the status bar reuses it instead of asking again. */
  readonly onDidLoadTask = this.taskLoaded.event;
  /** Whether a usable connection is set (the views' welcome content and the status bar read it). */
  configured = false;
  /** Settles once `configured` is known at start. */
  readonly ready: Promise<void>;

  constructor(
    private readonly context: vscode.ExtensionContext,
    readonly version: string,
  ) {
    this.disposables.push(
      this.connectionChanged,
      this.taskChanged,
      this.taskLoaded,
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(ADDRESS)) void this.changed();
      }),
      context.secrets.onDidChange((e) => {
        if (e.key === TOKEN_KEY) void this.changed();
      }),
    );
    this.ready = this.changed();
  }

  /**
   * Reads the connection again and fires onDidChangeConnection when the URL,
   * the token or where it came from differ from the last one seen. A newer
   * change supersedes an older one still being read.
   */
  private async changed(): Promise<void> {
    const no = ++this.changeNo;
    let key: string;
    let configured = false;
    let signedIn = false;
    try {
      const c = await this.connection();
      configured = true;
      signedIn = c.source === 'sign_in';
      key = [c.source, c.url, c.token].join('\n');
    } catch (e) {
      key = 'none\n' + (e instanceof Error ? e.message : String(e));
    }
    if (no !== this.changeNo) return;
    this.configured = configured;
    await vscode.commands.executeCommand('setContext', 'codeweir.configured', configured);
    await vscode.commands.executeCommand('setContext', 'codeweir.signedIn', signedIn);
    if (no !== this.changeNo) return;
    const first = this.lastKey === undefined;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.cached = undefined;
    if (!first) this.connectionChanged.fire();
  }

  address(): string {
    return (vscode.workspace.getConfiguration().get<string>(ADDRESS) ?? '').trim();
  }

  async token(): Promise<string | undefined> {
    return this.context.secrets.get(TOKEN_KEY);
  }

  /** The sign-in the stored token came from; undefined for a token from "Set Token…". */
  signInRecord(): SignInRecord | undefined {
    const r: unknown = this.context.globalState.get(SIGN_IN_KEY);
    if (!isObj(r) || typeof r.mcpUrl !== 'string' || typeof r.issuer !== 'string') return undefined;
    return {
      mcpUrl: r.mcpUrl,
      issuer: r.issuer,
      revocationEndpoint: typeof r.revocationEndpoint === 'string' ? r.revocationEndpoint : undefined,
    };
  }

  /** "Set Token…": a token an admin issued. A signed-in token it replaces is revoked in the background. */
  async storeToken(token: string): Promise<void> {
    const old = await this.forget();
    await this.context.secrets.store(TOKEN_KEY, token.trim());
    if (old) void revokeToken(old.endpoint, old.token);
    await this.changed();
  }

  /** A finished sign-in: the token and where it came from. A signed-in token it replaces is revoked in the background. */
  async storeSignIn(token: string, record: SignInRecord): Promise<void> {
    const old = this.signInRecord()?.revocationEndpoint;
    const oldToken = await this.token();
    await this.context.globalState.update(SIGN_IN_KEY, record);
    await this.context.secrets.store(TOKEN_KEY, token.trim());
    if (old && oldToken && oldToken.trim() !== token.trim()) void revokeToken(old, oldToken);
    await this.changed();
  }

  /**
   * Sign Out: a signed-in token is revoked at the console first (best effort,
   * at most 5 s), then the token is deleted. Says what happened.
   */
  async signOut(): Promise<'revoked' | 'not_revoked' | 'deleted' | 'none'> {
    const token = await this.token();
    const record = this.signInRecord();
    let outcome: 'revoked' | 'not_revoked' | 'deleted' | 'none' = token === undefined ? 'none' : 'deleted';
    if (token !== undefined && record) {
      outcome = record.revocationEndpoint && (await revokeToken(record.revocationEndpoint, token)) ? 'revoked' : 'not_revoked';
    }
    await this.context.globalState.update(SIGN_IN_KEY, undefined);
    await this.context.secrets.delete(TOKEN_KEY);
    await this.changed();
    return outcome;
  }

  /** Drops the sign-in record; returns the signed-in token and its revocation endpoint, if there was one. */
  private async forget(): Promise<{ endpoint: string; token: string } | undefined> {
    const record = this.signInRecord();
    const token = await this.token();
    if (record) await this.context.globalState.update(SIGN_IN_KEY, undefined);
    return record?.revocationEndpoint && token ? { endpoint: record.revocationEndpoint, token } : undefined;
  }

  /** Throws a CodeweirError that says what to do when nothing usable is set. */
  async connection(): Promise<Connection> {
    return resolveConnection(this.address(), await this.token(), process.env, this.signInRecord()?.mcpUrl);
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
        onUnauthorized: () => this.unauthorized(c),
      }),
    );
  }

  /** A 401 for a signed-in token: the sign-in has ended (revoked, expired, or the person disabled). */
  private unauthorized(c: Connection): CodeweirError | undefined {
    if (c.source !== 'sign_in') return undefined;
    if (this.ending !== c.token) {
      this.ending = c.token;
      void this.signInEnded(c.token);
    }
    return new CodeweirError('Your Codeweir sign-in has ended. Sign in again to go on.', SIGN_IN_ENDED);
  }

  /** Clears the ended token, if it is still the stored one, and offers "Sign in again". */
  private async signInEnded(token: string): Promise<void> {
    if ((await this.token())?.trim() !== token) return;
    await this.context.globalState.update(SIGN_IN_KEY, undefined);
    await this.context.secrets.delete(TOKEN_KEY);
    await this.changed();
    const choice = await vscode.window.showWarningMessage('Your Codeweir sign-in has ended.', SIGN_IN_AGAIN);
    if (choice === SIGN_IN_AGAIN) await vscode.commands.executeCommand('codeweir.signIn');
  }

  fireTaskChanged(id: number): void {
    this.taskChanged.fire(id);
  }

  fireTaskLoaded(task: TaskDetail): void {
    this.taskLoaded.fire(task);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
