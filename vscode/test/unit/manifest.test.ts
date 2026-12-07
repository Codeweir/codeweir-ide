// package.json as the Marketplace and VS Code read it.
import { strict as assert } from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';

const root = path.join(__dirname, '../../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('identity: Codeweir.codeweir 0.1.1, Apache-2.0, the PNG icon, AI/Chat/Other', () => {
  // The publisher is spelt as both registries hold it: the Marketplace's
  // publisher id and the Open VSX namespace are "Codeweir", and Open VSX
  // compares the case exactly. VS Code compares extension ids without case,
  // so the id people install stays codeweir.codeweir.
  assert.equal(pkg.publisher, 'Codeweir');
  assert.equal(`${pkg.publisher}.${pkg.name}`.toLowerCase(), 'codeweir.codeweir');
  assert.equal(pkg.displayName, 'Codeweir');
  assert.equal(pkg.version, '0.1.1');
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.icon, 'media/icon.png');
  assert.ok(fs.existsSync(path.join(root, pkg.icon)));
  assert.deepEqual(pkg.categories, ['AI', 'Chat', 'Other']);
  assert.equal(pkg.repository.url, 'https://github.com/Codeweir/codeweir-ide');
  assert.equal(pkg.homepage, 'https://codeweir.com');
  assert.equal(pkg.bugs.url, 'https://github.com/Codeweir/codeweir-ide/issues');
  assert.equal(pkg.galleryBanner.color, '#1c1b19');
});

test('no runtime dependencies; @types/vscode is the engine minimum', () => {
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.engines.vscode, '^' + pkg.devDependencies['@types/vscode']);
  assert.equal(pkg.main, './dist/extension.js');
});

test('the MCP provider, the views and the address setting', () => {
  assert.deepEqual(pkg.contributes.mcpServerDefinitionProviders, [{ id: 'codeweir', label: 'Codeweir' }]);
  assert.deepEqual(
    pkg.contributes.views.codeweir.map((v: { id: string }) => v.id),
    ['codeweir.tasks', 'codeweir.task'],
  );
  assert.equal(pkg.contributes.viewsContainers.activitybar[0].icon, 'media/codeweir.svg');
  const svg = fs.readFileSync(path.join(root, 'media/codeweir.svg'), 'utf8');
  assert.ok(svg.includes('currentColor') && !/#[0-9a-f]{3,6}/i.test(svg), 'the activity-bar mark is one colour, the theme’s');
  const props = pkg.contributes.configuration.properties;
  assert.deepEqual(Object.keys(props), ['codeweir.address']);
  assert.equal(props['codeweir.address'].scope, 'application', 'a workspace cannot point the token at another server');
});

test('every command is in the Codeweir category, and every menu entry names a contributed command', () => {
  const ids = new Set(pkg.contributes.commands.map((c: { command: string }) => c.command));
  for (const c of pkg.contributes.commands) assert.equal(c.category, 'Codeweir', c.command);
  for (const [where, entries] of Object.entries(pkg.contributes.menus) as Array<[string, Array<{ command: string }>]>) {
    for (const e of entries) assert.ok(ids.has(e.command), `${where}: ${e.command}`);
  }
  const context = pkg.contributes.menus['view/item/context'].map((e: { command: string; group: string }) => `${e.group} ${e.command}`);
  assert.deepEqual(context, [
    '1_task@1 codeweir.implementWithClaude',
    '1_task@2 codeweir.implementWithCopilot',
    '1_task@3 codeweir.copyPrompt',
    '1_task@4 codeweir.delegate',
    '1_task@5 codeweir.attachBranch',
    '2_open@1 codeweir.openInConsole',
  ]);
});

test('the extension sources, manifest and readme carry only the new name', () => {
  const old = ['n', 'e', 'x', 'i', 'u', 'm'].join('');
  const files = ['package.json', 'README.md', 'CHANGELOG.md', ...walk(path.join(root, 'src')), ...walk(path.join(root, 'media')), ...walk(path.join(root, 'test'))];
  for (const f of files) {
    const p = path.isAbsolute(f) ? f : path.join(root, f);
    if (!fs.existsSync(p) || p.endsWith('.png')) continue;
    assert.ok(!fs.readFileSync(p, 'utf8').toLowerCase().includes(old), p);
  }
});

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
