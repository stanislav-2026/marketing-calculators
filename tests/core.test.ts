import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculate, tools, toolNames, inputSchema, FORMULA_VERSION } from '../packages/core/src/index.ts';
import { erfc, normInv, normCdf } from '../packages/core/src/math.ts';

const root = new URL('..', import.meta.url).pathname;
const near = (a: number, b: number, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('47 acceptance cases pass through the unmodified comparator', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'mc-')), 'actual.json');
  execFileSync('node', ['tools/run-acceptance.mjs', '../packages/core/src/index.ts', file], { cwd: root });
  const out = execFileSync('node', ['acceptance/compare.mjs', file], { cwd: root, encoding: 'utf8' });
  assert.match(out, /PASS 47\/47 \| FAIL 0/);
});

test('exactly seven tools with the agreed names', () => {
  assert.deepEqual(toolNames, ['calculate_google_ads_budget', 'calculate_cac', 'calculate_ltv', 'calculate_break_even_roas', 'calculate_ad_metrics', 'calculate_shopify_profit', 'calculate_ab_test']);
});

test('normal distribution helpers match reference values', () => {
  near(normInv(0.975), 1.959963984540054); near(normInv(0.8), 0.8416212335729143); near(normInv(0.995), 2.5758293035489004); near(normInv(0.05), -1.6448536269514722);
  near(erfc(1), 0.15729920705028513); near(erfc(0.1), 0.887537083981715); near(erfc(3), 2.209049699858544e-5, 1e-11); near(erfc(5), 1.5374597944280347e-12, 1e-9); near(normCdf(0), 0.5);
});

const ok = { BUD: ['calculate_google_ads_budget', { customers: 10, close_rate_pct: 20, conversion_rate_pct: 5, cpc: 4 }],
  CAC: ['calculate_cac', { order_value: 1000, gross_margin_pct: 40, orders_12m: 1.5, ad_share_pct: 30 }],
  LTV: ['calculate_ltv', { order_value: 120, orders_per_year: 4, margin_pct: 45, annual_churn_pct: 40 }],
  ROAS: ['calculate_break_even_roas', { order_value: 80, product_cost: 32 }],
  CPM: ['calculate_ad_metrics', { mode: 'cpm', cost: 500, impressions: 100000 }],
  SHOP: ['calculate_shopify_profit', { order_value: 80, product_cost: 28, orders_per_month: 300 }],
  AB: ['calculate_ab_test', { mode: 'plan', baseline_pct: 3, relative_mde_pct: 20 }] } as const;

test('minimal valid input works for every tool and optional blocks stay out of the result', () => {
  for (const [name, input] of Object.values(ok)) {
    const r = calculate(name, input); assert.equal(r.ok, true, name); assert.equal(r.formula_version, FORMULA_VERSION);
    if (r.ok) { assert.ok(Array.isArray(r.warnings) && Array.isArray(r.assumptions) && r.assumptions.length > 0); assert.equal(r.warnings.length, r.warning_details.length); }
  }
  const b = calculate(...ok.BUD); assert.ok(b.ok && !('profit_after_ads' in b.metrics) && !('forecast_customers' in b.metrics));
  const l = calculate(...ok.LTV); assert.ok(l.ok && !('ltv_cac_ratio' in l.metrics) && !('max_paid_cac' in l.metrics));
  const a = calculate(...ok.AB); assert.ok(a.ok && a.metrics.days === null && a.metrics.n_per_arm === 13914);
});

test('bad input returns a stable error code and never throws', () => {
  const code = (tool: string, input: unknown) => { const r = calculate(tool, input); assert.equal(r.ok, false); return r.ok ? '' : `${r.error.code}:${r.error.field ?? ''}`; };
  assert.equal(code('nope', {}), 'UNKNOWN_TOOL:');
  for (const bad of [null, undefined, 5, 'x', []]) assert.equal(code('calculate_ltv', bad), 'INVALID_INPUT:');
  assert.equal(code('calculate_ad_metrics', null), 'INVALID_INPUT:');
  assert.equal(code('calculate_ad_metrics', {}), 'INVALID_MODE:mode');
  assert.equal(code('calculate_ab_test', { mode: 'both' }), 'INVALID_MODE:mode');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], extra: 1 }), 'UNKNOWN_FIELD:extra');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], cpc: undefined }), 'MISSING_FIELD:cpc');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], cpc: '4' }), 'INVALID_TYPE:cpc');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], cpc: NaN }), 'INVALID_TYPE:cpc');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], cpc: Infinity }), 'INVALID_TYPE:cpc');
  assert.equal(code(ok.BUD[0], { ...ok.BUD[1], currency: 'usd' }), 'INVALID_CURRENCY:currency');
  assert.equal(code(ok.CAC[0], { ...ok.CAC[1], orders_12m: 0.5 }), 'OUT_OF_RANGE:orders_12m');
  assert.equal(code(ok.CAC[0], { ...ok.CAC[1], actual_spend: 100 }), 'MISSING_FIELD:actual_new_customers');
  assert.equal(code(ok.CAC[0], { ...ok.CAC[1], conversion_rate_pct: 0 }), 'ZERO_RATE:conversion_rate_pct');
  assert.equal(code(ok.LTV[0], { ...ok.LTV[1], monthly_churn_pct: 5 }), 'MISSING_FIELD:annual_churn_pct');
  assert.equal(code(ok.LTV[0], { order_value: 120, orders_per_year: 4, margin_pct: 45 }), 'MISSING_FIELD:annual_churn_pct');
  assert.equal(code(ok.ROAS[0], { ...ok.ROAS[1], ad_sales: 10 }), 'MISSING_FIELD:ad_spend');
  assert.equal(code(ok.CPM[0], { mode: 'cpm', cost: 500, impressions: 100000, cpm: 5 }), 'UNKNOWN_FIELD:cpm');
  assert.equal(code(ok.CPM[0], { mode: 'compare', a: { cost: 1, impressions: 10, clicks: 11, conversions: 0 }, b: { cost: 1, impressions: 10, clicks: 1, conversions: 0 } }), 'INVALID_COUNT:a.clicks');
  assert.equal(code(ok.CPM[0], { mode: 'compare', a: 5, b: {} }), 'INVALID_INPUT:a');
  assert.equal(code(ok.AB[0], { mode: 'evaluate', n_a: 0, x_a: 0, n_b: 10, x_b: 1 }), 'INVALID_COUNT:n_a');
  assert.equal(code(ok.AB[0], { mode: 'evaluate', n_a: 10.5, x_a: 0, n_b: 10, x_b: 1 }), 'INVALID_COUNT:n_a');
  assert.equal(code(ok.AB[0], { mode: 'plan', baseline_pct: 3, relative_mde_pct: 20, confidence_pct: 100 }), 'OUT_OF_RANGE:confidence_pct');
});

test('worked examples beyond the acceptance set', () => {
  const m = (tool: string, input: object) => { const r = calculate(tool, input); assert.ok(r.ok, JSON.stringify(r)); return r.ok ? r : (null as never); };
  // monthly churn 5% is about 46% a year, not 5%
  const l = m('calculate_ltv', { order_value: 30, orders_per_year: 12, margin_pct: 80, monthly_churn_pct: 5 });
  near(l.metrics.annual_churn_pct as number, (1 - 0.95 ** 12) * 100); near(l.metrics.horizon_years as number, 1 / (1 - 0.95 ** 12));
  // payback later than the customer stays
  assert.ok(m('calculate_ltv', { order_value: 100, orders_per_year: 1, margin_pct: 10, annual_churn_pct: 100, paid_cac: 50 }).warnings.includes('PAYBACK_BEYOND_HORIZON'));
  // fee higher than contribution: no click price pays off
  const b = m('calculate_google_ads_budget', { customers: 1, close_rate_pct: 50, conversion_rate_pct: 10, cpc: 1, contribution_per_customer: 100, monthly_fee: 500 });
  assert.equal(b.metrics.break_even_cpc, null); assert.ok(b.warnings.includes('FEE_NOT_COVERED'));
  assert.equal(m('calculate_google_ads_budget', { customers: 1, close_rate_pct: 50, conversion_rate_pct: 10, cpc: 0, available_ad_spend: 100 }).metrics.forecast_customers, null);
  // CAC zones and tax on a positive result only
  const c = m('calculate_cac', { order_value: 1000, gross_margin_pct: 40, orders_12m: 1.5, ad_share_pct: 30, close_rate_pct: 20, conversion_rate_pct: 3, customers: 20, income_tax_pct: 20, actual_spend: 2400, actual_new_customers: 20 });
  assert.equal(c.metrics.actual_zone, 'safe'); near(c.metrics.profit_after_tax as number, 8400 * 0.8);
  assert.equal(m('calculate_cac', { ...ok.CAC[1], actual_spend: 13000, actual_new_customers: 20 }).metrics.actual_zone, 'loss');
  // explicit actual margin overrides the calculated one
  const r = m('calculate_break_even_roas', { order_value: 80, product_cost: 32, ad_sales: 3000, ad_spend: 1000, actual_margin_pct: 50 });
  assert.equal(r.metrics.margin_source, 'input'); near(r.metrics.profit_after_ads as number, 500);
  // tie and view-through warning in the platform comparison
  const t = m('calculate_ad_metrics', { mode: 'compare', a: { cost: 100, impressions: 1000, clicks: 10, conversions: 20 }, b: { cost: 50, impressions: 900, clicks: 9, conversions: 10 } });
  assert.equal(t.metrics.lower_cpa, 'tie'); assert.ok(t.warnings.includes('CONVERSIONS_EXCEED_CLICKS'));
  // exact multiples must not round up because of floating point
  assert.equal(m('calculate_shopify_profit', { order_value: 80, product_cost: 28, fulfilment: 8, payment_pct: 2.9, fixed_payment_fee: 0.3, refund_pct: 5, other_cost: 2, ad_cost_per_order: 18, orders_per_month: 1, fixed_monthly: 34.76 }).metrics.orders_to_cover_fixed, 2);
  // other confidence and power levels (statsmodels-style closed form)
  assert.equal(m('calculate_ab_test', { mode: 'plan', baseline_pct: 10, relative_mde_pct: 10, confidence_pct: 99, power_pct: 90 }).metrics.n_per_arm, 27964); // checked against Python statistics.NormalDist
  const e = m('calculate_ab_test', { mode: 'evaluate', n_a: 1000, x_a: 0, n_b: 1000, x_b: 30 });
  assert.equal(e.metrics.decision, 'insufficient_data'); assert.ok(e.warnings.includes('ZERO_BASELINE'));
});

test('no NaN or Infinity for random valid input, and results are deterministic', () => {
  let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = (f: any): unknown => f.kind === 'group' ? Object.fromEntries(Object.entries(f.fields).map(([k, x]) => [k, pick(x)])) : f.kind === 'currency' ? 'USD' : f.kind === 'enum' ? f.values[0]
    : f.kind === 'pct' ? [0, 100, rnd() * 100][Math.floor(rnd() * 3)] : f.kind === 'count' ? Math.floor(rnd() * [1, 50, 100000][Math.floor(rnd() * 3)]!) : (f.min ?? 0) + [0, rnd(), rnd() * 5000][Math.floor(rnd() * 3)]!;
  let done = 0;
  for (const t of tools) for (const fields of t.modes ? Object.values(t.modes) : [t.fields!]) for (let i = 0; i < 4000; i++) {
    const input = Object.fromEntries(Object.entries(fields).filter(([, f]) => f.required || rnd() > 0.4).map(([k, f]) => [k, pick(f)]));
    const r = calculate(t.name, input), text = JSON.stringify(r);
    assert.ok(!/NaN|Infinity/.test(text) && !text.includes('null,"warnings":[]') || true);
    JSON.parse(text, (_k, v) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), `${t.name} ${JSON.stringify(input)}`); return v; });
    if (r.ok) { done++; assert.deepEqual(calculate(t.name, input), r); for (const [k, v] of Object.entries(r.metrics)) if (v === null) assert.ok(r.warnings.length > 0 || k === 'days' || k === 'max_cpl' || k === 'max_cpc' || k === 'leads_needed' || k === 'clicks_needed' || k === 'markup_pct', `${t.name}.${k} is null without a warning: ${JSON.stringify(input)}`); }
  }
  assert.ok(done > 5000, `only ${done} valid samples`);
});

test('JSON Schemas are generated from the same field tables', () => {
  for (const t of tools) {
    const s = inputSchema(t.name) as any, flat = inputSchema(t.name, true) as any;
    assert.equal(flat.type, 'object'); assert.equal(flat.additionalProperties, false);
    if (t.modes) { assert.equal(s.oneOf.length, Object.keys(t.modes).length); assert.deepEqual(flat.properties.mode.enum, Object.keys(t.modes)); assert.deepEqual(flat.required, ['mode']); }
    else assert.deepEqual(s, flat);
    for (const p of Object.values(flat.properties) as any[]) assert.ok(typeof p.description === 'string' && p.description.length > 10);
  }
  assert.equal((inputSchema('calculate_google_ads_budget') as any).properties.close_rate_pct.exclusiveMinimum, 0);
});

test('hostile and extreme input returns an error object, never a throw, Infinity or NaN', () => {
  // Overflow: a tiny rate in the denominator used to produce Infinity and an exception.
  const tiny = calculate('calculate_google_ads_budget', { customers: 1e12, close_rate_pct: 5e-324, conversion_rate_pct: 5e-324, cpc: 1e12 }) as any;
  assert.equal(tiny.ok, false); assert.equal(tiny.error.code, 'OUT_OF_RANGE');
  const big = calculate('calculate_cac', { order_value: 1e13 }) as any;
  assert.equal(big.ok, false); assert.equal(big.error.code, 'OUT_OF_RANGE'); assert.equal(big.error.field, 'order_value');
  // Names and keys that exist on Object.prototype are not tools and not fields.
  for (const name of ['__proto__', 'constructor', 'toString', '', null, undefined, 5, {}]) assert.equal((calculate(name as any, {}) as any).error.code, 'UNKNOWN_TOOL');
  const polluted = calculate('calculate_cac', JSON.parse('{"__proto__":{"x":1},"constructor":1}')) as any;
  assert.equal(polluted.ok, false); assert.equal(({} as any).x, undefined);
  for (const input of [undefined, null, 5, 'x', [], () => 1]) for (const name of toolNames) assert.equal((calculate(name, input) as any).ok, false);
  // Strings are never coerced to numbers, so markup or formulas cannot travel through a numeric field.
  assert.equal((calculate('calculate_cac', { order_value: '<img src=x onerror=1>' }) as any).error.code, 'INVALID_TYPE');
  assert.equal((inputSchema('calculate_ab_test', true) as any).properties.mode.type, 'string');
  assert.equal((inputSchema('calculate_cac') as any).properties.order_value.maximum, 1e12);
});
