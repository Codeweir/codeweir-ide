// The console's answers as the MCP tools return them, ported from the
// IntelliJ plugin's test Fixtures.kt.

import { Obj } from '../src/core/json';

export function json(text: string): Obj {
  return JSON.parse(text) as Obj;
}

export const GET_TASK = `
{"id":482,"title":"Partial refunds","request":"Merchants need partial refunds.","risk":"HIGH",
 "status":"waiting_gate","created_by":"leyla@bank.az","created_at":"2026-10-13T10:00:00Z","url":"https://console.example/tasks/482",
 "project":{"id":1,"name":"payments-api","repo_url":"https://gitlab.com/bank/payments-api.git","target_branch":"master"},
 "gates":[{"gate":1,"name":"PO approval","role":"po","status":"approved","holders":["Leyla M."],
           "decided_by":"Leyla M.","decided_at":"2026-10-13T11:00:00Z","note":null},
          {"gate":5,"name":"Code review (human)","role":"senior_backend","status":"pending","holders":["Tural H."],
           "decided_by":null,"decided_at":null,"note":null}],
 "waiting_on":{"gate":5,"name":"Code review (human)","role":"senior_backend","holders":["Tural H."]},
 "stories":{"state":"ready","summary":"Refund part of a payment.","items":[
    {"n":1,"title":"Refund an amount","ac":["Amount <= captured","Ledger entry written"],"confidence":0.9,"note":null},
    {"n":2,"title":"Show refunds","ac":[],"confidence":null,"note":"UI later"}]},
 "spec":{"text":"# Spec","truncated":false},
 "draft":{"mr_iid":12,"web_url":"https://gitlab.com/bank/payments-api/-/merge_requests/12","source_branch":"codeweir/482-partial-refunds",
          "target_branch":"master","base_sha":"a","head_sha":"b","origin":"developer","attached_by":"Tural H.","state":"opened"},
 "draft_step":{"status":"pending","note":null},
 "review_gate":{"gate":5,"name":"Code review (human)","role":"senior_backend","holders":["Tural H."],"status":"pending"},
 "can":{"attach":{"ok":true},"delegate":{"ok":false,"reason":"gates_open","message":"ai-coder writes the draft automatically when Code review (human) is decided."}}}
`;

/** The `compliance` of a task, with obligations from two frameworks, a gap and an approved G10. */
export const COMPLIANCE = `
{"frameworks":[{"id":"gdpr","name":"GDPR","version":"2016/679"},{"id":"hipaa","name":"HIPAA","version":""}],
 "data_categories":["personal_data","health_data"],
 "g10":{"status":"approved","decided_by":"Aysel K.","decided_at":"2026-10-14T09:00:00Z"},
 "obligations":[
   {"tag":"[gdpr:Art. 32(1)(b)]","framework":"gdpr","ref":"Art. 32(1)(b)","title":"Security of processing",
    "obligation":"Ensure the ongoing confidentiality of processing systems.","guidance":"Check access on every export.",
    "acceptance":"The refund export refuses a caller without the refunds:read scope [gdpr:Art. 32(1)(b)]","severity":"must","status":"accepted"},
   {"tag":"[hipaa:§164.312(b)]","framework":"hipaa","ref":"§164.312(b)","title":"Audit controls",
    "obligation":"Record activity in systems that contain ePHI.","guidance":"",
    "acceptance":"Every refund is written to the audit log with user and time","severity":"should","status":"accepted"},
   {"framework":"gdpr","ref":"Art. 25","title":"Data protection by design","severity":"must","status":"accepted"},
   {"title":"no tag and no ref: dropped"}],
 "gaps":[{"tag":"[hipaa:§164.312(b)]","note":"no story covers the audit log"},{"note":"no tag: dropped"}],
 "not_applicable":null}
`;

/** GET_TASK with its `compliance` key set to `compliance` (a JSON text, or null for JSON null). */
export function taskWithCompliance(compliance: string | null): Obj {
  const o = json(GET_TASK);
  o.compliance = compliance === null ? null : JSON.parse(compliance);
  return o;
}

export const LIST_TASKS = `
{"tasks":[{"id":482,"title":"Partial refunds","risk":"HIGH","status":"waiting_gate","project":"payments-api",
  "waiting_on":{"gate":5,"name":"Code review (human)","role":"senior_backend","holders":["Tural H."]},
  "draft":{"mr_iid":12,"web_url":"https://gitlab.com/x/-/merge_requests/12","origin":"developer","state":"opened"},
  "updated_at":"2026-10-13T18:00:00Z","url":"https://console.example/tasks/482"},
 {"id":491,"title":"Fresh idea","risk":null,"status":"running","project":"payments-api","waiting_on":null,"draft":null,
  "updated_at":"2026-10-13T17:00:00Z","url":null}],
 "truncated":true}
`;
