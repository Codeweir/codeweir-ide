'use strict';
// `codeweir doctor` (CONTRACTS.md §243.0 #3): initialize, then tools/list,
// against the server in CODEWEIR_MCP_URL with the token in CODEWEIR_MCP_TOKEN.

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

async function rpc(fetchFn, url, token, session, id, method, params, timeoutMs) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: 'Bearer ' + token,
    'Mcp-Protocol-Version': PROTOCOL,
  };
  if (session) headers['Mcp-Session-Id'] = session;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: ctl.signal,
    });
  } catch (e) {
    const why = e && e.name === 'AbortError' ? 'it did not answer within ' + timeoutMs / 1000 + ' s' : (e && e.cause && e.cause.code) || (e && e.message) || String(e);
    throw new DoctorError('cannot reach ' + url + ': ' + why);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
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

// doctor returns {server, version, tools, url} or throws a
// DoctorError whose message says what to fix.
async function doctor({ get = (k) => process.env[k], fetchFn = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const url = env(get, 'CODEWEIR_MCP_URL');
  const token = env(get, 'CODEWEIR_MCP_TOKEN');
  if (!url) throw new DoctorError('CODEWEIR_MCP_URL is not set. Run `npx codeweir init` and put the export lines it prints in your shell profile.');
  if (!token) throw new DoctorError('CODEWEIR_MCP_TOKEN is not set. An admin issues a token on the Users page of your Codeweir console.');
  if (typeof fetchFn !== 'function') throw new DoctorError('this Node has no fetch; use Node 18 or later');
  const init = await rpc(fetchFn, url, token, '', 1, 'initialize',
    { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT }, timeoutMs);
  const info = (init.result && init.result.serverInfo) || {};
  const list = await rpc(fetchFn, url, token, init.session, 2, 'tools/list', {}, timeoutMs);
  const tools = Array.isArray(list.result && list.result.tools) ? list.result.tools.length : 0;
  return { server: info.name || '(unnamed)', version: info.version || '', tools, url };
}

module.exports = { doctor, DoctorError, readAnswer, env };
