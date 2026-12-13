import * as vscode from 'vscode';
import { CodeweirError, NOT_CONFIGURED, SETTINGS_CODES, SIGN_IN_ENDED, userMessage } from '../core/errors';
import { obj, str } from '../core/json';
import { isWebUrl } from '../core/taskHtml';

const OPEN_SETTINGS = 'Open Settings';
const SIGN_IN = 'Sign In';
const OPEN_DRAFT = 'Open the Draft';

/** The settings view, filtered to this extension's one setting. */
export function openSettings(): Thenable<unknown> {
  return vscode.commands.executeCommand('workbench.action.openSettings', 'codeweir.address');
}

export function openUrl(url: string | undefined): void {
  if (isWebUrl(url)) void vscode.env.openExternal(vscode.Uri.parse(url));
}

/**
 * The tool's text is shown as it came: the MCP server already renders the
 * console's message and its extra fields in prose. The code only decides
 * which buttons to offer: Sign In and the settings for a failure a new
 * sign-in or a different address fixes, and the draft when there is one. An
 * ended sign-in is not shown again: the extension already offered "Sign in
 * again".
 */
export async function showError(title: string, error: unknown): Promise<void> {
  const buttons: string[] = [];
  let draftUrl: string | undefined;
  if (error instanceof CodeweirError) {
    if (error.code === SIGN_IN_ENDED) return;
    if (error.code !== undefined && SETTINGS_CODES.has(error.code)) {
      if (error.code !== 'bad_url') buttons.push(SIGN_IN);
      buttons.push(OPEN_SETTINGS);
    }
    const draft = error.details ? obj(error.details, 'draft') : undefined;
    draftUrl = draft ? str(draft, 'web_url') : undefined;
    if (isWebUrl(draftUrl)) buttons.push(OPEN_DRAFT);
  }
  const text = `${title}: ${userMessage(error)}`;
  const isSetup = error instanceof CodeweirError && error.code === NOT_CONFIGURED;
  const choice = await (isSetup ? vscode.window.showWarningMessage(text, ...buttons) : vscode.window.showErrorMessage(text, ...buttons));
  if (choice === OPEN_SETTINGS) await openSettings();
  else if (choice === SIGN_IN) await vscode.commands.executeCommand('codeweir.signIn');
  else if (choice === OPEN_DRAFT) openUrl(draftUrl);
}
