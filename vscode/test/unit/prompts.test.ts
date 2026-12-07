// Ported from the IntelliJ plugin's PromptsTest.kt.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Compliance, Decode, Gate, TaskDetail } from '../../src/core/model';
import { branchName, claudeCommand, forAssistant, g10Line, reviewCard, statusLine } from '../../src/core/prompts';
import { COMPLIANCE, GET_TASK, json, taskWithCompliance } from '../fixtures';

const task: TaskDetail = Decode.taskDetail(json(GET_TASK));
const regulated: TaskDetail = Decode.taskDetail(taskWithCompliance(COMPLIANCE));

function includes(p: string, s: string): void {
  assert.ok(p.includes(s), `expected the prompt to contain:\n${s}\n---\n${p}`);
}

test('the Claude Code command is the plugin implement command', () => {
  assert.equal(claudeCommand(482), 'claude "/codeweir:implement 482"');
});

test('branch names follow codeweir/<id>-<slug>', () => {
  assert.equal(branchName(482, 'Partial refunds!'), 'codeweir/482-partial-refunds');
  assert.equal(branchName(9, '  Zahl ungen — API  '), 'codeweir/9-zahl-ungen-api');
  assert.equal(branchName(482, '—'), 'codeweir/482');
  assert.equal(branchName(482, undefined), 'codeweir/482');
  assert.ok(branchName(1, 'x'.repeat(100)).length <= 'codeweir/1-'.length + 40);
});

test("the assistant prompt names the tools in order, with the task's own values", () => {
  const p = forAssistant(task);
  const getTask = p.indexOf('get_task with {"task": 482}');
  const conventions = p.indexOf('get_conventions with {"project": "payments-api"}');
  const attach = p.indexOf('attach_draft with {"task": 482, "branch": "codeweir/482-partial-refunds"}');
  assert.ok(getTask >= 0 && conventions > getTask && attach > conventions, p);
  includes(p, 'git fetch origin master');
  includes(p, 'acceptance criteria');
  includes(p, 'Ask me before `git push -u origin codeweir/482-partial-refunds`');
  includes(p, 'Do not call delegate_task');
});

test("an open draft's branch is continued, not replaced", () => {
  const onCoderDraft: TaskDetail = { ...task, title: 'Something else', draft: { ...task.draft!, origin: 'coder', sourceBranch: 'codeweir/482-ai-draft' } };
  const p = forAssistant(onCoderDraft);
  includes(p, '"branch": "codeweir/482-ai-draft"');
  assert.ok(!p.includes('codeweir/482-something-else'));
});

test('without a project the prompt still works', () => {
  const p = forAssistant({ ...task, project: undefined, draft: undefined });
  includes(p, 'Call get_conventions and follow');
  includes(p, "the project's target branch");
  includes(p, '"branch": "codeweir/482-partial-refunds"');
});

test('the status line and the review-gate card', () => {
  assert.equal(statusLine(482, task), 'Codeweir #482 · G5 waits on Tural H.');
  assert.equal(statusLine(482, undefined), 'Codeweir #482');
  assert.equal(statusLine(482, { ...task, waitingOn: undefined }), 'Codeweir #482 · waiting gate');
  assert.equal(reviewCard(task.reviewGate!), 'G5 Code review (human) — Tural H. decides in the console');
  assert.equal(reviewCard({ ...task.reviewGate!, status: 'approved' }), 'G5 Code review (human) — approved');
  assert.equal(reviewCard({ ...task.reviewGate!, holders: [] }), 'G5 Code review (human) — senior_backend decides in the console');
});

test('the prompt carries the obligations, their acceptance and the gaps', () => {
  const p = forAssistant(regulated);
  includes(p, '- [gdpr:Art. 32(1)(b)] Security of processing (must). Acceptance: The refund export refuses');
  includes(p, '- [hipaa:§164.312(b)] Audit controls (should). Acceptance: Every refund is written to the audit log');
  includes(p, '- [gdpr:Art. 25] Data protection by design (must)');
  includes(p, '(G10 approved by Aysel K.)');
  includes(p, '[hipaa:§164.312(b)] no story covers the audit log');
  includes(p, "at the same level as the stories' criteria");
  includes(p, 'name the code and the test that meet its acceptance criterion');
  includes(p, 'GDPR, HIPAA, SOC 2, PCI DSS');
});

test('the self-review runs before attach_draft, and attach_draft carries the compliance summary', () => {
  const p = forAssistant(regulated);
  const review = p.indexOf(
    'Call review_changes with {"diff": <the output of `git diff origin/master...HEAD`>, "title": "Partial refunds", "project": "payments-api"}',
  );
  const status = p.indexOf('poll get_status', review);
  const attach = p.indexOf(
    'call attach_draft with {"task": 482, "branch": "codeweir/482-partial-refunds", "compliance_summary": ' +
      '"Compliance: [gdpr:Art. 32(1)(b)] addressed in <file>; [hipaa:§164.312(b)] addressed in <file>; [gdpr:Art. 25] addressed in <file>"}',
  );
  assert.ok(review > p.indexOf('get_conventions') && status > review && attach > status, p);
  includes(p, 'Fix every critical, blocker and major finding and every compliance_flags entry');
  includes(p, 'say why in your report');
  includes(p, 'at most two rounds');
  includes(p, 'List the minor and info findings for me');
  includes(p, 'Never fix away a pci_flags or compliance_flags entry silently');
  includes(p, '`[tag] not addressed — <why>`');
});

test('without a record the prompt still asks for the self-review and says when to add the summary', () => {
  const p = forAssistant(task);
  includes(p, 'the task had no compliance record. If get_task now lists obligations, they apply.');
  includes(p, 'Call review_changes with');
  includes(p, 'If get_task listed obligations, add "compliance_summary"');
  includes(p, '`Compliance: [tag] addressed in <file>; [tag] not addressed — <why>`');
  assert.ok(!p.includes('"compliance_summary": "Compliance:'));

  const noProject = forAssistant({ ...task, project: undefined, draft: undefined });
  includes(
    noProject,
    "{\"diff\": <the output of `git diff origin/<target>...HEAD`, where <target> is the project's target branch>, \"title\": \"Partial refunds\"}",
  );
});

test('nothing applies, or everything was removed, is said as such', () => {
  const c = regulated.compliance!;
  const na: Compliance = { ...c, obligations: [], notApplicable: 'No personal data is touched.' };
  includes(forAssistant({ ...regulated, compliance: na }), 'no obligation applied: No personal data is touched.');
  const removed: Compliance = { ...c, obligations: [], notApplicable: undefined };
  includes(forAssistant({ ...regulated, compliance: removed }), 'every obligation on this task had been removed');
});

test("G10's state reads as one line", () => {
  const c = regulated.compliance!;
  const g10Row: Gate = { gate: 10, name: 'Compliance review', role: 'compliance', status: 'pending', holders: ['Aysel K.'] };
  assert.equal(g10Line(c, regulated.gates), 'G10 approved by Aysel K.');
  assert.equal(g10Line({ ...c, g10: undefined }, [...regulated.gates, g10Row]), 'G10 waits on the Compliance officer (Aysel K.)');
  assert.equal(g10Line({ ...c, g10: { status: 'pending' } }, []), 'G10 waits on the Compliance officer');
  assert.equal(g10Line({ ...c, g10: { ...c.g10!, status: 'rejected' } }, []), 'G10 rejected by Aysel K.');
  assert.equal(g10Line({ ...c, g10: undefined }, regulated.gates), 'No G10 on this task: the obligations are as the analyst proposed them');
});
