// The app server end to end: MCP client over stdio and over Streamable HTTP, all acceptance cases, the card tool, the three flows.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { FORMULA_VERSION, toolNames } from '@staspirogov/marketing-calculators';
import { listTools } from '@staspirogov/marketing-calculators-mcp';
import { APP_NAME, DEFAULT_APP_DOMAIN, INSTRUCTIONS, RESOURCE_MIME_TYPE, SHOW_TOOL, WIDGET_HTML, WIDGET_URI } from '../src/app.js';
import { FORMULA_TEXT_VERSION, buildCatalog } from '../src/catalog.js';
import { FLOWS, applyFlow, findFlow, flowsFrom } from '../src/flows.js';
import { startHttpServer } from '../src/http.js';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const acceptance = JSON.parse(readFileSync(path('../../../acceptance/cases.json'), 'utf8'));
const logLines = [];
let http, viaHttp, viaStdio;

before(async () => {
  http = await startHttpServer({ port: 0, rateLimitPerMinute: 0, statsIntervalSeconds: 0, log: (line) => logLines.push(line) });
  viaHttp = new Client({ name: 'app-test-http', version: '1.0.0' });
  await viaHttp.connect(new StreamableHTTPClientTransport(new URL(http.url)));
  viaStdio = new Client({ name: 'app-test-stdio', version: '1.0.0' });
  await viaStdio.connect(new StdioClientTransport({ command: process.execPath, args: [path('../src/stdio.js')], stderr: 'pipe' }));
});
after(async () => { await viaHttp?.close(); await viaStdio?.close(); await http?.close(); });

const call = (client, name, args) => client.callTool({ name, arguments: args });
const calc = async (name, args, client = viaHttp) => (await call(client, name, args)).structuredContent;
const SHOP = { currency: 'USD', order_value: 80, product_cost: 28, fulfilment: 8, ad_cost_per_order: 18, orders_per_month: 300, fixed_monthly: 150, payment_pct: 2.9, fixed_payment_fee: 0.3, refund_pct: 5, other_cost: 2 };

function raw(port, { method = 'POST', path: p = '/mcp', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path: p, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }), ...headers } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => { text += c; });
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', reject); if (body !== undefined) req.write(body); req.end();
  });
}

for (const [label, get] of [['HTTP', () => viaHttp], ['stdio', () => viaStdio]]) {
  test(`${label}: server identity, instructions and capabilities`, () => {
    const client = get();
    assert.equal(client.getServerVersion().name, APP_NAME);
    assert.equal(client.getInstructions(), INSTRUCTIONS);
    const caps = client.getServerCapabilities();
    assert.ok(caps.tools); assert.ok(caps.resources);
  });

  test(`${label}: tools/list has the seven calculators unchanged plus the card tool`, async () => {
    const { tools } = await get().listTools();
    assert.deepEqual(tools.map((t) => t.name), [...toolNames, SHOW_TOOL]);
    const base = new Map(listTools().map((t) => [t.name, t]));
    for (const t of tools) {
      assert.equal(t.annotations.readOnlyHint, true, t.name);
      assert.equal(t.annotations.destructiveHint, false, t.name);
      assert.equal(t.annotations.openWorldHint, false, t.name);
      assert.ok(t.outputSchema, `${t.name} declares outputSchema`);
      assert.ok(t._meta['openai/toolInvocation/invoking'].length <= 64 && t._meta['openai/toolInvocation/invoked'].length <= 64);
      if (t.name === SHOW_TOOL) continue;
      const b = base.get(t.name);
      assert.equal(t.description, b.description); assert.deepEqual(t.inputSchema, b.inputSchema); assert.deepEqual(t.outputSchema, b.outputSchema);
      // Data tools carry no template: only the render tool opens the card.
      assert.equal(t._meta.ui, undefined); assert.equal(t._meta['openai/outputTemplate'], undefined);
    }
    assert.ok(Buffer.byteLength(JSON.stringify(tools)) <= 23_500, `tools/list is ${Buffer.byteLength(JSON.stringify(tools))} bytes`);
    const show = tools.at(-1);
    assert.equal(show._meta.ui.resourceUri, WIDGET_URI);
    assert.equal(show._meta['openai/outputTemplate'], WIDGET_URI);
    assert.deepEqual(show.inputSchema.required, ['calculator', 'input']);
  });

  test(`${label}: the widget is listed and read as an MCP Apps resource`, async () => {
    const { resources } = await get().listResources();
    assert.equal(resources.length, 1);
    assert.equal(resources[0].uri, WIDGET_URI); assert.equal(resources[0].mimeType, RESOURCE_MIME_TYPE);
    assert.match(WIDGET_URI, /^ui:\/\/marketing-calculators\/calculator-[0-9a-f]{12}\.html$/);
    assert.equal(RESOURCE_MIME_TYPE, 'text/html;profile=mcp-app');
    const { contents } = await get().readResource({ uri: WIDGET_URI });
    assert.equal(contents.length, 1);
    const c = contents[0];
    assert.equal(c.uri, WIDGET_URI); assert.equal(c.mimeType, RESOURCE_MIME_TYPE); assert.equal(c.text, WIDGET_HTML);
    assert.equal(c._meta.ui.domain, DEFAULT_APP_DOMAIN);
    assert.equal(c._meta.ui.prefersBorder, true);
    assert.deepEqual(c._meta.ui.csp, { connectDomains: [], resourceDomains: [] });
    assert.deepEqual(c._meta['openai/widgetCSP'], { connect_domains: [], resource_domains: [], redirect_domains: ['https://staspirogov.pro'] });
    assert.ok(c._meta['openai/widgetDescription'].length > 20);
    await assert.rejects(get().readResource({ uri: 'ui://marketing-calculators/other.html' }), /Unknown resource/);
  });

  test(`${label}: all acceptance cases pass through the app server (calculate_* and show_calculator)`, async () => {
    const direct = [], shown = [];
    for (const c of acceptance.cases) {
      direct.push({ id: c.id, result: await calc(c.tool, c.input, get()) });
      const card = await call(get(), SHOW_TOOL, { calculator: c.tool, input: c.input });
      assert.equal(card.structuredContent.view, 'calculator');
      assert.deepEqual(card.structuredContent.scenario_a.input, c.input);
      assert.equal(Boolean(card.isError), card.structuredContent.scenario_a.result.ok === false, c.id);
      shown.push({ id: c.id, result: card.structuredContent.scenario_a.result });
    }
    assert.deepEqual(shown, direct, 'the card tool returns exactly what the calculator returns');
    const dir = mkdtempSync(join(tmpdir(), 'app-acceptance-'));
    try {
      for (const [name, rows] of [['direct', direct], ['card', shown]]) {
        const file = join(dir, `${name}.json`);
        writeFileSync(file, JSON.stringify(rows));
        const out = execFileSync(process.execPath, [path('../../../acceptance/compare.mjs'), file], { encoding: 'utf8' });
        assert.match(out, /PASS 47\/47/, out);
        console.log(`${label} ${name}: ${out.trim().split('\n').at(-1)}`);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

test('the formula text in the card belongs to the formula version of the core', () => {
  assert.equal(FORMULA_TEXT_VERSION, FORMULA_VERSION);
  const catalog = buildCatalog();
  assert.deepEqual(Object.keys(catalog.calculators), toolNames);
  for (const [name, c] of Object.entries(catalog.calculators)) {
    assert.ok(c.formula.length > 0 && c.headline.length > 0, name);
    assert.match(c.url, /^https:\/\/staspirogov\.pro\/tools\/[a-z0-9-]+\/$/);
  }
});

test('show_calculator: scenario A against B, with absolute and relative difference', async () => {
  const a = { currency: 'USD', customers: 10, close_rate_pct: 20, conversion_rate_pct: 5, cpc: 4, contribution_per_customer: 900 };
  const r = await call(viaHttp, SHOW_TOOL, { calculator: 'calculate_google_ads_budget', input: a, compare_input: { ...a, cpc: 5 } });
  const sc = r.structuredContent;
  assert.deepEqual(sc.comparison.changed_inputs, [{ field: 'cpc', a: 4, b: 5 }]);
  const spend = sc.comparison.metrics.find((m) => m.key === 'monthly_ad_spend');
  assert.deepEqual(spend, { key: 'monthly_ad_spend', a: 4000, b: 5000, abs: 1000, rel_pct: 25 });
  assert.equal(sc.scenario_b.result.metrics.monthly_ad_spend, (await calc('calculate_google_ads_budget', { ...a, cpc: 5 })).metrics.monthly_ad_spend);
  assert.match(r.content[0].text, /Scenario A[\s\S]*Scenario B[\s\S]*monthly_ad_spend: 4000 to 5000, change 1000 \(25%\)/);
});

test('show_calculator: a zero base gives no relative change, and says so', async () => {
  const a = { ...SHOP, ad_cost_per_order: 0, fixed_monthly: 0 };
  const r = await call(viaHttp, SHOW_TOOL, { calculator: 'calculate_shopify_profit', input: a, compare_input: { ...a, fixed_monthly: 150 } });
  const changed = r.structuredContent.comparison.metrics.filter((m) => m.a === 0 && m.abs !== 0);
  assert.ok(changed.length > 0, 'a metric starts at 0 and moves');
  for (const m of changed) { assert.equal(m.rel_pct, null); assert.match(m.note, /base is 0/); }
  assert.match(r.content[0].text, /The base is 0, so a relative change is not defined\./);
  assert.doesNotMatch(r.content[0].text, /Infinity|NaN/);
});

test('show_calculator: errors', async () => {
  const bad = await call(viaHttp, SHOW_TOOL, { calculator: 'calculate_google_ads_budget', input: { customers: 10, close_rate_pct: 0, conversion_rate_pct: 5, cpc: 4 } });
  assert.equal(bad.isError, true);
  assert.deepEqual(bad.structuredContent.scenario_a.result.error, { code: 'ZERO_RATE', field: 'close_rate_pct', message: 'Close rate must be above 0%.' });
  assert.match(bad.content[0].text, /^Error ZERO_RATE in field close_rate_pct/);
  const half = await call(viaHttp, SHOW_TOOL, { calculator: 'calculate_ab_test', input: { mode: 'evaluate', n_a: 14000, x_a: 420, n_b: 14000, x_b: 504 }, compare_input: { mode: 'evaluate', n_a: 100, x_a: 101, n_b: 100, x_b: 20 } });
  assert.equal(half.isError, true); assert.equal(half.structuredContent.comparison.comparable, false);
  for (const [args, pattern] of [
    [{ calculator: 'calculate_everything', input: {} }, /calculator must be one of/],
    [{ calculator: 'calculate_cac' }, /input must be an object/],
    [{ calculator: 'calculate_cac', input: {}, extra: 1 }, /Unknown argument: extra/],
    [{ calculator: 'calculate_cac', input: {}, compare_input: 5 }, /compare_input must be an object/],
    [{ calculator: 'calculate_cac', input: {}, carried_from: 'calculate_ab_test' }, /not carried from calculate_ab_test to calculate_cac/],
  ]) {
    const r = await call(viaHttp, SHOW_TOOL, args);
    assert.equal(r.isError, true); assert.equal(r.structuredContent, undefined); assert.match(r.content[0].text, pattern);
  }
  await assert.rejects(call(viaHttp, 'update_google_ads_budget', { daily_budget: 100 }), /Unknown tool: update_google_ads_budget/);
});

test('flow 1: Shopify profit to target ROAS keeps both parts of the payment fee and does not subtract ads or fixed costs again', async () => {
  const flow = findFlow('calculate_shopify_profit', 'calculate_break_even_roas');
  const shop = await calc('calculate_shopify_profit', SHOP);
  const next = applyFlow(flow, SHOP, shop);
  assert.equal(next.ok, true);
  assert.deepEqual(next.input, { currency: 'USD', order_value: 80, product_cost: 28, fulfilment: 8, payment_pct: 2.9, fixed_payment_fee: 0.3, other_variable_pct: 5, other_cost: 2 });
  for (const left of ['ad_cost_per_order', 'fixed_monthly', 'orders_per_month', 'ad_spend', 'ad_sales']) assert.equal(left in next.input, false, left);
  assert.deepEqual(next.ask, ['target_profit_pct']);
  const card = await call(viaHttp, SHOW_TOOL, { calculator: flow.to, input: { ...next.input, target_profit_pct: 10 }, carried_from: flow.from });
  const m = card.structuredContent.scenario_a.result.metrics;
  assert.ok(Math.abs(m.contribution - shop.metrics.contribution) < 1e-9, 'same contribution per order as the Shopify calculator');
  assert.equal(m.break_even_roas.toFixed(2), '2.26'); assert.equal(m.target_roas.toFixed(2), '2.92');
  assert.ok(Math.abs(m.break_even_roas - shop.metrics.break_even_roas) < 1e-9);
  assert.equal(card.structuredContent.carried_from.calculator, flow.from);
  assert.match(card.content[0].text, /^Carried over from Shopify Profit Calculator\. Ad cost per order and fixed monthly costs are left out on purpose/);
  console.log(`control: break-even ROAS ${m.break_even_roas}, target ROAS at 10% ${m.target_roas}`);
});

test('flow 2: LTV to CAC to budget names the period, keeps the click limit apart and asks for the click price', async () => {
  const ltvIn = { currency: 'USD', order_value: 120, orders_per_year: 4, margin_pct: 45, annual_churn_pct: 40, paid_cac: 135, ad_share_pct: 30 };
  const ltv = await calc('calculate_ltv', ltvIn);
  const toCac = findFlow('calculate_ltv', 'calculate_cac');
  const step1 = applyFlow(toCac, ltvIn, ltv);
  assert.deepEqual(step1.input, { currency: 'USD', order_value: 120, gross_margin_pct: 45, orders_12m: 4, ad_share_pct: 30, shipping: 0, fees_returns_pct: 0 });
  assert.match(toCac.note, /^Period: this step counts the first 12 months only/);
  assert.equal(Object.values(step1.input).includes(ltv.metrics.ltv_profit), false, 'lifetime profit is not carried as first-year income');
  // Fewer than one purchase a year is not a valid 12-month order count: the field is left for the user.
  const slow = applyFlow(toCac, { ...ltvIn, orders_per_year: 0.5 }, await calc('calculate_ltv', { ...ltvIn, orders_per_year: 0.5 }));
  assert.equal('orders_12m' in slow.input, false); assert.ok(slow.ask.includes('orders_12m'));

  const toBudget = findFlow('calculate_cac', 'calculate_google_ads_budget');
  const bare = await calc('calculate_cac', step1.input);
  assert.equal(bare.ok, true);
  assert.deepEqual(applyFlow(toBudget, step1.input, bare), { ok: false, reason: toBudget.needHint });
  const cacIn = { ...step1.input, customers: 20, close_rate_pct: 20, conversion_rate_pct: 3, monthly_fee: 300 };
  const cac = await calc('calculate_cac', cacIn);
  const step2 = applyFlow(toBudget, cacIn, cac);
  assert.deepEqual(step2.input, { currency: 'USD', customers: 20, close_rate_pct: 20, conversion_rate_pct: 3, monthly_fee: 300, contribution_per_customer: cac.metrics.contribution_12m });
  assert.equal('cpc' in step2.input, false, 'the click price is never filled from the limit');
  assert.deepEqual(step2.ask, ['cpc']);
  assert.deepEqual(step2.keep, { max_cpc: cac.metrics.max_cpc });
  assert.match(toBudget.note, /^Period: .*first 12 months/); assert.match(toBudget.note, /click price is not carried over/);
  const missing = await calc('calculate_google_ads_budget', step2.input);
  assert.deepEqual([missing.ok, missing.error.code, missing.error.field], [false, 'MISSING_FIELD', 'cpc']);
  const budget = await calc('calculate_google_ads_budget', { ...step2.input, cpc: 1.5 });
  assert.equal(budget.ok, true); assert.equal(budget.metrics.monthly_ad_spend, 20 / 0.2 / 0.03 * 1.5);
});

test('flow 3: platform comparison goes to the A/B test only after the randomized split is confirmed', async () => {
  const input = { currency: 'USD', mode: 'compare', a: { cost: 500, impressions: 100000, clicks: 1000, conversions: 40 }, b: { cost: 500, impressions: 40000, clicks: 800, conversions: 50 } };
  const cmp = await calc('calculate_ad_metrics', input);
  const flow = findFlow('calculate_ad_metrics', 'calculate_ab_test');
  assert.deepEqual(flowsFrom('calculate_ad_metrics', 'cpm'), []);
  assert.deepEqual(flowsFrom('calculate_ad_metrics', 'compare'), [flow]);
  for (const options of [{}, { choice: 'cvr' }, { choice: 'cvr', confirmed: false }, { choice: 'cvr', confirmed: 'yes' }]) {
    assert.deepEqual(applyFlow(flow, input, cmp, options), { ok: false, reason: flow.refusal });
  }
  assert.match(flow.refusal, /not a randomized test/);
  assert.equal(applyFlow(flow, input, cmp, { confirmed: true }).ok, false, 'the metric has to be chosen');
  const cvr = applyFlow(flow, input, cmp, { choice: 'cvr', confirmed: true });
  assert.deepEqual(cvr.input, { n_a: 1000, x_a: 40, n_b: 800, x_b: 50, mode: 'evaluate' });
  assert.deepEqual(applyFlow(flow, input, cmp, { choice: 'ctr', confirmed: true }).input, { n_a: 100000, x_a: 1000, n_b: 40000, x_b: 800, mode: 'evaluate' });
  const ab = await calc('calculate_ab_test', cvr.input);
  assert.equal(ab.ok, true); assert.equal(ab.metrics.a_pct, 4); assert.equal(ab.metrics.b_pct, 6.25);
});

test('flows: every flow points at real calculators and real fields, and nothing is carried from a failed calculation', () => {
  const catalog = buildCatalog().calculators;
  for (const flow of FLOWS) {
    const target = catalog[flow.to], source = catalog[flow.from];
    const targetFields = target.modes ? target.modes[flow.set.mode] : target.fields;
    const sourceFields = source.modes ? source.modes[flow.fromMode] : source.fields;
    const has = (table, p) => p.split('.').reduce((t, key) => t?.[key]?.fields ?? t?.[key], table) !== undefined;
    const copies = [flow.copy ?? {}, ...Object.values(flow.choice?.options ?? {}).map((o) => o.copy)];
    for (const copy of copies) for (const [to, from] of Object.entries(copy)) { assert.ok(has(targetFields, to), `${flow.to}.${to}`); assert.ok(has(sourceFields, from), `${flow.from}.${from}`); }
    for (const f of [...Object.keys(flow.set ?? {}), ...Object.keys(flow.copyMetrics ?? {}), ...flow.ask]) assert.ok(has(targetFields, f), `${flow.to}.${f}`);
    for (const f of flow.leftOut ?? []) assert.ok(has(sourceFields, f), `${flow.from}.${f}`);
    assert.equal(applyFlow(flow, {}, { ok: false, error: {} }, { confirmed: true }).ok, false);
  }
});

test('HTTP: /healthz, foreign Origin, foreign Host, oversized body, rate limit', async () => {
  const health = await raw(http.port, { method: 'GET', path: '/healthz' });
  assert.equal(health.status, 200); assert.equal(health.json.tools, 8); assert.equal(health.json.widget, WIDGET_URI);
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal((await raw(http.port, { body, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await raw(http.port, { body, headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await raw(http.port, { body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(70000) } }) })).status, 413);
  assert.equal((await raw(http.port, { method: 'GET' })).status, 405);
  const limited = await startHttpServer({ port: 0, rateLimitPerMinute: 3, statsIntervalSeconds: 0, log: () => {} });
  try {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await raw(limited.port, { body })).status);
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  } finally { await limited.close(); }
  await assert.rejects(startHttpServer({ host: '0.0.0.0', port: 0 }), /MCP_ALLOWED_HOSTS is required/);
});

test('HTTP: the domain verification token is served as plain text only when it is configured', async () => {
  assert.equal((await raw(http.port, { method: 'GET', path: '/.well-known/openai-apps-challenge' })).status, 404);
  const { configFromEnv } = await import('../src/http.js');
  assert.equal(configFromEnv({ MCP_OPENAI_CHALLENGE: 'has space' }).domainChallenge, '');
  const verified = await startHttpServer({ ...configFromEnv({ MCP_OPENAI_CHALLENGE: 'example-token-123' }), port: 0, statsIntervalSeconds: 0, log: () => {} });
  try {
    const r = await raw(verified.port, { method: 'GET', path: '/.well-known/openai-apps-challenge' });
    assert.equal(r.status, 200); assert.equal(r.text, 'example-token-123'); assert.match(r.headers['content-type'], /^text\/plain/);
  } finally { await verified.close(); }
});

test('HTTP: logs hold counters only, never arguments, results or client metadata', async () => {
  const lines = [];
  const logged = await startHttpServer({ port: 0, statsIntervalSeconds: 0, log: (line) => lines.push(line) });
  const client = new Client({ name: 'app-test-log', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(logged.url)));
  await client.callTool({ name: SHOW_TOOL, arguments: { calculator: 'calculate_shopify_profit', input: { ...SHOP, order_value: 7654321 } }, _meta: { 'openai/subject': 'subject-SECRET', 'openai/session': 'session-SECRET' } });
  await client.callTool({ name: 'calculate_shopify_profit', arguments: { ...SHOP, order_value: 7654321 } });
  await client.close(); await logged.close();
  const all = lines.join('\n');
  assert.doesNotMatch(all, /7654321|SECRET|order_value|127\.0\.0\.1:\d+\/mcp.*subject/);
  const stats = JSON.parse(lines.find((l) => l.includes('"event":"stats"')));
  assert.deepEqual(Object.keys(stats.tools).sort(), ['calculate_shopify_profit', SHOW_TOOL].sort());
  assert.equal(stats.tools[SHOW_TOOL].ok, 1);
  console.log(`log lines: ${lines.length}; stats keys: ${Object.keys(stats).join(', ')}`);
});

test('tool results carry no timestamps, session ids or request ids', async () => {
  const one = await call(viaHttp, SHOW_TOOL, { calculator: 'calculate_shopify_profit', input: SHOP });
  const two = await call(viaStdio, SHOW_TOOL, { calculator: 'calculate_shopify_profit', input: SHOP });
  assert.deepEqual(one, two, 'the same input gives the same bytes on both transports');
  assert.doesNotMatch(JSON.stringify(one), /session|request_id|timestamp|trace/i);
});
