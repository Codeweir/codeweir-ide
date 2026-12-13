// The address a person knows, as the MCP endpoint. The same rule as the
// `npx codeweir` CLI's (cli/lib/address.js) and the Figma plugin's, plus the
// company name alone (CONTRACTS.md §252.8 B1 #1).
//
//   acme                               -> https://mcp-acme.cloud.codeweir.com/mcp
//   acme.cloud.codeweir.com            -> https://mcp-acme.cloud.codeweir.com/mcp
//   https://acme.cloud.codeweir.com/x  -> https://mcp-acme.cloud.codeweir.com/mcp
//   mcp-acme.cloud.codeweir.com        -> https://mcp-acme.cloud.codeweir.com/mcp
//   https://mcp.example.com            -> https://mcp.example.com/mcp
//   https://mcp.example.com/custom     -> kept as it is
//
// undefined when it is not an http(s) address.

export const CLOUD_BASE = '.cloud.codeweir.com';

// A single DNS label typed on its own (no scheme, dot, colon or slash) is a
// company name: `acme` means acme.cloud.codeweir.com, `localhost` included.
// The same rule as the CLI's BARE_LABEL.
const BARE_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function cloudLabel(host: string): string | undefined {
  if (host.length > CLOUD_BASE.length && host.endsWith(CLOUD_BASE)) {
    const label = host.slice(0, -CLOUD_BASE.length);
    if (!label.includes('.')) return label;
  }
  return undefined;
}

export function mcpUrl(raw: unknown): string | undefined {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return undefined;
  if (BARE_LABEL.test(s)) s = s.toLowerCase() + CLOUD_BASE;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return undefined;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || !u.hostname) return undefined;
  const label = cloudLabel(u.hostname.toLowerCase());
  if (label !== undefined && !label.startsWith('mcp-')) {
    u.hostname = 'mcp-' + label + CLOUD_BASE;
    u.pathname = '/mcp';
    u.search = '';
  } else {
    if (label !== undefined) u.hostname = label + CLOUD_BASE;
    if (u.pathname === '/' || u.pathname === '') u.pathname = '/mcp';
  }
  u.hash = '';
  return u.toString();
}
