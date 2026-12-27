// End-to-end tests through the official SDK client: stdio and Streamable HTTP on 127.0.0.1.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { calculate, inputSchema, toolNames, tools, FORMULA_VERSION } from '@staspirogov/marketing-calculators';
import { startHttpServer } from '../src/http.js';
import { SERVER_VERSION } from '../src/server.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { cases } = JSON.parse(readFileSync(here('../../../acceptance/cases.json'), 'utf8'));
const NAMES = ['calculate_google_ads_budget', 'calculate_cac', 'calculate_ltv', 'calculate_break_even_roas', 'calculate_ad_metrics', 'calculate_shopify_profit', 'calculate_ab_test'];

/** Raw HTTP request without the SDK, for transport-level checks. */
function raw(port, { method = 'POST', path = '/mcp', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { accept: 'application/json, text/event-stream', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let data; try { data = JSON.parse(text); } catch { data = undefined; } resolve({ status: res.statusCode, headers: res.headers, text, json: data }); });
    });
    req.on('error', reject);
    req.end(body);
  });
}
/** The published schema may shorten descriptions and drop the technical 1e12 limit; every other keyword must equal the core. */
function assertSameConstraints(actual, core, path) {
  const strip = ({ description, properties, maximum, ...rest }) => ({ ...rest, ...(maximum < 1e12 ? { maximum } : {}) });
  assert.deepEqual(strip(actual), strip(JSON.parse(JSON.stringify(core))), path);
  assert.equal(Boolean(actual.description), Boolean(core.description), `${path} description`);
  assert.deepEqual(Object.keys(actual.properties ?? {}), Object.keys(core.properties ?? {}), path);
  for (const [k, v] of Object.entries(core.properties ?? {})) assertSameConstraints(actual.properties[k], v, `${path}.${k}`);
}
const rpc = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const call = (id, name, args) => rpc(id, 'tools/call', { name, arguments: args });

let http, logLines = [];
let stdioClient, httpClient;

before(async () => {
  http = await startHttpServer({ port: 0, rateLimitPerMinute: 0, statsIntervalSeconds: 0, log: (line) => logLines.push(line) });
  stdioClient = new Client({ name: 'test-stdio', version: '0.0.0' });
  await stdioClient.connect(new StdioClientTransport({ command: process.execPath, args: [here('../src/stdio.js')], stderr: 'pipe' }));
  httpClient = new Client({ name: 'test-http', version: '0.0.0' });
  await httpClient.connect(new StreamableHTTPClientTransport(new URL(http.url)));
});
after(async () => {
  await stdioClient?.close();
  await httpClient?.close();
  await http?.close();
});

const transports = () => [['stdio', stdioClient], ['http', httpClient]];

test('both transports negotiate the protocol and list exactly seven tools with schemas from the core', async () => {
  assert.deepEqual(toolNames, NAMES);
  for (const [label, client] of transports()) {
    assert.equal(client.getServerVersion().name, 'marketing-calculators', label);
    assert.deepEqual(client.getServerCapabilities(), { tools: {} }, label);
    const { tools: listed } = await client.listTools();
    assert.deepEqual(listed.map((t) => t.name), NAMES, label);
    for (const t of listed) {
      const core = tools.find((x) => x.name === t.name);
      assertSameConstraints(t.inputSchema, inputSchema(t.name, true), `${label} ${t.name}`);
      assert.equal(t.inputSchema.type, 'object');
      assert.deepEqual(t.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      assert.equal(t.title, core.title);
      assert.equal(t.outputSchema.type, 'object');
      assert.ok(t.description.startsWith(core.summary) && t.description.includes('0 to 100 scale') && t.description.includes('Limits:'), `${label} ${t.name} description`);
      assert.ok(!/[^\x20-\x7E]/.test(t.description), `${label} ${t.name} description is plain ASCII English`);
    }
    for (const name of ['calculate_ad_metrics', 'calculate_ab_test']) assert.ok(listed.find((t) => t.name === name).description.includes('exactly one of'), `${name} says modes are exclusive`);
  }
});

test('tools/list stays small: clients load it into the model context on every conversation', async () => {
  for (const [label, client] of transports()) {
    const bytes = Buffer.byteLength(JSON.stringify((await client.listTools()).tools));
    assert.ok(bytes <= 20_500, `${label} tools/list is ${bytes} bytes`);
  }
});

test('all 47 acceptance cases pass through each transport and the unmodified comparator', async () => {
  for (const [label, client] of transports()) {
    const actual = [];
    for (const c of cases) {
      const r = await client.callTool({ name: c.tool, arguments: c.input });
      const direct = calculate(c.tool, c.input);
      assert.equal(r.isError === true, !direct.ok, `${label} ${c.id} isError`);
      const { units, calculator_url, ...rest } = r.structuredContent;
      assert.deepEqual(rest, JSON.parse(JSON.stringify(direct)), `${label} ${c.id} equals the core result`);
      assert.equal(calculator_url, tools.find((t) => t.name === c.tool).url);
      if (direct.ok) assert.deepEqual(units, tools.find((t) => t.name === c.tool).units);
      assert.equal(r.content[0].type, 'text');
      assert.ok(r.content[0].text.includes(calculator_url), `${label} ${c.id} text links to the calculator page`);
      assert.deepEqual(JSON.parse(r.content[1].text), r.structuredContent, `${label} ${c.id} text JSON equals structured content`);
      actual.push({ id: c.id, result: r.structuredContent });
    }
    assert.deepEqual(new Set(cases.map((c) => c.tool)), new Set(NAMES));
    const file = join(mkdtempSync(join(tmpdir(), 'mcp-acceptance-')), `${label}.json`);
    writeFileSync(file, JSON.stringify(actual));
    const out = execFileSync(process.execPath, [here('../../../acceptance/compare.mjs'), file], { encoding: 'utf8' });
    assert.match(out, /PASS 47\/47 \| FAIL 0/, label);
  }
});

test('a successful result carries version, units, assumptions and readable text', async () => {
  for (const [label, client] of transports()) {
    const r = await client.callTool({ name: 'calculate_break_even_roas', arguments: { currency: 'USD', order_value: 80, product_cost: 32, fulfilment: 8, payment_pct: 3, other_variable_pct: 5, target_profit_pct: 10, ad_sales: 3000, ad_spend: 1000 } });
    assert.ok(!r.isError, label);
    const s = r.structuredContent;
    assert.equal(s.formula_version, FORMULA_VERSION); assert.equal(s.currency, 'USD');
    assert.equal(s.metrics.target_roas, 3.125); assert.equal(s.metrics.profit_after_ads, 260); assert.equal(s.units.target_roas, 'ratio');
    assert.ok(s.assumptions.length > 0 && Array.isArray(s.warnings));
    const text = r.content[0].text;
    assert.match(text, /target_roas: 3\.125 \(ratio\)/); assert.match(text, /formula version 1\.0\.0/); assert.match(text, /Assumptions:/);
    assert.match(text, /https:\/\/staspirogov\.pro\/tools\/break-even-roas-calculator\//);
  }
});

test('core errors come back as tool errors with code, field and message; unknown tools are protocol errors', async () => {
  for (const [label, client] of transports()) {
    const zero = await client.callTool({ name: 'calculate_google_ads_budget', arguments: { customers: 10, close_rate_pct: 0, conversion_rate_pct: 5, cpc: 4 } });
    assert.equal(zero.isError, true, label);
    assert.equal(zero.structuredContent.ok, false); assert.equal(zero.structuredContent.metrics, undefined);
    assert.deepEqual(zero.structuredContent.error, { code: 'ZERO_RATE', field: 'close_rate_pct', message: 'Close rate must be above 0%.' });
    assert.match(zero.content[0].text, /^Error ZERO_RATE in field close_rate_pct: Close rate must be above 0%\./);

    const expected = [
      [{ name: 'calculate_ltv', arguments: {} }, 'MISSING_FIELD', 'order_value'],
      [{ name: 'calculate_ltv' }, 'MISSING_FIELD', 'order_value'],
      [{ name: 'calculate_cac', arguments: { order_value: '1000', gross_margin_pct: 40, orders_12m: 1.5, ad_share_pct: 30 } }, 'INVALID_TYPE', 'order_value'],
      [{ name: 'calculate_shopify_profit', arguments: { order_value: 80, product_cost: 28, orders_per_month: 300, shop_domain: 'example.myshopify.com' } }, 'UNKNOWN_FIELD', 'shop_domain'],
      [{ name: 'calculate_ad_metrics', arguments: { cost: 500, impressions: 100000 } }, 'INVALID_MODE', 'mode'],
      [{ name: 'calculate_ad_metrics', arguments: { mode: 'cpm', cost: 500, impressions: 100000, cpm: 5 } }, 'UNKNOWN_FIELD', 'cpm'],
      [{ name: 'calculate_ab_test', arguments: { mode: 'evaluate', n_a: 100, x_a: 101, n_b: 100, x_b: 5 } }, 'INVALID_COUNT', 'x_a'],
      [{ name: 'calculate_break_even_roas', arguments: { order_value: 80, product_cost: 32, currency: 'usd' } }, 'INVALID_CURRENCY', 'currency'],
    ];
    for (const [params, code, field] of expected) {
      const first = await client.callTool(params), second = await client.callTool(params);
      assert.equal(first.isError, true, `${label} ${code}`);
      assert.equal(first.structuredContent.error.code, code, label); assert.equal(first.structuredContent.error.field, field, label);
      assert.deepEqual(second.structuredContent, first.structuredContent, `${label} ${code} is reproducible`);
    }
    await assert.rejects(client.callTool({ name: 'calculate_everything', arguments: {} }), (e) => e.code === -32602 && /Unknown tool/.test(e.message), label);
    await assert.rejects(client.listResources(), (e) => e.code === -32601, `${label}: no resources capability`);
  }
});

test('repeated and parallel calls return the same numbers and share no state', async () => {
  for (const [label, client] of transports()) {
    const jobs = [];
    for (let i = 0; i < 70; i++) { const c = cases[i % cases.length]; jobs.push(client.callTool({ name: c.tool, arguments: c.input }).then((r) => [c, r])); }
    for (const [c, r] of await Promise.all(jobs)) {
      const { units, calculator_url, ...rest } = r.structuredContent;
      assert.deepEqual(rest, JSON.parse(JSON.stringify(calculate(c.tool, c.input))), `${label} ${c.id} under parallel load`);
    }
    const args = { mode: 'plan', baseline_pct: 3, relative_mde_pct: 20, visitors_per_day: 1000 };
    const a = await client.callTool({ name: 'calculate_ab_test', arguments: args }), b = await client.callTool({ name: 'calculate_ab_test', arguments: args });
    assert.deepEqual(a, b, `${label}: identical request, identical response`);
  }
});

test('HTTP: /healthz answers without secrets', async () => {
  const r = await raw(http.port, { method: 'GET', path: '/healthz' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { status: 'ok', name: 'marketing-calculators', version: SERVER_VERSION, formula_version: FORMULA_VERSION, tools: 7 });
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal((await raw(http.port, { method: 'POST', path: '/healthz', body: '{}' })).status, 405);
});

test('HTTP: a client without Origin works, a foreign Origin gets 403, the local Origin is allowed', async () => {
  const body = rpc(1, 'tools/list', {});
  const plain = await raw(http.port, { body });
  assert.equal(plain.status, 200); assert.equal(plain.json.result.tools.length, 7);
  assert.equal(plain.headers['access-control-allow-origin'], undefined);
  assert.equal(plain.headers['mcp-session-id'], undefined, 'stateless: no session id');

  for (const origin of ['https://evil.example', 'null', `http://127.0.0.1:${http.port + 1}`, `https://127.0.0.1:${http.port}`]) {
    const bad = await raw(http.port, { body, headers: { origin } });
    assert.equal(bad.status, 403, origin); assert.match(bad.json.error.message, /origin not allowed/);
    assert.equal(bad.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await raw(http.port, { method: 'GET', path: '/healthz', headers: { origin: 'https://evil.example' } })).status, 403);

  const local = `http://127.0.0.1:${http.port}`;
  const ok = await raw(http.port, { body, headers: { origin: local } });
  assert.equal(ok.status, 200); assert.equal(ok.headers['access-control-allow-origin'], local);
  const preflight = await raw(http.port, { method: 'OPTIONS', headers: { origin: local, 'access-control-request-method': 'POST' } });
  assert.equal(preflight.status, 204); assert.equal(preflight.headers['access-control-allow-origin'], local);
});

test('HTTP: a Host header that is not the bound loopback name gets 403 (DNS rebinding)', async () => {
  for (const host of ['evil.example', `evil.example:${http.port}`, `127.0.0.1:${http.port + 1}`]) {
    const r = await raw(http.port, { body: rpc(1, 'tools/list', {}), headers: { host } });
    assert.equal(r.status, 403, host); assert.match(r.json.error.message, /host not allowed/);
  }
  assert.equal((await raw(http.port, { body: rpc(1, 'tools/list', {}), headers: { host: `localhost:${http.port}` } })).status, 200);
});

test('HTTP: an oversized body gets 413, with and without Content-Length; bad JSON gets 400', async () => {
  const big = call(1, 'calculate_ltv', { order_value: 1, pad: 'x'.repeat(70000) });
  const declared = await raw(http.port, { body: big, headers: { 'content-length': Buffer.byteLength(big) } });
  assert.equal(declared.status, 413); assert.match(declared.json.error.message, /larger than 65536 bytes/);
  const chunked = await raw(http.port, { body: big, headers: { 'transfer-encoding': 'chunked' } });
  assert.equal(chunked.status, 413);
  const justUnder = call(1, 'calculate_ltv', { order_value: 1, pad: 'x'.repeat(60000) });
  const under = await raw(http.port, { body: justUnder });
  assert.equal(under.status, 200); assert.equal(under.json.result.structuredContent.error.code, 'UNKNOWN_FIELD');

  const broken = await raw(http.port, { body: '{"jsonrpc":' });
  assert.equal(broken.status, 400); assert.equal(broken.json.error.code, -32700);
  const batch = await raw(http.port, { body: JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'tools/list' }))) });
  assert.equal(batch.status, 400);
});

test('HTTP: only POST /mcp is an MCP endpoint; a raw call works without a session', async () => {
  for (const method of ['GET', 'DELETE', 'PUT']) {
    const r = await raw(http.port, { method });
    assert.equal(r.status, 405, method); assert.equal(r.headers.allow, 'POST, OPTIONS');
  }
  assert.equal((await raw(http.port, { method: 'GET', path: '/' })).status, 404);
  assert.equal((await raw(http.port, { body: rpc(1, 'tools/list', {}), path: '/calculate_ltv' })).status, 404);
  const r = await raw(http.port, { body: call(7, 'calculate_ad_metrics', { mode: 'cpm', cost: 500, impressions: 100000 }), headers: { 'mcp-protocol-version': LATEST_PROTOCOL_VERSION } });
  assert.equal(r.status, 200); assert.match(r.headers['content-type'], /application\/json/);
  assert.equal(r.json.id, 7); assert.equal(r.json.result.structuredContent.metrics.cpm, 5);
  const unknown = await raw(http.port, { body: call(8, 'no_such_tool', {}) });
  assert.equal(unknown.status, 200); assert.equal(unknown.json.error.code, -32602);
});

test('HTTP: the rate limit answers 429 with Retry-After and leaves /healthz alone', async () => {
  const limited = await startHttpServer({ port: 0, rateLimitPerMinute: 5, statsIntervalSeconds: 0, log: () => {} });
  try {
    const statuses = [];
    for (let i = 0; i < 8; i++) statuses.push((await raw(limited.port, { body: rpc(i, 'tools/list', {}) })).status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429, 429, 429]);
    const blocked = await raw(limited.port, { body: rpc(9, 'tools/list', {}) });
    assert.ok(Number(blocked.headers['retry-after']) >= 1 && Number(blocked.headers['retry-after']) <= 60);
    assert.equal((await raw(limited.port, { method: 'GET', path: '/healthz' })).status, 200);
  } finally { await limited.close(); }
});

test('HTTP: a public bind needs an explicit host list, and that list is enforced', async () => {
  await assert.rejects(startHttpServer({ host: '0.0.0.0', port: 0 }), /MCP_ALLOWED_HOSTS is required/);
  const named = await startHttpServer({ port: 0, allowedHosts: ['mcp.example.com'], allowedOrigins: ['https://app.example.com'], statsIntervalSeconds: 0, log: () => {} });
  try {
    const body = rpc(1, 'tools/list', {});
    assert.equal((await raw(named.port, { body, headers: { host: 'mcp.example.com' } })).status, 200);
    assert.equal((await raw(named.port, { body, headers: { host: 'other.example.com' } })).status, 403);
    const allowed = await raw(named.port, { body, headers: { host: 'mcp.example.com', origin: 'https://app.example.com' } });
    assert.equal(allowed.status, 200); assert.equal(allowed.headers['access-control-allow-origin'], 'https://app.example.com');
    assert.equal((await raw(named.port, { body, headers: { host: 'mcp.example.com', origin: 'https://evil.example' } })).status, 403);
  } finally { await named.close(); }
});

test('logs hold aggregates only: no arguments, results or addresses', async () => {
  const lines = [];
  const logged = await startHttpServer({ port: 0, statsIntervalSeconds: 0, log: (line) => lines.push(line) });
  const marker = 987654.321;
  await raw(logged.port, { body: call(1, 'calculate_break_even_roas', { order_value: marker, product_cost: 32 }) });
  await raw(logged.port, { body: call(2, 'calculate_break_even_roas', { order_value: marker, product_cost: -1 }) });
  await raw(logged.port, { body: 'x'.repeat(70000) });
  await logged.close(); // flushes the counters
  assert.equal(lines.length, 1);
  const stats = JSON.parse(lines[0]);
  assert.equal(stats.event, 'stats'); assert.equal(stats.formula_version, FORMULA_VERSION);
  assert.equal(stats.tools.calculate_break_even_roas.ok, 1); assert.equal(stats.tools.calculate_break_even_roas.error, 1);
  assert.deepEqual(stats.rejected_http, { 413: 1 });
  assert.deepEqual(Object.keys(stats).sort(), ['event', 'formula_version', 'rejected_http', 'server_version', 'tools', 'window_s']);
  assert.ok(!lines[0].includes('987654') && !lines[0].includes('127.0.0.1') && !lines[0].includes('order_value'));
  assert.deepEqual(logLines, [], 'the shared test server logged nothing while running');
});
