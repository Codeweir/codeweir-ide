// Null-tolerant readers over parsed JSON. The console's answers use JSON null
// freely; a missing key and a null read the same, and a value of the wrong
// kind reads as absent instead of failing.

export type Obj = { [key: string]: unknown };

export function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function value(o: Obj, key: string): unknown {
  const v = Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
  return v === null ? undefined : v;
}

/** A primitive as a string; an object or array as its JSON text. */
export function str(o: Obj, key: string): string | undefined {
  const v = value(o, key);
  if (v === undefined) return undefined;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

/** {@link str}, with a blank string read as absent: for free text that is shown or quoted. */
export function text(o: Obj, key: string): string | undefined {
  const s = str(o, key);
  return s !== undefined && s.trim() !== '' ? s : undefined;
}

/** An integer: a JSON number (truncated) or a string of digits. */
export function long(o: Obj, key: string): number | undefined {
  const v = value(o, key);
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : undefined;
  if (typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return Number.parseInt(v, 10);
  return undefined;
}

export const int = long;

export function double(o: Obj, key: string): number | undefined {
  const v = value(o, key);
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function bool(o: Obj, key: string): boolean | undefined {
  const v = value(o, key);
  return typeof v === 'boolean' ? v : undefined;
}

export function obj(o: Obj, key: string): Obj | undefined {
  const v = value(o, key);
  return isObj(v) ? v : undefined;
}

export function arr(o: Obj, key: string): unknown[] {
  const v = value(o, key);
  return Array.isArray(v) ? v : [];
}

export function objects(o: Obj, key: string): Obj[] {
  return arr(o, key).filter(isObj);
}

export function strings(o: Obj, key: string): string[] {
  return arr(o, key)
    .filter((v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
    .map((v) => String(v));
}
