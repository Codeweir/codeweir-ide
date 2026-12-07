import { mcpUrl } from './address';
import { CodeweirError, NOT_CONFIGURED } from './errors';

/** Where the MCP URL and the token came from. */
export type Source = 'settings' | 'environment';

export interface Connection {
  url: string;
  token: string;
  source: Source;
}

export const SET_TOKEN = 'Codeweir: Set Token…';

/**
 * The MCP URL and the token, from the `codeweir.address` setting and the
 * token in the editor's secret storage. When neither is set, the
 * environment's CODEWEIR_MCP_URL and CODEWEIR_MCP_TOKEN are used, as
 * `npx codeweir init` sets them. The address becomes the MCP URL by the CLI's
 * rule. Throws a CodeweirError that says what to set.
 */
export function resolveConnection(
  address: string | undefined,
  storedToken: string | undefined,
  env: { [name: string]: string | undefined },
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
    throw new CodeweirError(
      `Codeweir is not set up: put your Codeweir console's address in the codeweir.address setting and run "${SET_TOKEN}". ` +
        'An admin issues the token on the Users page of your Codeweir console.',
      NOT_CONFIGURED,
    );
  }
  if (a === '') {
    throw new CodeweirError("Codeweir has a token but no address: put your Codeweir console's address in the codeweir.address setting.", NOT_CONFIGURED);
  }
  const url = mcpUrl(a);
  if (url === undefined) {
    throw new CodeweirError(
      `The codeweir.address setting ("${a}") is not a web address. Put your Codeweir console's address there, or the MCP URL your admin gave you.`,
      'bad_url',
    );
  }
  if (t === '') {
    throw new CodeweirError(
      `Codeweir has no token: run "${SET_TOKEN}". An admin issues the token on the Users page of your Codeweir console.`,
      NOT_CONFIGURED,
    );
  }
  return { url, token: t, source: 'settings' };
}
