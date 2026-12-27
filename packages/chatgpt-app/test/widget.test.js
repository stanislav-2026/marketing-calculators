// The card in a real browser, inside the local harness: sandboxed iframe, strict CSP, recorded tool output,
// follow-up tool calls answered by the in-process app server. Needs Chrome; set CHROME_PATH if it is not /usr/bin/google-chrome.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { WIDGET_HTML } from '../src/app.js';
import { FLOWS } from '../src/flows.js';
import { startHarness } from '../harness/server.js';

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const fixturesDir = fileURLToPath(new URL('../harness/fixtures/', import.meta.url));
const fixtures = readdirSync(fixturesDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
const fixture = (name) => JSON.parse(readFileSync(`${fixturesDir}${name}.json`, 'utf8'));
let harness, browser;
const problems = [];   // console errors and warnings, page errors, CSP reports: from every page of this file
const foreign = [];    // requests to anything but the harness

before(async () => {
  assert.ok(existsSync(CHROME), `Chrome not found at ${CHROME}; set CHROME_PATH`);
  harness = await startHarness();
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await harness?.stop(); });

// Opens a collapsed section from the keyboard: the card grows when a section opens, so a second mouse click can land on the old position.
async function expand(card, title) {
  const section = card.locator('details', { has: card.locator('summary', { hasText: title }) });
  await section.locator('summary').press('Enter');
  await section.and(card.locator('details[open]')).waitFor({ timeout: 8000 });
}

// Same reason for buttons in panels that change the card height: the key goes to the button wherever it has moved.
const press = (button) => button.press('Enter');

async function open(name, { query = '', width = 800, height = 900, wait = '#card' } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  const requests = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    requests.push(url.replace(harness.url, '').split('?')[0]);
    if (url.startsWith(`${harness.url}/`)) return route.continue();
    foreign.push(url); return route.abort();
  });
  const page = await context.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${name}: ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${name}: pageerror: ${e.message}`));
  await page.goto(`${harness.url}/?fixture=${name}${query}`);
  const card = page.frameLocator('#frame');
  if (wait) await card.locator(wait).waitFor();
  const frame = () => page.frames().find((f) => f.url().endsWith('/widget'));
  const log = () => page.evaluate(() => window.__host.log);
  const methods = async () => (await log()).map((e) => e.method);
  return { page, card, frame, log, methods, requests, close: () => context.close() };
}
const metric = (scope, label) => scope.locator(`.metric:has(dt:text-is("${label}")) dd`);
const field = (scope, name) => scope.locator(`[name="${name}"]`);

test('widget source: nothing that loads, sends or stores', () => {
  const code = WIDGET_HTML.replace(/<script type="application\/json" id="catalog">[\s\S]*?<\/script>/, '');
  for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /localStorage|sessionStorage|indexedDB/, /document\.cookie/, /navigator\.clipboard/,
    /\balert\s*\(|\bconfirm\s*\(|\bprompt\s*\(/, /\beval\s*\(|new Function/, /innerHTML|insertAdjacentHTML|document\.write/, /<link\b|<img\b|<iframe\b|<form\b|@import|url\(/, /\bsrc\s*=/, /https?:\/\//]) {
    assert.doesNotMatch(code, banned);
  }
  const urls = [...WIDGET_HTML.matchAll(/https?:\/\/[^"'\s\\<]+/g)].map((m) => m[0]);
  assert.ok(urls.length >= 8);
  for (const u of urls) assert.match(u, /^https:\/\/staspirogov\.pro\/tools\//, u);
  assert.doesNotMatch(WIDGET_HTML, /pirogov\.marketing|gtag|googletagmanager|analytics/i);
});

test('every recorded result renders, with the bridge handshake of MCP Apps 2026-01-26', async () => {
  for (const name of fixtures) {
    const w = await open(name);
    const fx = fixture(name);
    const sc = fx.result.structuredContent;
    const result = sc.scenario_a?.result ?? sc;
    const title = await w.card.locator('h1').innerText();
    assert.ok(title.length > 5, name);
    if (result.ok) assert.ok(await w.card.locator('.metrics .metric').count() >= 1, `${name} shows headline numbers`);
    else assert.equal((await w.card.locator('[role="alert"]').first().innerText()).includes(result.error.message), true, name);
    assert.equal(await w.card.locator('#card > .actions > button').count() <= 2, true, `${name}: at most two actions on the card`);
    const log = await w.log();
    assert.equal(log[0].method, 'ui/initialize');
    assert.equal(log[0].params.protocolVersion, '2026-01-26');
    assert.deepEqual(log[0].params.appCapabilities.availableDisplayModes, ['inline', 'fullscreen']);
    assert.equal(log[1].method, 'ui/notifications/initialized');
    await w.page.waitForFunction(() => window.__host.log.some((e) => e.method === 'ui/notifications/size-changed'));
    assert.deepEqual([...new Set(w.requests)].sort(), ['/', `/fixtures/${name}.json`, '/host.js', '/widget'].sort(), `${name}: only the harness files were requested`);
    await w.close();
  }
  console.log(`rendered fixtures: ${fixtures.length} (${fixtures.join(', ')})`);
});

test('the card shows the numbers the tool returned, with units, inputs, assumptions and formula', async () => {
  const w = await open('shopify-profit');
  const r = fixture('shopify-profit').result.structuredContent.scenario_a.result;
  assert.equal(r.metrics.profit_per_order.toFixed(2), '17.38');
  assert.equal(await metric(w.card, 'Profit per order after ads').innerText().then((t) => t.split('\n')[0]), '$17.38');
  assert.equal(await metric(w.card, 'Monthly profit').innerText().then((t) => t.split('\n')[0]), '$5,064.00');
  assert.equal(await metric(w.card, 'Break-even ROAS').innerText().then((t) => t.split('\n')[0]), '2.26×');
  await expand(w.card, 'Inputs and assumptions');
  const inputs = await w.card.locator('details').first().innerText();
  assert.match(inputs, /Order value\s+\$80\.00/i); assert.match(inputs, /2\.9%/); assert.match(inputs, /All money values are in USD/);
  for (const a of r.assumptions) assert.ok(inputs.includes(a), a);
  await expand(w.card, 'Formula and all numbers');
  const formula = await w.card.locator('details').nth(1).innerText();
  assert.ok(formula.includes(String(r.metrics.break_even_roas)), 'unrounded value is listed');
  assert.match(formula, /Formula version 1\.0\.0/);
  await w.close();
});

test('warnings and input errors are shown as text, not by colour alone', async () => {
  const warn = await open('warning-roas');
  const expected = fixture('warning-roas').result.structuredContent.scenario_a.result.warning_details;
  assert.ok(expected.length > 0);
  const text = await warn.card.locator('.note.warn').innerText();
  assert.match(text, /^Warnings?/); for (const x of expected) assert.ok(text.includes(x.message));
  await warn.close();
  const err = await open('error-budget');
  assert.match(await err.card.locator('[role="alert"]').innerText(), /Nothing was calculated\. Close rate must be above 0%\.\s*Field: Close rate/);
  assert.equal(await err.card.locator('.metrics').count(), 0, 'no numbers are shown for a failed calculation');
  await err.card.getByRole('button', { name: 'Fix the numbers' }).click();
  assert.equal(await field(err.card, 'close_rate_pct').getAttribute('aria-invalid'), 'true');
  await field(err.card, 'close_rate_pct').fill('20');
  await err.card.getByRole('button', { name: 'Recalculate' }).click();
  await metric(err.card.locator('#card'), 'Monthly ad spend').waitFor();
  assert.equal(await err.card.locator('[role="alert"]').count(), 0);
  await err.close();
  const missing = await open('error-missing');
  assert.match(await missing.card.locator('[role="alert"]').innerText(), /Nothing was calculated\./);
  await missing.close();
});

test('edit, duplicate, compare and reset: every number comes from a new tool call', async () => {
  const w = await open('google-ads-budget');
  await w.card.getByRole('button', { name: 'Edit numbers and compare' }).click();
  await w.page.waitForFunction(() => window.__host.displayMode === 'fullscreen');
  await field(w.card.locator('#a-form'), 'cpc').fill('5');
  await w.card.locator('#a-form').getByRole('button', { name: 'Recalculate' }).click();
  await w.card.locator('#card .metric dd', { hasText: '$5,000.00' }).waitFor();
  let log = await w.log();
  const calls = () => log.filter((e) => e.method === 'tools/call');
  assert.equal(calls().length, 1); assert.equal(calls()[0].params.name, 'calculate_google_ads_budget'); assert.equal(calls()[0].params.arguments.cpc, 5);
  const ctx = log.find((e) => e.method === 'ui/update-model-context');
  assert.match(ctx.params.content[0].text, /The user changed numbers in the calculator card[\s\S]*5000/);

  await w.card.getByRole('button', { name: 'Duplicate scenario' }).click();
  await field(w.card.locator('#b-form'), 'conversion_rate_pct').fill('10');
  await w.card.locator('#b-form').getByRole('button', { name: 'Recalculate' }).click();
  const cmp = w.card.locator('#compare');
  await cmp.locator('tr', { hasText: 'Monthly ad spend' }).waitFor();
  const row = await cmp.locator('tr', { hasText: 'Monthly ad spend' }).innerText();
  assert.deepEqual(row.split(/\t|\n/).map((s) => s.trim()).filter(Boolean), ['Monthly ad spend', '$5,000.00', '$2,500.00', '-$2,500.00', '-50%']);
  assert.match(await cmp.locator('table').first().innerText(), /Conversion rate\s+5%\s+10%/);
  assert.match(await cmp.innerText(), /Percent change is relative to scenario A; when A is 0 it is not defined/);

  await expand(w.card, 'Text report');
  const report = await w.card.locator('textarea').inputValue();
  assert.match(report, /Scenario A[\s\S]*Scenario B[\s\S]*Change, B minus A:[\s\S]*Monthly ad spend: -2500 \(-50%\)[\s\S]*staspirogov\.pro\/tools\//);

  await w.card.getByRole('button', { name: 'Reset' }).click();
  await w.card.locator('#card .metric dd', { hasText: '$4,000.00' }).waitFor();
  assert.equal(await w.card.locator('#b-form').count(), 0);
  assert.equal(await field(w.card.locator('#a-form'), 'cpc').inputValue(), '4');
  await w.card.locator('.workspace').getByRole('button', { name: 'Close editor' }).click();
  await w.page.waitForFunction(() => window.__host.displayMode === 'inline');
  log = await w.log();
  assert.equal(calls().length, 2, 'two recalculations, both through tools/call');
  await w.close();
});

test('an input error in the editor marks the field and keeps the last good result apart', async () => {
  const w = await open('google-ads-budget');
  await w.card.getByRole('button', { name: 'Edit numbers and compare' }).click();
  await field(w.card, 'cpc').fill('-1');
  await w.card.getByRole('button', { name: 'Recalculate' }).click();
  await w.card.locator('#a-form [role="alert"]').waitFor();
  assert.equal(await field(w.card, 'cpc').getAttribute('aria-invalid'), 'true');
  assert.equal(await w.card.locator('#card > .metrics').count(), 0, 'the old numbers are not left on the card next to a failed input');
  await field(w.card, 'cpc').fill('abc');
  await w.card.getByRole('button', { name: 'Recalculate' }).click();
  await w.page.waitForFunction(() => window.__host.log.filter((e) => e.method === 'tools/call').length === 2);
  assert.equal((await w.log()).filter((e) => e.method === 'tools/call')[1].params.arguments.cpc, 'abc', 'text is passed as typed, the calculator rejects it');
  await w.card.locator('#a-form [role="alert"]').waitFor();
  await w.close();
});

test('flow 1 in the card: Shopify profit to target ROAS gives 2.26× and 2.92× at a 10% target', async () => {
  const w = await open('shopify-profit');
  await press(w.card.getByRole('button', { name: 'Calculate my target ROAS' }));
  const panel = w.card.locator('#flow');
  const text = await panel.innerText();
  assert.match(text, /Next: ROAS & Break-Even ROAS Calculator/);
  assert.match(text, /Ad cost per order and fixed monthly costs are left out on purpose/);
  assert.match(text, /Not carried over: .*ad.*fixed.*orders/i);
  for (const [name, value] of Object.entries({ order_value: '80', product_cost: '28', fulfilment: '8', payment_pct: '2.9', fixed_payment_fee: '0.3', other_variable_pct: '5', other_cost: '2' })) {
    assert.equal(await field(panel, name).inputValue(), value, name);
  }
  assert.equal(await field(panel, 'target_profit_pct').inputValue(), '');
  assert.equal(await field(panel, 'ad_spend').inputValue(), ''); assert.equal(await field(panel, 'ad_sales').inputValue(), '');
  assert.equal(await panel.locator('.field', { hasText: 'carried over' }).count(), 8);
  await field(panel, 'target_profit_pct').fill('10');
  await press(panel.getByRole('button', { name: 'Calculate', exact: true }));
  await w.card.locator('h1', { hasText: 'ROAS' }).waitFor();
  assert.equal((await metric(w.card, 'Break-even ROAS').first().innerText()).split('\n')[0], '2.26×');
  assert.equal((await metric(w.card, 'Target ROAS').innerText()).split('\n')[0], '2.92×');
  assert.match(await w.card.locator('#card .note.info').innerText(), /Carried over from Shopify Profit Calculator/);
  const sent = (await w.log()).filter((e) => e.method === 'tools/call');
  assert.deepEqual(sent.map((e) => e.params.name), ['calculate_break_even_roas']);
  assert.deepEqual(sent[0].params.arguments, { currency: 'USD', order_value: 80, product_cost: 28, fulfilment: 8, payment_pct: 2.9, fixed_payment_fee: 0.3, other_variable_pct: 5, other_cost: 2, target_profit_pct: 10 });
  await press(w.card.getByRole('button', { name: 'Back to Shopify Profit Calculator' }));
  await w.card.locator('h1', { hasText: 'Shopify' }).waitFor();
  await w.close();
});

test('flow 2 in the card: LTV to CAC to budget shows the period, the click limit and asks for the click price', async () => {
  const w = await open('ltv');
  await press(w.card.getByRole('button', { name: 'Check my CAC limit' }));
  let panel = w.card.locator('#flow');
  assert.match(await panel.innerText(), /Period: this step counts the first 12 months only/);
  assert.equal(await field(panel, 'orders_12m').inputValue(), '4'); assert.equal(await field(panel, 'gross_margin_pct').inputValue(), '45');
  await press(panel.getByRole('button', { name: 'Calculate', exact: true }));
  await w.card.locator('h1', { hasText: 'Customer Acquisition Cost' }).waitFor();

  await press(w.card.getByRole('button', { name: 'Plan my Google Ads budget' }));
  assert.match(await w.card.locator('#flow .note.warn').innerText(), /Add the number of customers, the close rate and the conversion rate/);
  assert.equal(await w.card.locator('#flow .form').count(), 0);
  await press(w.card.locator('#flow').getByRole('button', { name: 'Cancel' }));
  await press(w.card.getByRole('button', { name: 'Edit numbers and compare' }));
  for (const [name, value] of Object.entries({ customers: '20', close_rate_pct: '20', conversion_rate_pct: '3' })) await field(w.card.locator('#a-form'), name).fill(value);
  await press(w.card.locator('#a-form').getByRole('button', { name: 'Recalculate' }));
  await w.page.waitForFunction(() => window.__host.log.filter((e) => e.method === 'tools/call').length === 2);
  await w.card.locator('#a-form button.primary:enabled').waitFor(); // the answer has arrived and the card is redrawn
  await press(w.card.locator('.workspace').getByRole('button', { name: 'Close editor' }));

  await press(w.card.getByRole('button', { name: 'Plan my Google Ads budget' }));
  panel = w.card.locator('#flow');
  await panel.locator('.form').waitFor();
  const text = await panel.innerText();
  assert.match(text, /Period: contribution per customer here is what one customer brings in the first 12 months/);
  assert.match(text, /Limit from the CAC step: \$[\d.,]+ per click\. It is the most you can pay, not a forecast\./);
  assert.equal(await field(panel, 'cpc').inputValue(), '', 'the click price is left for the user');
  assert.equal(await panel.locator('.field', { hasText: 'Cost per click' }).locator('.tag').innerText(), 'enter this');
  await press(panel.getByRole('button', { name: 'Calculate', exact: true }));
  await panel.locator('[role="alert"]').waitFor();
  assert.equal(await field(w.card.locator('#flow'), 'cpc').getAttribute('aria-invalid'), 'true');
  await field(w.card.locator('#flow'), 'cpc').fill('1.5');
  await press(w.card.locator('#flow').getByRole('button', { name: 'Calculate', exact: true }));
  await w.card.locator('h1', { hasText: 'Budget' }).waitFor();
  const note = await w.card.locator('#card .note.info').innerText();
  assert.match(note, /Carried over from Customer Acquisition Cost Calculator/); assert.match(note, /Limit from the CAC step: \$[\d.,]+ per click/);
  const calls = (await w.log()).filter((e) => e.method === 'tools/call');
  assert.deepEqual(calls.map((e) => e.params.name), ['calculate_cac', 'calculate_cac', 'calculate_google_ads_budget', 'calculate_google_ads_budget']);
  assert.equal('cpc' in calls[2].params.arguments, false); assert.equal(calls[3].params.arguments.cpc, 1.5);
  await w.close();
});

test('flow 3 in the card: no A/B test until the randomized split is confirmed', async () => {
  const flow = FLOWS.find((f) => f.to === 'calculate_ab_test');
  const w = await open('ad-metrics-compare');
  await press(w.card.getByRole('button', { name: 'Test this difference' }));
  const panel = w.card.locator('#flow');
  assert.equal(await panel.locator('.note.warn').innerText(), flow.refusal);
  assert.equal(await panel.locator('.form').count(), 0);
  assert.equal(await panel.getByRole('button', { name: 'Calculate', exact: true }).count(), 0);
  assert.equal(await panel.getByRole('checkbox').isChecked(), false);
  await panel.getByRole('checkbox', { name: flow.confirm }).check();
  await w.card.locator('#flow .form').waitFor();
  assert.equal(await field(w.card.locator('#flow'), 'n_a').inputValue(), '100000');
  await w.card.locator('#flow').getByRole('radio', { name: /Conversion rate/ }).check();
  await w.page.waitForFunction(() => true);
  assert.equal(await field(w.card.locator('#flow'), 'n_a').inputValue(), '1000'); assert.equal(await field(w.card.locator('#flow'), 'x_b').inputValue(), '50');
  assert.equal((await w.log()).filter((e) => e.method === 'tools/call').length, 0);
  await press(w.card.locator('#flow').getByRole('button', { name: 'Calculate', exact: true }));
  await w.card.locator('h1', { hasText: 'A/B' }).waitFor();
  const call = (await w.log()).find((e) => e.method === 'tools/call');
  assert.deepEqual(call.params, { name: 'calculate_ab_test', arguments: { mode: 'evaluate', n_a: 1000, x_a: 40, n_b: 800, x_b: 50 } });
  await w.close();
  const cpm = await open('ad-metrics-cpm');
  assert.equal(await cpm.card.getByRole('button', { name: 'Test this difference' }).count(), 0, 'no A/B step from a single-platform calculation');
  await cpm.close();
});

test('the web version link goes through the host and nothing navigates', async () => {
  const w = await open('cac');
  await w.card.getByRole('link', { name: 'Method and web version of this calculator' }).click();
  await w.page.waitForFunction(() => window.__host.log.some((e) => e.method === 'ui/open-link'));
  const link = (await w.log()).find((e) => e.method === 'ui/open-link');
  assert.equal(link.params.url, 'https://staspirogov.pro/tools/customer-acquisition-cost-calculator/');
  assert.equal(await w.card.locator('#card a').count(), 1, 'one plain link, no other promotion');
  assert.doesNotMatch(await w.card.locator('#app').innerText(), /hire|book a call|free audit|contact|discount|subscribe/i);
  await w.close();
});

const luminance = (rgb) => { const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('light and dark themes keep WCAG AA contrast; labels, names and focus are in place', async () => {
  for (const theme of ['light', 'dark']) {
    const w = await open('warning-roas', { query: `&theme=${theme}` });
    await w.card.getByRole('button', { name: 'Edit numbers and compare' }).click();
    await w.card.locator('#a-form .form').waitFor();
    const report = await w.frame().evaluate(() => {
      const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return rgb(c); } return rgb(getComputedStyle(document.body).backgroundColor); };
      const pairs = [...document.querySelectorAll('h1, .sub, .metric dt, .metric dd, .metric .cap, .note, summary, button, a, label, .hint, .tag, td, th, input')]
        .map((el) => ({ what: `${el.tagName.toLowerCase()}.${el.className}`, fg: rgb(getComputedStyle(el).color), bg: bgOf(el) }));
      const unlabeled = [...document.querySelectorAll('input, select, textarea')].filter((el) => !(el.labels?.length || el.getAttribute('aria-label'))).map((el) => el.name);
      const unnamed = [...document.querySelectorAll('button, a')].filter((el) => !el.textContent.trim()).length;
      const small = [...document.querySelectorAll('button:not(.link), input[type="text"], select')].filter((el) => el.getBoundingClientRect().height < 40).length;
      return { theme: document.documentElement.dataset.theme, body: rgb(getComputedStyle(document.body).backgroundColor), pairs, unlabeled, unnamed, small,
        lang: document.documentElement.lang, h1: document.querySelectorAll('h1').length, live: document.getElementById('live').getAttribute('aria-live') };
    });
    assert.equal(report.theme, theme);
    assert.ok(theme === 'dark' ? luminance(report.body) < 0.05 : luminance(report.body) > 0.9, `${theme} background`);
    const low = report.pairs.map((p) => ({ ...p, ratio: contrast(p.fg, p.bg) })).filter((p) => p.ratio < 4.5);
    assert.deepEqual(low, [], `${theme}: text below 4.5:1`);
    assert.deepEqual(report.unlabeled, []); assert.equal(report.unnamed, 0); assert.equal(report.small, 0, 'controls are at least 40px tall');
    assert.equal(report.lang, 'en'); assert.equal(report.h1, 1); assert.equal(report.live, 'polite');
    console.log(`${theme}: ${report.pairs.length} text elements checked, lowest contrast ${Math.min(...report.pairs.map((p) => contrast(p.fg, p.bg))).toFixed(2)}:1`);
    await w.close();
  }
});

test('keyboard only: the flow can be completed without a pointer', async () => {
  const w = await open('shopify-profit');
  const f = w.frame();
  await w.card.getByRole('button', { name: 'Calculate my target ROAS' }).focus();
  await w.page.keyboard.press('Enter');
  await w.card.locator('#flow').waitFor();
  assert.equal(await f.evaluate(() => document.activeElement.id), 'flow', 'focus moves to the new panel');
  await field(w.card.locator('#flow'), 'target_profit_pct').focus();
  await w.page.keyboard.type('10');
  await w.page.keyboard.press('Enter');
  await w.card.locator('h1', { hasText: 'ROAS' }).waitFor();
  assert.equal(await f.evaluate(() => document.activeElement.id), 'card');
  await w.page.waitForFunction(() => true);
  assert.match(await f.evaluate(() => new Promise((r) => setTimeout(() => r(document.getElementById('live').textContent), 80))), /ROAS & Break-Even ROAS Calculator calculated\./);
  await w.close();
});

test('mobile widths: no horizontal overflow at 320 and 390 px, in the card, the editor and the comparison', async () => {
  for (const width of [320, 390]) {
    for (const name of ['ad-metrics-compare', 'compare-budget', 'shopify-profit']) {
      const w = await open(name, { width, height: 800 });
      if (name === 'shopify-profit') { await w.card.getByRole('button', { name: 'Edit numbers and compare' }).click(); await w.card.locator('#a-form .form').waitFor(); }
      const m = await w.frame().evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        wide: [...document.querySelectorAll('#app *')].filter((el) => !el.closest('.scroll') && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.tagName + '.' + el.className).slice(0, 5) }));
      assert.ok(m.sw <= m.cw, `${name} at ${width}px: page is ${m.sw}px wide in a ${m.cw}px frame`);
      assert.deepEqual(m.wide, [], `${name} at ${width}px`);
      await w.close();
    }
  }
});

test('hosts with fewer abilities: no tool calls, inline only, no bridge', async () => {
  const noTools = await open('shopify-profit', { query: '&tools=off' });
  assert.equal(await noTools.card.locator('#card button').count(), 0, 'no edit or flow buttons when the host cannot call tools');
  assert.equal((await metric(noTools.card, 'Monthly profit').innerText()).split('\n')[0], '$5,064.00');
  await noTools.close();
  const inline = await open('shopify-profit', { query: '&fullscreen=off' });
  await inline.card.getByRole('button', { name: 'Edit numbers and compare' }).click();
  await inline.card.locator('#a-form .form').waitFor();
  assert.equal((await inline.methods()).includes('ui/request-display-mode'), false);
  await inline.close();
  const legacy = await open('shopify-profit', { query: '&mode=legacy', wait: null });
  await legacy.card.locator('[role="alert"]').waitFor({ timeout: 8000 });
  assert.match(await legacy.card.locator('[role="alert"]').innerText(), /did not send a result to the card\. The numbers are in the text answer\./);
  await legacy.close();
});

test('the whole run: zero console errors or warnings, zero CSP violations, zero requests outside the harness', () => {
  assert.deepEqual(problems, []);
  assert.deepEqual(foreign, []);
  console.log(`console errors and warnings: ${problems.length}; requests outside ${harness.url}: ${foreign.length}`);
});
