'use strict';
// The config files `codeweir init` writes (CONTRACTS.md §243.0 #2, §252.8 B2).
// Each entry holds the server's address and nothing else: the editor signs in
// in the browser the first time it uses Codeweir, so no file here ever holds a
// token, a token variable or an Authorization header.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SERVER = 'codeweir';

// The same shapes as the published plugins (ide/claude-code/.mcp.json,
// ide/cursor/mcp.json.example, ide/codex/README.md), with the URL written in
// place of the variable.
const ENTRIES = {
  claude: (url) => ({ type: 'http', url }),
  cursor: (url) => ({ url }),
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
// set to `url`, and what happened: 'created', 'added', 'updated' or
// 'unchanged'. Other servers and other keys stay as they were. A file that
// does not parse is an error: it is never overwritten. An older entry (the
// URL from a variable and a token header) is replaced, which is 'updated';
// `dropped` names its keys that are gone (such as "headers").
function mergeJson(existing, target, url) {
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
  const want = ENTRIES[target](url);
  const had = doc.mcpServers[SERVER];
  let dropped = [];
  if (had !== undefined) {
    if (JSON.stringify(had) === JSON.stringify(want)) return { text: existing, state: 'unchanged', dropped };
    state = 'updated';
    if (had && typeof had === 'object' && !Array.isArray(had)) dropped = Object.keys(had).filter((k) => !(k in want));
  }
  doc.mcpServers[SERVER] = want;
  return { text: JSON.stringify(doc, null, 2) + '\n', state, dropped };
}

// codexBlock is the server's table in ~/.codex/config.toml: the URL alone.
// Codex signs in with `codex mcp login codeweir` (its auth defaults to OAuth).
function codexBlock(url) {
  return '[mcp_servers.codeweir]\nurl = ' + JSON.stringify(url) + '\n';
}

const CODEX_HEADER = /^[ \t]*\[[ \t]*mcp_servers[ \t]*\.[ \t]*(?:codeweir|"codeweir")[ \t]*\][ \t]*(?:#.*)?$/m;

// tomlString reads a basic ("…") or literal ('…') TOML string value; null for
// anything else.
function tomlString(v) {
  const s = v.replace(/\s+#.*$/, '').trim();
  if (s.startsWith("'")) return s.length > 1 && s.endsWith("'") ? s.slice(1, -1) : null;
  if (s.startsWith('"')) {
    try {
      const out = JSON.parse(s);
      return typeof out === 'string' ? out : null;
    } catch {
      return null;
    }
  }
  return null;
}

// codexTable reads the keys of the [mcp_servers.codeweir] table (up to the
// next table header), or null when the file has no such table. Values are
// kept as written.
function codexTable(text) {
  const m = CODEX_HEADER.exec(text || '');
  if (!m) return null;
  const keys = {};
  for (const line of text.slice(m.index + m[0].length).split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;
    const kv = /^\s*([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
    if (kv) keys[kv[1]] = kv[2].trim();
  }
  return keys;
}

// codexNotes says how an existing table differs from the one init would
// write: another URL, or a token that the editor sends instead of signing in.
function codexNotes(keys, url) {
  const notes = [];
  const had = keys.url === undefined ? null : tomlString(keys.url);
  if (had !== url) notes.push('Its url is ' + (keys.url === undefined ? 'missing' : keys.url) + '; the address you gave is "' + url + '".');
  const tokenKeys = ['bearer_token_env_var', 'http_headers', 'env_http_headers']
    .filter((k) => keys[k] !== undefined && (k === 'bearer_token_env_var' || /authorization/i.test(keys[k])));
  if (tokenKeys.length) {
    notes.push('It sends a token (' + tokenKeys.join(', ') + ') instead of signing in. To sign in in the browser, remove ' +
      (tokenKeys.length > 1 ? 'those lines' : 'that line') + ' and run  codex mcp login codeweir . Keep a token only for CI.');
  }
  return notes;
}

// mergeCodex appends the table when the file has none. When the file already
// has one, it is left alone: TOML is edited by hand, and a guess could break
// it, so the caller prints the table to compare, with notes on what differs.
function mergeCodex(existing, url) {
  const block = codexBlock(url);
  if (existing == null || existing.trim() === '') return { text: block, state: 'created', notes: [] };
  const keys = codexTable(existing);
  if (keys) {
    const notes = codexNotes(keys, url);
    return { text: existing, state: notes.length ? 'present' : 'unchanged', notes };
  }
  const sep = existing.endsWith('\n') ? '\n' : '\n\n';
  return { text: existing + sep + block, state: 'added', notes: [] };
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

// writtenUrl finds the address init wrote, for `codeweir doctor` when
// CODEWEIR_MCP_URL is not set: ./.mcp.json, then ./.cursor/mcp.json, then
// ~/.codex/config.toml. A URL that is still a variable (`${…}`) is skipped.
// Returns {url, from} or null; a file that does not parse is skipped too.
function writtenUrl(dir, home) {
  for (const target of ['claude', 'cursor', 'codex']) {
    const file = targetFile(target, dir, home);
    let text;
    try {
      text = readIfExists(file);
    } catch {
      continue;
    }
    if (!text) continue;
    let url = null;
    if (target === 'codex') {
      const keys = codexTable(text);
      url = keys && keys.url !== undefined ? tomlString(keys.url) : null;
    } else {
      try {
        const e = JSON.parse(text).mcpServers[SERVER];
        url = e && typeof e.url === 'string' ? e.url : null;
      } catch {
        url = null;
      }
    }
    if (url && !url.includes('${')) return { url, from: file };
  }
  return null;
}

module.exports = {
  SERVER, ENTRIES, targetFile, mergeJson, mergeCodex, codexBlock, codexTable, readIfExists, write, writtenUrl, ConfigError,
};
