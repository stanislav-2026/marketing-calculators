// Calculator card. Runs in the host's sandboxed iframe and talks to the host over the MCP Apps bridge
// (JSON-RPC 2.0 over postMessage). It draws what the tools return and calls the tools again when the user
// changes a number. No network requests, no storage, no formulas.
// FLOWS, flowsFrom, applyFlow, flatten and compareScenarios come from src/flows.js and src/compare.js, inlined above this file.

const CATALOG = JSON.parse(document.getElementById('catalog').textContent);
const PROTOCOL_VERSION = '2026-01-26';
const root = document.getElementById('app');
const live = document.getElementById('live');

const state = {
  ctx: {}, caps: {}, bridge: false, toolInput: null,
  calc: null, a: null, b: null, base: null, carried: null, stack: [],
  open: false, compare: false, report: false, flow: null, busy: false, message: null,
};

// ── Bridge ──────────────────────────────────────────────────────────────────
let nextId = 1;
const pending = new Map();
const post = (message) => window.parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
const notify = (method, params) => post({ method, params });
function request(method, params, timeoutMs = 30000) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('The host did not answer.')); }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    post({ id, method, params });
  });
}
window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return;
  const m = event.data;
  if (!m || m.jsonrpc !== '2.0') return;
  if (m.method === undefined) {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id); clearTimeout(p.timer);
    if (m.error) p.reject(new Error(typeof m.error.message === 'string' ? m.error.message : 'The host refused the request.')); else p.resolve(m.result ?? {});
    return;
  }
  switch (m.method) {
    case 'ui/notifications/tool-input': state.toolInput = m.params?.arguments ?? null; break;
    case 'ui/notifications/tool-result': load(m.params); break;
    case 'ui/notifications/tool-cancelled': if (!state.a) { state.message = 'The calculation was cancelled.'; render(); } break;
    case 'ui/notifications/host-context-changed': applyContext(m.params ?? {}); break;
    case 'ui/resource-teardown': case 'ping': post({ id: m.id, result: {} }); break;
    default: if (m.id !== undefined) post({ id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
});

function applyContext(partial) {
  state.ctx = { ...state.ctx, ...partial };
  const html = document.documentElement;
  if (state.ctx.theme === 'light' || state.ctx.theme === 'dark') html.dataset.theme = state.ctx.theme;
  for (const [name, value] of Object.entries(partial.styles?.variables ?? {})) {
    if (/^--[a-z0-9-]+$/.test(name) && typeof value === 'string') html.style.setProperty(name, value);
  }
  if (state.a && partial.displayMode) render();
}

const canCall = () => (state.bridge ? Boolean(state.caps.serverTools) : typeof window.openai?.callTool === 'function');
async function callTool(name, args) {
  const result = state.bridge ? await request('tools/call', { name, arguments: args }) : await window.openai.callTool(name, args);
  const sc = result?.structuredContent;
  if (sc && typeof sc === 'object') return { sc, text: textOf(result) };
  throw new Error(textOf(result) || 'The calculator returned no result.');
}
const textOf = (result) => (Array.isArray(result?.content) ? result.content.find((c) => c?.type === 'text')?.text ?? '' : '');

/** Tells the model what the user now sees, so the next chat turn talks about the same numbers. */
function shareWithModel(text) {
  if (!state.bridge || !text) return;
  request('ui/update-model-context', { content: [{ type: 'text', text: `The user changed numbers in the calculator card. The card now shows:\n${text}` }] }).catch(() => {});
}

async function connect() {
  try {
    const init = await request('ui/initialize', {
      appInfo: { name: 'marketing-calculators-card', version: CATALOG.formula_version },
      appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
      protocolVersion: PROTOCOL_VERSION,
    }, 4000);
    state.bridge = true; state.caps = init.hostCapabilities ?? {};
    applyContext(init.hostContext ?? {});
    notify('ui/notifications/initialized', {});
  } catch {
    // Host without the MCP Apps bridge: use the documented ChatGPT compatibility globals when they exist.
    const legacy = () => { const out = window.openai?.toolOutput; if (out && !state.a) { state.toolInput = window.openai.toolInput ?? null; load({ structuredContent: out }); } };
    if (window.openai?.theme) applyContext({ theme: window.openai.theme });
    legacy(); window.addEventListener('openai:set_globals', legacy, { passive: true });
    if (!state.a) { state.message = 'This client did not send a result to the card. The numbers are in the text answer.'; render(); }
  }
}

// ── State ───────────────────────────────────────────────────────────────────
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const copyOf = (v) => JSON.parse(JSON.stringify(v));

function load(result) {
  const sc = result?.structuredContent;
  let next = null;
  if (plain(sc) && sc.view === 'calculator' && CATALOG.calculators[sc.calculator] && plain(sc.scenario_a?.result)) {
    next = { calc: sc.calculator, a: { input: sc.scenario_a.input ?? {}, result: sc.scenario_a.result },
      b: plain(sc.scenario_b?.result) ? { input: sc.scenario_b.input ?? {}, result: sc.scenario_b.result } : null,
      carried: plain(sc.carried_from) ? { calculator: sc.carried_from.calculator, note: String(sc.carried_from.note ?? ''), keep: {} } : null };
  } else if (plain(sc) && CATALOG.calculators[sc.tool]) {
    next = { calc: sc.tool, a: { input: state.toolInput ?? {}, result: sc }, b: null, carried: null };
  }
  if (!next) { state.message = textOf(result) || 'The result could not be displayed. The numbers are in the text answer.'; render(); return; }
  Object.assign(state, next, { base: copyOf(next.a), stack: [], flow: null, compare: Boolean(next.b), open: Boolean(next.b), report: false, message: null });
  render();
}

function say(text) { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); }

// ── Formatting (display only; exact values are listed under "Formula and all numbers") ──
const WORDS = {
  decision: { a: 'A is better', b: 'B is better', inconclusive: 'No proven difference', insufficient_data: 'Not enough data' },
  lower_cpa: { a: 'Platform A', b: 'Platform B', tie: 'Tie' },
  actual_zone: { safe: 'Within the first-order limit', max: 'Within the 12-month limit', over: 'Above the limit', loss: 'Loss on each customer' },
  margin_source: { calculated: 'Calculated', input: 'Entered by you' },
};
const ACRONYMS = { roas: 'ROAS', cac: 'CAC', cpc: 'CPC', cpl: 'CPL', cpm: 'CPM', cpa: 'CPA', ctr: 'CTR', cvr: 'CVR', ltv: 'LTV', ci: 'CI' };
const locale = () => { try { return Intl.NumberFormat.supportedLocalesOf(state.ctx.locale || document.documentElement.lang || 'en-US')[0] || 'en-US'; } catch { return 'en-US'; } };
const number = (v, digits = 2) => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(v);
function money(v, currency) {
  try { return new Intl.NumberFormat(locale(), { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(v); } catch { return `${number(v)} ${currency ?? ''}`.trim(); }
}
const leaf = (key) => key.split('.').pop();
function metricLabel(key) {
  const parts = key.split('.'), name = parts.pop();
  const base = CATALOG.labels[name] ?? name.replace(/_(pct|pp)$/, '').split('_').map((w, i) => ACRONYMS[w] ?? (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
  return parts.length ? `${base}, ${parts.map((p) => p.toUpperCase()).join(' ')}` : base;
}
/** @returns {{ text: string, cap: string }} value for display and a short unit caption */
function metricValue(key, value, calc, currency) {
  const unit = CATALOG.calculators[calc].units[leaf(key)] ?? '';
  if (value === null || value === undefined) return { text: '—', cap: 'not available' };
  if (typeof value === 'string') return { text: WORDS[leaf(key)]?.[value] ?? value, cap: '' };
  if (unit.startsWith('currency')) return { text: money(value, currency), cap: unit.replace(/^currency,?\s*/, '') };
  if (unit.startsWith('percentage points')) return { text: `${number(value)} pp`, cap: unit.replace(/^percentage points,?\s*/, '') };
  if (unit.startsWith('percent')) return { text: `${number(value)}%`, cap: unit.replace(/^percent,?\s*/, '') };
  if (unit.startsWith('ratio')) return { text: `${number(value)}×`, cap: unit.replace(/^ratio\s*(\(.*\))?,?\s*/, '') };
  if (unit.includes('probability')) return { text: value < 0.0001 ? '< 0.0001' : number(value, 4), cap: unit };
  return { text: number(value), cap: unit };
}
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function fieldsOf(calc, input) {
  const c = CATALOG.calculators[calc];
  return c.modes ? c.modes[input?.[c.modeField]] ?? null : c.fields;
}
function fieldAt(calc, input, path) {
  let table = fieldsOf(calc, input), f = null;
  for (const part of path.split('.')) { f = table?.[part] ?? null; table = f?.fields ?? null; }
  return f;
}
function fieldLabel(calc, input, path) { const f = fieldAt(calc, input, path); return f ? sentence(f.label) : path; }
function inputValue(f, value, currency) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value !== 'number') return String(value);
  if (f?.kind === 'money') return money(value, currency);
  if (f?.kind === 'pct') return `${number(value, 6)}%`;
  return number(value, 6);
}

// ── DOM helper ──────────────────────────────────────────────────────────────
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'disabled' || k === 'checked' || k === 'hidden' || k === 'open' || k === 'readOnly') el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}
const button = (label, onclick, extra = {}) => h('button', { type: 'button', onclick, ...extra }, label);

// ── Result pieces ───────────────────────────────────────────────────────────
function headline(calc, result) {
  const flat = flatten(result.metrics), keys = CATALOG.calculators[calc].headline.filter((k) => k in flat).slice(0, 4);
  return h('dl', { class: 'metrics' }, keys.map((key) => {
    const v = metricValue(key, flat[key], calc, result.currency);
    return h('div', { class: 'metric' }, h('dt', null, metricLabel(key)), h('dd', null, v.text, v.cap ? h('span', { class: 'cap' }, v.cap) : null));
  }));
}
function platformTable(calc, result) {
  const { a, b } = result.metrics;
  if (!plain(a) || !plain(b)) return null;
  return h('div', { class: 'scroll' }, h('table', null,
    h('caption', { class: 'sr' }, 'Platform A and platform B'),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Metric'), h('th', { scope: 'col', class: 'num' }, 'Platform A'), h('th', { scope: 'col', class: 'num' }, 'Platform B'))),
    h('tbody', null, Object.keys(a).map((key) => h('tr', null, h('th', { scope: 'row' }, metricLabel(key)),
      h('td', { class: 'num' }, metricValue(key, a[key], calc, result.currency).text), h('td', { class: 'num' }, metricValue(key, b[key], calc, result.currency).text))))));
}
function errorBox(calc, scenario) {
  const e = scenario.result.error ?? {};
  return h('div', { class: 'note error', role: 'alert' },
    h('strong', null, 'Nothing was calculated. '), e.message ?? 'The input is not valid.',
    e.field ? h('div', { class: 'cap' }, `Field: ${fieldLabel(calc, scenario.input, e.field)}`) : null);
}
function warnings(result) {
  if (!result.warning_details?.length) return null;
  return h('div', { class: 'note warn' }, h('strong', null, result.warning_details.length === 1 ? 'Warning' : 'Warnings'),
    h('ul', null, result.warning_details.map((w) => h('li', null, w.message))));
}
function inputRows(calc, input, currency) {
  return Object.entries(flatten(input)).filter(([path]) => path !== 'currency').map(([path, value]) => {
    const f = fieldAt(calc, input, path);
    return h('tr', null, h('th', { scope: 'row' }, fieldLabel(calc, input, path)), h('td', { class: 'num' }, inputValue(f, value, currency)));
  });
}
function details(calc, scenario) {
  const r = scenario.result, c = CATALOG.calculators[calc], flat = flatten(r.metrics);
  return [
    h('details', null, h('summary', null, 'Inputs and assumptions'),
      h('table', null, h('caption', { class: 'sr' }, 'Inputs'), h('tbody', null, inputRows(calc, scenario.input, r.currency))),
      r.currency ? h('p', { class: 'cap' }, `All money values are in ${r.currency}. Nothing is converted.`) : null,
      h('h3', null, 'Assumptions'), h('ul', null, r.assumptions.map((a) => h('li', null, a)))),
    h('details', null, h('summary', null, 'Formula and all numbers'),
      h('ul', null, c.formula.map((line) => h('li', null, line))),
      h('h3', null, 'All results, not rounded'),
      h('div', { class: 'scroll' }, h('table', null, h('caption', { class: 'sr' }, 'All results'), h('tbody', null, Object.entries(flat).map(([key, value]) =>
        h('tr', null, h('th', { scope: 'row' }, metricLabel(key)), h('td', { class: 'num' }, value === null ? 'not available' : String(value)),
          h('td', { class: 'cap' }, (c.units[leaf(key)] ?? '').replace(/^currency/, r.currency ?? 'currency'))))))),
      h('p', { class: 'cap' }, `Formula version ${r.formula_version}. Figures above are rounded for display only.`)),
  ];
}

// ── Forms ───────────────────────────────────────────────────────────────────
let formSeq = 0;
/** Draws inputs for a field table. Values stay text until read(): an empty box is left out, it is not a zero. */
function fieldInputs(table, values, opts, prefix = '') {
  return Object.entries(table).map(([name, f]) => {
    const path = prefix + name, id = `f${formSeq}-${path.replace(/\./g, '-')}`;
    if (f.kind === 'group') return h('fieldset', null, h('legend', null, sentence(f.label)), fieldInputs(f.fields, values?.[name] ?? {}, opts, `${path}.`));
    if (f.kind === 'enum' && f.values.length === 1) return null; // the mode, chosen above the form
    const value = values?.[name], invalid = opts.errorField === path;
    const suffix = f.kind === 'pct' ? '%' : f.kind === 'money' ? (values?.currency ?? opts.currency ?? '') : '';
    const control = f.kind === 'enum'
      ? h('select', { id, name: path }, f.values.map((v) => h('option', { value: String(v), selected: v === value }, String(v))))
      : h('input', { id, name: path, type: 'text', inputmode: f.kind === 'currency' ? 'text' : 'decimal', autocomplete: 'off', spellcheck: 'false',
        value: value === undefined || value === null ? '' : String(value), maxlength: f.kind === 'currency' ? 3 : 24,
        'aria-describedby': `${id}-h`, 'aria-invalid': invalid ? 'true' : null, 'aria-required': f.required ? 'true' : null,
        placeholder: f.default !== undefined ? String(f.default) : null });
    const tag = opts.carried?.has(path) ? 'carried over' : opts.ask?.includes(path) ? 'enter this' : null;
    return h('div', { class: 'field' },
      h('label', { for: id }, sentence(f.label), f.required ? '' : h('span', { class: 'cap' }, ' (optional)'), tag ? h('span', { class: 'tag' }, tag) : null),
      h('div', { class: 'row' }, control, suffix ? h('span', { class: 'cap', 'aria-hidden': 'true' }, suffix) : null),
      h('span', { class: 'hint', id: `${id}-h` }, f.description));
  });
}
function readForm(form, calc, mode) {
  const c = CATALOG.calculators[calc], table = c.modes ? c.modes[mode] : c.fields, out = {};
  if (c.modes) out[c.modeField] = mode;
  for (const el of form.querySelectorAll('input[name], select[name]')) {
    const raw = el.value.trim();
    if (raw === '') continue;
    const parts = el.name.split('.');
    let f = null, t = table;
    for (const p of parts) { f = t?.[p]; t = f?.fields; }
    const value = f?.kind === 'currency' ? raw.toUpperCase() : f?.kind === 'enum' ? (f.values.find((v) => String(v) === raw) ?? raw)
      : (/^-?[\d.,]+$/.test(raw) && Number.isFinite(Number(raw.replace(/,/g, ''))) ? Number(raw.replace(/,/g, '')) : raw);
    let target = out;
    for (const p of parts.slice(0, -1)) target = (target[p] ??= {});
    target[parts.at(-1)] = value;
  }
  return out;
}
function scenarioForm(which, title) {
  const calc = state.calc, c = CATALOG.calculators[calc], scenario = state[which];
  formSeq += 1;
  const mode = c.modes ? scenario.input[c.modeField] : undefined;
  const table = c.modes ? c.modes[mode] ?? Object.values(c.modes)[0] : c.fields;
  const usedMode = c.modes ? (c.modes[mode] ? mode : Object.keys(c.modes)[0]) : undefined;
  const submit = () => recalc(which, readForm(form, calc, usedMode));
  // A div, not a form element: a sandboxed frame without allow-forms blocks form submission before any handler runs.
  const form = h('div', { class: 'form', role: 'form', 'aria-label': title, onkeydown: (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); submit(); } } },
    c.modes ? h('div', { class: 'field' }, h('label', { for: `mode-${which}` }, 'Mode'),
      h('select', { id: `mode-${which}`, onchange: (e) => { state[which] = { input: { ...readForm(form, calc, usedMode), [c.modeField]: e.target.value }, result: { ok: false, pendingMode: true } }; recalc(which, state[which].input); } },
        Object.keys(c.modes).map((m) => h('option', { value: m, selected: m === usedMode }, m)))) : null,
    fieldInputs(table, scenario.input, { errorField: scenario.result.ok === false ? scenario.result.error?.field : null, currency: scenario.input.currency }),
    h('div', { class: 'actions' }, button('Recalculate', submit, { class: 'primary', disabled: state.busy })));
  const r = scenario.result;
  return h('div', null, h('h2', null, title), form,
    r.ok ? [headline(calc, r), warnings(r)] : r.error ? errorBox(calc, scenario) : null);
}

async function recalc(which, input) {
  if (state.busy) return;
  state.busy = true;
  try {
    const { sc, text } = await callTool(state.calc, input);
    state[which] = { input, result: sc };
    state.message = null;
    if (sc.ok) { say(which === 'b' ? 'Scenario B recalculated.' : 'Recalculated.'); if (which === 'a') shareWithModel(text); }
    else say(`Not calculated. ${sc.error?.message ?? ''}`);
  } catch (error) {
    state.message = `The calculation did not run: ${error.message}`; say(state.message);
  }
  state.busy = false; render(`${which}-form`);
}

// ── Scenario comparison ─────────────────────────────────────────────────────
function comparison() {
  const c = compareScenarios(state.a.input, state.a.result, state.b.input, state.b.result), calc = state.calc, cur = state.a.result.currency;
  const changed = c.changed_inputs.length
    ? h('div', { class: 'scroll' }, h('table', null, h('caption', { class: 'sr' }, 'Changed inputs'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Changed input'), h('th', { scope: 'col', class: 'num' }, 'Scenario A'), h('th', { scope: 'col', class: 'num' }, 'Scenario B'))),
      h('tbody', null, c.changed_inputs.map((i) => { const f = fieldAt(calc, state.b.input, i.field) ?? fieldAt(calc, state.a.input, i.field);
        return h('tr', null, h('th', { scope: 'row' }, f ? sentence(f.label) : i.field), h('td', { class: 'num' }, inputValue(f, i.a, cur)), h('td', { class: 'num' }, inputValue(f, i.b, state.b.result.currency ?? cur))); }))))
    : h('p', { class: 'muted' }, 'The two scenarios have the same inputs. Change a number in scenario B.');
  if (!c.comparable) return h('section', { 'aria-label': 'Comparison' }, h('h2', null, 'What changed'), changed, h('p', { class: 'note warn' }, c.reason));
  const rows = c.metrics.filter((m) => m.abs !== 0 || m.note).filter((m) => !(m.abs === null && !m.note));
  const delta = (m) => {
    if (m.abs === null) return m.note ?? '';
    const v = metricValue(m.key, m.abs, calc, cur).text;
    return m.abs > 0 ? `+${v}` : v;
  };
  return h('section', { 'aria-label': 'Comparison' }, h('h2', null, 'What changed'), changed,
    rows.length ? h('div', { class: 'scroll' }, h('table', null, h('caption', { class: 'sr' }, 'Results of scenario A and scenario B'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Result'), h('th', { scope: 'col', class: 'num' }, 'A (base)'), h('th', { scope: 'col', class: 'num' }, 'B'),
        h('th', { scope: 'col', class: 'num' }, 'Change'), h('th', { scope: 'col', class: 'num' }, 'Change, %'))),
      h('tbody', null, rows.map((m) => h('tr', null, h('th', { scope: 'row' }, metricLabel(m.key)),
        h('td', { class: 'num' }, metricValue(m.key, m.a, calc, cur).text), h('td', { class: 'num' }, metricValue(m.key, m.b, calc, cur).text),
        h('td', { class: 'num' }, delta(m)),
        h('td', { class: 'num' }, m.rel_pct === null ? (m.abs === null ? '' : 'base is 0') : `${m.rel_pct > 0 ? '+' : ''}${number(m.rel_pct)}%`))))))
      : h('p', { class: 'muted' }, 'No result changed.'),
    h('p', { class: 'cap' }, 'Change is scenario B minus scenario A. Percent change is relative to scenario A; when A is 0 it is not defined. Each scenario is calculated on its own.'));
}

function reportText() {
  const calc = state.calc, c = CATALOG.calculators[calc], lines = [c.title];
  const one = (name, s) => {
    lines.push('', name, 'Inputs:');
    for (const [path, value] of Object.entries(flatten(s.input))) lines.push(`- ${fieldLabel(calc, s.input, path)}: ${value}`);
    if (!s.result.ok) { lines.push(`Not calculated: ${s.result.error?.message ?? 'input error'}`); return; }
    lines.push('Results (not rounded):');
    for (const [key, value] of Object.entries(flatten(s.result.metrics))) lines.push(`- ${metricLabel(key)}: ${value === null ? 'not available' : value}${c.units[leaf(key)] ? ` (${c.units[leaf(key)]})` : ''}`);
    for (const w of s.result.warning_details ?? []) lines.push(`Warning: ${w.message}`);
  };
  one(state.b ? 'Scenario A' : 'Calculation', state.a);
  if (state.b) {
    one('Scenario B', state.b);
    const cmp = compareScenarios(state.a.input, state.a.result, state.b.input, state.b.result);
    if (cmp.comparable) {
      lines.push('', 'Change, B minus A:');
      for (const m of cmp.metrics) if (m.abs) lines.push(`- ${metricLabel(m.key)}: ${m.abs}${m.rel_pct === null ? ' (base is 0, no percent change)' : ` (${m.rel_pct}%)`}`);
    }
  }
  if (state.a.result.ok) { lines.push('', 'Assumptions:'); for (const a of state.a.result.assumptions) lines.push(`- ${a}`); }
  lines.push('', `Formula version ${CATALOG.formula_version}. ${c.url}`);
  return lines.join('\n');
}

function workspace() {
  if (!canCall()) return h('section', { class: 'workspace' }, h('p', { class: 'note info' }, 'This client cannot recalculate from the card. Ask in the chat to change a number.'));
  return h('section', { class: 'workspace', 'aria-label': 'Edit and compare' },
    h('div', { class: 'actions' },
      button('Duplicate scenario', () => { state.b = copyOf(state.a); state.compare = true; say('Scenario B is a copy of scenario A. Change a number in scenario B.'); render('b-form'); }),
      button('Compare changes', () => { state.compare = !state.compare; render('compare'); }, { disabled: !state.b, 'aria-pressed': String(state.compare && Boolean(state.b)) }),
      button('Reset', () => { state.a = copyOf(state.base); state.b = null; state.compare = false; state.report = false; say('Back to the numbers this card started with.'); render('a-form'); }),
      button('Close editor', () => toggleWorkspace(false))),
    h('div', { class: state.b ? 'scenarios two' : 'scenarios' },
      h('div', { id: 'a-form', tabindex: '-1' }, scenarioForm('a', state.b ? 'Scenario A' : 'Your numbers')),
      state.b ? h('div', { id: 'b-form', tabindex: '-1' }, scenarioForm('b', 'Scenario B')) : null),
    state.b && state.compare ? h('div', { id: 'compare', tabindex: '-1' }, comparison()) : null,
    h('details', { open: state.report, ontoggle: (e) => { state.report = e.target.open; } }, h('summary', null, 'Text report'),
      h('p', { class: 'cap' }, 'Check the numbers, then select the text and copy it.'),
      h('textarea', { readOnly: true, 'aria-label': 'Text report', rows: '10' }, reportText())));
}

async function toggleWorkspace(open) {
  state.open = open; state.flow = open ? null : state.flow;
  render(open ? 'a-form' : 'edit-button');
  const modes = state.ctx.availableDisplayModes;
  if (!state.bridge || !Array.isArray(modes) || !modes.includes('fullscreen')) return;
  const mode = open ? 'fullscreen' : 'inline';
  if (state.ctx.displayMode === mode) return;
  try { const r = await request('ui/request-display-mode', { mode }); if (r.mode) state.ctx.displayMode = r.mode; } catch { /* the card stays as it is */ }
}

// ── Next calculator ─────────────────────────────────────────────────────────
function flowPanel() {
  const { flow } = state.flow, from = state.calc, target = CATALOG.calculators[flow.to], source = CATALOG.calculators[from];
  const applied = applyFlow(flow, state.a.input, state.a.result, { choice: state.flow.choice, confirmed: state.flow.confirmed });
  const cur = state.a.result.currency;
  const gate = [
    flow.choice ? h('fieldset', null, h('legend', null, flow.choice.label), Object.entries(flow.choice.options).map(([key, option]) =>
      h('label', { class: 'check' }, h('input', { type: 'radio', name: 'flow-choice', value: key, checked: state.flow.choice === key, onchange: () => { state.flow.choice = key; state.flow.draft = null; render('flow'); } }), h('span', null, option.label)))) : null,
    flow.confirm ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.flow.confirmed, onchange: (e) => { state.flow.confirmed = e.target.checked; state.flow.draft = null; render('flow'); } }), h('span', null, flow.confirm)) : null,
  ];
  let body;
  if (!applied.ok) body = h('p', { class: 'note warn' }, applied.reason);
  else {
    const draft = state.flow.draft ?? applied.input, mode = target.modes ? draft[target.modeField] : undefined;
    const table = target.modes ? target.modes[mode] : target.fields;
    const carried = new Set(applied.carried.map((c) => c.field));
    formSeq += 1;
    const submit = () => runFlow(flow, readForm(form, flow.to, mode), applied);
    const form = h('div', { class: 'form', role: 'form', 'aria-label': target.title, onkeydown: (e) => { if (e.key === 'Enter' && e.target.matches('input[type="text"]')) { e.preventDefault(); submit(); } } },
      fieldInputs(table, draft, { carried, ask: applied.ask, errorField: state.flow.error?.field, currency: draft.currency }),
      h('div', { class: 'actions' }, button('Calculate', submit, { class: 'primary', disabled: state.busy }), button('Cancel', () => { state.flow = null; render('flow-button'); })));
    body = [
      h('p', { class: 'note info' }, flow.note),
      applied.keep.max_cpc !== undefined ? h('p', { class: 'note info' }, `Limit from the CAC step: ${money(applied.keep.max_cpc, cur)} per click. It is the most you can pay, not a forecast.`) : null,
      flow.leftOut?.length ? h('p', { class: 'cap' }, `Not carried over: ${flow.leftOut.map((p) => fieldLabel(from, state.a.input, p).toLowerCase()).join(', ')}.`) : null,
      state.flow.error ? h('div', { class: 'note error', role: 'alert' }, h('strong', null, 'Nothing was calculated. '), state.flow.error.message) : null,
      form,
    ];
  }
  return h('section', { class: 'flow', id: 'flow', tabindex: '-1', 'aria-label': `Next: ${target.title}` },
    h('h2', null, `Next: ${target.title}`), h('p', { class: 'cap' }, `Numbers come from ${source.title}. Check them before you calculate.`), gate, body,
    applied.ok ? null : h('div', { class: 'actions' }, button('Cancel', () => { state.flow = null; render('flow-button'); })));
}
async function runFlow(flow, input, applied) {
  if (state.busy) return;
  state.busy = true; state.flow.draft = input;
  try {
    const { sc, text } = await callTool(flow.to, input);
    if (!sc.ok) { state.flow.error = sc.error ?? { message: 'The input is not valid.' }; say(`Not calculated. ${state.flow.error.message}`); state.busy = false; render('flow'); return; }
    state.stack.push({ calc: state.calc, a: state.a, b: state.b, base: state.base, carried: state.carried });
    Object.assign(state, { calc: flow.to, a: { input, result: sc }, b: null, base: { input: copyOf(input), result: sc }, carried: { calculator: flow.from, note: flow.note, keep: applied.keep },
      flow: null, open: false, compare: false, report: false, message: null });
    say(`${CATALOG.calculators[flow.to].title} calculated.`); shareWithModel(text);
  } catch (error) { state.flow.error = { message: error.message }; }
  state.busy = false; render('card');
}
function back() {
  const prev = state.stack.pop();
  if (!prev) return;
  Object.assign(state, prev, { flow: null, open: false, compare: false, report: false });
  say(`Back to ${CATALOG.calculators[state.calc].title}.`); render('card');
}

// ── Card ────────────────────────────────────────────────────────────────────
function openLink(event, url) {
  if (!state.bridge || !state.caps.openLinks) return; // plain link
  event.preventDefault(); request('ui/open-link', { url }).catch(() => {});
}
function card() {
  const calc = state.calc, c = CATALOG.calculators[calc], s = state.a, r = s.result;
  const mode = c.modes ? s.input[c.modeField] : null;
  const flows = r.ok ? flowsFrom(calc, mode) : [];
  const sub = [mode ? `Mode: ${mode}` : null, r.currency ?? null].filter(Boolean).join(' · ');
  const prev = state.stack.at(-1);
  return h('article', { id: 'card', tabindex: '-1', 'aria-labelledby': 'title' },
    h('header', null, h('h1', { id: 'title' }, c.title), sub ? h('p', { class: 'sub' }, sub) : null),
    state.carried ? h('div', { class: 'note info' },
      h('strong', null, `Carried over from ${CATALOG.calculators[state.carried.calculator]?.title ?? 'the previous step'}. `), state.carried.note,
      state.carried.keep?.max_cpc !== undefined ? h('div', null, `Limit from the CAC step: ${money(state.carried.keep.max_cpc, r.currency)} per click. It is the most you can pay, not a forecast; the break-even click price below comes from this budget plan.`) : null,
      prev ? h('div', null, button(`Back to ${CATALOG.calculators[prev.calc].title}`, back, { class: 'link' })) : null) : null,
    state.message ? h('p', { class: 'note warn', role: 'alert' }, state.message) : null,
    r.ok ? [headline(calc, r), platformTable(calc, r), warnings(r), details(calc, s)] : errorBox(calc, s),
    h('div', { class: 'actions' },
      canCall() ? button(state.open ? 'Close editor' : (r.ok ? 'Edit numbers and compare' : 'Fix the numbers'), () => toggleWorkspace(!state.open), { class: 'primary', id: 'edit-button', 'aria-expanded': String(state.open) }) : null,
      canCall() && flows[0] ? button(flows[0].button, () => { state.flow = { flow: flows[0], choice: flows[0].choice ? Object.keys(flows[0].choice.options)[0] : undefined, confirmed: false, draft: null, error: null }; state.open = false; render('flow'); }, { id: 'flow-button' }) : null),
    h('p', { class: 'footer' }, h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => openLink(e, c.url) }, 'Method and web version of this calculator'),
      h('span', { class: 'cap' }, ` · ${new URL(c.url).hostname}`)));
}

function render(focusId) {
  root.replaceChildren();
  if (!state.a) { root.append(h('p', { class: state.message ? 'note warn' : 'muted', role: state.message ? 'alert' : null }, state.message ?? 'Waiting for the calculation…')); return; }
  root.append(card());
  if (state.flow) root.append(flowPanel()); else if (state.open) root.append(workspace());
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: false });
}

// ── Size ────────────────────────────────────────────────────────────────────
let lastSize = '';
new ResizeObserver(() => {
  const width = Math.ceil(document.body.offsetWidth), height = Math.ceil(document.body.offsetHeight); // the body, so the card can shrink again
  if (!state.bridge || `${width}x${height}` === lastSize) return;
  lastSize = `${width}x${height}`; notify('ui/notifications/size-changed', { width, height });
}).observe(document.body);

connect();
