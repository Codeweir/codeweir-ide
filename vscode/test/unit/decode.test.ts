// get_task, list_tasks and the write tools' answers, as structuredContent
// carries them. Ported from the IntelliJ plugin's DecodeTest.kt.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { complianceState, Decode, frameworkLabel, who } from '../../src/core/model';
import { COMPLIANCE, GET_TASK, json, LIST_TASKS, taskWithCompliance } from '../fixtures';

test('get_task decodes every part the detail shows', () => {
  const t = Decode.taskDetail(json(GET_TASK));
  assert.equal(t.title, 'Partial refunds');
  assert.equal(t.risk, 'HIGH');
  assert.equal(t.project?.name, 'payments-api');
  assert.equal(t.project?.targetBranch, 'master');
  assert.deepEqual(
    t.gates.map((g) => g.gate),
    [1, 5],
  );
  assert.equal(t.gates[0].decidedBy, 'Leyla M.');
  assert.equal(t.waitingOn && who(t.waitingOn), 'Tural H.');
  assert.equal(t.stories.state, 'ready');
  assert.deepEqual(t.stories.items[0].ac, ['Amount <= captured', 'Ledger entry written']);
  assert.equal(t.stories.items[0].confidence, 0.9);
  assert.equal(t.stories.items[1].note, 'UI later');
  assert.equal(t.draft?.mrIid, 12);
  assert.equal(t.draft?.origin, 'developer');
  assert.equal(t.draft?.sourceBranch, 'codeweir/482-partial-refunds');
  assert.equal(t.draftStep, 'pending');
  assert.equal(t.reviewGate?.status, 'pending');
  assert.equal(t.canAttach.ok, true);
  assert.equal(t.canDelegate.ok, false);
  assert.equal(t.canDelegate.reason, 'gates_open');
});

test('stories have three states, and each is a different answer', () => {
  const absent = Decode.stories(json('{"state":"absent","summary":null,"items":[]}'));
  assert.equal(absent.state, 'absent');
  assert.equal(absent.summary, undefined);
  assert.equal(absent.items.length, 0);

  const ready = Decode.stories(json('{"state":"ready","summary":"s","items":[]}'));
  assert.equal(ready.state, 'ready');
  assert.equal(ready.items.length, 0);

  assert.equal(Decode.stories(json('{"state":"unparsed","summary":null,"items":[]}')).state, 'unparsed');
  assert.equal(Decode.stories(json('{"state":"later"}')).state, 'unknown');
  assert.equal(Decode.stories(undefined).state, 'absent');
});

test('an unparsed task keeps the raw spec and a missing project, draft and can', () => {
  const t = Decode.taskDetail(
    json(`{"id":7,"title":"Raw","request":"r","risk":null,"status":"running","project":null,"gates":[],
      "waiting_on":null,"stories":{"state":"unparsed","summary":null,"items":[]},
      "spec":{"text":"free text","truncated":true},"draft":null,"draft_step":{"status":"absent","note":null},
      "review_gate":null}`),
  );
  assert.equal(t.stories.state, 'unparsed');
  assert.equal(t.spec?.text, 'free text');
  assert.equal(t.spec?.truncated, true);
  assert.equal(t.project, undefined);
  assert.equal(t.draft, undefined);
  assert.equal(t.reviewGate, undefined);
  assert.equal(t.draftStep, 'absent');
  assert.ok(t.canDelegate.ok && t.canAttach.ok, 'an older console without `can` lets the door decide');
});

test('a task without an id is refused, and nulls of every kind degrade', () => {
  assert.throws(() => Decode.taskDetail(json('{"title":"x"}')), /get_task answered without a task id/);
  const t = Decode.taskDetail(json('{"id":"9","title":null,"gates":[{"gate":null},{"gate":2}],"stories":null,"draft_step":null}'));
  assert.equal(t.id, 9);
  assert.equal(t.title, '#9');
  assert.equal(t.request, '');
  assert.deepEqual(
    t.gates.map((g) => [g.gate, g.name, g.status]),
    [[2, 'G2', 'pending']],
  );
  assert.equal(t.stories.state, 'absent');
  assert.equal(t.draftStep, 'absent');
});

test('list_tasks rows tolerate nulls', () => {
  const list = Decode.taskList(json(LIST_TASKS));
  assert.equal(list.truncated, true);
  assert.deepEqual(
    list.tasks.map((t) => t.id),
    [482, 491],
  );
  assert.equal(list.tasks[0].waitingOn?.gate, 5);
  assert.equal(list.tasks[0].draft?.state, 'opened');
  assert.equal(list.tasks[1].risk, undefined);
  assert.equal(list.tasks[1].waitingOn, undefined);
  assert.equal(list.tasks[1].draft, undefined);
  assert.equal(list.tasks[1].url, undefined);
  assert.deepEqual(Decode.taskList(json('{"tasks":[{"title":"no id"}]}')).tasks, []);
});

test('create, delegate and attach answers decode', () => {
  const created = Decode.created(json('{"id":491,"title":null,"status":"running","url":"u","next":"Intake sets the risk and the gates; G1 PO approval comes first."}'));
  assert.equal(created.id, 491);
  assert.equal(created.title, undefined);

  const delegated = Decode.delegated(json('{"queued":true,"task":482,"next":"ai-coder is writing the draft; it usually takes 2–5 minutes."}'));
  assert.equal(delegated.queued, true);
  assert.equal(delegated.task, 482);

  const attached = Decode.attached(
    json(`{"result":"opened","mr_iid":12,"web_url":"w","source_branch":"codeweir/482-x","target_branch":"master",
      "base_sha":"a","head_sha":"b","files":1,"added":9,"removed":4,
      "review_gate":{"gate":5,"name":"Code review (human)","role":"senior_backend","holders":["Tural H."],"status":"waiting"},
      "draft_step":"pending","url":"u","next":"G5 Code review (human) is waiting on Tural H. in the console."}`),
  );
  assert.equal(attached.result, 'opened');
  assert.equal(attached.added, 9);
  assert.equal(attached.reviewGate?.status, 'waiting');
  assert.equal(attached.draftStep, 'pending');
  assert.equal(Decode.attached(json('{}')).result, 'linked');
});

test('compliance null, a missing key and an older console all mean no record', () => {
  assert.equal(Decode.taskDetail(json(GET_TASK)).compliance, undefined);
  assert.equal(Decode.taskDetail(taskWithCompliance(null)).compliance, undefined);
});

test('compliance with obligations decodes every part the Regulations section shows', () => {
  const c = Decode.taskDetail(taskWithCompliance(COMPLIANCE)).compliance!;
  assert.equal(complianceState(c), 'obligations');
  assert.deepEqual(c.frameworks.map(frameworkLabel), ['GDPR · 2016/679', 'HIPAA']);
  assert.deepEqual(c.dataCategories, ['personal_data', 'health_data']);
  assert.equal(c.g10?.status, 'approved');
  assert.equal(c.g10?.decidedBy, 'Aysel K.');
  assert.deepEqual(
    c.obligations.map((o) => o.tag),
    ['[gdpr:Art. 32(1)(b)]', '[hipaa:§164.312(b)]', '[gdpr:Art. 25]'],
  );
  const first = c.obligations[0];
  assert.equal(first.framework, 'gdpr');
  assert.equal(first.ref, 'Art. 32(1)(b)');
  assert.equal(first.title, 'Security of processing');
  assert.equal(first.guidance, 'Check access on every export.');
  assert.ok(first.acceptance!.startsWith('The refund export refuses'));
  assert.equal(first.severity, 'must');
  assert.equal(first.status, 'accepted');
  assert.equal(c.obligations[1].severity, 'should');
  assert.equal(c.obligations[1].guidance, undefined, 'a blank guidance reads as none');
  assert.equal(c.obligations[2].title, 'Data protection by design');
  assert.equal(c.obligations[2].acceptance, undefined, 'nothing is invented for a field the console left out');
  assert.equal(c.gaps.length, 1);
  assert.equal(c.gaps[0].tag, '[hipaa:§164.312(b)]');
  assert.equal(c.gaps[0].note, 'no story covers the audit log');
  assert.equal(c.notApplicable, undefined);
});

test('an empty list of obligations is two answers: nothing applies, or all were removed', () => {
  const nothing = Decode.compliance(
    json(`{"frameworks":[{"id":"gdpr","name":"GDPR","version":"2016/679"}],"data_categories":[],"g10":null,
      "obligations":[],"gaps":[],"not_applicable":"The change renames a log field and touches no personal data."}`),
  );
  assert.equal(complianceState(nothing), 'not_applicable');
  assert.equal(nothing.notApplicable, 'The change renames a log field and touches no personal data.');
  assert.equal(nothing.g10, undefined);

  const removed = Decode.compliance(
    json(`{"frameworks":[{"id":"soc2","name":"SOC 2","version":"2017"}],"data_categories":["personal_data"],
      "g10":{"status":"approved","decided_by":"Aysel K.","decided_at":"2026-10-14T09:00:00Z"},
      "obligations":[],"gaps":[],"not_applicable":null}`),
  );
  assert.equal(complianceState(removed), 'all_removed');
  assert.equal(removed.obligations.length, 0);
  assert.equal(removed.notApplicable, undefined);
});

test("the draft carries its compliance summary", () => {
  const o = json(GET_TASK);
  (o.draft as Record<string, unknown>).compliance_summary = 'Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java';
  assert.equal(Decode.taskDetail(o).draft?.complianceSummary, 'Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java');
  assert.equal(Decode.taskDetail(json(GET_TASK)).draft?.complianceSummary, undefined);
});
