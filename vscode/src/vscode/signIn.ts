import * as vscode from 'vscode';
import { mcpUrl } from '../core/address';
import { CodeweirError, userMessage } from '../core/errors';
import {
  AuthServer,
  CANCELLED,
  DENIED,
  discover,
  EXPIRED,
  IssuedToken,
  ISSUER_MISMATCH,
  NO_SIGN_IN,
  pollForToken,
  RESOURCE_MISMATCH,
  startDeviceSignIn,
} from '../core/signIn';
import { ADDRESS, Codeweir } from './codeweir';

const CHANGE_ADDRESS = 'Change Address…';
const TRY_AGAIN = 'Try Again';
const SIGN_IN = 'Sign In';
const COPY_LINK = 'Copy Link';
/** Failures a different address may fix. */
const ADDRESS_CODES: ReadonlySet<string> = new Set([NO_SIGN_IN, ISSUER_MISMATCH, RESOURCE_MISMATCH, 'unreachable', 'bad_url', 'invalid_target']);

/**
 * "Codeweir: Sign In" (CONTRACTS.md §252.8 B1 #1): the address (asked for
 * when none is set; a company name alone is taken), discovery from the MCP
 * URL, the device flow as codeweir-vscode with the browser opened on the code,
 * and the token into secret storage. One sign-in runs at a time.
 */
export class SignIn {
  /** Opens the approval page. The extension-host tests replace it, so no browser opens. */
  opener: (url: string) => Thenable<boolean> = (url) => vscode.env.openExternal(vscode.Uri.parse(url, true));
  private running?: Promise<boolean>;

  constructor(private readonly codeweir: Codeweir) {}

  /** True once signed in. `askAddress` asks for the address even when one is set. */
  run(askAddress = false): Promise<boolean> {
    if (!this.running) {
      this.running = this.flow(askAddress).finally(() => {
        this.running = undefined;
      });
    }
    return this.running;
  }

  private async flow(askAddress: boolean): Promise<boolean> {
    let address = this.codeweir.address();
    let typed = false;
    if (address === '' || askAddress) {
      const answer = await vscode.window.showInputBox({
        title: 'Codeweir: Sign In',
        prompt: "Your company's name in Codeweir, for example acme, or your Codeweir console's address, for example acme.cloud.codeweir.com.",
        placeHolder: 'acme',
        value: address !== '' ? address : (process.env.CODEWEIR_MCP_URL ?? '').trim(),
        ignoreFocusOut: true,
        validateInput: (v) => (mcpUrl(v) === undefined ? "Type your company's name or your console's address." : undefined),
      });
      if (answer === undefined) return false;
      address = answer.trim();
      typed = true;
    }
    const url = mcpUrl(address);
    if (url === undefined) {
      this.failed(new CodeweirError(`"${address}" is not a company name or a web address.`, 'bad_url'));
      return false;
    }

    let result: { server: AuthServer; token: IssuedToken };
    try {
      result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Codeweir: Sign In', cancellable: true },
        async (progress, cancel) => {
          progress.report({ message: `Finding your console from ${new URL(url).host}…` });
          const server = await discover(url);
          if (cancel.isCancellationRequested) throw new CodeweirError('The sign-in was cancelled.', CANCELLED);
          const code = await startDeviceSignIn(server);
          progress.report({ message: `Approve code ${code.userCode} in your browser.` });
          const link = code.verificationUriComplete ?? code.verificationUri;
          let opened = false;
          try {
            opened = await this.opener(link);
          } catch {
            opened = false;
          }
          if (!opened) this.offerLink(link, code.userCode);
          const token = await pollForToken(server, code, { cancel });
          return { server, token };
        },
      );
    } catch (error) {
      this.failed(error);
      return false;
    }
    if (typed) await vscode.workspace.getConfiguration().update(ADDRESS, address, vscode.ConfigurationTarget.Global);
    await this.codeweir.storeSignIn(result.token.accessToken, {
      mcpUrl: url,
      issuer: result.server.issuer,
      revocationEndpoint: result.server.revocationEndpoint,
    });
    void vscode.window.showInformationMessage(`Signed in to Codeweir at ${new URL(result.server.issuer).host}.`);
    return true;
  }

  /** The browser did not open (a remote window, a locked-down machine): the link and the code to type. */
  private offerLink(link: string, userCode: string): void {
    void vscode.window
      .showInformationMessage(`Open ${link} in a browser and approve code ${userCode}.`, COPY_LINK)
      .then((choice) => (choice === COPY_LINK ? vscode.env.clipboard.writeText(link) : undefined));
  }

  /** Says why the sign-in stopped, with the button that helps; returns at once (the tests never click). */
  private failed(error: unknown): void {
    const code = error instanceof CodeweirError ? error.code : undefined;
    if (code === CANCELLED) return;
    const text = userMessage(error);
    let shown: Thenable<string | undefined>;
    if (code === DENIED || code === EXPIRED || code === 'invalid_grant') shown = vscode.window.showWarningMessage(text, SIGN_IN);
    else if (code !== undefined && ADDRESS_CODES.has(code)) shown = vscode.window.showErrorMessage(`Codeweir: Sign In: ${text}`, CHANGE_ADDRESS, TRY_AGAIN);
    else shown = vscode.window.showErrorMessage(`Codeweir: Sign In: ${text}`, TRY_AGAIN);
    void shown.then((choice) => {
      if (choice === CHANGE_ADDRESS) void this.run(true);
      else if (choice === SIGN_IN || choice === TRY_AGAIN) void this.run(false);
    });
  }
}
