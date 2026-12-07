// The console's rule plus the plugins' own codeweir/<id>-; ported from the
// IntelliJ plugin's BranchTaskTest.kt.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { branchTaskId as id } from '../../src/core/branchTask';

test("the console's prefixes", () => {
  assert.equal(id('feature-482'), 482);
  assert.equal(id('bugfix/task-17-null-amount'), 17);
  assert.equal(id('fix/#99'), 99);
  assert.equal(id('NX-7'), 7);
  assert.equal(id('Feature-31'), 31);
});

test("the plugins' own branches", () => {
  assert.equal(id('codeweir/482-partial-refunds'), 482);
  assert.equal(id('team/codeweir/5-x'), 5);
  assert.equal(id('codeweir/482'), undefined);
  assert.equal(id('mycodeweir/5-x'), undefined);
  assert.equal(id('CODEWEIR/7-x'), 7);
});

test('only the new prefix: an old-style <name>/<id>- branch is not read', () => {
  assert.equal(id('acme/482-partial-refunds'), undefined);
  assert.equal(id('other/12-x'), undefined);
});

test('glued, too long, zero and plain numbers do not count', () => {
  assert.equal(id('abcnx-5'), undefined);
  assert.equal(id('feature482'), undefined);
  assert.equal(id('task-12abc'), undefined);
  assert.equal(id('task-12_b'), undefined);
  assert.equal(id('feature-1234567890'), undefined);
  assert.equal(id('nx-0'), undefined);
  assert.equal(id('release-2024'), undefined);
  assert.equal(id('main'), undefined);
  assert.equal(id(''), undefined);
  assert.equal(id(undefined), undefined);
  assert.equal(id(null), undefined);
});

test('the leftmost match wins, after a zero', () => {
  assert.equal(id('task-1-codeweir/2-x'), 1);
  assert.equal(id('codeweir/3-task-4'), 3);
  assert.equal(id('codeweir/6-task-9'), 6);
  assert.equal(id('nx-0-feature-8'), 8);
});

test('the rule holds its state across calls (a global regex must not leak lastIndex)', () => {
  for (let i = 0; i < 3; i++) assert.equal(id('codeweir/482-partial-refunds'), 482);
});
