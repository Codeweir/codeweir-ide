// A `list_tasks` row as the Tasks view shows it: `#482 Partial refunds` with
// `HIGH · G5 waits on Jake H. · draft !12` beside it. Parts are joined with
// " · " and an absent part is left out. Pure, so it is tested without an editor.

import { Draft, TaskRow, who } from './model';

export function rowLabel(row: TaskRow): string {
  return `#${row.id} ${row.title}`;
}

/** `draft !12`; a draft in another state than opened says so: `draft !9 merged`. */
export function draftPart(d: Draft): string {
  const head = d.mrIid !== undefined ? `draft !${d.mrIid}` : 'draft';
  return d.state !== undefined && d.state !== 'opened' ? `${head} ${d.state}` : head;
}

/** The risk, who the task waits on (else its status), and the draft. */
export function rowDescription(row: TaskRow): string {
  const parts: string[] = [];
  if (row.risk !== undefined) parts.push(row.risk);
  if (row.waitingOn !== undefined) parts.push(`G${row.waitingOn.gate} waits on ${who(row.waitingOn)}`);
  else if (row.status !== undefined) parts.push(row.status.replace(/_/g, ' '));
  if (row.draft !== undefined) parts.push(draftPart(row.draft));
  return parts.join(' · ');
}

/** The full text plus the project. */
export function rowTooltip(row: TaskRow): string {
  const lines = [rowLabel(row)];
  const description = rowDescription(row);
  if (description !== '') lines.push(description);
  if (row.project !== undefined) lines.push(`Project: ${row.project}`);
  return lines.join('\n');
}

/** The theme colour of the row's dot: charts.red, charts.orange, charts.green, or none. */
export function riskColor(risk: string | undefined): 'charts.red' | 'charts.orange' | 'charts.green' | undefined {
  switch ((risk ?? '').toUpperCase()) {
    case 'HIGH':
    case 'CRITICAL':
      return 'charts.red';
    case 'MEDIUM':
      return 'charts.orange';
    case 'LOW':
      return 'charts.green';
    default:
      return undefined;
  }
}
