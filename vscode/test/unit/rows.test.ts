// The Tasks view's rows.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Decode, TaskRow } from '../../src/core/model';
import { draftPart, riskColor, rowDescription, rowLabel, rowTooltip } from '../../src/core/rows';
import { json, LIST_TASKS } from '../fixtures';

const [first, second] = Decode.taskList(json(LIST_TASKS)).tasks;

test('a row: #id title, then risk · who it waits on · draft', () => {
  assert.equal(rowLabel(first), '#482 Partial refunds');
  assert.equal(rowDescription(first), 'HIGH · G5 waits on Tural H. · draft !12');
  assert.equal(rowTooltip(first), '#482 Partial refunds\nHIGH · G5 waits on Tural H. · draft !12\nProject: payments-api');
});

test('an absent part is left out; without a gate waiting, the status shows', () => {
  assert.equal(rowDescription(second), 'running');
  const bare: TaskRow = { id: 7, title: 'x' };
  assert.equal(rowDescription(bare), '');
  assert.equal(rowTooltip(bare), '#7 x');
  assert.equal(rowDescription({ ...second, status: 'waiting_gate' }), 'waiting gate');
});

test('a draft in another state than opened says so', () => {
  assert.equal(draftPart({ mrIid: 9, state: 'merged' }), 'draft !9 merged');
  assert.equal(draftPart({ mrIid: 12, state: 'opened' }), 'draft !12');
  assert.equal(draftPart({}), 'draft');
  assert.equal(rowDescription({ ...first, draft: { mrIid: 9, state: 'merged' } }), 'HIGH · G5 waits on Tural H. · draft !9 merged');
});

test("the row's dot: red, orange, green, or no colour", () => {
  assert.equal(riskColor('HIGH'), 'charts.red');
  assert.equal(riskColor('CRITICAL'), 'charts.red');
  assert.equal(riskColor('MEDIUM'), 'charts.orange');
  assert.equal(riskColor('low'), 'charts.green');
  assert.equal(riskColor(undefined), undefined);
  assert.equal(riskColor('UNKNOWN'), undefined);
});

test('who a gate waits on: the holders, else the role, else nobody yet', () => {
  const g = { gate: 2, name: 'BA story review', holders: [] as string[] };
  assert.equal(rowDescription({ id: 1, title: 't', waitingOn: { ...g, role: 'ba' } }), 'G2 waits on ba');
  assert.equal(rowDescription({ id: 1, title: 't', waitingOn: g }), 'G2 waits on nobody yet');
  assert.equal(rowDescription({ id: 1, title: 't', waitingOn: { ...g, holders: ['A', 'B'] } }), 'G2 waits on A, B');
});
