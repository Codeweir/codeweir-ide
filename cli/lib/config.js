'use strict';
// The config files `codeweir init` writes (CONTRACTS.md §243.0 #2). Each entry
// reads the token from the environment; nothing here ever holds a token.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SERVER = 'codeweir';

// The same shapes as the published plugins (ide/claude-code/.mcp.json,
// ide/cursor/mcp.json.example, ide/codex/README.md).
const ENTRIES = {
  claude: () => ({
    type: 'http',
    url: '${CODEWEIR_MCP_URL}',
    headers: { Authorization: 'Bearer ${CODEWEIR_MCP_TOKEN}' },
  }),
  cursor: () => ({
    url: '${env:CODEWEIR_MCP_URL}',
    headers: { Authorization: 'Bearer ${env:CODEWEIR_MCP_TOKEN}' },
  }),
};

function targetFile(target, dir, home) {
  switch (target) {
    case 'claude':
      return path.join(dir, '.mcp.json');
    case 'cursor':
      return path.join(dir, '.cursor', 'mcp.json');
    case 'codex':
      return path.join(home || os.homedir(), '.codex', 'config.toml');
    default:
      throw new Error('unknown target ' + JSON.stringify(target));
  }
}

class ConfigError extends Error {}

// mergeJson returns the new text of a JSON MCP config with the codeweir entry
// set, and what happened: 'created', 'added', 'updated' or 'unchanged'. Other
// servers and other keys stay as they were. A file that does not parse is an
// error: it is never overwritten.
function mergeJson(existing, target) {
  let doc = {};
  let state = 'created';
  if (existing != null && existing.trim() !== '') {
    try {
      doc = JSON.parse(existing);
    } catch (e) {
      throw new ConfigError('it is not valid JSON (' + e.message + '); fix or move it, then run init again');
    }
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
      throw new ConfigError('it does not hold a JSON object; fix or move it, then run init again');
    }
    state = 'added';
  }
  if (doc.mcpServers == null) doc.mcpServers = {};
  if (typeof doc.mcpServers !== 'object' || Array.isArray(doc.mcpServers)) {
    throw new ConfigError('its "mcpServers" is not an object; fix it, then run init again');
  }
  const want = ENTRIES[target]();
  const had = doc.mcpServers[SERVER];
  if (had !== undefined) {
    if (JSON.stringify(had) === JSON.stringify(want)) return { text: existing, state: 'unchanged' };
    state = 'updated';
  }
  doc.mcpServers[SERVER] = want;
  return { text: JSON.stringify(doc, null, 2) + '\n', state };
}

// codexBlock is the server's table in ~/.codex/config.toml: the URL itself,
// and the token from the environment (Codex's bearer_token_env_var).
function codexBlock(url) {
  return '[mcp_servers.codeweir]\nurl = ' + JSON.stringify(url) + '\nbearer_token_env_var = "CODEWEIR_MCP_TOKEN"\n';
}

// mergeCodex appends the table when the file has none. When the file already
// has one, it is left alone: TOML is edited by hand, and a guess could break
// it, so the caller prints the table to compare.
function mergeCodex(existing, url) {
  const block = codexBlock(url);
  if (existing == null || existing.trim() === '') return { text: block, state: 'created' };
  if (/^\s*\[\s*mcp_servers\s*\.\s*(?:codeweir|"codeweir")\s*\]/m.test(existing)) {
    return { text: existing, state: existing.includes(block) ? 'unchanged' : 'present' };
  }
  const sep = existing.endsWith('\n') ? '\n' : '\n\n';
  return { text: existing + sep + block, state: 'added' };
}

function readIfExists(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

module.exports = { SERVER, ENTRIES, targetFile, mergeJson, mergeCodex, codexBlock, readIfExists, write, ConfigError };
