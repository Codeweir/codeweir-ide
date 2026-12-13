// Signing in to Codeweir from the editor (CONTRACTS.md §252.8 B1): the
// console is found from the MCP URL (RFC 9728, then RFC 8414), a token comes
// from the OAuth device flow (RFC 8628) as the first-party public client
// codeweir-vscode, and Sign Out revokes it (RFC 7009).
//
// The transport is Node's 'http' and 'https' by those bare names, as in
// mcpClient.ts: VS Code hands out its proxy- and certificate-patched modules
// only under those names. Redirects are not followed.
//
// No token, device code or user code is ever put into an error text.

import * as http from 'http';
import * as https from 'https';
import { CodeweirError } from './errors';
import { isObj, long, Obj, str, text } from './json';

export const CLIENT_ID = 'codeweir-vscode';
export const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
/** RFC 8628 §3.5: every slow_down adds 5 seconds to the polling interval. */
export const SLOW_DOWN_S = 5;
/** Sign Out waits at most this long for the console to revoke the token. */
export const REVOKE_MS = 5_000;
const REQUEST_MS = 15_000;
const MAX_ANSWER_BYTES = 1024 * 1024;
const MAX_BACKOFF_S = 60;

export const SIGN_IN = 'Codeweir: Sign In';
export const SET_TOKEN = 'Codeweir: Set Token…';

/** Error codes of a sign-in that did not finish. */
export const CANCELLED = 'sign_in_cancelled';
export const DENIED = 'access_denied';
export const EXPIRED = 'expired_token';
/** The console could not be found or does not offer sign-in: a different address may fix it. */
export const NO_SIGN_IN = 'no_sign_in';
export const ISSUER_MISMATCH = 'issuer_mismatch';
export const RESOURCE_MISMATCH = 'resource_mismatch';

/** The console a sign-in goes to, as discovery found it. */
export interface AuthServer {
  /** The MCP URL the token is for: sent as `resource`. */
  resource: string;
  issuer: string;
  deviceAuthorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
}

/** The device authorization's answer (RFC 8628 §3.2). Seconds, as sent. */
export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  expiresIn: number;
  interval: number;
}

export interface IssuedToken {
  accessToken: string;
  expiresIn?: number;
  scope?: string;
}

/** What a cancellable wait needs; vscode.CancellationToken has this shape. */
export interface Cancel {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => unknown): { dispose(): unknown };
}

export interface PollOptions {
  cancel?: Cancel;
  /** Replaced in the unit tests, which record the waits instead of waiting. */
  sleep?: (ms: number, cancel?: Cancel) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}

interface HttpAnswer {
  status: number;
  body: string;
}

/** https, or http to this machine only (127.0.0.1, [::1], localhost): where a token may travel. */
export function secureUrl(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return u.hostname !== '';
  return u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname.toLowerCase());
}

/**
 * How a resource or an issuer is compared: the URL parser lowers the scheme
 * and the host and drops a default port; a trailing slash does not count.
 * The path keeps its case.
 */
export function sameUrl(a: string, b: string): boolean {
  const canonical = (s: string) => {
    try {
      const u = new URL(s.trim());
      return u.protocol + '//' + u.host + u.pathname.replace(/\/+$/, '') + u.search;
    } catch {
      return s.trim().replace(/\/+$/, '');
    }
  };
  return canonical(a) === canonical(b);
}

function host(raw: string): string {
  try {
    return new URL(raw).host;
  } catch {
    return raw;
  }
}

/**
 * Finds the console from the MCP URL: the protected resource metadata at
 * `{origin}/.well-known/oauth-protected-resource{path}`, else at the root
 * form, then `authorization_servers[0]`, then that issuer's
 * `/.well-known/oauth-authorization-server`. The metadata must name the same
 * issuer, and the resource metadata this MCP server.
 */
export async function discover(mcp: string, timeoutMs = REQUEST_MS): Promise<AuthServer> {
  let u: URL;
  try {
    u = new URL(mcp);
  } catch {
    throw new CodeweirError(`The MCP URL "${mcp}" is not a web address.`, 'bad_url');
  }
  const path = u.pathname.replace(/\/+$/, '');
  const where = u.origin + '/.well-known/oauth-protected-resource';
  const candidates = path === '' ? [where] : [where + path, where];
  let prm: Obj | undefined;
  for (const c of candidates) {
    const a = await send(c, 'GET', undefined, timeoutMs);
    if (a.status !== 200) continue;
    prm = parseObject(a.body);
    if (prm) break;
  }
  if (!prm) {
    throw new CodeweirError(
      `${u.host} does not offer signing in from the editor. Check the address; an older Codeweir needs a token from an admin instead ("${SET_TOKEN}").`,
      NO_SIGN_IN,
    );
  }
  const resource = text(prm, 'resource');
  if (resource !== undefined && !sameUrl(resource, mcp) && !sameUrl(resource, u.origin)) {
    throw new CodeweirError(`The MCP server at ${u.host} says it is ${resource}; Codeweir does not sign in to it.`, RESOURCE_MISMATCH);
  }
  const servers = Array.isArray(prm.authorization_servers) ? prm.authorization_servers : [];
  const issuer = typeof servers[0] === 'string' ? servers[0].trim() : '';
  if (issuer === '') throw new CodeweirError(`The MCP server at ${u.host} names no console to sign in to.`, NO_SIGN_IN);
  if (!secureUrl(issuer)) throw new CodeweirError(`The console the MCP server names (${issuer}) is not an https address; Codeweir does not sign in to it.`, NO_SIGN_IN);

  const metadataUrl = issuer.replace(/\/+$/, '') + '/.well-known/oauth-authorization-server';
  const a = await send(metadataUrl, 'GET', undefined, timeoutMs);
  const meta = a.status === 200 ? parseObject(a.body) : undefined;
  if (!meta) throw new CodeweirError(`The console at ${host(issuer)} does not offer signing in from the editor (HTTP ${a.status}).`, NO_SIGN_IN);
  const named = text(meta, 'issuer');
  if (named === undefined || !sameUrl(named, issuer)) {
    throw new CodeweirError(`The console at ${host(issuer)} answers as ${named ?? 'no issuer'}, not as ${issuer}; Codeweir does not sign in to it.`, ISSUER_MISMATCH);
  }
  const device = text(meta, 'device_authorization_endpoint');
  const token = text(meta, 'token_endpoint');
  if (!secureUrl(device) || !secureUrl(token)) {
    throw new CodeweirError(`The console at ${host(issuer)} does not offer the device sign-in that VS Code uses.`, NO_SIGN_IN);
  }
  const revocation = text(meta, 'revocation_endpoint');
  return {
    resource: mcp,
    issuer,
    deviceAuthorizationEndpoint: device!,
    tokenEndpoint: token!,
    revocationEndpoint: secureUrl(revocation) ? revocation : undefined,
  };
}

/** RFC 8628 §3.1: asks the console for a device code and a user code, for this MCP server. */
export async function startDeviceSignIn(server: AuthServer, timeoutMs = REQUEST_MS): Promise<DeviceCode> {
  const a = await send(server.deviceAuthorizationEndpoint, 'POST', { client_id: CLIENT_ID, resource: server.resource }, timeoutMs);
  const o = parseObject(a.body);
  if (a.status !== 200 || !o) throw oauthFailure(a, o, 'start the sign-in');
  const deviceCode = text(o, 'device_code');
  const userCode = text(o, 'user_code');
  const verificationUri = text(o, 'verification_uri');
  if (deviceCode === undefined || userCode === undefined || !isWebLink(verificationUri)) {
    throw new CodeweirError(`The console at ${host(server.issuer)} answered the sign-in without a code to approve.`);
  }
  const complete = text(o, 'verification_uri_complete');
  const expiresIn = long(o, 'expires_in');
  const interval = long(o, 'interval');
  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete: isWebLink(complete) ? complete : undefined,
    expiresIn: expiresIn !== undefined && expiresIn > 0 ? expiresIn : 600,
    // RFC 8628 §3.2: 5 seconds when the console names none; never a tight loop.
    interval: interval === undefined ? 5 : Math.max(1, interval),
  };
}

/**
 * RFC 8628 §3.4–3.5: waits the interval, asks for the token, and goes on
 * while the person has not decided. slow_down adds 5 s to the interval. A
 * dropped connection or a server error is tried again, waiting longer each
 * time, until the code expires. Ends with the token, or a CodeweirError:
 * DENIED, EXPIRED, CANCELLED, `invalid_grant`, or the console's own error.
 */
export async function pollForToken(server: AuthServer, code: DeviceCode, options: PollOptions = {}): Promise<IssuedToken> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const cancel = options.cancel;
  const timeoutMs = options.timeoutMs ?? REQUEST_MS;
  const deadline = now() + code.expiresIn * 1000;
  let interval = code.interval;
  let backoff = 0;
  for (;;) {
    await sleep((interval + backoff) * 1000, cancel);
    if (cancel?.isCancellationRequested) throw cancelled();
    if (now() >= deadline) throw expired();
    let a: HttpAnswer;
    try {
      a = await send(
        server.tokenEndpoint,
        'POST',
        { grant_type: DEVICE_GRANT, device_code: code.deviceCode, client_id: CLIENT_ID },
        timeoutMs,
      );
    } catch (e) {
      if (!(e instanceof CodeweirError) || e.code !== 'unreachable') throw e;
      backoff = Math.min(backoff === 0 ? interval : backoff * 2, MAX_BACKOFF_S);
      continue;
    }
    if (cancel?.isCancellationRequested) throw cancelled();
    if (a.status >= 500 || a.status === 429) {
      backoff = Math.min(backoff === 0 ? interval : backoff * 2, MAX_BACKOFF_S);
      continue;
    }
    backoff = 0;
    const o = parseObject(a.body);
    if (a.status === 200 && o) return issued(o, server);
    const error = o && str(o, 'error');
    switch (error) {
      case 'authorization_pending':
        continue;
      case 'slow_down':
        interval += SLOW_DOWN_S;
        continue;
      case 'access_denied':
        throw new CodeweirError('You denied the sign-in.', DENIED);
      case 'expired_token':
        throw expired();
      case 'invalid_grant':
        throw new CodeweirError('The sign-in code is no longer valid — sign in again.', 'invalid_grant');
      default:
        throw oauthFailure(a, o, 'finish the sign-in');
    }
  }
}

/** RFC 7009, best effort: true when the console answered 200 within the time. Never throws. */
export async function revokeToken(endpoint: string, token: string, timeoutMs = REVOKE_MS): Promise<boolean> {
  if (!secureUrl(endpoint)) return false;
  try {
    const a = await send(endpoint, 'POST', { token, token_type_hint: 'access_token', client_id: CLIENT_ID }, timeoutMs);
    return a.status === 200;
  } catch {
    return false;
  }
}

function issued(o: Obj, server: AuthServer): IssuedToken {
  const accessToken = text(o, 'access_token');
  const type = str(o, 'token_type');
  if (accessToken === undefined || type === undefined || type.toLowerCase() !== 'bearer') {
    throw new CodeweirError(`The console at ${host(server.issuer)} answered the sign-in without a bearer token.`);
  }
  return { accessToken: accessToken.trim(), expiresIn: long(o, 'expires_in'), scope: str(o, 'scope') };
}

function cancelled(): CodeweirError {
  return new CodeweirError('The sign-in was cancelled.', CANCELLED);
}

function expired(): CodeweirError {
  return new CodeweirError('The code expired — sign in again.', EXPIRED);
}

/** An OAuth error answer, `{error, error_description}`, as a sentence. */
function oauthFailure(a: HttpAnswer, o: Obj | undefined, what: string): CodeweirError {
  const error = o && text(o, 'error');
  const description = o && text(o, 'error_description');
  if (error !== undefined) {
    return new CodeweirError(`Codeweir could not ${what}: ${description ?? error} (${error}).`, error);
  }
  return new CodeweirError(`Codeweir could not ${what}: the console answered HTTP ${a.status}.`, `http_${a.status}`);
}

function isWebLink(u: string | undefined): u is string {
  if (u === undefined || !/^https?:\/\//i.test(u)) return false;
  try {
    new URL(u);
    return true;
  } catch {
    return false;
  }
}

function parseObject(body: string): Obj | undefined {
  try {
    const v: unknown = JSON.parse(body);
    return isObj(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

function wait(ms: number, cancel?: Cancel): Promise<void> {
  return new Promise((resolve) => {
    if (cancel?.isCancellationRequested) {
      resolve();
      return;
    }
    let listener: { dispose(): unknown } | undefined;
    const timer = setTimeout(() => {
      listener?.dispose();
      resolve();
    }, ms);
    listener = cancel?.onCancellationRequested(() => {
      clearTimeout(timer);
      listener?.dispose();
      resolve();
    });
  });
}

/** One GET, or one POST of a form (application/x-www-form-urlencoded). */
function send(url: string, method: 'GET' | 'POST', form: Record<string, string> | undefined, timeoutMs: number): Promise<HttpAnswer> {
  let target: URL;
  try {
    target = new URL(url);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('not http');
  } catch {
    return Promise.reject(new CodeweirError(`"${url}" is not an http(s) address.`, 'bad_url'));
  }
  const body = form ? new URLSearchParams(form).toString() : undefined;
  const headers: http.OutgoingHttpHeaders = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  const transport = target.protocol === 'https:' ? https : http;
  return new Promise<HttpAnswer>((resolve, reject) => {
    let settled = false;
    const finish = (e: CodeweirError | undefined, a?: HttpAnswer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e) {
        req.destroy();
        reject(e);
      } else resolve(a!);
    };
    const unreachable = (why: string) => new CodeweirError(`Codeweir at ${target.host} is unreachable: ${why}`, 'unreachable');
    const req = transport.request(target, { method, headers }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) {
          finish(new CodeweirError(`Codeweir at ${target.host} answered more than 1 MiB.`, 'too_large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', (e: Error & { code?: string }) => finish(unreachable(e.message || e.code || e.name)));
      res.on('end', () => finish(undefined, { status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    const timer = setTimeout(() => finish(unreachable(`no answer within ${Math.round(timeoutMs / 1000)} s`)), timeoutMs);
    req.on('error', (e: Error & { code?: string }) => finish(unreachable(e.message || e.code || e.name)));
    req.end(body);
  });
}
