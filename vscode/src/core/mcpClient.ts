// A JSON-RPC 2.0 client for the Codeweir MCP server's Streamable HTTP
// endpoint. No MCP SDK: the protocol surface used here is four methods.
//
// The transport is Node's http and https modules, not the global fetch: VS
// Code patches those two modules for its proxy settings (http.proxy,
// http.proxySupport) and its trusted certificates, so the extension connects
// wherever the editor does. They are imported as 'http' and 'https', never
// 'node:http': the extension host hands out the patched modules by those
// exact names (checked in VS Code 1.90 and 1.149), and the bundle keeps the
// names as written.
//
// Every call is one POST carrying the bearer token. initialize runs once per
// client and fixes the protocol version sent on later calls; the
// Mcp-Session-Id it answers with, if any, is carried on every later call.

import * as http from 'http';
import * as https from 'https';
import { CodeweirError } from './errors';
import { arr, bool, isObj, long, Obj, obj, str } from './json';

/** The first revision with `structuredContent`; the Codeweir server supports it. */
export const PROTOCOL_VERSION = '2025-06-18';

/** One `tools/call` answer: the text a model would read and the JSON a client reads. */
export interface ToolResult {
  isError: boolean;
  text: string;
  structured?: Obj;
}

/** What `initialize` told us about the server. */
export interface ServerInfo {
  name: string;
  version: string;
  protocolVersion: string;
}

export interface McpClientOptions {
  /** clientInfo.name; `codeweir-vscode` in the extension. */
  clientName?: string;
  clientVersion?: string;
  /** The whole request, connect to last byte. */
  timeoutMs?: number;
  /** Where a 401 tells the developer to fix the token. */
  tokenHint?: string;
  /** Where a redirect tells the developer to put the new URL. */
  addressHint?: string;
  /** Called on an HTTP 401; the error it returns, if any, is thrown in place of the token text. */
  onUnauthorized?: () => CodeweirError | undefined;
}

const MAX_ANSWER_BYTES = 32 * 1024 * 1024;

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  /** The JSON-RPC message for our id, or undefined when the body had none (a 202). */
  message?: Obj;
  body: string;
}

export class McpClient {
  private nextId = 0;
  private server?: Promise<ServerInfo>;
  private negotiated?: string;
  private session?: string;
  private readonly clientName: string;
  private readonly clientVersion: string;
  private readonly timeoutMs: number;
  private readonly tokenHint: string;
  private readonly addressHint: string;
  private readonly onUnauthorized?: () => CodeweirError | undefined;

  constructor(
    readonly url: string,
    private readonly token: string,
    options: McpClientOptions = {},
  ) {
    this.clientName = options.clientName ?? 'codeweir-vscode';
    this.clientVersion = options.clientVersion ?? 'dev';
    this.timeoutMs = options.timeoutMs ?? 90_000;
    this.tokenHint = options.tokenHint ?? 'Check the token, or ask an admin for a new one.';
    this.addressHint = options.addressHint ?? 'put that URL in the codeweir.address setting';
    this.onUnauthorized = options.onUnauthorized;
  }

  /** Runs once per client; a failed initialize is tried again on the next call. */
  initialize(): Promise<ServerInfo> {
    if (!this.server) {
      this.server = this.handshake();
      this.server.catch(() => {
        this.server = undefined;
      });
    }
    return this.server;
  }

  /** The names of the tools this token may call. */
  async listTools(): Promise<string[]> {
    await this.initialize();
    const result = await this.request('tools/list', {});
    return arr(result, 'tools')
      .filter(isObj)
      .map((t) => str(t, 'name'))
      .filter((n): n is string => n !== undefined);
  }

  async callTool(name: string, args: Obj): Promise<ToolResult> {
    await this.initialize();
    const result = await this.request('tools/call', { name, arguments: args });
    const text = arr(result, 'content')
      .filter(isObj)
      .filter((c) => str(c, 'type') === 'text')
      .map((c) => str(c, 'text'))
      .filter((t): t is string => t !== undefined)
      .join('\n');
    return { isError: bool(result, 'isError') === true, text, structured: obj(result, 'structuredContent') };
  }

  private async handshake(): Promise<ServerInfo> {
    this.negotiated = undefined;
    this.session = undefined;
    const result = await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: this.clientName, version: this.clientVersion },
    });
    const info = obj(result, 'serverInfo');
    const negotiated = str(result, 'protocolVersion') ?? PROTOCOL_VERSION;
    this.negotiated = negotiated;
    // A stateless server needs no handshake; the notification is sent because
    // the protocol asks for it, and its failure changes nothing.
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, undefined).catch(() => undefined);
    return { name: (info && str(info, 'name')) ?? 'MCP server', version: (info && str(info, 'version')) ?? '', protocolVersion: negotiated };
  }

  private async request(method: string, params: Obj, retried = false): Promise<Obj> {
    const id = ++this.nextId;
    const sentSession = this.session;
    let answer: Answer;
    try {
      answer = await this.post({ jsonrpc: '2.0', id, method, params }, id);
    } catch (e) {
      // A server that forgot the session answers 404; the protocol says to start a new one.
      if (e instanceof CodeweirError && e.code === 'http_404' && sentSession && !retried && method !== 'initialize') {
        this.server = undefined;
        await this.initialize();
        return this.request(method, params, true);
      }
      throw e;
    }
    const message = answer.message;
    if (!message) throw new CodeweirError(`The MCP server answered ${method} without a result.`);
    const error = obj(message, 'error');
    if (error) {
      throw new CodeweirError(str(error, 'message') ?? `The MCP server refused ${method}.`, `rpc_${str(error, 'code')}`);
    }
    const result = obj(message, 'result');
    if (!result) throw new CodeweirError(`The MCP server answered ${method} without a result.`);
    return result;
  }

  private headers(body: string): http.OutgoingHttpHeaders {
    const h: http.OutgoingHttpHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + this.token,
      'Content-Length': Buffer.byteLength(body),
    };
    if (this.negotiated) h['MCP-Protocol-Version'] = this.negotiated;
    if (this.session) h['Mcp-Session-Id'] = this.session;
    return h;
  }

  /** One POST. `id` is the JSON-RPC id whose answer is awaited; undefined for a notification. */
  private post(message: Obj, id: number | undefined): Promise<Answer> {
    let target: URL;
    try {
      target = new URL(this.url);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('not http');
    } catch {
      return Promise.reject(new CodeweirError(`The MCP URL "${this.url}" is not an http(s) URL.`, 'bad_url'));
    }
    const body = JSON.stringify(message);
    const transport = target.protocol === 'https:' ? https : http;
    return new Promise<Answer>((resolve, reject) => {
      let settled = false;
      const fail = (e: CodeweirError) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        req.destroy();
        reject(e);
      };
      const done = (a: Answer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(a);
      };
      const req = transport.request(target, { method: 'POST', headers: this.headers(body) }, (res) => {
        const status = res.statusCode ?? 0;
        const session = header(res.headers, 'mcp-session-id');
        if (session && status >= 200 && status <= 299) this.session = session;
        const type = header(res.headers, 'content-type') ?? '';
        // Only a successful event stream is read as it comes; anything else is read whole.
        const sse = /^text\/event-stream/i.test(type) && status >= 200 && status <= 299;
        const chunks: Buffer[] = [];
        let size = 0;
        let buffered = '';
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_ANSWER_BYTES) {
            fail(new CodeweirError('The MCP server answered more than 32 MiB.', 'too_large'));
            return;
          }
          if (sse && id !== undefined) {
            // An event stream may stay open after our answer: read it as it comes.
            buffered += chunk.toString('utf8');
            const found = sseMessage(buffered, id, false);
            if (found) {
              done({ status, headers: res.headers, message: found, body: '' });
              res.destroy();
            }
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', (e) => fail(this.unreachable(e)));
        res.on('end', () => {
          if (settled) return;
          const text = sse && id !== undefined ? buffered : Buffer.concat(chunks).toString('utf8');
          try {
            this.checkStatus(status, res.headers, text);
          } catch (e) {
            fail(e as CodeweirError);
            return;
          }
          if (id === undefined) {
            done({ status, headers: res.headers, body: text });
            return;
          }
          try {
            const msg = sse ? sseMessage(text, id, true) : parseObject(text);
            done({ status, headers: res.headers, message: msg, body: text });
          } catch (e) {
            fail(e as CodeweirError);
          }
        });
      });
      const timer = setTimeout(() => {
        fail(new CodeweirError(`The Codeweir MCP server at ${this.url} is unreachable: it did not answer within ${Math.round(this.timeoutMs / 1000)} s.`, 'unreachable'));
      }, this.timeoutMs);
      req.on('error', (e) => fail(this.unreachable(e)));
      req.end(body);
    });
  }

  private unreachable(e: Error & { code?: string }): CodeweirError {
    const why = e.message || e.code || e.name;
    return new CodeweirError(`The Codeweir MCP server at ${this.url} is unreachable: ${why}`, 'unreachable');
  }

  private checkStatus(status: number, headers: http.IncomingHttpHeaders, body: string): void {
    if (status === 401) {
      const ended = this.onUnauthorized?.();
      if (ended) throw ended;
      throw new CodeweirError(`The Codeweir MCP server refused the token (HTTP 401). ${this.tokenHint}`, 'unauthorized');
    }
    if (status === 403) {
      throw new CodeweirError(
        'The Codeweir MCP server does not allow this token here (HTTP 403). Ask an admin of your Codeweir console for a token that may use it.',
        'forbidden',
      );
    }
    if (status >= 300 && status <= 399) {
      throw new CodeweirError(`The MCP URL redirects to ${header(headers, 'location') ?? 'another address'}; ${this.addressHint}.`, 'redirect');
    }
    if (status < 200 || status > 299) {
      throw new CodeweirError(`The Codeweir MCP server answered HTTP ${status}: ${body.trim().slice(0, 300)}`, `http_${status}`);
    }
  }
}

function header(headers: http.IncomingHttpHeaders, name: string): string | undefined {
  const v = headers[name];
  if (Array.isArray(v)) return v[0];
  return v === undefined || v === '' ? undefined : v;
}

/**
 * A server may answer a POST with an event stream; the answer is the event
 * whose `id` is ours. With `complete` false, only whole events (ended by a
 * blank line) are read, so a half-received event is never parsed.
 */
export function sseMessage(stream: string, id: number, complete: boolean): Obj | undefined {
  const normal = stream.replace(/\r\n?/g, '\n');
  const events = normal.split('\n\n');
  if (!complete) events.pop();
  for (const event of events) {
    const data = event
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .join('\n');
    if (data.trim() === '') continue;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      continue;
    }
    if (isObj(message) && long(message, 'id') === id) return message;
  }
  if (complete) throw new CodeweirError("The MCP server's event stream carried no answer.");
  return undefined;
}

function parseObject(text: string): Obj {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    v = undefined;
  }
  if (!isObj(v)) throw new CodeweirError(`The MCP server answered something that is not JSON: ${text.trim().slice(0, 200)}`);
  return v;
}
