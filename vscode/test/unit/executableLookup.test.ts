// Ported from the IntelliJ plugin's ExecutableLookupTest.kt.
import { strict as assert } from 'node:assert';
import * as path from 'node:path';
import { test } from 'node:test';
import { findExecutable } from '../../src/core/executableLookup';

const exists =
  (...paths: string[]) =>
  (f: string): boolean =>
    paths.includes(f);

test('finds the first directory on PATH that holds the command', () => {
  const found = findExecutable(
    'claude',
    '/usr/bin:/opt/homebrew/bin:/home/a/.local/bin',
    false,
    undefined,
    exists('/opt/homebrew/bin/claude', '/home/a/.local/bin/claude'),
  );
  assert.equal(found, '/opt/homebrew/bin/claude');
});

test('none, empty PATH, blank name', () => {
  assert.equal(findExecutable('claude', '/usr/bin:/bin', false, undefined, exists()), undefined);
  assert.equal(findExecutable('claude', '', false, undefined, exists('/claude')), undefined);
  assert.equal(findExecutable('claude', undefined, false, undefined, exists('/claude')), undefined);
  assert.equal(findExecutable(' ', '/usr/bin', false, undefined, exists('/usr/bin/ ')), undefined);
});

test('Windows tries PATHEXT, lower-cased, and the semicolon separator; quotes around a directory are dropped', () => {
  const dir = 'C:\\Users\\a\\AppData\\Roaming\\npm';
  const want = path.win32.join(dir, 'claude.cmd');
  const found = findExecutable('claude', `C:\\Windows;"${dir}"`, true, '.COM;.EXE;.BAT;.CMD', exists(want));
  assert.equal(found, want);
  // Without PATHEXT the default list is used.
  assert.equal(findExecutable('claude', dir, true, undefined, exists(path.win32.join(dir, 'claude.exe'))), path.win32.join(dir, 'claude.exe'));
  // A bare name that exists as it is comes first.
  assert.equal(findExecutable('claude', dir, true, '.EXE', exists(path.win32.join(dir, 'claude'), path.win32.join(dir, 'claude.exe'))), path.win32.join(dir, 'claude'));
});

test('a real lookup on this machine finds sh and not a made-up name', { skip: process.platform === 'win32' }, () => {
  const p = process.env.PATH;
  assert.notEqual(findExecutable('sh', p, false), undefined);
  assert.equal(findExecutable('codeweir-no-such-command-4f2a', p, false), undefined);
});
