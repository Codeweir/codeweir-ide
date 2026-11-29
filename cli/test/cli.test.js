'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { mcpUrl } = require('../lib/address');
const cfg = require('../lib/config');
const { doctor, DoctorError, readAnswer } = require('../lib/doctor');
const { main, parse } = require('../bin/codeweir');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codeweir-cli-'));
const run = async (argv) => {
  const out = [];
  const err = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join('\n'), err: err.join('\n') };
};

test('§243.0 #2: the console address becomes its MCP endpoint; other URLs are kept', () => {
  const want = 'https://mcp-acme.cloud.codeweir.com/mcp';
  for (const a of ['acme.cloud.codeweir.com', 'https://acme.cloud.codeweir.com/tasks?x=1', 'mcp-acme.cloud.codeweir.com',
    'https://mcp-acme.cloud.codeweir.com/mcp', 'https://MCP-ACME.cloud.codeweir.com/mcp']) {
    assert.equal(mcpUrl(a), want, a);
  }
  assert.equal(mcpUrl('https://mcp.example.com'), 'https://mcp.example.com/mcp');
  assert.equal(mcpUrl('https://mcp.example.com/custom/mcp'), 'https://mcp.example.com/custom/mcp');
  assert.equal(mcpUrl('http://127.0.0.1:31100/mcp'), 'http://127.0.0.1:31100/mcp');
  assert.equal(mcpUrl('a.b.cloud.codeweir.com'), 'https://a.b.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl(''), null);
  assert.equal(mcpUrl('ftp://x/mcp'), null);
  assert.equal(mcpUrl('https://user:pw@x/mcp'), null);
});

test('mergeJson: creates, adds beside other servers, updates only codeweir, leaves a broken file alone', () => {
  const c = cfg.mergeJson(null, 'claude');
  assert.equal(c.state, 'created');
  assert.deepEqual(JSON.parse(c.text).mcpServers.codeweir, {
    type: 'http', url: '${CODEWEIR_MCP_URL}', headers: { Authorization: 'Bearer ${CODEWEIR_MCP_TOKEN}' } });
  const other = JSON.stringify({ mcpServers: { github: { url: 'x' } }, extra: 1 });
  const a = cfg.mergeJson(other, 'cursor');
  assert.equal(a.state, 'added');
  const doc = JSON.parse(a.text);
  assert.deepEqual(doc.mcpServers.github, { url: 'x' });
  assert.equal(doc.extra, 1);
  assert.equal(doc.mcpServers.codeweir.url, '${env:CODEWEIR_MCP_URL}');
  assert.equal(cfg.mergeJson(a.text, 'cursor').state, 'unchanged');
  assert.equal(cfg.mergeJson(a.text, 'claude').state, 'updated');
  assert.throws(() => cfg.mergeJson('{ not json', 'claude'), cfg.ConfigError);
  assert.throws(() => cfg.mergeJson('[1]', 'claude'), cfg.ConfigError);
  assert.throws(() => cfg.mergeJson('{"mcpServers": 3}', 'claude'), cfg.ConfigError);
  // no file ever holds a token
  for (const t of ['claude', 'cursor']) assert.ok(!/nxm_/.test(cfg.mergeJson(null, t).text));
});

test('mergeCodex: appends the table once; an existing table is left as it is', () => {
  const url = 'https://mcp-acme.cloud.codeweir.com/mcp';
  const block = cfg.codexBlock(url);
  assert.equal(block, '[mcp_servers.codeweir]\nurl = "https://mcp-acme.cloud.codeweir.com/mcp"\nbearer_token_env_var = "CODEWEIR_MCP_TOKEN"\n');
  assert.deepEqual(cfg.mergeCodex(null, url), { text: block, state: 'created' });
  const added = cfg.mergeCodex('model = "o4"', url);
  assert.equal(added.state, 'added');
  assert.equal(added.text, 'model = "o4"\n\n' + block);
  assert.equal(cfg.mergeCodex(added.text, url).state, 'unchanged');
  assert.equal(cfg.mergeCodex('[mcp_servers.codeweir]\nurl = "https://other/mcp"\n', url).state, 'present');
});

test('init writes .mcp.json, prints the two export lines, and never the token', async () => {
  const dir = tmp();
  const r = await run(['init', '--address', 'acme.cloud.codeweir.com', '--dir', dir]);
  assert.equal(r.code, 0, r.err);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
  assert.equal(doc.mcpServers.codeweir.type, 'http');
  assert.match(r.out, /export CODEWEIR_MCP_URL="https:\/\/mcp-acme\.cloud\.codeweir\.com\/mcp"/);
  assert.match(r.out, /export CODEWEIR_MCP_TOKEN="nxm_\.\.\."/);
  assert.match(r.out, /created with the codeweir server/);
  const again = await run(['init', '--address', 'acme.cloud.codeweir.com', '--dir', dir]);
  assert.match(again.out, /already set/);
  const cur = await run(['init', '--cursor', '--url=acme.cloud.codeweir.com', '--dir', dir]);
  assert.equal(cur.code, 0, cur.err);
  assert.ok(fs.existsSync(path.join(dir, '.cursor', 'mcp.json')));
});

test('init refuses a broken file and a bad address, and leaves the file as it was', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '.mcp.json'), '{ broken');
  const r = await run(['init', '--address', 'acme.cloud.codeweir.com', '--dir', dir]);
  assert.equal(r.code, 1);
  assert.match(r.err, /not valid JSON/);
  assert.equal(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'), '{ broken');
  const bad = await run(['init', '--address', 'ftp://x', '--dir', dir]);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /not a web address/);
});

test('parse, help, version, unknown arguments', async () => {
  assert.equal(parse(['init', '--codex']).target, 'codex');
  assert.equal((await run([])).code, 0);
  assert.match((await run(['--help'])).out, /npx codeweir init/);
  assert.equal((await run(['--version'])).out, require('../package.json').version);
  const u = await run(['init', '--nope']);
  assert.equal(u.code, 1);
  assert.match(u.err, /unknown argument/);
  assert.match((await run(['frobnicate'])).err, /unknown command/);
});

// A fake Codeweir MCP server: initialize and tools/list, the token checked.
function fakeServer({ sse = false } = {}) {
  return new Promise((resolve) => {
    const seen = [];
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const msg = JSON.parse(body);
        seen.push({ method: msg.method, auth: req.headers.authorization, session: req.headers['mcp-session-id'] });
        if (req.headers.authorization !== 'Bearer nxm_good') {
          res.writeHead(401).end('unauthorized');
          return;
        }
        const result = msg.method === 'initialize'
          ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'codeweir-knowledge', version: '1.93.1' } }
          : { tools: [{ name: 'list_tasks' }, { name: 'get_task' }, { name: 'search_vault' }] };
        const answer = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
        if (sse) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 's1' });
          res.end('event: message\ndata: ' + answer + '\n\n');
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 's1' });
          res.end(answer);
        }
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, seen, url: 'http://127.0.0.1:' + srv.address().port + '/mcp' }));
  });
}

test('doctor: initialize then tools/list; the session id is carried; JSON and event-stream answers', async () => {
  for (const sse of [false, true]) {
    const f = await fakeServer({ sse });
    try {
      const env = { CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_good' };
      const r = await doctor({ get: (k) => env[k] });
      assert.deepEqual([r.server, r.version, r.tools], ['codeweir-knowledge', '1.93.1', 3]);
      assert.deepEqual(f.seen.map((s) => s.method), ['initialize', 'tools/list']);
      assert.equal(f.seen[1].session, 's1');
    } finally {
      f.srv.close();
    }
  }
});

test('doctor says what to fix: no URL, no token, refused token, unreachable', async () => {
  await assert.rejects(doctor({ get: () => '' }), (e) => e instanceof DoctorError && /CODEWEIR_MCP_URL is not set/.test(e.message));
  await assert.rejects(doctor({ get: (k) => ({ CODEWEIR_MCP_URL: 'http://x/mcp' })[k] }), /CODEWEIR_MCP_TOKEN is not set/);
  const f = await fakeServer();
  try {
    await assert.rejects(doctor({ get: (k) => ({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_bad' })[k] }), /refused the token \(HTTP 401\)/);
  } finally {
    f.srv.close();
  }
  await assert.rejects(doctor({ get: (k) => ({ CODEWEIR_MCP_URL: 'http://127.0.0.1:1/mcp', CODEWEIR_MCP_TOKEN: 'nxm_good' })[k] }), /cannot reach/);
  assert.throws(() => readAnswer('text/event-stream', 'event: x\n\n'), /no data/);
});
