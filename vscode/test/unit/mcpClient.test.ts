// The JSON-RPC client against a fake of the MCP endpoint, over a real local
// HTTP connection. Ported from the IntelliJ plugin's McpClientTest.kt, plus
// the CLI doctor's event-stream and session-id cases.
import { strict as assert } from 'node:assert';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { afterEach, test } from 'node:test';
import { CodeweirApi } from '../../src/core/api';
import { CodeweirError } from '../../src/core/errors';
import { McpClient, PROTOCOL_VERSION } from '../../src/core/mcpClient';
import { OPEN, TASK_FILTERS } from '../../src/core/model';
import { FakeMcp, FakeOptions, startFake } from '../fakeServer';
import { GET_TASK, LIST_TASKS } from '../fixtures';

let fake: FakeMcp | undefined;

afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function serve(options: FakeOptions = {}): Promise<FakeMcp> {
  fake = await startFake(options);
  return fake;
}

function api(f: FakeMcp, token = 'nxm_test'): CodeweirApi {
  return new CodeweirApi(new McpClient(f.url, token, { clientVersion: 'test' }));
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

test('initialize comes first, then tools/call with the token, both Accept types and the negotiated version', async () => {
  const f = await serve();
  const task = await api(f).getTask(482);

  assert.equal(task.id, 482);
  assert.deepEqual(
    f.seen.map((s) => s.method),
    ['initialize', 'notifications/initialized', 'tools/call'],
  );
  for (const r of f.seen) {
    assert.equal(r.headers.authorization, 'Bearer nxm_test');
    assert.ok(r.headers.accept!.includes('application/json'));
    assert.ok(r.headers.accept!.includes('text/event-stream'));
    assert.ok(r.headers['content-type']!.startsWith('application/json'));
  }
  const init = f.seen[0].body.params as Record<string, unknown>;
  assert.equal(init.protocolVersion, PROTOCOL_VERSION);
  assert.equal(PROTOCOL_VERSION, '2025-06-18');
  assert.deepEqual(init.clientInfo, { name: 'codeweir-vscode', version: 'test' });
  assert.equal(f.seen[0].headers['mcp-protocol-version'], undefined);
  assert.equal(f.seen[2].headers['mcp-protocol-version'], '2025-06-18');
  const call = f.seen[2].body.params as { name: string; arguments: Record<string, unknown> };
  assert.equal(call.name, 'get_task');
  assert.deepEqual(call.arguments, { task: 482 });
});

test('initialize runs once per client; the filters reach list_tasks as their wire values', async () => {
  const f = await serve();
  const client = api(f);
  await client.listTasks('payments-api', TASK_FILTERS[2]);
  await client.listTasks(undefined, OPEN, 5);
  for (const filter of TASK_FILTERS) await client.listTasks(undefined, filter);

  assert.equal(f.seen.filter((s) => s.method === 'initialize').length, 1);
  const args = f.calls().map((c) => (c.body.params as { arguments: Record<string, unknown> }).arguments);
  assert.deepEqual(args[0], { project: 'payments-api', state: 'needs_draft' });
  assert.deepEqual(args[1], { state: 'open', limit: 5 });
  assert.deepEqual(
    args.slice(2).map((a) => a.state),
    ['open', 'mine', 'needs_draft', 'all'],
  );
  assert.deepEqual(
    TASK_FILTERS.map((x) => x.label),
    ['Open', 'Mine', 'Needs a draft', 'All'],
  );
});

test('tools/list gives the tool count for Test Connection', async () => {
  const f = await serve();
  assert.equal((await api(f).toolNames()).length, 3);
  assert.equal((await api(f).server()).name, 'codeweir-knowledge');
  assert.equal((await api(f).server()).version, '1.93.7');
});

test('an isError result carries the console message verbatim and its code', async () => {
  const message = 'ai-coder writes the draft automatically when BA story review is decided.';
  const f = await serve({
    tools: {
      delegate_task: () => ({
        isError: true,
        text: message,
        structured: { error: 'gates_open', waiting_on: { gate: 2, name: 'BA story review', holders: ['Aysel K.'] } },
      }),
    },
  });
  const error = await failure(api(f).delegateTask(482, '  use the new ledger  '));
  assert.equal(error.message, message);
  assert.equal(error.code, 'gates_open');
  assert.equal((error.details?.waiting_on as { gate: number }).gate, 2);
  const args = (f.calls()[0].body.params as { arguments: Record<string, unknown> }).arguments;
  assert.equal(args.note, 'use the new ledger');
});

test('an isError result without text falls back to the structured message, then the code', async () => {
  const f = await serve({
    tools: {
      delegate_task: () => ({ isError: true, text: '', structured: { error: 'draft_open', message: 'A draft is open.' } }),
      attach_draft: () => ({ isError: true, text: '', structured: { error: 'branch_missing' } }),
    },
  });
  assert.equal((await failure(api(f).delegateTask(1, undefined))).message, 'A draft is open.');
  assert.equal((await failure(api(f).attachDraft(1, 'b'))).message, 'branch_missing');
  const args = (f.calls()[0].body.params as { arguments: Record<string, unknown> }).arguments;
  assert.deepEqual(args, { task: 1 }, 'no note key when there is no note');
});

test('scope_missing is an error the developer can act on', async () => {
  const message =
    'Your Codeweir token can read but not change tasks. An admin can issue you a token with “Create tasks and attach drafts” on the Users page.';
  const f = await serve({
    tools: { create_task: () => ({ isError: true, text: message, structured: { error: 'scope_missing', scope: 'tasks.write' } }) },
  });
  const error = await failure(api(f).createTask('payments-api', 'Partial refunds'));
  assert.equal(error.message, message);
  assert.equal(error.code, 'scope_missing');
  assert.equal(error.details?.scope, 'tasks.write');
});

test('an event-stream answer is read too, after other events', async () => {
  const f = await serve({
    sse: true,
    tools: {
      attach_draft: () => ({
        structured: { result: 'opened', mr_iid: 12, next: 'G5 Code review (human) is waiting on Tural H. in the console.' },
      }),
    },
  });
  const attached = await api(f).attachDraft(482, 'codeweir/482-partial-refunds');
  assert.equal(attached.result, 'opened');
  assert.equal(attached.mrIid, 12);
  const args = (f.calls()[0].body.params as { arguments: Record<string, unknown> }).arguments;
  assert.equal(args.branch, 'codeweir/482-partial-refunds');
});

test('an event stream left open after the answer does not hang the call', async () => {
  const f = await serve({ sse: true, keepStreamOpen: true });
  const client = new CodeweirApi(new McpClient(f.url, 'nxm_test', { timeoutMs: 3000 }));
  const t0 = Date.now();
  const list = await client.listTasks(undefined, OPEN);
  assert.equal(list.tasks.length, 2);
  assert.ok(Date.now() - t0 < 2500, 'answered as soon as the event arrived');
});

test('the Mcp-Session-Id from initialize is carried on every later request, JSON and event stream', async () => {
  for (const sse of [false, true]) {
    const f = await serve({ session: 's1', sse });
    const client = api(f);
    await client.getTask(482);
    await client.listTasks(undefined, OPEN);
    assert.equal(f.seen[0].headers['mcp-session-id'], undefined);
    for (const s of f.seen.slice(1)) assert.equal(s.headers['mcp-session-id'], 's1', `${s.method} (sse ${sse})`);
    await f.close();
    fake = undefined;
  }
});

test('a server that forgot the session (404) gets a new initialize, and the call is made again', async () => {
  const f = await serve({ session: 's1' });
  const client = api(f);
  await client.getTask(482);
  f.forgetSession = true;
  const task = await client.getTask(482);
  assert.equal(task.id, 482);
  assert.deepEqual(
    f.seen.map((s) => s.method),
    ['initialize', 'notifications/initialized', 'tools/call', 'tools/call', 'initialize', 'notifications/initialized', 'tools/call'],
  );
  assert.equal(f.seen[6].headers['mcp-session-id'], 's1-2');
});

test('a JSON-RPC error is reported with its message', async () => {
  const f = await serve({ tools: {} });
  const error = await failure(api(f).getTask(1));
  assert.equal(error.message, 'unknown tool "get_task"');
  assert.equal(error.code, 'rpc_-32602');
});

test('a refused token is a 401 that says how to fix it', async () => {
  const f = await serve();
  const error = await failure(api(f, 'nxm_wrong').getTask(1));
  assert.equal(error.code, 'unauthorized');
  assert.match(error.message, /^The Codeweir MCP server refused the token \(HTTP 401\)\. /);
  const hinted = await failure(
    new CodeweirApi(new McpClient(f.url, 'nxm_wrong', { tokenHint: 'Check CODEWEIR_MCP_TOKEN, or ask an admin for a new one.' })).getTask(1),
  );
  assert.equal(hinted.message, 'The Codeweir MCP server refused the token (HTTP 401). Check CODEWEIR_MCP_TOKEN, or ask an admin for a new one.');
});

test('a 401 for a signed-in token is the error the extension hands over, once per refused call', async () => {
  const f = await serve();
  let calls = 0;
  const client = new McpClient(f.url, 'nxm_revoked', {
    onUnauthorized: () => {
      calls++;
      return new CodeweirError('Your Codeweir sign-in has ended. Sign in again to go on.', 'sign_in_ended');
    },
  });
  const error = await failure(new CodeweirApi(client).getTask(1));
  assert.equal(error.code, 'sign_in_ended');
  assert.equal(calls, 1);
  // A hook that returns nothing leaves the usual text.
  const plain = await failure(new CodeweirApi(new McpClient(f.url, 'nxm_wrong', { onUnauthorized: () => undefined })).getTask(1));
  assert.equal(plain.code, 'unauthorized');
});

test('a 403 says the token is not allowed here', async () => {
  const f = await serve({ tools: { get_task: () => ({ raw: { status: 403, type: 'text/plain', body: 'forbidden' } }) } });
  const error = await failure(api(f).getTask(1));
  assert.equal(error.code, 'forbidden');
  assert.match(error.message, /does not allow this token here \(HTTP 403\)/);
});

test('another HTTP status, a redirect and an answer that is not JSON say so', async () => {
  const f = await serve({
    tools: {
      get_task: () => ({ raw: { status: 502, type: 'text/plain', body: '  bad gateway  ' } }),
      list_tasks: () => ({ raw: { status: 200, type: 'application/json', body: '<html>' } }),
      create_task: () => ({ raw: { status: 302, type: 'text/plain', body: '' } }),
    },
  });
  const e502 = await failure(api(f).getTask(1));
  assert.equal(e502.code, 'http_502');
  assert.equal(e502.message, 'The Codeweir MCP server answered HTTP 502: bad gateway');
  assert.match((await failure(api(f).listTasks(undefined, OPEN))).message, /^The MCP server answered something that is not JSON: <html>/);
  const redirect = await failure(api(f).createTask('p', 'r'));
  assert.equal(redirect.code, 'redirect');
  assert.match(redirect.message, /put that URL in the codeweir.address setting\.$/);
});

test('a failed answer typed as an event stream still shows its body', async () => {
  const f = await serve({ tools: { get_task: () => ({ raw: { status: 500, type: 'text/event-stream', body: 'database down' } }) } });
  const error = await failure(api(f).getTask(1));
  assert.equal(error.code, 'http_500');
  assert.equal(error.message, 'The Codeweir MCP server answered HTTP 500: database down');
});

test('an answer without structured content names the tool', async () => {
  const f = await serve({ tools: { get_task: () => ({ text: 'just text' }) } });
  const error = await failure(api(f).getTask(1));
  assert.match(error.message, /answered get_task without structured content/);
});

test('an unreachable server says so', async () => {
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const error = await failure(new CodeweirApi(new McpClient(`http://127.0.0.1:${port}/mcp`, 'nxm_test')).getTask(1));
  assert.equal(error.code, 'unreachable');
  assert.match(error.message, /is unreachable: .*ECONNREFUSED/);
});

test('a server that does not answer in time is unreachable', async () => {
  const silent = net.createServer(() => undefined);
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', () => r()));
  const port = (silent.address() as net.AddressInfo).port;
  try {
    const error = await failure(new CodeweirApi(new McpClient(`http://127.0.0.1:${port}/mcp`, 't', { timeoutMs: 300 })).getTask(1));
    assert.equal(error.code, 'unreachable');
    assert.match(error.message, /did not answer within \d+ s/);
  } finally {
    silent.close();
  }
});

test('a URL that is not http is refused before any request', async () => {
  const f = await serve();
  const error = await failure(new CodeweirApi(new McpClient('mcp.example/mcp', 'nxm_test')).getTask(1));
  assert.equal(error.code, 'bad_url');
  assert.equal(f.seen.length, 0);
});

test("the transport is the 'http' and 'https' modules by those names, which VS Code patches for its proxy", () => {
  // The extension host hands out its proxy-aware http and https only for the
  // exact names 'http' and 'https'; 'node:http' would bypass the proxy.
  const src = fs.readFileSync(path.join(__dirname, '../../../src/core/mcpClient.ts'), 'utf8');
  assert.match(src, /from 'http';/);
  assert.match(src, /from 'https';/);
  assert.doesNotMatch(src, /from 'node:https?'/);
  assert.doesNotMatch(src, /\bfetch\(/);
});

test('the fixtures used here are the ones the decoding tests read', () => {
  assert.ok(GET_TASK.includes('"id":482') && LIST_TASKS.includes('"truncated":true'));
});
