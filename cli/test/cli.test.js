'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { mcpUrl } = require('../lib/address');
const cfg = require('../lib/config');
const { doctor, DoctorError, readAnswer, coversUrl, resourceMetadataFrom, networkWhy } = require('../lib/doctor');
const { main, parse } = require('../bin/codeweir');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'codeweir-cli-'));
const run = async (argv, opts) => {
  const out = [];
  const err = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s) }, opts);
  return { code, out: out.join('\n'), err: err.join('\n') };
};
// No file init writes, and nothing it prints, may carry a token (§243.0 #2,
// §252.8 B2 #1–#2).
const TOKENISH = /authorization|bearer|_TOKEN|nxm_|export /i;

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

test('§252.8: a bare company name is <name>.cloud.codeweir.com', () => {
  const want = 'https://mcp-acme.cloud.codeweir.com/mcp';
  for (const a of ['acme', ' ACME ', 'Acme', 'mcp-acme']) assert.equal(mcpUrl(a), want, a);
  assert.equal(mcpUrl('acme-pay2'), 'https://mcp-acme-pay2.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl('7eleven'), 'https://mcp-7eleven.cloud.codeweir.com/mcp');
  // Only a single label typed on its own: a port, a path, a dot or a scheme
  // makes it an address, as before.
  assert.equal(mcpUrl('acme:8080'), 'https://acme:8080/mcp');
  assert.equal(mcpUrl('acme/x'), 'https://acme/x');
  assert.equal(mcpUrl('https://acme'), 'https://acme/mcp');
  assert.equal(mcpUrl('acme.example.com'), 'https://acme.example.com/mcp');
  assert.equal(mcpUrl('127.0.0.1:31100'), 'https://127.0.0.1:31100/mcp');
  // Not a DNS label: no cloud name is made up.
  assert.notEqual(mcpUrl('-acme'), want);
  assert.notEqual(mcpUrl('a'.repeat(64)), 'https://mcp-' + 'a'.repeat(64) + '.cloud.codeweir.com/mcp');
});

test('mergeJson: the URL alone; adds beside other servers, updates only codeweir, leaves a broken file alone', () => {
  const url = 'https://mcp-acme.cloud.codeweir.com/mcp';
  const c = cfg.mergeJson(null, 'claude', url);
  assert.equal(c.state, 'created');
  assert.deepEqual(JSON.parse(c.text).mcpServers.codeweir, { type: 'http', url });
  const other = JSON.stringify({ mcpServers: { github: { url: 'x' } }, extra: 1 });
  const a = cfg.mergeJson(other, 'cursor', url);
  assert.equal(a.state, 'added');
  const doc = JSON.parse(a.text);
  assert.deepEqual(doc.mcpServers.github, { url: 'x' });
  assert.equal(doc.extra, 1);
  assert.deepEqual(doc.mcpServers.codeweir, { url });
  assert.equal(cfg.mergeJson(a.text, 'cursor', url).state, 'unchanged');
  assert.equal(cfg.mergeJson(a.text, 'claude', url).state, 'updated');
  assert.equal(cfg.mergeJson(a.text, 'cursor', 'https://mcp-other.cloud.codeweir.com/mcp').state, 'updated');
  assert.throws(() => cfg.mergeJson('{ not json', 'claude', url), cfg.ConfigError);
  assert.throws(() => cfg.mergeJson('[1]', 'claude', url), cfg.ConfigError);
  assert.throws(() => cfg.mergeJson('{"mcpServers": 3}', 'claude', url), cfg.ConfigError);
  for (const t of ['claude', 'cursor']) assert.doesNotMatch(cfg.mergeJson(null, t, url).text, TOKENISH);
});

test('mergeJson: a 0.1 entry (the URL from a variable and a token header) becomes the URL alone', () => {
  const url = 'https://mcp-acme.cloud.codeweir.com/mcp';
  const old = JSON.stringify({ mcpServers: { codeweir: {
    type: 'http', url: '${CODEWEIR_MCP_URL}', headers: { Authorization: 'Bearer ${CODEWEIR_MCP_TOKEN}' } } } });
  const r = cfg.mergeJson(old, 'claude', url);
  assert.equal(r.state, 'updated');
  assert.deepEqual(r.dropped, ['headers']);
  assert.deepEqual(JSON.parse(r.text).mcpServers.codeweir, { type: 'http', url });
  assert.doesNotMatch(r.text, TOKENISH);
});

test('the published plugin configs carry the URL only, never a token (§252.8 B2 #1)', () => {
  const ide = path.join(__dirname, '..', '..');
  const claude = JSON.parse(fs.readFileSync(path.join(ide, 'claude-code', '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.codeweir, { type: 'http', url: '${CODEWEIR_MCP_URL}' });
  const cursor = JSON.parse(fs.readFileSync(path.join(ide, 'cursor', 'mcp.json.example'), 'utf8'));
  assert.deepEqual(cursor.mcpServers.codeweir, { url: '${env:CODEWEIR_MCP_URL}' });
});

test('mergeCodex: appends a URL-only table once; an existing table is left as it is, with what differs', () => {
  const url = 'https://mcp-acme.cloud.codeweir.com/mcp';
  const block = cfg.codexBlock(url);
  assert.equal(block, '[mcp_servers.codeweir]\nurl = "https://mcp-acme.cloud.codeweir.com/mcp"\n');
  assert.deepEqual(cfg.mergeCodex(null, url), { text: block, state: 'created', notes: [] });
  const added = cfg.mergeCodex('model = "o4"', url);
  assert.equal(added.state, 'added');
  assert.equal(added.text, 'model = "o4"\n\n' + block);
  assert.equal(cfg.mergeCodex(added.text, url).state, 'unchanged');
  // The README's recommended approval line is no difference.
  assert.equal(cfg.mergeCodex(block + 'default_tools_approval_mode = "writes"\n', url).state, 'unchanged');
  assert.equal(cfg.mergeCodex("[mcp_servers.codeweir]\nurl = 'https://mcp-acme.cloud.codeweir.com/mcp' # mine\n", url).state, 'unchanged');
  const other = cfg.mergeCodex('[mcp_servers.codeweir]\nurl = "https://other/mcp"\n', url);
  assert.equal(other.state, 'present');
  assert.match(other.notes.join('\n'), /Its url is "https:\/\/other\/mcp"/);
  // A 0.1 table sends a token: left alone, with how to sign in instead.
  const old = cfg.mergeCodex('[mcp_servers.codeweir]\nurl = "' + url + '"\nbearer_token_env_var = "CODEWEIR_MCP_TOKEN"\n\n[mcp_servers.other]\nurl = "x"\n', url);
  assert.equal(old.state, 'present');
  assert.equal(old.notes.length, 1);
  assert.match(old.notes[0], /bearer_token_env_var/);
  assert.match(old.notes[0], /codex mcp login codeweir/);
  // The table ends at the next header.
  assert.deepEqual(cfg.codexTable('[mcp_servers.codeweir]\nurl = "u"\n[mcp_servers.x]\nbearer_token_env_var = "T"\n'), { url: '"u"' });
  assert.equal(cfg.codexTable('[mcp_servers.other]\nurl = "u"\n'), null);
});

test('init writes a URL-only .mcp.json, prints the sign-in sentence, and no export line or token', async () => {
  const dir = tmp();
  const r = await run(['init', '--address', 'acme.cloud.codeweir.com', '--dir', dir]);
  assert.equal(r.code, 0, r.err);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
  assert.deepEqual(doc.mcpServers.codeweir, { type: 'http', url: 'https://mcp-acme.cloud.codeweir.com/mcp' });
  assert.match(r.out, /created with the codeweir server, https:\/\/mcp-acme\.cloud\.codeweir\.com\/mcp/);
  assert.match(r.out, /The first time your editor uses Codeweir, it opens your browser to sign in\./);
  assert.match(r.out, /run \/mcp and choose codeweir/);
  assert.match(r.out, /holds no secret/);
  assert.doesNotMatch(r.out, /export |nxm_|CODEWEIR_MCP_TOKEN/);
  const again = await run(['init', '--address', 'acme', '--dir', dir]);
  assert.match(again.out, /already set/);
  const cur = await run(['init', '--cursor', '--url=acme', '--dir', dir]);
  assert.equal(cur.code, 0, cur.err);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'mcp.json'), 'utf8')).mcpServers.codeweir,
    { url: 'https://mcp-acme.cloud.codeweir.com/mcp' });
  assert.match(cur.out, /it opens your browser to sign in\.\nIf Cursor does not/);
  for (const f of ['.mcp.json', '.cursor/mcp.json']) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), TOKENISH);
});

test('init --codex writes the URL alone and says to run codex mcp login codeweir', async () => {
  const home = tmp();
  const r = await run(['init', '--codex', '--address', 'acme'], { home });
  assert.equal(r.code, 0, r.err);
  const toml = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8');
  assert.equal(toml, '[mcp_servers.codeweir]\nurl = "https://mcp-acme.cloud.codeweir.com/mcp"\n');
  assert.match(r.out, /Run {2}codex mcp login codeweir {2}once: it opens your browser to sign in\./);
  assert.doesNotMatch(r.out, /export |nxm_|holds no secret/);
  // A 0.1 table is left alone, and init says what to remove.
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'),
    '[mcp_servers.codeweir]\nurl = "https://mcp-acme.cloud.codeweir.com/mcp"\nbearer_token_env_var = "CODEWEIR_MCP_TOKEN"\n');
  const old = await run(['init', '--codex', '--address', 'acme'], { home });
  assert.equal(old.code, 0, old.err);
  assert.match(old.out, /left as it is/);
  assert.match(old.out, /remove that line and run {2}codex mcp login codeweir/);
  assert.match(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'), /bearer_token_env_var/);
});

test('init replaces a 0.1 entry and says the header is gone', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { codeweir: {
    type: 'http', url: '${CODEWEIR_MCP_URL}', headers: { Authorization: 'Bearer ${CODEWEIR_MCP_TOKEN}' } } } }));
  const r = await run(['init', '--address', 'acme', '--dir', dir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /updated the codeweir server, .*Removed from it: headers\./);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'), TOKENISH);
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
  assert.equal(parse(['doctor', '--address', 'acme']).address, 'acme');
  assert.equal((await run([])).code, 0);
  const help = (await run(['--help'])).out;
  assert.match(help, /npx codeweir init/);
  assert.match(help, /codex mcp login codeweir/);
  assert.doesNotMatch(help, /export /);
  assert.equal((await run(['--version'])).out, require('../package.json').version);
  const u = await run(['init', '--nope']);
  assert.equal(u.code, 1);
  assert.match(u.err, /unknown argument/);
  assert.match((await run(['frobnicate'])).err, /unknown command/);
});

test('writtenUrl: what init wrote, skipping a URL that is still a variable', () => {
  const dir = tmp();
  const home = tmp();
  assert.equal(cfg.writtenUrl(dir, home), null);
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { codeweir: { type: 'http', url: '${CODEWEIR_MCP_URL}' } } }));
  assert.equal(cfg.writtenUrl(dir, home), null);
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), cfg.codexBlock('https://mcp-c.cloud.codeweir.com/mcp'));
  assert.deepEqual(cfg.writtenUrl(dir, home), { url: 'https://mcp-c.cloud.codeweir.com/mcp', from: path.join(home, '.codex', 'config.toml') });
  fs.mkdirSync(path.join(dir, '.cursor'));
  fs.writeFileSync(path.join(dir, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { codeweir: { url: 'https://mcp-b.cloud.codeweir.com/mcp' } } }));
  assert.equal(cfg.writtenUrl(dir, home).url, 'https://mcp-b.cloud.codeweir.com/mcp');
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { codeweir: { type: 'http', url: 'https://mcp-a.cloud.codeweir.com/mcp' } } }));
  assert.deepEqual(cfg.writtenUrl(dir, home), { url: 'https://mcp-a.cloud.codeweir.com/mcp', from: path.join(dir, '.mcp.json') });
});

test('coversUrl and resourceMetadataFrom', () => {
  const u = 'https://mcp-acme.cloud.codeweir.com/mcp';
  assert.ok(coversUrl('https://mcp-acme.cloud.codeweir.com/mcp', u));
  assert.ok(coversUrl('https://MCP-ACME.cloud.codeweir.com/mcp/', u));
  assert.ok(coversUrl('https://mcp-acme.cloud.codeweir.com', u));
  assert.ok(!coversUrl('https://mcp-other.cloud.codeweir.com/mcp', u));
  assert.ok(!coversUrl('https://mcp-acme.cloud.codeweir.com/mcpx', u));
  assert.ok(!coversUrl('http://mcp-acme.cloud.codeweir.com/mcp', u));
  assert.equal(resourceMetadataFrom('Bearer resource_metadata="https://x/.well-known/oauth-protected-resource/mcp", scope="vault.read"'),
    'https://x/.well-known/oauth-protected-resource/mcp');
  assert.equal(resourceMetadataFrom('Bearer realm="x"'), '');
  assert.equal(resourceMetadataFrom(null), '');
});

test('a network failure is said in plain words, with the code in brackets', () => {
  const err = (code) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  assert.match(networkWhy(err('ENOTFOUND'), 15000), /^that name does not exist\. .* \(ENOTFOUND\)$/);
  assert.match(networkWhy(err('ECONNREFUSED'), 15000), /^nothing accepts connections there \(ECONNREFUSED\)$/);
  assert.match(networkWhy(err('ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR'), 15000), /secure connection \(TLS\) failed.*\(ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR\)$/);
  assert.match(networkWhy(err('UNABLE_TO_VERIFY_LEAF_SIGNATURE'), 15000), /TLS/);
  assert.equal(networkWhy(Object.assign(new Error('x'), { name: 'AbortError' }), 15000), 'it did not answer within 15 s');
  assert.equal(networkWhy(err('EWEIRD'), 15000), 'EWEIRD');
  assert.equal(networkWhy(Object.assign(new TypeError('fetch failed'), { cause: new Error('bad port') }), 15000), 'bad port');
});

// A fake Codeweir MCP server (§252.4) and console (§252.1): a 401 naming the
// protected-resource metadata, both metadata forms, the authorization server's
// metadata, and initialize and tools/list with the token checked. Options
// break one thing at a time.
function fakeServer(o = {}) {
  const opt = { sse: false, header: true, prm: 'sub', s256: true, registration: true, openPost: false, ...o };
  return new Promise((resolve) => {
    const seen = [];
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const origin = 'http://127.0.0.1:' + srv.address().port;
        const msg = body ? JSON.parse(body) : {};
        seen.push({ verb: req.method, path: req.url, method: msg.method, auth: req.headers.authorization, session: req.headers['mcp-session-id'] });
        const json = (code, doc, headers = {}) => {
          res.writeHead(code, { 'Content-Type': 'application/json', ...headers });
          res.end(JSON.stringify(doc));
        };
        if (req.method === 'GET') {
          const prm = (resource) => ({ resource: opt.resource || resource, authorization_servers: [opt.issuer || origin],
            scopes_supported: ['vault.read', 'tasks.write', 'design.write'], bearer_methods_supported: ['header'], resource_name: 'Codeweir' });
          if (req.url === '/.well-known/oauth-protected-resource/mcp' && opt.prm === 'sub') return json(200, prm(origin + '/mcp'));
          if (req.url === '/.well-known/oauth-protected-resource' && opt.prm !== 'none') return json(200, prm(origin));
          if (req.url === '/.well-known/oauth-authorization-server') {
            const as = {
              issuer: opt.asIssuer || origin,
              authorization_endpoint: origin + '/oauth/authorize',
              token_endpoint: origin + '/oauth/token',
              device_authorization_endpoint: origin + '/oauth/device_authorization',
              revocation_endpoint: origin + '/oauth/revoke',
              response_types_supported: ['code'],
              code_challenge_methods_supported: opt.s256 ? ['S256'] : ['plain'],
              token_endpoint_auth_methods_supported: ['none'],
            };
            if (opt.registration) as.registration_endpoint = origin + '/oauth/register';
            return json(200, as);
          }
          return json(404, { error: 'not_found' });
        }
        if (req.url !== '/mcp') return json(404, { error: 'not_found' });
        if (!opt.openPost && req.headers.authorization !== 'Bearer nxm_good') {
          const h = opt.header ? { 'WWW-Authenticate': 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp"' } : {};
          res.writeHead(401, h);
          res.end('unauthorized');
          return;
        }
        const result = msg.method === 'initialize'
          ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'codeweir-knowledge', version: '1.94.1' } }
          : { tools: [{ name: 'list_tasks' }, { name: 'get_task' }, { name: 'search_vault' }] };
        const answer = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
        if (opt.sse) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 's1' });
          res.end('event: message\ndata: ' + answer + '\n\n');
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 's1' });
          res.end(answer);
        }
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      const origin = 'http://127.0.0.1:' + srv.address().port;
      resolve({ srv, seen, origin, url: origin + '/mcp' });
    });
  });
}

async function withServer(o, fn) {
  const f = await fakeServer(o);
  try {
    return await fn(f);
  } finally {
    f.srv.close();
  }
}

const noHome = tmp();
// closedPort is a port nothing listens on (port 1 is one fetch refuses by
// itself, as a "bad port").
const closedPort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});
const envOf = (vars) => (k) => vars[k];

test('doctor without a token: the 401 names the metadata, the issuer matches, S256 — "Signs in to <issuer>"', async () => {
  await withServer({}, async (f) => {
    const r = await doctor({ get: envOf({ CODEWEIR_MCP_URL: f.url }), dir: tmp(), home: noHome });
    assert.equal(r.issuer, f.origin);
    assert.equal(r.tools, undefined);
    assert.deepEqual(f.seen.map((s) => s.verb + ' ' + s.path), [
      'POST /mcp', 'GET /.well-known/oauth-protected-resource/mcp', 'GET /.well-known/oauth-authorization-server']);
    assert.equal(f.seen[0].auth, undefined);
    const out = await run(['doctor', '--address', f.url], { home: noHome, get: () => '' });
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, new RegExp('^Checked ' + f.url + ' \\(from --address\\)\\.'));
    assert.match(out.out, new RegExp('\nSigns in to ' + f.origin + '\n'));
    assert.match(out.out, /codex mcp login codeweir/);
  });
});

test('doctor: without the header, the sub-path form, then the root form', async () => {
  await withServer({ header: false }, async (f) => {
    const r = await doctor({ given: f.url, get: () => '', dir: tmp(), home: noHome });
    assert.equal(r.issuer, f.origin);
    assert.ok(f.seen.some((s) => s.path === '/.well-known/oauth-protected-resource/mcp'));
  });
  await withServer({ header: false, prm: 'root' }, async (f) => {
    const r = await doctor({ given: f.url, get: () => '', dir: tmp(), home: noHome });
    assert.equal(r.issuer, f.origin);
    assert.deepEqual(f.seen.filter((s) => s.verb === 'GET').map((s) => s.path), [
      '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server']);
  });
});

test('doctor finds the address init wrote', async () => {
  await withServer({}, async (f) => {
    const dir = tmp();
    assert.equal((await run(['init', '--address', f.url, '--dir', dir])).code, 0);
    const out = await run(['doctor', '--dir', dir], { home: noHome, get: () => '' });
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /\(from .*\.mcp\.json\)/);
    assert.match(out.out, new RegExp('Signs in to ' + f.origin));
  });
});

test('doctor says in plain words which sign-in step fails', async () => {
  const fails = async (o, re) => withServer(o, async (f) => {
    await assert.rejects(doctor({ given: f.url, get: () => '', dir: tmp(), home: noHome }),
      (e) => e instanceof DoctorError && re.test(e.message), JSON.stringify(o));
  });
  await fails({ asIssuer: 'https://evil.example.com' }, /calls its console "https:\/\/evil\.example\.com", not http:\/\/127\.0\.0\.1:\d+, and editors refuse/);
  await fails({ s256: false }, /does not offer PKCE with S256/);
  await fails({ registration: false }, /no registration_endpoint/);
  await fails({ prm: 'none' }, /does not say where to sign in: .*answered HTTP 404/);
  await fails({ prm: 'none', header: false }, /oauth-protected-resource\/mcp answered HTTP 404; .*oauth-protected-resource answered HTTP 404/);
  await fails({ resource: 'https://mcp-other.cloud.codeweir.com/mcp' }, /describes https:\/\/mcp-other\.cloud\.codeweir\.com\/mcp, not/);
  await fails({ issuer: 'http://203.0.113.9' }, /not an https address/);
  await fails({ openPost: true }, /without asking anyone to sign in \(HTTP 200\)/);
  await withServer({}, async (f) => {
    await assert.rejects(doctor({ given: f.origin + '/nope', get: () => '', dir: tmp(), home: noHome }), /nothing answers at .*HTTP 404/);
  });
  await assert.rejects(doctor({ given: 'http://127.0.0.1:1/mcp', get: () => '', dir: tmp(), home: noHome }), /cannot reach/);
  await assert.rejects(doctor({ get: () => '', dir: tmp(), home: noHome }), /no Codeweir address\. Run `npx codeweir init --address yourcompany`/);
  await assert.rejects(doctor({ given: 'ftp://x', get: () => '', dir: tmp(), home: noHome }), /is not a web address/);
  const closed = await closedPort();
  const out = await run(['doctor', '--address', 'http://127.0.0.1:' + closed + '/mcp'], { home: noHome, get: () => '' });
  assert.equal(out.code, 1);
  assert.match(out.err, /^codeweir: cannot reach http:\/\/127\.0\.0\.1:\d+\/mcp: nothing accepts connections there \(ECONNREFUSED\)\.$/);
});

test('doctor with CODEWEIR_MCP_TOKEN (CI): also initialize then tools/list; session carried; JSON and event-stream', async () => {
  for (const sse of [false, true]) {
    await withServer({ sse }, async (f) => {
      const r = await doctor({ get: envOf({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_good' }), dir: tmp(), home: noHome });
      assert.deepEqual([r.issuer, r.server, r.version, r.tools], [f.origin, 'codeweir-knowledge', '1.94.1', 3]);
      const posts = f.seen.filter((s) => s.verb === 'POST');
      assert.deepEqual(posts.map((s) => [s.method, s.auth]), [
        ['initialize', undefined], ['initialize', 'Bearer nxm_good'], ['tools/list', 'Bearer nxm_good']]);
      assert.equal(posts[2].session, 's1');
    });
  }
  await withServer({}, async (f) => {
    const out = await run(['doctor'], { home: noHome, get: envOf({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_good' }) });
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /\(from CODEWEIR_MCP_URL\)/);
    assert.match(out.out, /Connected to codeweir-knowledge 1\.94\.1 with CODEWEIR_MCP_TOKEN: 3 tools\./);
  });
});

test('doctor with a token: a sign-in problem is reported, the token decides; a refused token fails', async () => {
  await withServer({ prm: 'none', header: false }, async (f) => {
    const r = await doctor({ get: envOf({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_good' }), dir: tmp(), home: noHome });
    assert.equal(r.tools, 3);
    assert.equal(r.issuer, '');
    assert.match(r.signInProblem, /does not say where to sign in/);
    const out = await run(['doctor'], { home: noHome, get: envOf({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_good' }) });
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /Signing in in the browser does not work here: /);
    assert.doesNotMatch(out.out, /Signs in to/);
  });
  await withServer({}, async (f) => {
    await assert.rejects(doctor({ get: envOf({ CODEWEIR_MCP_URL: f.url, CODEWEIR_MCP_TOKEN: 'nxm_bad' }), dir: tmp(), home: noHome }),
      /refused the token \(HTTP 401\)/);
  });
  assert.throws(() => readAnswer('text/event-stream', 'event: x\n\n'), /no data/);
});
