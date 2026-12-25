// Marketing Calculators by Stanislav Pirogov — https://staspirogov.pro/tools/
// Seven deterministic calculators as pure functions. No DOM, no network, no telemetry.
import { type Tool, type Result, type Fields, type Field, FORMULA_VERSION, MAX_VALUE, InputError, Out, validate } from './engine.ts';
import { budget } from './tools/budget.ts';
import { cac } from './tools/cac.ts';
import { ltv } from './tools/ltv.ts';
import { roas } from './tools/roas.ts';
import { adMetrics } from './tools/adMetrics.ts';
import { shopify } from './tools/shopify.ts';
import { abTest } from './tools/abTest.ts';

export type { Result, Success, Failure, CalcError, Warning, ErrorCode, Tool, Field, Fields } from './engine.ts';
export { FORMULA_VERSION } from './engine.ts';

export const tools: readonly Tool[] = [budget, cac, ltv, roas, adMetrics, shopify, abTest];
export const toolNames = tools.map((t) => t.name);
const byName = new Map(tools.map((t) => [t.name, t]));

/** Runs one calculator. Never throws on bad input: returns { ok: false, error } instead. */
export function calculate(tool: string, input: unknown): Result {
  const t = byName.get(tool);
  if (!t) return { ok: false, formula_version: FORMULA_VERSION, error: { code: 'UNKNOWN_TOOL', message: `Unknown tool: ${String(tool)}. Use one of: ${toolNames.join(', ')}.` } };
  try {
    let fields = t.fields;
    if (t.modes) {
      const m = (input as Record<string, unknown> | null)?.[t.modeField!];
      if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new InputError('INVALID_INPUT', 'Input must be an object.');
      if (typeof m !== 'string' || !Object.hasOwn(t.modes, m)) throw new InputError('INVALID_MODE', `Choose a mode: ${Object.keys(t.modes).join(', ')}.`, t.modeField);
      fields = t.modes[m];
    }
    const values = validate(fields!, input), out = new Out();
    t.run(values, out);
    return out.done(t.name, values);
  } catch (e) {
    if (e instanceof InputError) return { ok: false, tool: t.name, formula_version: FORMULA_VERSION, error: { code: e.code, ...(e.field ? { field: e.field } : {}), message: e.message } };
    throw e;
  }
}

export const calculateGoogleAdsBudget = (input: unknown) => calculate('calculate_google_ads_budget', input);
export const calculateCac = (input: unknown) => calculate('calculate_cac', input);
export const calculateLtv = (input: unknown) => calculate('calculate_ltv', input);
export const calculateBreakEvenRoas = (input: unknown) => calculate('calculate_break_even_roas', input);
export const calculateAdMetrics = (input: unknown) => calculate('calculate_ad_metrics', input);
export const calculateShopifyProfit = (input: unknown) => calculate('calculate_shopify_profit', input);
export const calculateAbTest = (input: unknown) => calculate('calculate_ab_test', input);

// ── JSON Schema (draft 2020-12) generated from the same field tables that validate input ──
type Schema = Record<string, unknown>;
function fieldSchema(f: Field): Schema {
  if (f.kind === 'group') return objectSchema(f.fields!, f.description);
  if (f.kind === 'currency') return { type: 'string', pattern: '^[A-Z]{3}$', default: f.default, description: f.description };
  if (f.kind === 'enum') {
    const type = f.values!.every((v) => typeof v === 'string') ? 'string' : 'number';
    return f.values!.length === 1 ? { type, const: f.values![0], description: f.description } : { type, enum: f.values, description: f.description };
  }
  const s: Schema = { type: f.kind === 'count' ? 'integer' : 'number', description: f.description };
  const min = f.min ?? 0, max = f.max ?? (f.kind === 'pct' ? 100 : MAX_VALUE);
  if (f.positive && min === 0) s.exclusiveMinimum = 0; else s.minimum = min;
  s.maximum = max;
  if (f.default !== undefined) s.default = f.default;
  return s;
}
function objectSchema(fields: Fields, description?: string): Schema {
  return { type: 'object', ...(description ? { description } : {}), additionalProperties: false,
    required: Object.entries(fields).filter(([, f]) => f.required).map(([k]) => k),
    properties: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, fieldSchema(f)])) };
}
/** Input schema of one tool. Tools with modes get a flat object (for MCP clients) plus a strict oneOf per mode. */
export function inputSchema(tool: string, flat = false): Schema {
  const t = byName.get(tool); if (!t) throw new RangeError(`Unknown tool: ${tool}`);
  if (!t.modes) return objectSchema(t.fields!);
  const variants = Object.values(t.modes).map((f) => objectSchema(f));
  if (!flat) return { oneOf: variants };
  const merged: Fields = {}, used: Record<string, string[]> = {};
  for (const [m, fields] of Object.entries(t.modes)) for (const [k, f] of Object.entries(fields)) {
    (used[k] ??= []).push(m);
    merged[k] = k === t.modeField ? { ...f, values: Object.keys(t.modes), required: true } : { ...f, required: false, positive: false, min: f.positive ? 0 : f.min };
  }
  const all = Object.keys(t.modes).length;
  for (const [k, f] of Object.entries(merged)) if (k !== t.modeField && used[k]!.length < all) f.description += ` Only in mode ${used[k]!.join(' or ')}.`;
  return objectSchema(merged);
}
export const outputSchema: Schema = { type: 'object', required: ['ok', 'formula_version'], properties: {
  ok: { type: 'boolean' }, tool: { type: 'string' }, formula_version: { type: 'string' }, currency: { type: 'string' }, mode: { type: 'string' },
  metrics: { type: 'object', description: 'Unrounded results. null means the metric cannot be calculated; see warnings.' },
  warnings: { type: 'array', items: { type: 'string' }, description: 'Machine-readable warning codes.' },
  warning_details: { type: 'array', items: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' } } } },
  assumptions: { type: 'array', items: { type: 'string' } },
  error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, field: { type: 'string' }, message: { type: 'string' } } } } };
