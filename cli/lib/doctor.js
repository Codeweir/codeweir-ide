'use strict';
// `codeweir doctor` (CONTRACTS.md §243.0 #3, §252.8 B2 #3).
//
// Without a token it checks what an editor needs to sign in in the browser,
// starting from the MCP URL (the MCP authorization spec; §252.4, §252.1):
//   1. the server answers 401 to a request without a token, naming its
//      protected-resource metadata in WWW-Authenticate (resource_metadata);
//   2. that document (else {origin}/.well-known/oauth-protected-resource{path},
//      falling back to the root form) names this server as its resource and
//      an authorization server;
//   3. the authorization server's metadata (RFC 8414) has the same issuer,
//      offers PKCE with S256, and has the endpoints an editor uses.
// With CODEWEIR_MCP_TOKEN set (CI), it also runs initialize and tools/list
// with that token, as 0.1 did; then a sign-in problem is reported but only the
// token's check decides the exit code.

const os = require('node:os');
const { mcpUrl } = require('./address');
const { writtenUrl } = require('./config');

const PROTOCOL = '2025-06-18';
const CLIENT = { name: 'codeweir-cli', version: require('../package.json').version };

class DoctorError extends Error {}

// env reads one variable, trimmed; '' when it is not set.
function env(get, name) {
  const v = get(name);
  return v && v.trim() ? v.trim() : '';
}

// readAnswer takes a JSON body, or a text/event-stream whose first data: line
// carries the JSON-RPC answer.
function readAnswer(contentType, text) {
  if (/text\/event-stream/i.test(contentType || '')) {
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('data:')) return JSON.parse(line.slice(5).trim());
    }
    throw new DoctorError('the server answered an event stream with no data');
  }
  return JSON.parse(text);
}

// networkWhy says in plain words why a request did not get an answer, with
// the system's code in brackets.
function networkWhy(e, timeoutMs) {
  if (e && e.name === 'AbortError') return 'it did not answer within ' + timeoutMs / 1000 + ' s';
  const code = (e && e.cause && e.cause.code) || '';
  const plain = (() => {
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'that name does not exist. Check the address or your company\'s name';
    if (code === 'ECONNREFUSED') return 'nothing accepts connections there';
    if (code === 'ECONNRESET') return 'the connection was cut';
    if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'it did not answer in time';
    if (/^ERR_SSL_|^ERR_TLS_|CERT|^DEPTH_ZERO|^UNABLE_TO_|^SELF_SIGNED/.test(code)) {
      return 'its secure connection (TLS) failed, which usually means no Codeweir server has that name. Check the address or your company\'s name';
    }
    return '';
  })();
  if (plain) return plain + ' (' + code + ')';
  return code || (e && e.cause && e.cause.message) || (e && e.message) || String(e);
}

// request is fetch with a timeout; a network failure becomes a DoctorError
// that names the URL.
async function request(fetchFn, url, init, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: ctl.signal });
    const text = await res.text();
    return { res, text };
  } catch (e) {
    throw new DoctorError('cannot reach ' + url + ': ' + networkWhy(e, timeoutMs) + '.');
  } finally {
    clearTimeout(timer);
  }
}

async function rpc(fetchFn, url, token, session, id, method, params, timeoutMs) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: 'Bearer ' + token,
    'Mcp-Protocol-Version': PROTOCOL,
  };
  if (session) headers['Mcp-Session-Id'] = session;
  const { res, text } = await request(fetchFn, url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  }, timeoutMs);
  if (res.status === 401) throw new DoctorError('the server refused the token (HTTP 401). Check CODEWEIR_MCP_TOKEN, or ask an admin for a new one.');
  if (res.status === 403) throw new DoctorError('the token is not allowed here (HTTP 403).');
  if (res.status < 200 || res.status > 299) throw new DoctorError('the server answered HTTP ' + res.status + (text ? ': ' + text.slice(0, 200) : ''));
  let msg;
  try {
    msg = readAnswer(res.headers.get('content-type'), text);
  } catch (e) {
    if (e instanceof DoctorError) throw e;
    throw new DoctorError('the answer is not MCP (not JSON-RPC): ' + text.slice(0, 120));
  }
  if (msg && msg.error) throw new DoctorError(method + ' failed: ' + (msg.error.message || JSON.stringify(msg.error)));
  if (!msg || msg.result === undefined) throw new DoctorError(method + ' came back without a result');
  return { result: msg.result, session: res.headers.get('mcp-session-id') || session };
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);

// webUrl parses an https URL, or an http one on a loopback host; null for
// anything else.
function webUrl(s) {
  if (typeof s !== 'string' || !s) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname))) return u;
  return null;
}

const trimSlash = (p) => (p.length > 1 && p.endsWith('/') ? p.replace(/\/+$/, '') : p);

// coversUrl: the metadata's resource is this server — the same origin, and the
// MCP URL's path is the resource's path or below it (so both the /mcp form and
// the root form match).
function coversUrl(resource, url) {
  const r = webUrl(resource);
  const u = new URL(url);
  if (!r || r.origin !== u.origin) return false;
  const rp = trimSlash(r.pathname);
  const up = trimSlash(u.pathname);
  return rp === '/' || rp === up || up.startsWith(rp + '/');
}

function resourceMetadataFrom(header) {
  if (!header) return '';
  const m = /resource_metadata\s*=\s*(?:"([^"]*)"|([^\s,]+))/i.exec(header);
  return m ? (m[1] !== undefined ? m[1] : m[2]) : '';
}

async function getJson(fetchFn, url, timeoutMs) {
  const { res, text } = await request(fetchFn, url, { method: 'GET', headers: { Accept: 'application/json' } }, timeoutMs);
  if (res.status < 200 || res.status > 299) return { status: res.status, doc: null, why: 'HTTP ' + res.status };
  try {
    const doc = JSON.parse(text);
    if (doc && typeof doc === 'object' && !Array.isArray(doc)) return { status: res.status, doc, why: '' };
  } catch {
    // fall through
  }
  return { status: res.status, doc: null, why: 'not JSON' };
}

// discover returns {issuer, resource, prmUrl, asUrl, challenged} or throws a
// DoctorError that says, in plain words, which step failed.
async function discover(fetchFn, url, timeoutMs) {
  // 1. A request without a token: the server must ask for a sign-in.
  const probe = await request(fetchFn, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Mcp-Protocol-Version': PROTOCOL },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT } }),
  }, timeoutMs);
  const status = probe.res.status;
  if (status === 404) throw new DoctorError('nothing answers at ' + url + ' (HTTP 404). Check the address.');
  if (status >= 200 && status <= 299) throw new DoctorError(url + ' answered without asking anyone to sign in (HTTP ' + status + '), so it is not a Codeweir server. Check the address.');
  if (status !== 401) throw new DoctorError(url + ' answered HTTP ' + status + ' where it should ask the editor to sign in (HTTP 401).');
  const named = resourceMetadataFrom(probe.res.headers.get('www-authenticate'));

  // 2. The protected-resource metadata.
  const u = new URL(url);
  let candidates;
  if (named) {
    if (!webUrl(named)) throw new DoctorError('the server points editors to ' + JSON.stringify(named) + ' to find where to sign in, which is not an https address.');
    candidates = [named];
  } else {
    const p = trimSlash(u.pathname);
    candidates = [u.origin + '/.well-known/oauth-protected-resource' + (p === '/' ? '' : p), u.origin + '/.well-known/oauth-protected-resource'];
    candidates = candidates.filter((c, i) => candidates.indexOf(c) === i);
  }
  let prm = null;
  let prmUrl = '';
  const tried = [];
  for (const c of candidates) {
    const r = await getJson(fetchFn, c, timeoutMs);
    if (r.doc) {
      prm = r.doc;
      prmUrl = c;
      break;
    }
    tried.push(c + ' answered ' + r.why);
  }
  if (!prm) {
    throw new DoctorError('the server does not say where to sign in: ' + tried.join('; ') +
      '. It may not offer sign-in from the editor yet. Ask your admin, or use a token (see "For CI" in the README).');
  }
  const issuer = Array.isArray(prm.authorization_servers) ? prm.authorization_servers[0] : undefined;
  if (typeof issuer !== 'string' || !issuer) throw new DoctorError(prmUrl + ' names no authorization server (authorization_servers), so an editor cannot know where to sign in.');
  if (!webUrl(issuer)) throw new DoctorError(prmUrl + ' names ' + JSON.stringify(issuer) + ' to sign in to, which is not an https address.');
  if (typeof prm.resource !== 'string' || !prm.resource) throw new DoctorError(prmUrl + ' names no resource, so an editor cannot tell that it describes ' + url + '.');
  if (!coversUrl(prm.resource, url)) {
    throw new DoctorError(prmUrl + ' describes ' + prm.resource + ', not ' + url + ', and editors refuse that. Use the address your admin gave you.');
  }

  // 3. The authorization server's metadata (RFC 8414 §3: the well-known part
  // goes before the issuer's path).
  const iu = new URL(issuer);
  const ip = trimSlash(iu.pathname);
  const asUrl = iu.origin + '/.well-known/oauth-authorization-server' + (ip === '/' ? '' : ip);
  const as = await getJson(fetchFn, asUrl, timeoutMs);
  if (!as.doc) throw new DoctorError('cannot read the sign-in settings of ' + issuer + ': ' + asUrl + ' answered ' + as.why + '.');
  const m = as.doc;
  if (typeof m.issuer !== 'string' || trimSlash(m.issuer) !== trimSlash(issuer)) {
    throw new DoctorError(asUrl + ' calls its console ' + JSON.stringify(m.issuer) + ', not ' + issuer + ', and editors refuse to sign in when the two differ.');
  }
  if (!Array.isArray(m.code_challenge_methods_supported) || !m.code_challenge_methods_supported.includes('S256')) {
    throw new DoctorError(issuer + ' does not offer PKCE with S256 (code_challenge_methods_supported), and editors refuse to sign in without it.');
  }
  for (const [field, what] of [
    ['authorization_endpoint', 'the sign-in page'],
    ['token_endpoint', 'where an editor gets its token'],
    ['registration_endpoint', 'where Claude Code and Cursor register themselves'],
  ]) {
    if (typeof m[field] !== 'string' || !m[field]) throw new DoctorError(asUrl + ' has no ' + field + ' (' + what + ').');
  }
  return { issuer, resource: prm.resource, prmUrl, asUrl, challenged: Boolean(named) };
}

// ---------------------------------------------------------------------------

// address picks the MCP URL: --address, else CODEWEIR_MCP_URL, else the URL
// that `codeweir init` wrote here (.mcp.json, .cursor/mcp.json) or in
// ~/.codex/config.toml. Returns {url, from}.
function address({ given, get, dir, home }) {
  let raw = given || '';
  let from = '--address';
  if (!raw) {
    raw = env(get, 'CODEWEIR_MCP_URL');
    from = 'CODEWEIR_MCP_URL';
  }
  if (!raw) {
    const w = writtenUrl(dir, home);
    if (w) {
      raw = w.url;
      from = w.from;
    }
  }
  if (!raw) {
    throw new DoctorError('no Codeweir address. Run `npx codeweir init --address yourcompany` here, or pass --address, or set CODEWEIR_MCP_URL.');
  }
  const url = mcpUrl(raw);
  if (!url) throw new DoctorError(JSON.stringify(raw) + ' (from ' + from + ') is not a web address.');
  return { url, from };
}

// doctor returns {url, from, issuer, signInProblem} and, with a token,
// {server, version, tools}; or throws a DoctorError whose message says what
// to fix.
async function doctor({
  get = (k) => process.env[k], fetchFn = globalThis.fetch, timeoutMs = 15000,
  given = '', dir = process.cwd(), home = os.homedir(),
} = {}) {
  if (typeof fetchFn !== 'function') throw new DoctorError('this Node has no fetch; use Node 18 or later');
  const { url, from } = address({ given, get, dir, home });
  const token = env(get, 'CODEWEIR_MCP_TOKEN');
  const out = { url, from, issuer: '', signInProblem: '' };
  try {
    out.issuer = (await discover(fetchFn, url, timeoutMs)).issuer;
  } catch (e) {
    if (!(e instanceof DoctorError) || !token) throw e;
    out.signInProblem = e.message;
  }
  if (!token) return out;
  const init = await rpc(fetchFn, url, token, '', 1, 'initialize',
    { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT }, timeoutMs);
  const info = (init.result && init.result.serverInfo) || {};
  const list = await rpc(fetchFn, url, token, init.session, 2, 'tools/list', {}, timeoutMs);
  out.tools = Array.isArray(list.result && list.result.tools) ? list.result.tools.length : 0;
  out.server = info.name || '(unnamed)';
  out.version = info.version || '';
  return out;
}

module.exports = { doctor, discover, DoctorError, readAnswer, env, coversUrl, resourceMetadataFrom, networkWhy };
