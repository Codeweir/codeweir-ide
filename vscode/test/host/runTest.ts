// The extension-host tests: a real VS Code, downloaded by @vscode/test-electron
// into .vscode-test/, runs the extension against a fake Codeweir MCP server
// started here. They run on the engine minimum and on the current stable
// release (CODEWEIR_TEST_VERSIONS="1.90.0,stable" by default).
//
// The workspace is a throwaway git repository on the branch
// codeweir/482-partial-refunds, so the status bar has a task to show. The
// connection first comes from CODEWEIR_MCP_URL and CODEWEIR_MCP_TOKEN, the
// environment fallback. The suite then points the address at the fake server
// and signs in through its device flow; VS Code's secret storage is kept in
// memory (--use-inmemory-secretstorage), so the keychain is never touched.

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { startFake } from '../fakeServer';

const root = path.resolve(__dirname, '../../..');
const engine = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).engines.vscode).replace(/^\^/, '');

function workspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeweir-host-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('checkout', '-q', '-b', 'codeweir/482-partial-refunds');
  fs.writeFileSync(path.join(dir, 'README.md'), '# a test workspace\n');
  git('add', 'README.md');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'init');
  return dir;
}

async function main(): Promise<void> {
  const versions = (process.env.CODEWEIR_TEST_VERSIONS ?? `${engine},stable`).split(',').map((v) => v.trim()).filter(Boolean);
  const fake = await startFake({ session: 'host-session' });
  const dir = workspace();
  const results: string[] = [];
  const profiles: string[] = [];
  try {
    for (const version of versions) {
      const before = fake.seen.length;
      fake.resetOAuth();
      console.log(`\n=== VS Code ${version} ===`);
      // A fresh profile per version, in a short path: VS Code's IPC socket
      // lives in the user-data-dir, and macOS limits socket paths to 103 bytes.
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
      profiles.push(profile);
      await runTests({
        version,
        extensionDevelopmentPath: root,
        extensionTestsPath: path.join(__dirname, 'suite', 'index'),
        launchArgs: [dir, `--user-data-dir=${path.join(profile, 'u')}`, `--extensions-dir=${path.join(profile, 'x')}`, '--use-inmemory-secretstorage'],
        extensionTestsEnv: { CODEWEIR_MCP_URL: fake.url, CODEWEIR_MCP_TOKEN: 'nxm_test', CODEWEIR_TEST_VERSION: version },
      });
      // What the extension sent, as the fake server saw it.
      const seen = fake.seen.slice(before);
      const init = seen.find((s) => s.method === 'initialize');
      const clientInfo = (init?.body.params as { clientInfo?: { name?: string } } | undefined)?.clientInfo;
      if (clientInfo?.name !== 'codeweir-vscode') throw new Error(`initialize carried clientInfo ${JSON.stringify(clientInfo)}`);
      const tools = seen.filter((s) => s.method === 'tools/call').map((s) => (s.body.params as { name: string }).name);
      for (const t of ['list_tasks', 'get_task']) if (!tools.includes(t)) throw new Error(`the extension never called ${t}`);
      const later = seen.filter((s) => s.method !== 'initialize' && !s.refused);
      if (later.some((s) => s.headers['mcp-session-id'] === undefined)) throw new Error('a request after initialize lacked Mcp-Session-Id');
      // The sign-ins, as the fake console saw them: two device flows as
      // codeweir-vscode for the MCP URL, each one pending poll and then the
      // token; the first token revoked from the console's side, the second by
      // Sign Out.
      const oauth = fake.oauthSeen;
      const devices = oauth.filter((s) => s.path === '/oauth/device_authorization');
      if (devices.length !== 2 || devices.some((d) => d.form.client_id !== 'codeweir-vscode' || d.form.resource !== fake.url || 'scope' in d.form)) {
        throw new Error(`device authorizations: ${JSON.stringify(devices)}`);
      }
      const polls = oauth.filter((s) => s.path === '/oauth/token').length;
      if (polls !== 4) throw new Error(`expected 4 token polls (pending, token, twice), saw ${polls}`);
      const signOut = oauth.filter((s) => s.path === '/oauth/revoke' && s.form.client_id === 'codeweir-vscode');
      if (signOut.length !== 1 || signOut[0].form.token !== 'nxm_signed_in_2') throw new Error(`Sign Out's revocation: ${JSON.stringify(signOut)}`);
      if (fake.revoked.join(',') !== 'nxm_signed_in_1,nxm_signed_in_2') throw new Error(`revoked: ${fake.revoked.join(',')}`);
      results.push(
        `${version}: passed (${seen.length} requests to the MCP endpoint: ${tools.length} tool calls; ${oauth.length} to the sign-in doors: ${devices.length} sign-ins, ${polls} polls, ${fake.revoked.length} revoked)`,
      );
    }
  } finally {
    await fake.close();
    for (const d of [dir, ...profiles]) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log('\n' + results.join('\n'));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
