// The Task view's content. The Regulations cases are ported from the
// IntelliJ plugin's TaskHtmlTest.kt; the rest covers the order, the greyed
// buttons with the console's reason, and the escaping.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Compliance, Decode, TaskDetail } from '../../src/core/model';
import { esc, isWebUrl, message, NO_CONSOLE_URL, refusal, render, riskClass } from '../../src/core/taskHtml';
import { COMPLIANCE, GET_TASK, json, taskWithCompliance } from '../fixtures';

const plain: TaskDetail = Decode.taskDetail(json(GET_TASK));
const regulated: TaskDetail = Decode.taskDetail(taskWithCompliance(COMPLIANCE));
const opts = { chat: true };

function has(html: string, s: string): void {
  assert.ok(html.includes(s), `expected:\n${s}\n---\n${html}`);
}

test('the sections come in order: title, facts, buttons, review gate, draft, request, stories, gates, console link', () => {
  const html = render(plain, opts);
  const order = [
    '<h3>#482 Partial refunds</h3>',
    '<b class="risk risk-high">HIGH</b> · waiting gate · payments-api',
    'created by leyla@bank.az',
    '<div class="actions">',
    '<b>Review gate</b><br>G5 Code review (human) — Tural H. decides in the console',
    '<b>Draft</b> ',
    '<h4>Request</h4>',
    '<h4>Stories</h4>',
    '<h4>Gates</h4>',
    'Open in the console</a>',
  ].map((s) => html.indexOf(s));
  assert.ok(order.every((i) => i >= 0), JSON.stringify(order) + '\n' + html);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('no record, no Regulations section', () => {
  const html = render(plain, opts);
  assert.ok(!html.includes('Regulations'));
  has(html, '<h4>Stories</h4>');
  has(html, '<h4>Gates</h4>');
});

test('the buttons: primary Claude Code, then Copilot only with a chat, Let Codeweir Write It, Attach Branch, Copy Prompt, Open in Console', () => {
  const html = render(plain, opts);
  const labels = [...html.matchAll(/<button class="(\w+)" data-command="(\w+)" data-task="482"[^>]*>([^<]+)<\/button>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(labels, [
    ['primary', 'implementWithClaude', 'Implement with Claude Code'],
    ['secondary', 'implementWithCopilot', 'Implement with Copilot'],
    ['secondary', 'delegate', 'Let Codeweir Write It'],
    ['secondary', 'attachBranch', 'Attach Branch'],
    ['secondary', 'copyPrompt', 'Copy Prompt'],
    ['secondary', 'openInConsole', 'Open in Console'],
  ]);
  assert.ok(!render(plain, { chat: false }).includes('implementWithCopilot'));
});

test("can.* greys a button out with the console's reason, and the reason is written under the draft", () => {
  const html = render(plain, opts);
  const reason = 'ai-coder writes the draft automatically when Code review (human) is decided.';
  has(html, `data-command="delegate" data-task="482" disabled title="${reason}">`);
  assert.match(html, /data-command="attachBranch" data-task="482">/, 'attach is allowed');
  has(html, `<p class="unavailable"><i>Let Codeweir write it: ${reason}</i></p>`);
  const noAttach = render({ ...plain, canAttach: { ok: false, reason: 'no_repo', message: 'The project has no repository.' } }, opts);
  has(noAttach, 'data-command="attachBranch" data-task="482" disabled title="The project has no repository.">');
  const noUrl = render({ ...plain, url: undefined }, opts);
  has(noUrl, `data-command="openInConsole" data-task="482" disabled title="${NO_CONSOLE_URL}">`);
  assert.ok(!noUrl.includes('Open in the console</a>'));
});

test('refusal: the message, else the reason code, else a plain sentence; none when ok', () => {
  assert.equal(refusal({ ok: true, message: 'x' }), undefined);
  assert.equal(refusal({ ok: false, reason: 'gates_open', message: 'Wait for G2.' }), 'Wait for G2.');
  assert.equal(refusal({ ok: false, reason: 'gates_open' }), 'gates_open');
  assert.equal(refusal({ ok: false }), 'The console does not allow this now.');
});

test('stories are numbered with their criteria as bullets; gates show status in bold, then who decided or who it waits on', () => {
  const html = render(plain, opts);
  has(html, '<p class="story"><b>1. Refund an amount</b></p><ul><li>Amount &lt;= captured</li><li>Ledger entry written</li></ul>');
  has(html, '<p class="muted">UI later</p>');
  has(html, '<tr><td>G1</td><td>PO approval</td><td><b>approved</b></td><td class="muted">by Leyla M.</td></tr>');
  has(html, '<tr><td>G5</td><td>Code review (human)</td><td><b>pending</b></td><td class="muted">Tural H.</td></tr>');
  has(html, '<a href="https://gitlab.com/bank/payments-api/-/merge_requests/12" data-href="https://gitlab.com/bank/payments-api/-/merge_requests/12">!12</a> (opened, from a developer, codeweir/482-partial-refunds, attached by Tural H.)');
});

test('absent and unparsed stories say so', () => {
  has(render({ ...plain, stories: { state: 'absent', items: [] } }, opts), 'No stories yet: G2 (BA story review) has not been reached.');
  const unparsed = render({ ...plain, stories: { state: 'unparsed', items: [] }, spec: { text: '# <Spec>', truncated: false } }, opts);
  has(unparsed, "this is the analyst's text");
  has(unparsed, '<pre># &lt;Spec&gt;</pre>');
});

test('the Regulations section sits after the stories, with chips, tags, badges, acceptance, gaps and G10', () => {
  const html = render(regulated, opts);
  const stories = html.indexOf('<h4>Stories</h4>');
  const regulations = html.indexOf('<h4>Regulations</h4>');
  const gates = html.indexOf('<h4>Gates</h4>');
  assert.ok(stories >= 0 && stories < regulations && regulations < gates);
  has(html, '<span class="chip">GDPR · 2016/679</span>');
  has(html, '<span class="chip">HIPAA</span>');
  has(html, 'Data: personal data, health data');
  has(html, 'G10 approved by Aysel K.');
  has(html, '<code>[gdpr:Art. 32(1)(b)]</code> <b>Security of processing</b>');
  has(html, '<span class="badge badge-must">must</span>');
  has(html, '<span class="badge">should</span>');
  has(html, 'Acceptance: The refund export refuses a caller without the refunds:read scope');
  has(html, '<b>Gaps</b>');
  has(html, '<li><code>[hipaa:§164.312(b)]</code> no story covers the audit log</li>');
  assert.ok(!html.includes('The draft says'), 'no draft summary yet');
});

test("nothing applies shows the sentence, and the draft's summary shows when there is one", () => {
  const na: Compliance = { ...regulated.compliance!, obligations: [], gaps: [], notApplicable: 'No personal data is touched.' };
  const html = render({ ...regulated, compliance: na }, opts);
  has(html, '<h4>Regulations</h4>');
  has(html, 'No obligation applies: No personal data is touched.');
  assert.ok(!html.includes('<code>['));
  has(render({ ...regulated, compliance: { ...na, notApplicable: undefined } }, opts), 'Every obligation on this task was removed');
  const drafted = { ...regulated, draft: { ...regulated.draft!, complianceSummary: 'Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java' } };
  has(render(drafted, opts), '<b>The draft says</b><br>Compliance: [gdpr:Art. 32(1)(b)] addressed in api/Refunds.java');
});

test('every server string is escaped, and only http(s) addresses become links', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const t: TaskDetail = {
    ...plain,
    title: evil,
    request: evil + '\nline two',
    risk: evil,
    status: evil,
    createdBy: evil,
    url: 'javascript:alert(1)',
    draft: { ...plain.draft!, webUrl: 'javascript:alert(2)', state: evil },
    stories: { state: 'ready', summary: evil, items: [{ n: 1, title: evil, ac: [evil], note: evil }] },
    gates: [{ gate: 1, name: evil, status: evil, holders: [evil], note: evil }],
    canDelegate: { ok: false, message: '"><script>alert(3)</script>' },
    compliance: { ...regulated.compliance!, frameworks: [{ id: 'x', name: evil }], dataCategories: [evil] },
  };
  const html = render(t, opts);
  assert.ok(!html.includes('<img'), html);
  assert.ok(!html.includes('<script'), html);
  assert.ok(!/href="javascript:/i.test(html), html);
  assert.ok(!html.includes('data-href="javascript'), html);
  has(html, '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;');
  has(html, '<br>line two');
  has(html, 'title="&quot;&gt;&lt;script&gt;alert(3)&lt;/script&gt;"');
  has(message('<b>x</b>\ny'), '&lt;b&gt;x&lt;/b&gt;<br>y');
  assert.equal(esc(undefined), '');
  assert.equal(isWebUrl('https://x.example/a'), true);
  assert.equal(isWebUrl('http://x'), true);
  assert.equal(isWebUrl('javascript:alert(1)'), false);
  assert.equal(isWebUrl('file:///etc/passwd'), false);
  assert.equal(isWebUrl(undefined), false);
});

test('risk classes', () => {
  assert.equal(riskClass('HIGH'), 'risk-high');
  assert.equal(riskClass('critical'), 'risk-high');
  assert.equal(riskClass('MEDIUM'), 'risk-medium');
  assert.equal(riskClass('LOW'), 'risk-low');
  assert.equal(riskClass(undefined), 'risk-other');
});
