// The built-in git extension's API, version 1: only the part this extension
// uses, copied from the git extension's git.d.ts (extensions/git/src/api/git.d.ts
// in the VS Code repository, MIT).

import * as vscode from 'vscode';

export interface UpstreamRef {
  readonly remote: string;
  readonly name: string;
  readonly commit?: string;
}

export interface Branch {
  readonly name?: string;
  readonly commit?: string;
  readonly upstream?: UpstreamRef;
  readonly ahead?: number;
  readonly behind?: number;
}

export interface RepositoryState {
  readonly HEAD: Branch | undefined;
  readonly onDidChange: vscode.Event<void>;
}

export interface Repository {
  readonly rootUri: vscode.Uri;
  readonly state: RepositoryState;
  status(): Promise<void>;
}

export type APIState = 'uninitialized' | 'initialized';

export interface API {
  readonly state: APIState;
  readonly onDidChangeState: vscode.Event<APIState>;
  readonly repositories: Repository[];
  readonly onDidOpenRepository: vscode.Event<Repository>;
  readonly onDidCloseRepository: vscode.Event<Repository>;
  getRepository(uri: vscode.Uri): Repository | null;
}

export interface GitExtension {
  readonly enabled: boolean;
  readonly onDidChangeEnablement: vscode.Event<boolean>;
  getAPI(version: 1): API;
}

/** The git API, or undefined when the git extension is missing or disabled. */
export async function gitApi(): Promise<API | undefined> {
  const ext = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!ext) return undefined;
  try {
    const exports = ext.isActive ? ext.exports : await ext.activate();
    if (!exports || !exports.enabled) return undefined;
    return exports.getAPI(1);
  } catch {
    return undefined;
  }
}

/** The repository of the active editor's file, else the first one. */
export function currentRepository(api: API): Repository | undefined {
  const uri = vscode.window.activeTextEditor?.document.uri;
  if (uri && uri.scheme === 'file') {
    const repo = api.getRepository(uri);
    if (repo) return repo;
  }
  return api.repositories[0];
}

export type PushState = { kind: 'pushed' } | { kind: 'no_upstream' } | { kind: 'ahead'; commits: number; upstream: string };

/** Asks git for a fresh status first, so a push that just finished counts. */
export async function pushState(repo: Repository): Promise<PushState> {
  try {
    await repo.status();
  } catch {
    // The cached state is still the best answer there is.
  }
  const head = repo.state.HEAD;
  if (!head?.upstream) return { kind: 'no_upstream' };
  const ahead = head.ahead ?? 0;
  if (ahead > 0) return { kind: 'ahead', commits: ahead, upstream: `${head.upstream.remote}/${head.upstream.name}` };
  return { kind: 'pushed' };
}
