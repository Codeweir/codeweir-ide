// A fake of the Codeweir MCP server's Streamable HTTP endpoint, for the unit
// tests and the extension-host tests: initialize, tools/list and tools/call,
// the bearer token checked, answers as JSON or as an event stream, and an
// optional Mcp-Session-Id.

import * as http from 'http';
import { AddressInfo } from 'net';
import { Obj } from '../src/core/json';
import { GET_TASK, LIST_TASKS } from './fixtures';

export interface Seen {
  method: string;
  headers: http.IncomingHttpHeaders;
  body: Obj;
}

/** A tool's answer: a tools/call result, a JSON-RPC error, or a raw HTTP answer. */
export type ToolAnswer =
  | { structured?: unknown; text?: string; isError?: boolean }
  | { rpcError: { code: number; message: string } }
  | { raw: { status: number; type: string; body: string } };

export interface FakeOptions {
  token?: string;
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
  /** When set, the next request carrying the current session gets 404, and the next initialize a new session. */
  forgetSession = false;
  private sessionNo = 0;
  private session?: string;

  constructor(
    private readonly server: http.Server,
    readonly options: FakeOptions,
  ) {}

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/mcp`;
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
    this.seen.push({ method, headers: req.headers, body });
    const id = typeof body.id === 'number' ? body.id : 0;
    if (req.headers.authorization !== 'Bearer ' + (o.token ?? 'nxm_test')) {
      res.writeHead(401, { 'Content-Type': 'text/plain' }).end('invalid token');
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
      req.on('end', () => fake.handle(req, res, raw));
    });
    fake = new FakeMcp(server, options);
    server.listen(0, '127.0.0.1', () => resolve(fake));
  });
}
