// The console's `/ide` answers, as the MCP tools return them in
// `structuredContent`. Decoding is by hand so that a null, a missing key and
// an unknown key all degrade instead of failing. The same shapes and rules as
// the IntelliJ plugin's core/Model.kt.

import { CodeweirError } from './errors';
import { bool, double, int, long, Obj, obj, objects, str, strings, text } from './json';

/** `list_tasks` `state`. */
export interface TaskFilter {
  readonly wire: 'open' | 'mine' | 'needs_draft' | 'all';
  readonly label: string;
}

export const TASK_FILTERS: readonly TaskFilter[] = [
  { wire: 'open', label: 'Open' },
  { wire: 'mine', label: 'Mine' },
  { wire: 'needs_draft', label: 'Needs a draft' },
  { wire: 'all', label: 'All' },
];

export const OPEN: TaskFilter = TASK_FILTERS[0];

/** A gate someone must decide: `waiting_on` and `review_gate`. */
export interface GateRef {
  gate: number;
  name: string;
  role?: string;
  holders: string[];
  status?: string;
}

/** "Tural H." or, when nobody holds the role, the role. */
export function who(g: GateRef): string {
  return g.holders.join(', ') || g.role || 'nobody yet';
}

export interface Draft {
  mrIid?: number;
  webUrl?: string;
  origin?: string;
  state?: string;
  sourceBranch?: string;
  targetBranch?: string;
  attachedBy?: string;
  /** What the draft says it did about each obligation: `Compliance: [tag] addressed in <file>; …`. */
  complianceSummary?: string;
}

export interface TaskRow {
  id: number;
  title: string;
  risk?: string;
  status?: string;
  project?: string;
  waitingOn?: GateRef;
  draft?: Draft;
  updatedAt?: string;
  url?: string;
}

export interface TaskList {
  tasks: TaskRow[];
  truncated: boolean;
}

export interface ProjectRef {
  id?: number;
  name: string;
  repoUrl?: string;
  targetBranch?: string;
}

export interface Gate {
  gate: number;
  name: string;
  role?: string;
  status: string;
  holders: string[];
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

/** Three different answers, not one with optional fields. */
export type StoriesState = 'absent' | 'ready' | 'unparsed' | 'unknown';

export interface Story {
  n: number;
  title: string;
  ac: string[];
  confidence?: number;
  note?: string;
}

export interface Stories {
  state: StoriesState;
  summary?: string;
  items: Story[];
}

export interface Spec {
  text: string;
  truncated: boolean;
}

/** A regulation the client enabled and the task's record was made under: GDPR · 2016/679. */
export interface Framework {
  id: string;
  name: string;
  version?: string;
}

export function frameworkLabel(f: Framework): string {
  return [f.name, f.version].filter((x) => x !== undefined).join(' · ');
}

/** The task's G10 (Compliance review) decision, when there is one. */
export interface ComplianceGate {
  status: string;
  decidedBy?: string;
  decidedAt?: string;
}

/** One requirement the change must meet. `tag` is the citation, verbatim. */
export interface Obligation {
  tag: string;
  framework?: string;
  ref?: string;
  title: string;
  obligation?: string;
  guidance?: string;
  acceptance?: string;
  /** `must` or `should`; another value is shown as it came. */
  severity?: string;
  status?: string;
}

/** An obligation no story covers yet, from the Compliance Analyst. */
export interface ComplianceGap {
  tag: string;
  note: string;
}

/**
 * An empty list of obligations is two different answers:
 * - `obligations`: there are obligations to meet;
 * - `not_applicable`: nothing applies, and `notApplicable` says why;
 * - `all_removed`: there was a record, and every obligation on it was removed.
 */
export type ComplianceState = 'obligations' | 'not_applicable' | 'all_removed';

/** `get_task`'s `compliance`. Absent altogether (undefined on the task) when there is no record. */
export interface Compliance {
  frameworks: Framework[];
  dataCategories: string[];
  g10?: ComplianceGate;
  obligations: Obligation[];
  gaps: ComplianceGap[];
  notApplicable?: string;
}

export function complianceState(c: Compliance): ComplianceState {
  if (c.obligations.length > 0) return 'obligations';
  if (c.notApplicable !== undefined) return 'not_applicable';
  return 'all_removed';
}

/** `can.attach` / `can.delegate`: the door's checks, evaluated now. */
export interface Check {
  ok: boolean;
  reason?: string;
  message?: string;
}

export interface TaskDetail {
  id: number;
  title: string;
  request: string;
  risk?: string;
  status?: string;
  createdBy?: string;
  createdAt?: string;
  url?: string;
  project?: ProjectRef;
  gates: Gate[];
  waitingOn?: GateRef;
  stories: Stories;
  spec?: Spec;
  draft?: Draft;
  draftStep: string;
  draftStepNote?: string;
  reviewGate?: GateRef;
  canAttach: Check;
  canDelegate: Check;
  /** Undefined when the task has no compliance record, or the console predates it. */
  compliance?: Compliance;
}

export interface CreatedTask {
  id: number;
  title?: string;
  status?: string;
  url?: string;
  next?: string;
}

export interface Delegated {
  queued: boolean;
  task?: number;
  next?: string;
}

export interface Attached {
  result: string;
  mrIid?: number;
  webUrl?: string;
  sourceBranch?: string;
  targetBranch?: string;
  files?: number;
  added?: number;
  removed?: number;
  reviewGate?: GateRef;
  draftStep?: string;
  url?: string;
  next?: string;
}

function defined<T>(v: T | undefined): v is T {
  return v !== undefined;
}

export const Decode = {
  taskList(o: Obj): TaskList {
    return { tasks: objects(o, 'tasks').map(Decode.taskRow).filter(defined), truncated: bool(o, 'truncated') === true };
  },

  taskRow(o: Obj): TaskRow | undefined {
    const id = long(o, 'id');
    if (id === undefined) return undefined;
    const waiting = obj(o, 'waiting_on');
    const draft = obj(o, 'draft');
    return {
      id,
      title: str(o, 'title') ?? '#' + id,
      risk: str(o, 'risk'),
      status: str(o, 'status'),
      project: str(o, 'project'),
      waitingOn: waiting ? gateRef(waiting) : undefined,
      draft: draft ? decodeDraft(draft) : undefined,
      updatedAt: str(o, 'updated_at'),
      url: str(o, 'url'),
    };
  },

  taskDetail(o: Obj): TaskDetail {
    const id = long(o, 'id');
    if (id === undefined) throw new CodeweirError('get_task answered without a task id.');
    const can = obj(o, 'can');
    const p = obj(o, 'project');
    const projectName = p ? str(p, 'name') : undefined;
    const spec = obj(o, 'spec');
    const specText = spec ? str(spec, 'text') : undefined;
    const draftStep = obj(o, 'draft_step');
    const waiting = obj(o, 'waiting_on');
    const draft = obj(o, 'draft');
    const review = obj(o, 'review_gate');
    const compliance = obj(o, 'compliance');
    return {
      id,
      title: str(o, 'title') ?? '#' + id,
      request: str(o, 'request') ?? '',
      risk: str(o, 'risk'),
      status: str(o, 'status'),
      createdBy: str(o, 'created_by'),
      createdAt: str(o, 'created_at'),
      url: str(o, 'url'),
      project:
        p && projectName !== undefined
          ? { id: long(p, 'id'), name: projectName, repoUrl: str(p, 'repo_url'), targetBranch: str(p, 'target_branch') }
          : undefined,
      gates: objects(o, 'gates').map(gate).filter(defined),
      waitingOn: waiting ? gateRef(waiting) : undefined,
      stories: Decode.stories(obj(o, 'stories')),
      spec: spec && specText !== undefined ? { text: specText, truncated: bool(spec, 'truncated') === true } : undefined,
      draft: draft ? decodeDraft(draft) : undefined,
      draftStep: (draftStep && str(draftStep, 'status')) ?? 'absent',
      draftStepNote: draftStep ? str(draftStep, 'note') : undefined,
      reviewGate: review ? gateRef(review) : undefined,
      canAttach: check(can ? obj(can, 'attach') : undefined),
      canDelegate: check(can ? obj(can, 'delegate') : undefined),
      compliance: compliance ? Decode.compliance(compliance) : undefined,
    };
  },

  /** The three states are kept apart: see {@link complianceState}. */
  compliance(o: Obj): Compliance {
    const g10 = obj(o, 'g10');
    const g10Status = g10 ? str(g10, 'status') : undefined;
    return {
      frameworks: objects(o, 'frameworks')
        .map((f): Framework | undefined => {
          const id = str(f, 'id');
          if (id === undefined) return undefined;
          return { id, name: str(f, 'name') ?? id, version: text(f, 'version') };
        })
        .filter(defined),
      dataCategories: strings(o, 'data_categories'),
      g10: g10 && g10Status !== undefined ? { status: g10Status, decidedBy: str(g10, 'decided_by'), decidedAt: str(g10, 'decided_at') } : undefined,
      obligations: objects(o, 'obligations').map(obligation).filter(defined),
      gaps: objects(o, 'gaps')
        .map((g): ComplianceGap | undefined => {
          const tag = text(g, 'tag');
          return tag === undefined ? undefined : { tag, note: str(g, 'note') ?? '' };
        })
        .filter(defined),
      notApplicable: text(o, 'not_applicable'),
    };
  },

  stories(o: Obj | undefined): Stories {
    if (o === undefined) return { state: 'absent', items: [] };
    const raw = str(o, 'state');
    const state: StoriesState = raw === 'absent' || raw === 'ready' || raw === 'unparsed' ? raw : 'unknown';
    const items = objects(o, 'items').map(
      (s, i): Story => ({
        n: int(s, 'n') ?? i + 1,
        title: str(s, 'title') ?? '',
        ac: strings(s, 'ac'),
        confidence: double(s, 'confidence'),
        note: str(s, 'note'),
      }),
    );
    return { state, summary: str(o, 'summary'), items };
  },

  created(o: Obj): CreatedTask {
    const id = long(o, 'id');
    if (id === undefined) throw new CodeweirError('create_task answered without a task id.');
    return { id, title: str(o, 'title'), status: str(o, 'status'), url: str(o, 'url'), next: str(o, 'next') };
  },

  delegated(o: Obj): Delegated {
    return { queued: bool(o, 'queued') === true, task: long(o, 'task'), next: str(o, 'next') };
  },

  attached(o: Obj): Attached {
    const review = obj(o, 'review_gate');
    return {
      result: str(o, 'result') ?? 'linked',
      mrIid: long(o, 'mr_iid'),
      webUrl: str(o, 'web_url'),
      sourceBranch: str(o, 'source_branch'),
      targetBranch: str(o, 'target_branch'),
      files: int(o, 'files'),
      added: int(o, 'added'),
      removed: int(o, 'removed'),
      reviewGate: review ? gateRef(review) : undefined,
      draftStep: str(o, 'draft_step'),
      url: str(o, 'url'),
      next: str(o, 'next'),
    };
  },
};

function obligation(o: Obj): Obligation | undefined {
  const framework = str(o, 'framework');
  const ref = str(o, 'ref');
  // The tag is `[<framework id>:<ref>]`; rebuilt only if a console leaves it out.
  let tag = text(o, 'tag');
  if (tag === undefined) {
    if (framework === undefined || ref === undefined) return undefined;
    tag = `[${framework}:${ref}]`;
  }
  return {
    tag,
    framework,
    ref,
    title: str(o, 'title') ?? '',
    obligation: text(o, 'obligation'),
    guidance: text(o, 'guidance'),
    acceptance: text(o, 'acceptance'),
    severity: str(o, 'severity'),
    status: str(o, 'status'),
  };
}

function gateRef(o: Obj): GateRef | undefined {
  const g = int(o, 'gate');
  if (g === undefined) return undefined;
  return { gate: g, name: str(o, 'name') ?? 'G' + g, role: str(o, 'role'), holders: strings(o, 'holders'), status: str(o, 'status') };
}

function gate(o: Obj): Gate | undefined {
  const g = int(o, 'gate');
  if (g === undefined) return undefined;
  return {
    gate: g,
    name: str(o, 'name') ?? 'G' + g,
    role: str(o, 'role'),
    status: str(o, 'status') ?? 'pending',
    holders: strings(o, 'holders'),
    decidedBy: str(o, 'decided_by'),
    decidedAt: str(o, 'decided_at'),
    note: str(o, 'note'),
  };
}

function decodeDraft(o: Obj): Draft {
  return {
    mrIid: long(o, 'mr_iid'),
    webUrl: str(o, 'web_url'),
    origin: str(o, 'origin'),
    state: str(o, 'state'),
    sourceBranch: str(o, 'source_branch'),
    targetBranch: str(o, 'target_branch'),
    attachedBy: str(o, 'attached_by'),
    complianceSummary: text(o, 'compliance_summary'),
  };
}

/** An older console without `can` allows everything; the door still decides. */
function check(o: Obj | undefined): Check {
  if (o === undefined) return { ok: true };
  return { ok: bool(o, 'ok') !== false, reason: str(o, 'reason'), message: str(o, 'message') };
}
