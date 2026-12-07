// The Task view's content: the actions, the gate card, the draft, the
// request, the stories with their criteria, the regulations, the gates and
// the console link. The same sections as the IntelliJ plugin's ui/TaskHtml.kt.
//
// Every string from the server is escaped here. The markup carries classes,
// never inline styles or scripts: the view's CSP allows neither.

import { complianceState, Draft, frameworkLabel, TaskDetail, who } from './model';
import { g10Line, reviewCard } from './prompts';

export function esc(s: string | undefined): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function multiline(s: string | undefined): string {
  return esc(s).replace(/\r?\n/g, '<br>');
}

/** Only http(s) addresses become links; anything else is shown as text. */
export function isWebUrl(u: string | undefined): u is string {
  if (u === undefined || !/^https?:\/\//i.test(u)) return false;
  try {
    new URL(u);
    return true;
  } catch {
    return false;
  }
}

function link(url: string | undefined, label: string): string {
  return isWebUrl(url) ? `<a href="${esc(url)}" data-href="${esc(url)}">${label}</a>` : label;
}

export function riskClass(risk: string | undefined): string {
  switch ((risk ?? '').toUpperCase()) {
    case 'HIGH':
    case 'CRITICAL':
      return 'risk-high';
    case 'MEDIUM':
      return 'risk-medium';
    case 'LOW':
      return 'risk-low';
    default:
      return 'risk-other';
  }
}

export function message(text: string): string {
  return `<p class="message">${multiline(text)}</p>`;
}

export interface RenderOptions {
  /** Whether the editor has a chat to open (`workbench.action.chat.open`). */
  chat: boolean;
}

/** The reason a greyed action shows: the console's message, else its reason code. */
export function refusal(check: { ok: boolean; reason?: string; message?: string }): string | undefined {
  if (check.ok) return undefined;
  return check.message ?? check.reason ?? 'The console does not allow this now.';
}

export const NO_CONSOLE_URL = 'The console has no public URL configured.';

function button(command: string, label: string, id: number, primary: boolean, why?: string): string {
  const cls = primary ? 'primary' : 'secondary';
  const off = why !== undefined ? ` disabled title="${esc(why)}"` : '';
  return `<button class="${cls}" data-command="${command}" data-task="${id}"${off}>${esc(label)}</button>`;
}

export function render(t: TaskDetail, options: RenderOptions): string {
  const out: string[] = [];
  const push = (s: string) => out.push(s);

  push(`<h3>#${t.id} ${esc(t.title)}</h3>`);
  push('<p class="facts">');
  if (t.risk !== undefined) push(`<b class="risk ${riskClass(t.risk)}">${esc(t.risk)}</b> · `);
  push(esc(t.status !== undefined ? t.status.replace(/_/g, ' ') : 'unknown'));
  if (t.project !== undefined) push(` · ${esc(t.project.name)}`);
  if (t.createdBy !== undefined) push(`<br><span class="muted">created by ${esc(t.createdBy)}</span>`);
  push('</p>');

  push('<div class="actions">');
  push(button('implementWithClaude', 'Implement with Claude Code', t.id, true));
  if (options.chat) push(button('implementWithCopilot', 'Implement with Copilot', t.id, false));
  push(button('delegate', 'Let Codeweir Write It', t.id, false, refusal(t.canDelegate)));
  push(button('attachBranch', 'Attach Branch', t.id, false, refusal(t.canAttach)));
  push(button('copyPrompt', 'Copy Prompt', t.id, false));
  push(button('openInConsole', 'Open in Console', t.id, false, isWebUrl(t.url) ? undefined : NO_CONSOLE_URL));
  push('</div>');

  if (t.reviewGate !== undefined) {
    push(`<div class="card"><b>Review gate</b><br>${esc(reviewCard(t.reviewGate))}</div>`);
  }
  if (t.waitingOn !== undefined && t.waitingOn.gate !== t.reviewGate?.gate) {
    push(`<p><b>Waiting on</b> G${t.waitingOn.gate} ${esc(t.waitingOn.name)} — ${esc(who(t.waitingOn))}</p>`);
  }

  push('<p><b>Draft</b> ');
  push(draft(t.draft) ?? 'none yet');
  push(` <span class="muted">· draft step ${esc(t.draftStep)}</span>`);
  if (t.draftStepNote !== undefined) push(`<br><span class="muted">${esc(t.draftStepNote)}</span>`);
  push('</p>');
  unavailable(push, 'Let Codeweir write it', t.canDelegate.ok, t.canDelegate.message);
  unavailable(push, 'Attach current branch', t.canAttach.ok, t.canAttach.message);

  push(`<h4>Request</h4><p>${multiline(t.request)}</p>`);

  push('<h4>Stories</h4>');
  if (t.stories.state === 'absent') {
    push('<p>No stories yet: G2 (BA story review) has not been reached.</p>');
  } else if (t.stories.state === 'unparsed') {
    push("<p>The stories exist but did not parse; this is the analyst's text.</p>");
    if (t.spec !== undefined) push(`<pre>${esc(t.spec.text)}</pre>`);
  } else {
    if (t.stories.summary !== undefined) push(`<p>${multiline(t.stories.summary)}</p>`);
    if (t.stories.items.length === 0) push('<p>The analysis lists no stories.</p>');
    for (const s of t.stories.items) {
      push(`<p class="story"><b>${s.n}. ${esc(s.title)}</b></p>`);
      if (s.ac.length > 0) push(`<ul>${s.ac.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`);
      if (s.note !== undefined) push(`<p class="muted">${esc(s.note)}</p>`);
    }
    if (t.spec?.truncated === true) push('<p class="muted">The spec is cut at 32 KiB; the console has all of it.</p>');
  }

  regulations(push, t);

  if (t.gates.length > 0) {
    push('<h4>Gates</h4><table class="gates">');
    for (const g of t.gates) {
      // Decided: who decided it. Not yet: who it waits on.
      const person = g.decidedBy !== undefined ? `by ${esc(g.decidedBy)}` : esc(g.holders.join(', '));
      push(`<tr><td>G${g.gate}</td><td>${esc(g.name)}</td>`);
      push(`<td><b>${esc(g.status)}</b></td>`);
      push(`<td class="muted">${person}</td></tr>`);
      if (g.note !== undefined) push(`<tr><td></td><td colspan="3" class="muted">${multiline(g.note)}</td></tr>`);
    }
    push('</table>');
  }
  if (isWebUrl(t.url)) push(`<p>${link(t.url, 'Open in the console')}</p>`);
  return out.join('');
}

/**
 * "Regulations": the frameworks as chips, then the obligations (tag, title,
 * a must/should badge, the acceptance criterion), the gaps and G10's state;
 * or the sentence saying nothing applies. No section without a record.
 */
function regulations(push: (s: string) => void, t: TaskDetail): void {
  const c = t.compliance;
  if (c === undefined) return;
  push('<h4>Regulations</h4>');
  if (c.frameworks.length > 0) {
    push(`<p>${c.frameworks.map((f) => `<span class="chip">${esc(frameworkLabel(f))}</span>`).join(' ')}</p>`);
  }
  if (c.dataCategories.length > 0) {
    push(`<p class="muted">Data: ${esc(c.dataCategories.map((d) => d.replace(/_/g, ' ')).join(', '))}</p>`);
  }
  switch (complianceState(c)) {
    case 'not_applicable':
      push(`<p>No obligation applies: ${multiline(c.notApplicable)}</p>`);
      break;
    case 'all_removed':
      push('<p>Every obligation on this task was removed; none is to be met.</p>');
      break;
    case 'obligations':
      push(`<p>${esc(g10Line(c, t.gates))}</p>`);
      for (const o of c.obligations) {
        push(`<p><code>${esc(o.tag)}</code> <b>${esc(o.title)}</b> `);
        if (o.severity !== undefined) push(badge(o.severity));
        if (o.acceptance !== undefined) push(`<br>Acceptance: ${multiline(o.acceptance)}`);
        push('</p>');
      }
      if (c.gaps.length > 0) {
        push('<p><b>Gaps</b> <span class="muted">no story covers these yet</span></p><ul>');
        for (const g of c.gaps) push(`<li><code>${esc(g.tag)}</code> ${esc(g.note)}</li>`);
        push('</ul>');
      }
      break;
  }
  if (t.draft?.complianceSummary !== undefined) {
    push(`<p><b>The draft says</b><br>${multiline(t.draft.complianceSummary)}</p>`);
  }
}

function badge(severity: string): string {
  return `<span class="badge${severity === 'must' ? ' badge-must' : ''}">${esc(severity)}</span>`;
}

function draft(d: Draft | undefined): string | undefined {
  if (d === undefined) return undefined;
  const label = d.mrIid !== undefined ? `!${d.mrIid}` : 'draft';
  const head = link(d.webUrl, label);
  const facts = [
    d.state,
    d.origin !== undefined ? (d.origin === 'developer' ? 'from a developer' : 'by ai-coder') : undefined,
    d.sourceBranch,
    d.attachedBy !== undefined ? `attached by ${d.attachedBy}` : undefined,
  ].filter((x): x is string => x !== undefined);
  return head + (facts.length > 0 ? ' (' + facts.map(esc).join(', ') + ')' : '');
}

function unavailable(push: (s: string) => void, what: string, ok: boolean, why: string | undefined): void {
  if (!ok && why !== undefined) push(`<p class="unavailable"><i>${what}: ${esc(why)}</i></p>`);
}
