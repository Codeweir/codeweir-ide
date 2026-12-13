// A fake of the Codeweir MCP server's Streamable HTTP endpoint, for the unit
// tests and the extension-host tests: initialize, tools/list and tools/call,
// the bearer token checked, answers as JSON or as an event stream, and an
// optional Mcp-Session-Id.
//
// It also plays the console's sign-in doors (CONTRACTS.md §252.1, §252.4) on
// the same origin: the protected resource metadata (path and root forms), the
// authorization server metadata, the device authorization, the token
// endpoint's device-code grant (by default one authorization_pending, then a
// token `nxm_signed_in_<n>`), and revocation. An issued token is accepted by
// the MCP endpoint until it is revoked.

import * as http from 'http';
import { AddressInfo } from 'net';
import { Obj } from '../src/core/json';
import { GET_TASK, LIST_TASKS } from './fixtures';

export interface Seen {
  method: string;
  headers: http.IncomingHttpHeaders;
  body: Obj;
  /** Refused with 401: no live token. */
  refused?: boolean;
}

/** A tool's answer: a tools/call result, a JSON-RPC error, or a raw HTTP answer. */
export type ToolAnswer =
  | { structured?: unknown; text?: string; isError?: boolean }
  | { rpcError: { code: number; message: string } }
  | { raw: { status: number; type: string; body: string } };

/** One answer of the token endpoint to the device-code grant. `token` issues one; `server_error` is an HTTP 500. */
export type PollAnswer = 'authorization_pending' | 'slow_down' | 'access_denied' | 'expired_token' | 'invalid_grant' | 'server_error' | 'token';

export interface FakeOAuth {
  /** Which protected resource metadata answers: the path form (default, both answer), the root form only, or none. */
  prm?: 'path' | 'root' | 'none';
  /** The resource the metadata names; default the MCP URL (the origin for the root form). */
  resource?: string;
  /** authorization_servers[0]; default the fake's own origin. */
  authorizationServer?: string;
  /** The issuer the authorization server metadata names; default authorization_servers[0]. */
  issuer?: string;
  /** The token endpoint's answers, in order, for each device code; the last one repeats. Default: pending, then the token. */
  polls?: PollAnswer[];
  /** The device authorization's interval in seconds; default 1. */
  interval?: number;
  /** Leave revocation_endpoint out of the metadata. */
  noRevocation?: boolean;
}

/** A request to one of the sign-in doors, its form decoded. */
export interface SeenOAuth {
  method: string;
  path: string;
  contentType?: string;
  form: Record<string, string>;
}

export const USER_CODE = 'BCDF-GHJK';

export interface FakeOptions {
  token?: string;
  oauth?: FakeOAuth;
  /** Answer every request with an event stream instead of JSON. */
  sse?: boolean;
  /** Keep the event stream open after the answer, as a server may. */
  keepStreamOpen?: boolean;
  /** The Mcp-Session-Id that initialize hands out. */
  session?: string;
  serverName?: string;
  serverVersion?: string;
  tools?: Record<string, (args: Obj, id: number) => ToolAnswer>;
}

export class FakeMcp {
  readonly seen: Seen[] = [];
  /** Requests to the sign-in doors, in order. */
  readonly oauthSeen: SeenOAuth[] = [];
  /** Tokens the token endpoint issued, and those revoked since. */
  readonly issued: string[] = [];
  readonly revoked: string[] = [];
  /** When set, the next request carrying the current session gets 404, and the next initialize a new session. */
  forgetSession = false;
  private sessionNo = 0;
  private session?: string;
  private readonly live = new Set<string>();
  private deviceNo = 0;
  private readonly pollsByCode = new Map<string, number>();

  constructor(
    private readonly server: http.Server,
    readonly options: FakeOptions,
  ) {
    this.live.add(options.token ?? 'nxm_test');
  }

  get origin(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  get url(): string {
    return `${this.origin}/mcp`;
  }

  /** Forgets every sign-in, so the next token is nxm_signed_in_1 again (the host tests run once per VS Code version). */
  resetOAuth(): void {
    for (const t of this.issued) this.live.delete(t);
    this.issued.length = 0;
    this.revoked.length = 0;
    this.oauthSeen.length = 0;
    this.pollsByCode.clear();
    this.deviceNo = 0;
  }

  route(req: http.IncomingMessage, res: http.ServerResponse, raw: string): void {
    const path = (req.url ?? '/').split('?')[0];
    if (path.startsWith('/.well-known/') || path.startsWith('/oauth/')) this.oauth(req, res, path, raw);
    else this.handle(req, res, raw);
  }

  private oauth(req: http.IncomingMessage, res: http.ServerResponse, path: string, raw: string): void {
    const o = this.options.oauth ?? {};
    const contentType = req.headers['content-type'];
    const form: Record<string, string> = {};
    if (req.method === 'POST') for (const [k, v] of new URLSearchParams(raw)) form[k] = v;
    this.oauthSeen.push({ method: req.method ?? '', path, contentType, form });
    const json = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    };
    const error = (status: number, code: string): void => json(status, { error: code, error_description: `the fake says ${code}` });
    const as = o.authorizationServer ?? this.origin;
    const prm = o.prm ?? 'path';
    if (req.method === 'GET' && path === '/.well-known/oauth-protected-resource/mcp' && prm === 'path') {
      json(200, { resource: o.resource ?? this.url, authorization_servers: [as], scopes_supported: ['vault.read', 'tasks.write'], bearer_methods_supported: ['header'], resource_name: 'Codeweir' });
    } else if (req.method === 'GET' && path === '/.well-known/oauth-protected-resource' && prm !== 'none') {
      json(200, { resource: o.resource ?? this.origin, authorization_servers: [as], bearer_methods_supported: ['header'], resource_name: 'Codeweir' });
    } else if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
      const meta: Record<string, unknown> = {
        issuer: o.issuer ?? as,
        authorization_endpoint: `${this.origin}/oauth/authorize`,
        token_endpoint: `${this.origin}/oauth/token`,
        registration_endpoint: `${this.origin}/oauth/register`,
        device_authorization_endpoint: `${this.origin}/oauth/device_authorization`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'urn:ietf:params:oauth:grant-type:device_code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      };
      if (!o.noRevocation) meta.revocation_endpoint = `${this.origin}/oauth/revoke`;
      json(200, meta);
    } else if (req.method === 'POST' && path === '/oauth/device_authorization') {
      if (contentType !== 'application/x-www-form-urlencoded') return error(400, 'invalid_request');
      if (form.client_id !== 'codeweir-vscode') return error(401, 'invalid_client');
      if (form.resource !== this.url && form.resource !== this.origin) return error(400, 'invalid_target');
      const deviceCode = `dc-${++this.deviceNo}`;
      json(200, {
        device_code: deviceCode,
        user_code: USER_CODE,
        verification_uri: `${this.origin}/oauth/device`,
        verification_uri_complete: `${this.origin}/oauth/device?user_code=${USER_CODE}`,
        expires_in: 600,
        interval: o.interval ?? 1,
      });
    } else if (req.method === 'POST' && path === '/oauth/token') {
      if (contentType !== 'application/x-www-form-urlencoded') return error(400, 'invalid_request');
      if (form.client_id !== 'codeweir-vscode') return error(401, 'invalid_client');
      if (form.grant_type !== 'urn:ietf:params:oauth:grant-type:device_code') return error(400, 'unsupported_grant_type');
      if (!/^dc-\d+$/.test(form.device_code ?? '')) return error(400, 'invalid_grant');
      const script = o.polls ?? ['authorization_pending', 'token'];
      const n = this.pollsByCode.get(form.device_code) ?? 0;
      this.pollsByCode.set(form.device_code, n + 1);
      const answer = script[Math.min(n, script.length - 1)];
      if (answer === 'server_error') return error(500, 'server_error');
      if (answer !== 'token') return error(400, answer);
      const token = `nxm_signed_in_${this.issued.length + 1}`;
      this.issued.push(token);
      this.live.add(token);
      json(200, { access_token: token, token_type: 'Bearer', expires_in: 7776000, scope: 'vault.read tasks.write' });
    } else if (req.method === 'POST' && path === '/oauth/revoke') {
      if (!form.token) return error(400, 'invalid_request');
      if (this.issued.includes(form.token) && this.live.delete(form.token)) this.revoked.push(form.token);
      res.writeHead(200).end();
    } else {
      error(404, 'not_found');
    }
  }

  calls(): Seen[] {
    return this.seen.filter((s) => s.method === 'tools/call');
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.server.closeAllConnections();
      this.server.close(() => resolve());
    });
  }

  handle(req: http.IncomingMessage, res: http.ServerResponse, raw: string): void {
    const o = this.options;
    let body: Obj;
    try {
      body = JSON.parse(raw) as Obj;
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('bad request');
      return;
    }
    const method = typeof body.method === 'string' ? body.method : '';
    const seen: Seen = { method, headers: req.headers, body };
    this.seen.push(seen);
    const id = typeof body.id === 'number' ? body.id : 0;
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (bearer === undefined || !this.live.has(bearer)) {
      seen.refused = true;
      res
        .writeHead(401, {
          'Content-Type': 'text/plain',
          'WWW-Authenticate': `Bearer resource_metadata="${this.origin}/.well-known/oauth-protected-resource/mcp"`,
        })
        .end('invalid token');
      return;
    }
    const sent = req.headers['mcp-session-id'];
    if (this.forgetSession && this.session && sent === this.session && method !== 'initialize') {
      this.forgetSession = false;
      this.session = undefined;
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('session not found');
      return;
    }
    if (method === 'notifications/initialized') {
      res.writeHead(202).end();
      return;
    }
    let result: unknown;
    const headers: http.OutgoingHttpHeaders = {};
    if (method === 'initialize') {
      if (o.session) {
        this.sessionNo++;
        this.session = this.sessionNo === 1 ? o.session : `${o.session}-${this.sessionNo}`;
        headers['Mcp-Session-Id'] = this.session;
      }
      result = {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: o.serverName ?? 'codeweir-knowledge', version: o.serverVersion ?? '1.93.7' },
      };
    } else if (method === 'tools/list') {
      result = { tools: Object.keys(this.tools()).map((name) => ({ name })) };
    } else if (method === 'tools/call') {
      const params = (body.params ?? {}) as Obj;
      const name = String(params.name ?? '');
      const tool = this.tools()[name];
      if (!tool) {
        this.answer(res, headers, { jsonrpc: '2.0', id, error: { code: -32602, message: `unknown tool "${name}"` } });
        return;
      }
      const a = tool((params.arguments ?? {}) as Obj, id);
      if ('raw' in a) {
        res.writeHead(a.raw.status, { 'Content-Type': a.raw.type }).end(a.raw.body);
        return;
      }
      if ('rpcError' in a) {
        this.answer(res, headers, { jsonrpc: '2.0', id, error: a.rpcError });
        return;
      }
      result = {
        content: [{ type: 'text', text: a.text ?? '' }],
        structuredContent: a.structured,
        isError: a.isError === true,
      };
    } else {
      res.writeHead(400, { 'Content-Type': 'text/plain' }).end('bad request');
      return;
    }
    this.answer(res, headers, { jsonrpc: '2.0', id, result });
  }

  private tools(): Record<string, (args: Obj, id: number) => ToolAnswer> {
    return (
      this.options.tools ?? {
        list_tasks: () => ({ structured: JSON.parse(LIST_TASKS) }),
        get_task: () => ({ text: '# Partial refunds', structured: JSON.parse(GET_TASK) }),
        create_task: () => ({ structured: { id: 491, status: 'running' } }),
      }
    );
  }

  private answer(res: http.ServerResponse, headers: http.OutgoingHttpHeaders, message: unknown): void {
    const text = JSON.stringify(message);
    if (this.options.sse) {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' });
      // A first event that is not our answer, as a server may send progress first.
      res.write(': keep-alive\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n');
      res.write('event: message\ndata: ' + text + '\n\n');
      if (!this.options.keepStreamOpen) res.end();
    } else {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(text);
    }
  }
}

export function startFake(options: FakeOptions = {}): Promise<FakeMcp> {
  return new Promise((resolve) => {
    let fake: FakeMcp;
    const server = http.createServer((req, res) => {
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (c: string) => (raw += c));
      req.on('end', () => fake.route(req, res, raw));
    });
    fake = new FakeMcp(server, options);
    server.listen(0, '127.0.0.1', () => resolve(fake));
  });
}
