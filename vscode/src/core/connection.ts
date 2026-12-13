import { mcpUrl } from './address';
import { CodeweirError, NOT_CONFIGURED } from './errors';
import { SET_TOKEN, SIGN_IN } from './signIn';

export { SET_TOKEN, SIGN_IN };

/** Where the token came from: a sign-in, "Set Token…", or the environment. */
export type Source = 'sign_in' | 'settings' | 'environment';

export interface Connection {
  url: string;
  token: string;
  source: Source;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The MCP URL and the token, from the `codeweir.address` setting and the
 * token in the editor's secret storage. When neither is set, the
 * environment's CODEWEIR_MCP_URL and CODEWEIR_MCP_TOKEN are used, as
 * `npx codeweir init` sets them. The address becomes the MCP URL by the CLI's
 * rule. `signedInFor` is the MCP URL a signed-in token was issued for: such a
 * token is never sent to another server. Throws a CodeweirError that says
 * what to do.
 */
export function resolveConnection(
  address: string | undefined,
  storedToken: string | undefined,
  env: { [name: string]: string | undefined },
  signedInFor?: string,
): Connection {
  const a = (address ?? '').trim();
  const t = (storedToken ?? '').trim();
  if (a === '' && t === '') {
    const envUrl = (env.CODEWEIR_MCP_URL ?? '').trim();
    const envToken = (env.CODEWEIR_MCP_TOKEN ?? '').trim();
    if (envUrl !== '' && envToken !== '') {
      const url = mcpUrl(envUrl);
      if (url === undefined) {
        throw new CodeweirError(`CODEWEIR_MCP_URL ("${envUrl}") is not a web address.`, 'bad_url');
      }
      return { url, token: envToken, source: 'environment' };
    }
    throw new CodeweirError(`Codeweir is not set up: run "${SIGN_IN}" and approve the sign-in in your browser.`, NOT_CONFIGURED);
  }
  if (a === '') {
    throw new CodeweirError(
      `Codeweir has a token but no address: run "${SIGN_IN}", or put your Codeweir console's address in the codeweir.address setting.`,
      NOT_CONFIGURED,
    );
  }
  const url = mcpUrl(a);
  if (url === undefined) {
    throw new CodeweirError(
      `The codeweir.address setting ("${a}") is not a web address. Put your company's name or your Codeweir console's address there, or the MCP URL your admin gave you.`,
      'bad_url',
    );
  }
  if (t === '') {
    throw new CodeweirError(`You are not signed in to Codeweir: run "${SIGN_IN}".`, NOT_CONFIGURED);
  }
  if (signedInFor !== undefined) {
    if (signedInFor !== url) {
      throw new CodeweirError(
        `Your Codeweir sign-in is for ${host(signedInFor)}, but the address is now ${host(url)}: run "${SIGN_IN}" again.`,
        NOT_CONFIGURED,
      );
    }
    return { url, token: t, source: 'sign_in' };
  }
  return { url, token: t, source: 'settings' };
}
