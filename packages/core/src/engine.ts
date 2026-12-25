// Validation and result helpers shared by the seven calculators. No DOM, no network, no environment access.

export const FORMULA_VERSION = '1.0.0';

export type ErrorCode = 'UNKNOWN_TOOL' | 'INVALID_INPUT' | 'UNKNOWN_FIELD' | 'MISSING_FIELD' | 'INVALID_TYPE' | 'INVALID_COUNT'
  | 'OUT_OF_RANGE' | 'ZERO_RATE' | 'ZERO_DENOMINATOR' | 'INVALID_MODE' | 'INVALID_CURRENCY';

export type FieldKind = 'money' | 'pct' | 'number' | 'count' | 'enum' | 'currency' | 'group';

export interface Field {
  kind: FieldKind;
  label: string;                 // lower-case noun phrase used in error messages
  description: string;           // shown in JSON Schema and MCP tool descriptions
  required?: boolean;
  min?: number;                  // inclusive, defaults to 0 for money, pct, number and count
  max?: number;                  // inclusive, defaults to 100 for pct
  positive?: boolean;            // zero is rejected
  zeroCode?: ErrorCode;          // error code used when zero is rejected (default OUT_OF_RANGE)
  default?: number | string;
  values?: readonly (string | number)[];
  fields?: Record<string, Field>;
}

export type Fields = Record<string, Field>;
export type Values = Record<string, any>;
export type Metric = number | string | null | { [key: string]: Metric };

export interface Warning { code: string; message: string }
export interface CalcError { code: ErrorCode; field?: string; message: string }
export interface Success {
  ok: true; tool: string; formula_version: string; currency?: string; mode?: string;
  metrics: Record<string, Metric>; warnings: string[]; warning_details: Warning[]; assumptions: string[];
}
export interface Failure { ok: false; tool?: string; formula_version: string; error: CalcError }
export type Result = Success | Failure;

export class InputError extends Error {
  code: ErrorCode; field?: string;
  constructor(code: ErrorCode, message: string, field?: string) { super(message); this.code = code; this.field = field; }
}

/** Upper limit for money, number and count fields. Far above any real budget; it keeps arithmetic inside safe floating-point range. */
export const MAX_VALUE = 1e12;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const unit = (f: Field) => (f.kind === 'pct' ? '%' : '');

function check(name: string, f: Field, v: unknown): unknown {
  if (f.kind === 'group') return validate(f.fields!, v, name + '.');
  if (f.kind === 'currency') {
    if (typeof v !== 'string' || !/^[A-Z]{3}$/.test(v)) throw new InputError('INVALID_CURRENCY', 'Currency must be a three-letter ISO 4217 code such as USD.', name);
    return v;
  }
  if (f.kind === 'enum') {
    if (!f.values!.includes(v as never)) throw new InputError('OUT_OF_RANGE', `${cap(f.label)} must be one of: ${f.values!.join(', ')}.`, name);
    return v;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InputError('INVALID_TYPE', `${cap(f.label)} must be a number.`, name);
  if (f.kind === 'count' && !Number.isInteger(v)) throw new InputError('INVALID_COUNT', `${cap(f.label)} must be a whole number.`, name);
  const min = f.min ?? 0, max = f.max ?? (f.kind === 'pct' ? 100 : MAX_VALUE);
  if (v === 0 && f.positive) throw new InputError(f.zeroCode ?? 'OUT_OF_RANGE', `${cap(f.label)} must be above 0${unit(f)}.`, name);
  if (v < min || v > max) {
    const range = max === MAX_VALUE ? `${min} or more, up to 1 trillion` : `between ${min}${unit(f)} and ${max}${unit(f)}`;
    throw new InputError('OUT_OF_RANGE', `${cap(f.label)} must be ${range}.`, name);
  }
  return v;
}

/** Checks an input object against a field table. Empty (undefined or null) is not the same as an explicit zero. */
export function validate(fields: Fields, input: unknown, prefix = ''): Values {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new InputError('INVALID_INPUT', prefix ? `${prefix.slice(0, -1)} must be an object.` : 'Input must be an object.', prefix.slice(0, -1) || undefined);
  }
  const src = input as Record<string, unknown>;
  for (const key of Object.keys(src)) if (!Object.hasOwn(fields, key)) throw new InputError('UNKNOWN_FIELD', `Unknown field: ${prefix}${key}.`, prefix + key);
  const out: Values = {};
  for (const [name, f] of Object.entries(fields)) {
    const v = src[name];
    if (v === undefined || v === null) {
      if (f.required) throw new InputError('MISSING_FIELD', `Enter ${f.label}.`, prefix + name);
      if (f.default !== undefined) out[name] = f.default;
      continue;
    }
    out[name] = check(prefix + name, f, v);
  }
  return out;
}

/** Removes binary floating-point noise (33.599999999999994 becomes 33.6). It is not an economic rounding. */
export const tidy = (x: number): number => (Number.isFinite(x) ? Number(x.toPrecision(14)) : x);
const tidyAll = (m: Metric): Metric => typeof m === 'number' ? tidy(m)
  : m !== null && typeof m === 'object' ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, tidyAll(v)])) : m;

export const has = (v: unknown): v is number => typeof v === 'number';
export const pct = (v: number) => v / 100;
export const div = (a: number, b: number): number | null => (b === 0 ? null : a / b);

/** Collects metrics, warnings and assumptions for one calculation. */
export class Out {
  metrics: Record<string, Metric> = {}; warnings: Warning[] = []; assumptions: string[] = [];
  set(values: Record<string, Metric | undefined>) { for (const [k, v] of Object.entries(values)) if (v !== undefined) this.metrics[k] = v; return this; }
  warn(code: string, message: string) { if (!this.warnings.some((w) => w.code === code)) this.warnings.push({ code, message }); return this; }
  assume(...text: string[]) { this.assumptions.push(...text); return this; }
  done(tool: string, values: Values): Success {
    const metrics = tidyAll(this.metrics) as Record<string, Metric>;
    const bad = JSON.stringify(metrics, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? '__NONFINITE__' : v));
    // Reached only with extreme input (for example a rate of 1e-300%). Reported as an input error, never as Infinity or NaN.
    if (bad.includes('__NONFINITE__')) throw new InputError('OUT_OF_RANGE', 'These numbers give a result too large to calculate. Check the inputs.');
    return { ok: true, tool, formula_version: FORMULA_VERSION, ...(values.currency ? { currency: values.currency } : {}), ...(values.mode ? { mode: values.mode } : {}),
      metrics, warnings: this.warnings.map((w) => w.code), warning_details: this.warnings, assumptions: this.assumptions };
  }
}

export interface Tool {
  name: string; id: string; title: string; url: string; summary: string;
  modeField?: string; modes?: Record<string, Fields>; fields?: Fields;
  units: Record<string, string>;
  run(v: Values, out: Out): void;
}

export const currencyField: Field = { kind: 'currency', label: 'currency', default: 'USD',
  description: 'ISO 4217 code for every money field, for example USD. All money values use one currency; nothing is converted.' };
const N = (kind: FieldKind, label: string, description: string, extra: Partial<Field> = {}): Field => ({ kind, label, description, ...extra });
export const money = (label: string, description: string, extra?: Partial<Field>) => N('money', label, description + ' Money in major units, without a currency sign.', extra);
export const rate = (label: string, description: string, extra?: Partial<Field>) => N('pct', label, description + ' Percent on a 0 to 100 scale: 3 means 3%.', extra);
export const count = (label: string, description: string, extra?: Partial<Field>) => N('count', label, description + ' Whole number.', extra);
export const num = (label: string, description: string, extra?: Partial<Field>) => N('number', label, description, extra);
