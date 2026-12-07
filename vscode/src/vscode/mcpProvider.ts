import * as vscode from 'vscode';
import { Codeweir } from './codeweir';
import { showError } from './notify';

// VS Code 1.101 added the MCP server definition provider API. The extension
// is built against an older API (engines.vscode), so the part used here is
// declared by hand, copied from the current @types/vscode, and looked up at
// run time: an older editor (and Cursor or Windsurf, which may lag) simply
// gets no provider.

export interface McpHttpServerDefinition {
  readonly label: string;
  uri: vscode.Uri;
  headers: Record<string, string>;
  version?: string;
}

type McpHttpServerDefinitionConstructor = new (
  label: string,
  uri: vscode.Uri,
  headers?: Record<string, string>,
  version?: string,
) => McpHttpServerDefinition;

export interface McpServerDefinitionProvider {
  readonly onDidChangeMcpServerDefinitions?: vscode.Event<void>;
  provideMcpServerDefinitions(token: vscode.CancellationToken): vscode.ProviderResult<McpHttpServerDefinition[]>;
  resolveMcpServerDefinition?(server: McpHttpServerDefinition, token: vscode.CancellationToken): vscode.ProviderResult<McpHttpServerDefinition>;
}

interface LmWithMcp {
  registerMcpServerDefinitionProvider(id: string, provider: McpServerDefinitionProvider): vscode.Disposable;
}

/** The provider id, as `contributes.mcpServerDefinitionProviders` declares it. */
export const PROVIDER_ID = 'codeweir';
export const SERVER_LABEL = 'Codeweir';

/**
 * Hands the Codeweir MCP server to VS Code's chat: one HTTP server definition
 * at the MCP URL. The token is added only when VS Code starts the server
 * (resolveMcpServerDefinition), so the definition VS Code lists, and may keep,
 * never holds it. A change to the address or the token fires the change
 * event. No file is written. Returns undefined when the editor has no such API.
 */
export interface McpRegistration {
  disposable: vscode.Disposable;
  provider: McpServerDefinitionProvider;
}

export function registerMcpProvider(codeweir: Codeweir): McpRegistration | undefined {
  const api = vscode as unknown as { lm?: Partial<LmWithMcp>; McpHttpServerDefinition?: McpHttpServerDefinitionConstructor };
  const register = api.lm?.registerMcpServerDefinitionProvider;
  const Definition = api.McpHttpServerDefinition;
  if (typeof register !== 'function' || typeof Definition !== 'function') return undefined;

  const changed = new vscode.EventEmitter<void>();
  const subscription = codeweir.onDidChangeConnection(() => changed.fire());
  const provider: McpServerDefinitionProvider = {
    onDidChangeMcpServerDefinitions: changed.event,
    async provideMcpServerDefinitions() {
      try {
        const c = await codeweir.connection();
        return [new Definition(SERVER_LABEL, vscode.Uri.parse(c.url, true))];
      } catch {
        return [];
      }
    },
    async resolveMcpServerDefinition(server) {
      let c;
      try {
        c = await codeweir.connection();
      } catch (error) {
        void showError('Codeweir MCP server', error);
        return undefined;
      }
      server.uri = vscode.Uri.parse(c.url, true);
      server.headers = { ...server.headers, Authorization: 'Bearer ' + c.token };
      return server;
    },
  };
  const registration = register.call(api.lm, PROVIDER_ID, provider);
  return { disposable: vscode.Disposable.from(registration, subscription, changed), provider };
}
