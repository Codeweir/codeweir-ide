import type { Obj } from './json';

/**
 * Something the developer must read: the console's or the server's message,
 * shown verbatim. `code` is the console's error code (`scope_missing`,
 * `gates_open`, …) when there is one, and `details` the tool's
 * `structuredContent` (extra fields such as `draft` or `findings`).
 */
export class CodeweirError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly details?: Obj,
  ) {
    super(message);
    this.name = 'CodeweirError';
  }
}

export const NOT_CONFIGURED = 'not_configured';

/** Failures a different address or token fixes: these offer the settings. `scope_missing` needs a token with tasks.write. */
export const SETTINGS_CODES: ReadonlySet<string> = new Set([NOT_CONFIGURED, 'unauthorized', 'forbidden', 'bad_url', 'scope_missing']);

/** The text a developer reads for a failure: the console's message verbatim, or what broke. */
export function userMessage(error: unknown): string {
  if (error instanceof CodeweirError) return error.message;
  const m = error instanceof Error ? error.message : String(error);
  return 'Codeweir failed unexpectedly: ' + (m || 'unknown error');
}
