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
