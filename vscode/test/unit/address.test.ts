// The CLI's address rule (cli/lib/address.js), with the CLI's own cases.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mcpUrl } from '../../src/core/address';

test('the console address becomes its MCP endpoint; other URLs are kept', () => {
  const want = 'https://mcp-acme.cloud.codeweir.com/mcp';
  for (const a of [
    'acme.cloud.codeweir.com',
    'https://acme.cloud.codeweir.com/tasks?x=1',
    'mcp-acme.cloud.codeweir.com',
    'https://mcp-acme.cloud.codeweir.com/mcp',
    'https://MCP-ACME.cloud.codeweir.com/mcp',
  ]) {
    assert.equal(mcpUrl(a), want, a);
  }
  assert.equal(mcpUrl('https://mcp.example.com'), 'https://mcp.example.com/mcp');
  assert.equal(mcpUrl('https://mcp.example.com/custom/mcp'), 'https://mcp.example.com/custom/mcp');
  assert.equal(mcpUrl('http://127.0.0.1:31100/mcp'), 'http://127.0.0.1:31100/mcp');
  assert.equal(mcpUrl('a.b.cloud.codeweir.com'), 'https://a.b.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl(''), undefined);
  assert.equal(mcpUrl('ftp://x/mcp'), undefined);
  assert.equal(mcpUrl('https://user:pw@x/mcp'), undefined);
});

test('blanks around the address and a fragment do not count', () => {
  assert.equal(mcpUrl('  acme.cloud.codeweir.com  '), 'https://mcp-acme.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl('https://mcp.example.com/mcp#x'), 'https://mcp.example.com/mcp');
  assert.equal(mcpUrl(null), undefined);
  assert.equal(mcpUrl(undefined), undefined);
});

test("§252.8: a company's name alone is <name>.cloud.codeweir.com (the CLI's bare-name cases)", () => {
  const want = 'https://mcp-acme.cloud.codeweir.com/mcp';
  for (const a of ['acme', ' ACME ', 'Acme', 'mcp-acme']) assert.equal(mcpUrl(a), want, a);
  assert.equal(mcpUrl('acme-pay2'), 'https://mcp-acme-pay2.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl('7eleven'), 'https://mcp-7eleven.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl('parkpay'), 'https://mcp-parkpay.cloud.codeweir.com/mcp');
  // No exceptions: localhost alone is a company name too.
  assert.equal(mcpUrl('localhost'), 'https://mcp-localhost.cloud.codeweir.com/mcp');
  // Only a single label typed on its own: a port, a path, a dot or a scheme
  // makes it an address, as before.
  assert.equal(mcpUrl('acme:8080'), 'https://acme:8080/mcp');
  assert.equal(mcpUrl('acme/x'), 'https://acme/x');
  assert.equal(mcpUrl('https://acme'), 'https://acme/mcp');
  assert.equal(mcpUrl('acme.example.com'), 'https://acme.example.com/mcp');
  assert.equal(mcpUrl('127.0.0.1:31100'), 'https://127.0.0.1:31100/mcp');
  assert.equal(mcpUrl('http://localhost:31100/mcp'), 'http://localhost:31100/mcp');
  // Not a DNS label: no cloud name is made up.
  assert.notEqual(mcpUrl('-acme'), want);
  assert.notEqual(mcpUrl('a'.repeat(64)), 'https://mcp-' + 'a'.repeat(64) + '.cloud.codeweir.com/mcp');
  assert.equal(mcpUrl('ac me'), undefined);
});
