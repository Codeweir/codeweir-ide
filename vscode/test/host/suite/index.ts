// Runs inside VS Code's extension host. A small runner instead of a test
// framework: each test runs in order with a time limit, and the first
// failure fails the run, which fails the VS Code process.

import { strict as assert } from 'node:assert';
import * as vscode from 'vscode';
import type { TestApi } from '../../../src/extension';

const ID = 'codeweir.codeweir';
const tests: Array<[string, () => Promise<void>]> = [];
const test = (name: string, run: () => Promise<void>) => tests.push([name, run]);
let api: TestApi;

async function until<T>(what: string, read: () => T | Promise<T>, ok: (v: T) => boolean, ms = 30_000): Promise<T> {
  const deadline = Date.now() + ms;
  let last: T = await read();
  while (!ok(last)) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; last value: ${JSON.stringify(last)}`);
    await new Promise((r) => setTimeout(r, 250));
    last = await read();
  }
  return last;
}

test('the extension activates', async () => {
  const ext = vscode.extensions.getExtension<TestApi>(ID);
  assert.ok(ext, `${ID} is installed`);
  api = (await ext.activate()) as TestApi;
  assert.ok(ext.isActive);
  assert.ok(api, 'the test API is returned in test mode');
});

test('every contributed command is registered', async () => {
  const contributed = (vscode.extensions.getExtension(ID)!.packageJSON.contributes.commands as Array<{ command: string }>).map((c) => c.command);
  const all = new Set(await vscode.commands.getCommands(true));
  const missing = contributed.filter((c) => !all.has(c));
  assert.deepEqual(missing, []);
  assert.equal(contributed.length, 15);
});

test('the Codeweir container opens with its two views', async () => {
  await vscode.commands.executeCommand('workbench.view.extension.codeweir');
  await vscode.commands.executeCommand('codeweir.tasks.focus');
  await vscode.commands.executeCommand('codeweir.task.focus');
});

test("the Tasks view lists the fake server's tasks", async () => {
  await api.reloadTasks();
  const rows = await api.taskRows();
  assert.deepEqual(rows, [
    {
      label: '#482 Partial refunds',
      description: 'HIGH · G5 waits on Tural H. · draft !12',
      tooltip: '#482 Partial refunds\nHIGH · G5 waits on Tural H. · draft !12\nProject: payments-api',
    },
    { label: '#491 Fresh idea', description: 'running', tooltip: '#491 Fresh idea\nrunning\nProject: payments-api' },
  ]);
});

test('Test Connection names the fake server', async () => {
  const text = await vscode.commands.executeCommand<string>('codeweir.testConnection');
  assert.equal(text, 'Codeweir: connected to codeweir-knowledge 1.93.7 · 3 tools');
});

test('Show Task puts the task in the Task view', async () => {
  await vscode.commands.executeCommand('codeweir.showTask', 482);
  await until('the Task view to show #482', () => api.shownTaskId(), (id) => id === 482);
  const html = api.shownHtml();
  assert.ok(html.includes('<h3>#482 Partial refunds</h3>'), html);
  assert.ok(html.includes('data-command="delegate" data-task="482" disabled'), 'can.delegate greys the button out');
});

test('the status bar shows the task the branch names', async () => {
  await until('the status bar text', () => api.statusText(), (t) => t === 'Codeweir #482 · G5 waits on Tural H.', 45_000);
});

test('the MCP provider is registered exactly when the editor has the API', async () => {
  const lm = (vscode as unknown as { lm?: { registerMcpServerDefinitionProvider?: unknown } }).lm;
  const has = typeof lm?.registerMcpServerDefinitionProvider === 'function';
  assert.equal(api.mcpProvided, has);
  if (has) {
    // VS Code's own McpHttpServerDefinition: the URL, and no token until the server is started.
    const url = process.env.CODEWEIR_MCP_URL!;
    const defs = await api.mcp!.provide();
    assert.equal(defs.length, 1);
    assert.equal(defs[0].label, 'Codeweir');
    assert.equal(defs[0].uri, vscode.Uri.parse(url, true).toString());
    assert.equal(defs[0].headers.Authorization, undefined, 'the listed definition holds no token');
    const resolved = await api.mcp!.resolveFirst();
    assert.equal(resolved?.headers.Authorization, 'Bearer ' + process.env.CODEWEIR_MCP_TOKEN);
  } else {
    assert.equal(api.mcp, undefined);
  }
  console.log(`  VS Code ${vscode.version}: MCP provider ${has ? 'registered' : 'not available, not registered'}; chat ${api.chatAvailable ? 'available' : 'not available'}`);
});

export async function run(): Promise<void> {
  let passed = 0;
  let failed = 0;
  for (const [name, body] of tests) {
    const started = Date.now();
    try {
      await Promise.race([
        body(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 60 s')), 60_000)),
      ]);
      passed++;
      console.log(`  ok    ${name} (${Date.now() - started} ms)`);
    } catch (e) {
      failed++;
      console.log(`  FAIL  ${name}\n        ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      break;
    }
  }
  console.log(`  ${passed} of ${tests.length} host tests passed on VS Code ${vscode.version}`);
  if (failed > 0) throw new Error(`${failed} host test(s) failed`);
}
