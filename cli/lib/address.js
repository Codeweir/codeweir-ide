'use strict';
// The address a person knows, as the MCP endpoint (CONTRACTS.md §243.0 #2,
// the same rule as the Figma plugin's, §159.11; a bare company name since
// §252.8).
//
//   acme                               -> https://mcp-acme.cloud.codeweir.com/mcp
//   acme.cloud.codeweir.com            -> https://mcp-acme.cloud.codeweir.com/mcp
//   https://acme.cloud.codeweir.com/x  -> https://mcp-acme.cloud.codeweir.com/mcp
//   mcp-acme.cloud.codeweir.com        -> https://mcp-acme.cloud.codeweir.com/mcp
//   https://mcp.example.com            -> https://mcp.example.com/mcp
//   https://mcp.example.com/custom     -> kept as it is
//
// null when it is not an http(s) address.

const CLOUD_BASE = '.cloud.codeweir.com';

// A single DNS label typed on its own (no scheme, dot, colon or slash) is a
// company name: `acme` means acme.cloud.codeweir.com (§252.8 B1 #1).
const BARE_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function cloudLabel(host) {
  if (host.length > CLOUD_BASE.length && host.endsWith(CLOUD_BASE)) {
    const label = host.slice(0, -CLOUD_BASE.length);
    if (!label.includes('.')) return label;
  }
  return null;
}

function mcpUrl(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  if (BARE_LABEL.test(s)) s = s.toLowerCase() + CLOUD_BASE;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || !u.hostname) return null;
  const label = cloudLabel(u.hostname.toLowerCase());
  if (label !== null && !label.startsWith('mcp-')) {
    u.hostname = 'mcp-' + label + CLOUD_BASE;
    u.pathname = '/mcp';
    u.search = '';
  } else {
    if (label !== null) u.hostname = label + CLOUD_BASE;
    if (u.pathname === '/' || u.pathname === '') u.pathname = '/mcp';
  }
  u.hash = '';
  return u.toString();
}

module.exports = { mcpUrl, CLOUD_BASE };
