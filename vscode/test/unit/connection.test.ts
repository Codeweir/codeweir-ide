// Where the MCP URL and the token come from: the setting and secret storage,
// or the environment when neither is set.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resolveConnection } from '../../src/core/connection';
import { CodeweirError, NOT_CONFIGURED, SETTINGS_CODES, userMessage } from '../../src/core/errors';

const env = { CODEWEIR_MCP_URL: 'https://mcp.example.com/mcp', CODEWEIR_MCP_TOKEN: 'nxm_env' };

function refused(f: () => unknown): CodeweirError {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof CodeweirError);
    return e;
  }
  assert.fail('expected a CodeweirError');
}

test('the address setting goes through the address rule; the stored token is used', () => {
  assert.deepEqual(resolveConnection(' acme.cloud.codeweir.com ', ' nxm_a ', env), {
    url: 'https://mcp-acme.cloud.codeweir.com/mcp',
    token: 'nxm_a',
    source: 'settings',
  });
});

test('neither set: the environment, as npx codeweir init sets it', () => {
  assert.deepEqual(resolveConnection('', undefined, env), { url: 'https://mcp.example.com/mcp', token: 'nxm_env', source: 'environment' });
  assert.equal(resolveConnection(undefined, '  ', { ...env, CODEWEIR_MCP_URL: 'acme.cloud.codeweir.com' }).url, 'https://mcp-acme.cloud.codeweir.com/mcp');
});

test('one of the two set: the environment is not mixed in', () => {
  const noToken = refused(() => resolveConnection('acme.cloud.codeweir.com', undefined, env));
  assert.equal(noToken.code, NOT_CONFIGURED);
  assert.match(noToken.message, /Codeweir has no token: run "Codeweir: Set Token…"/);
  const noAddress = refused(() => resolveConnection('', 'nxm_a', env));
  assert.equal(noAddress.code, NOT_CONFIGURED);
  assert.match(noAddress.message, /no address/);
});

test('nothing anywhere, half an environment, and a bad address say what to set', () => {
  const nothing = refused(() => resolveConnection('', '', {}));
  assert.equal(nothing.code, NOT_CONFIGURED);
  assert.match(nothing.message, /^Codeweir is not set up: put your Codeweir console's address in the codeweir.address setting/);
  assert.equal(refused(() => resolveConnection('', '', { CODEWEIR_MCP_URL: env.CODEWEIR_MCP_URL })).code, NOT_CONFIGURED);
  assert.equal(refused(() => resolveConnection('ftp://x', 'nxm_a', {})).code, 'bad_url');
  assert.equal(refused(() => resolveConnection('', '', { ...env, CODEWEIR_MCP_URL: 'ftp://x' })).code, 'bad_url');
});

test('the token never appears in an error text', () => {
  for (const f of [
    () => resolveConnection('ftp://x', 'nxm_secret', {}),
    () => resolveConnection('', 'nxm_secret', {}),
    () => resolveConnection('', '', { CODEWEIR_MCP_URL: 'ftp://x', CODEWEIR_MCP_TOKEN: 'nxm_secret' }),
  ]) {
    assert.ok(!refused(f).message.includes('nxm_secret'));
  }
});

test('the failures a new address or token fixes offer the settings', () => {
  for (const code of [NOT_CONFIGURED, 'unauthorized', 'forbidden', 'bad_url', 'scope_missing']) assert.ok(SETTINGS_CODES.has(code), code);
  assert.ok(!SETTINGS_CODES.has('gates_open'));
  assert.equal(userMessage(new CodeweirError('as the console wrote it')), 'as the console wrote it');
  assert.equal(userMessage(new Error('boom')), 'Codeweir failed unexpectedly: boom');
});
