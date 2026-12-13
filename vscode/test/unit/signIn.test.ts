// Signing in from the editor (CONTRACTS.md §252.8 B1): discovery from the MCP
// URL, the device flow as codeweir-vscode with every polling answer, and
// revocation, against the fake server's sign-in doors over real local HTTP.
import { strict as assert } from 'node:assert';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import { CodeweirError } from '../../src/core/errors';
import {
  AuthServer,
  Cancel,
  CANCELLED,
  CLIENT_ID,
  DENIED,
  DEVICE_GRANT,
  DeviceCode,
  discover,
  EXPIRED,
  ISSUER_MISMATCH,
  NO_SIGN_IN,
  pollForToken,
  PollOptions,
  RESOURCE_MISMATCH,
  revokeToken,
  sameUrl,
  secureUrl,
  SLOW_DOWN_S,
  startDeviceSignIn,
} from '../../src/core/signIn';
import { FakeMcp, FakeOptions, PollAnswer, startFake, USER_CODE } from '../fakeServer';

let fake: FakeMcp | undefined;

afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function serve(options: FakeOptions = {}): Promise<FakeMcp> {
  fake = await startFake(options);
  return fake;
}

async function failure(p: Promise<unknown>): Promise<CodeweirError> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof CodeweirError, `expected a CodeweirError, got ${String(e)}`);
    return e;
  }
  assert.fail('expected a CodeweirError');
}

/** Records the waits instead of waiting. */
function recorder(): { waits: number[]; sleep: (ms: number) => Promise<void> } {
  const waits: number[] = [];
  return { waits, sleep: async (ms) => void waits.push(ms) };
}

async function signInWith(polls: PollAnswer[], extra: PollOptions = {}) {
  const f = await serve({ oauth: { polls, interval: 5 } });
  const server = await discover(f.url);
  const code = await startDeviceSignIn(server);
  const r = recorder();
  const run = pollForToken(server, code, { sleep: r.sleep, ...extra });
  return { f, server, code, waits: r.waits, run };
}

function tokenPolls(f: FakeMcp) {
  return f.oauthSeen.filter((s) => s.path === '/oauth/token');
}

test('discovery: the resource metadata at the path form, its console, and that console’s metadata', async () => {
  const f = await serve();
  const server = await discover(f.url);
  assert.deepEqual(server, {
    resource: f.url,
    issuer: f.origin,
    deviceAuthorizationEndpoint: `${f.origin}/oauth/device_authorization`,
    tokenEndpoint: `${f.origin}/oauth/token`,
    revocationEndpoint: `${f.origin}/oauth/revoke`,
  });
  assert.deepEqual(
    f.oauthSeen.map((s) => `${s.method} ${s.path}`),
    ['GET /.well-known/oauth-protected-resource/mcp', 'GET /.well-known/oauth-authorization-server'],
  );
  assert.equal(f.seen.length, 0, 'discovery never calls the MCP endpoint');
});

test('discovery falls back to the root form of the resource metadata', async () => {
  const f = await serve({ oauth: { prm: 'root' } });
  const server = await discover(f.url);
  assert.equal(server.issuer, f.origin);
  assert.equal(server.resource, f.url, 'the resource sent is still the MCP URL');
  assert.deepEqual(
    f.oauthSeen.map((s) => s.path),
    ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server'],
  );
});

test('discovery refuses a console whose metadata names another issuer', async () => {
  const f = await serve({ oauth: { issuer: 'https://evil.example' } });
  const error = await failure(discover(f.url));
  assert.equal(error.code, ISSUER_MISMATCH);
  assert.match(error.message, /answers as https:\/\/evil\.example, not as http:\/\/127\.0\.0\.1:\d+; Codeweir does not sign in to it\./);
  assert.ok(!f.oauthSeen.some((s) => s.path.startsWith('/oauth/')), 'no sign-in is started');
});

test('discovery refuses resource metadata that names another MCP server', async () => {
  const f = await serve({ oauth: { resource: 'https://mcp-other.cloud.codeweir.com/mcp' } });
  const error = await failure(discover(f.url));
  assert.equal(error.code, RESOURCE_MISMATCH);
  assert.ok(!f.oauthSeen.some((s) => s.path.startsWith('/oauth/')));
});

test('discovery refuses a console on plain http away from this machine, without asking it', async () => {
  const f = await serve({ oauth: { authorizationServer: 'http://console.example' } });
  const error = await failure(discover(f.url));
  assert.equal(error.code, NO_SIGN_IN);
  assert.match(error.message, /is not an https address/);
  assert.equal(f.oauthSeen.length, 1, 'only the resource metadata was read');
});

test('a server without sign-in says so and names Set Token…', async () => {
  const f = await serve({ oauth: { prm: 'none' } });
  const error = await failure(discover(f.url));
  assert.equal(error.code, NO_SIGN_IN);
  assert.match(error.message, /^127\.0\.0\.1:\d+ does not offer signing in from the editor\. .*"Codeweir: Set Token…"/);
});

test('an unreachable server is unreachable, not "no sign-in"', async () => {
  const port = await freePort();
  const error = await failure(discover(`http://127.0.0.1:${port}/mcp`));
  assert.equal(error.code, 'unreachable');
});

test('the device authorization is a form post as codeweir-vscode, for the MCP URL, with no scope', async () => {
  const f = await serve();
  const code = await startDeviceSignIn(await discover(f.url));
  assert.equal(code.userCode, USER_CODE);
  assert.equal(code.verificationUri, `${f.origin}/oauth/device`);
  assert.equal(code.verificationUriComplete, `${f.origin}/oauth/device?user_code=${USER_CODE}`);
  assert.equal(code.expiresIn, 600);
  assert.equal(code.interval, 1);
  const post = f.oauthSeen.find((s) => s.path === '/oauth/device_authorization')!;
  assert.equal(post.method, 'POST');
  assert.equal(post.contentType, 'application/x-www-form-urlencoded');
  assert.deepEqual(post.form, { client_id: CLIENT_ID, resource: f.url });
  assert.equal(CLIENT_ID, 'codeweir-vscode');
});

test('polling: authorization_pending, then the token; every poll waits the interval and carries the device code', async () => {
  const { f, code, waits, run } = await signInWith(['authorization_pending', 'token']);
  const token = await run;
  assert.deepEqual(token, { accessToken: 'nxm_signed_in_1', expiresIn: 7776000, scope: 'vault.read tasks.write' });
  assert.deepEqual(waits, [5000, 5000]);
  const polls = tokenPolls(f);
  assert.equal(polls.length, 2);
  for (const p of polls) {
    assert.equal(p.contentType, 'application/x-www-form-urlencoded');
    assert.deepEqual(p.form, { grant_type: DEVICE_GRANT, device_code: code.deviceCode, client_id: CLIENT_ID });
  }
});

test('polling: slow_down adds 5 s to the interval from then on', async () => {
  const { waits, run } = await signInWith(['slow_down', 'authorization_pending', 'slow_down', 'token']);
  assert.equal((await run).accessToken, 'nxm_signed_in_1');
  assert.equal(SLOW_DOWN_S, 5);
  assert.deepEqual(waits, [5000, 10000, 10000, 15000]);
});

test('polling: access_denied stops with "You denied the sign-in."', async () => {
  const { f, run } = await signInWith(['authorization_pending', 'access_denied']);
  const error = await failure(run);
  assert.equal(error.code, DENIED);
  assert.equal(error.message, 'You denied the sign-in.');
  assert.equal(tokenPolls(f).length, 2, 'no poll after the answer');
});

test('polling: expired_token stops with "The code expired — sign in again."', async () => {
  const { run } = await signInWith(['expired_token']);
  const error = await failure(run);
  assert.equal(error.code, EXPIRED);
  assert.equal(error.message, 'The code expired — sign in again.');
});

test('polling: invalid_grant stops and says to sign in again', async () => {
  const { run } = await signInWith(['invalid_grant']);
  const error = await failure(run);
  assert.equal(error.code, 'invalid_grant');
  assert.equal(error.message, 'The sign-in code is no longer valid — sign in again.');
});

test('polling: a server error is tried again, waiting longer, and the sign-in still finishes', async () => {
  const { waits, run } = await signInWith(['server_error', 'server_error', 'token']);
  assert.equal((await run).accessToken, 'nxm_signed_in_1');
  assert.deepEqual(waits, [5000, 10000, 15000]);
});

test('polling: the code expiring on this side stops without another poll', async () => {
  let clock = 1_000_000;
  const f = await serve({ oauth: { polls: ['authorization_pending'], interval: 5 } });
  const server = await discover(f.url);
  const code = await startDeviceSignIn(server);
  const error = await failure(
    pollForToken(server, code, {
      now: () => clock,
      sleep: async (ms) => {
        clock += ms * 100; // ten minutes pass in two waits
      },
    }),
  );
  assert.equal(error.code, EXPIRED);
  assert.equal(tokenPolls(f).length, 1);
});

test('polling: Cancel stops the wait at once and asks nothing more', async () => {
  const f = await serve({ oauth: { polls: ['authorization_pending'] } });
  const server = await discover(f.url);
  const code: DeviceCode = { ...(await startDeviceSignIn(server)), interval: 30 };
  const listeners: Array<() => unknown> = [];
  let requested = false;
  const cancel: Cancel = {
    get isCancellationRequested() {
      return requested;
    },
    onCancellationRequested(l) {
      listeners.push(l);
      return { dispose: () => undefined };
    },
  };
  const fire = () => {
    requested = true;
    for (const l of listeners) l();
  };
  const started = Date.now();
  const run = pollForToken(server, code, { cancel });
  setTimeout(fire, 50);
  const error = await failure(run);
  assert.equal(error.code, CANCELLED);
  assert.ok(Date.now() - started < 5000, 'the 30 s wait was cut short');
  assert.equal(tokenPolls(f).length, 0);
});

test('polling: an OAuth error that is not a polling answer is shown with its description', async () => {
  const f = await serve();
  const server: AuthServer = { ...(await discover(f.url)), tokenEndpoint: `${f.origin}/oauth/nowhere` };
  const code: DeviceCode = { deviceCode: 'dc-1', userCode: USER_CODE, verificationUri: f.origin, expiresIn: 600, interval: 1 };
  const r = recorder();
  const wrong = await failure(pollForToken(server, code, { sleep: r.sleep }));
  assert.equal(wrong.code, 'not_found');
  assert.equal(wrong.message, 'Codeweir could not finish the sign-in: the fake says not_found (not_found).');
});

test('no token, device code or user code appears in an error text', async () => {
  for (const polls of [['access_denied'], ['expired_token'], ['invalid_grant']] as PollAnswer[][]) {
    const { code, run } = await signInWith(polls);
    const error = await failure(run);
    for (const secret of [code.deviceCode, code.userCode]) assert.ok(!error.message.includes(secret), error.message);
    await fake?.close();
    fake = undefined;
  }
});

test('Sign Out revokes: a form post with the token, and the MCP server refuses it afterwards', async () => {
  const { f, server, run } = await signInWith(['token']);
  const { accessToken } = await run;
  assert.equal(await revokeToken(server.revocationEndpoint!, accessToken), true);
  const post = f.oauthSeen.find((s) => s.path === '/oauth/revoke')!;
  assert.equal(post.contentType, 'application/x-www-form-urlencoded');
  assert.deepEqual(post.form, { token: accessToken, token_type_hint: 'access_token', client_id: CLIENT_ID });
  assert.deepEqual(f.revoked, [accessToken]);
});

test('revocation is best effort: an unreachable or silent console is false within the time, never an error', async () => {
  assert.equal(await revokeToken(`http://127.0.0.1:${await freePort()}/oauth/revoke`, 'nxm_x'), false);
  const silent = net.createServer(() => undefined);
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', () => r()));
  try {
    const started = Date.now();
    assert.equal(await revokeToken(`http://127.0.0.1:${(silent.address() as net.AddressInfo).port}/oauth/revoke`, 'nxm_x', 300), false);
    assert.ok(Date.now() - started < 3000);
  } finally {
    silent.close();
  }
  assert.equal(await revokeToken('http://console.example/oauth/revoke', 'nxm_x'), false, 'a token never travels over plain http to another machine');
});

test('where a token may travel: https, or http to this machine only; URLs compare without case in scheme and host', () => {
  for (const ok of ['https://acme.cloud.codeweir.com', 'http://127.0.0.1:8080/x', 'http://localhost/x', 'http://[::1]:9/x']) assert.ok(secureUrl(ok), ok);
  for (const bad of ['http://acme.cloud.codeweir.com', 'ftp://x', 'https://u:p@x', 'javascript:alert(1)', '', undefined]) assert.ok(!secureUrl(bad), String(bad));
  assert.ok(sameUrl('HTTPS://Acme.Cloud.Codeweir.com/', 'https://acme.cloud.codeweir.com'));
  assert.ok(sameUrl('https://x.com:443/mcp', 'https://x.com/mcp/'));
  assert.ok(!sameUrl('https://x.com/MCP', 'https://x.com/mcp'));
  assert.ok(!sameUrl('https://x.com', 'https://y.com'));
});

test("the transport is the 'http' and 'https' modules by those names, which VS Code patches for its proxy", () => {
  const src = fs.readFileSync(path.join(__dirname, '../../../src/core/signIn.ts'), 'utf8');
  assert.match(src, /from 'http';/);
  assert.match(src, /from 'https';/);
  assert.doesNotMatch(src, /from 'node:https?'/);
  assert.doesNotMatch(src, /\bfetch\(/);
});

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}
