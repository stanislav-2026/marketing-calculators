// ChatGPT app server for Marketing Calculators by Stanislav Pirogov — https://staspirogov.pro/tools/
// The seven calculator tools come unchanged from the MCP package. This file adds one tool that shows a result
// as an interactive card (an MCP Apps UI resource) and the resource itself. It holds no formulas.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListResourceTemplatesRequestSchema, ListToolsRequestSchema, McpError, ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { tools, toolNames, FORMULA_VERSION } from '@staspirogov/marketing-calculators';
import { callTool, listTools, resultText, CATALOG_URL } from '@staspirogov/marketing-calculators-mcp';
import { compareScenarios } from './compare.js';
import { findFlow } from './flows.js';
import { buildWidget, RESOURCE_MIME_TYPE } from './widget.js';

export const APP_NAME = 'marketing-calculators-app';
export const APP_TITLE = 'Pirogov Marketing Calculators';
export const APP_VERSION = '1.0.0';
export const SHOW_TOOL = 'show_calculator';
/** The product's own domain, declared on the UI resource as the docs require for submission. Not the sandbox origin. */
export const DEFAULT_APP_DOMAIN = 'https://staspirogov.pro';
export { RESOURCE_MIME_TYPE };

const widget = buildWidget();
export const WIDGET_URI = widget.uri;
export const WIDGET_HTML = widget.html;

const byName = new Map(tools.map((t) => [t.name, t]));
const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const SCENARIO_SCHEMA = { type: 'object', required: ['input', 'result'], properties: {
  input: { type: 'object', description: 'Arguments the calculator was run with.' },
  result: { type: 'object', description: 'The same object the calculator tool returns: metrics, units, warnings and assumptions, or an error.' } } };

const SHOW_TOOL_DEFINITION = {
  name: SHOW_TOOL,
  title: 'Show calculator card',
  description: 'Shows one calculation as an interactive card where the user can change inputs, duplicate the scenario and compare scenario A with scenario B. '
    + 'Use it after a calculate_* tool when the user wants to adjust numbers, compare two scenarios or continue to the next calculator, or asks to see the calculator. '
    + 'Pass the calculator name and the same arguments you gave that calculator; the server recalculates from them, so the card always shows the calculator\'s own numbers. '
    + 'Optional compare_input holds scenario B for the same calculator. Optional carried_from names the calculator whose numbers were carried into this one. '
    + 'It only computes and displays: nothing is stored, and it cannot read or change ad accounts, stores or campaigns. '
    + 'Invalid input returns the same error as the calculator tool. The text result repeats every number for clients that do not show the card.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['calculator', 'input'], properties: {
    calculator: { enum: toolNames, description: 'Which calculator to show.' },
    input: { type: 'object', description: 'Arguments exactly as for that calculator tool (see its input schema).' },
    compare_input: { type: 'object', description: 'Optional scenario B: arguments for the same calculator to compare with input.' },
    carried_from: { enum: toolNames, description: 'Optional: the calculator whose numbers were carried into this one, so the card can say what was carried over and what was left out.' },
  } },
  outputSchema: { type: 'object', required: ['view', 'calculator', 'scenario_a'], properties: {
    view: { const: 'calculator' },
    calculator: { enum: toolNames },
    scenario_a: SCENARIO_SCHEMA,
    scenario_b: SCENARIO_SCHEMA,
    comparison: { type: 'object', description: 'Changed inputs and, for each metric, both values with the absolute and relative difference. rel_pct is null when the base is 0.' },
    carried_from: { type: 'object', properties: { calculator: { type: 'string' }, note: { type: 'string' } } },
  } },
  annotations: { title: 'Show calculator card', ...ANNOTATIONS },
};

/** Tool list: the seven calculators exactly as the MCP package describes them, plus the card tool. */
export function listAppTools() {
  const status = { 'openai/toolInvocation/invoking': 'Calculating', 'openai/toolInvocation/invoked': 'Calculated' };
  return [
    ...listTools().map((t) => ({ ...t, _meta: status })),
    { ...SHOW_TOOL_DEFINITION, _meta: { ui: { resourceUri: WIDGET_URI }, 'openai/outputTemplate': WIDGET_URI,
      'openai/toolInvocation/invoking': 'Preparing the calculator', 'openai/toolInvocation/invoked': 'Calculator ready' } },
  ];
}

const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true });
const show = (v) => (v === null ? 'not available' : String(v));

function comparisonText(c) {
  if (!c.comparable) return [c.reason];
  const lines = ['Changed inputs (A to B):', ...(c.changed_inputs.length ? c.changed_inputs.map((i) => `- ${i.field}: ${show(i.a)} to ${show(i.b)}`) : ['- none'])];
  lines.push('Difference, B minus A (base is scenario A):');
  for (const m of c.metrics) {
    if (m.abs === null) { if (m.note) lines.push(`- ${m.key}: ${show(m.a)} to ${show(m.b)}. ${m.note}`); continue; }
    lines.push(`- ${m.key}: ${m.a} to ${m.b}, change ${m.abs}${m.rel_pct === null ? (m.note ? `. ${m.note}` : '') : ` (${m.rel_pct}%)`}`);
  }
  return lines;
}

/** Runs the card tool. Every number is produced by callTool from the MCP package, that is by the core. */
export function showCalculator(args) {
  if (!isObject(args)) return fail('Arguments must be an object with calculator and input.');
  const unknown = Object.keys(args).find((k) => !['calculator', 'input', 'compare_input', 'carried_from'].includes(k));
  if (unknown) return fail(`Unknown argument: ${unknown}.`);
  const t = byName.get(args.calculator);
  if (!t) return fail(`calculator must be one of: ${toolNames.join(', ')}.`);
  if (!isObject(args.input)) return fail('input must be an object with the arguments of the calculator.');
  if (args.compare_input !== undefined && !isObject(args.compare_input)) return fail('compare_input must be an object with the arguments of the calculator.');
  let carried;
  if (args.carried_from !== undefined) {
    const flow = findFlow(args.carried_from, t.name);
    if (!flow) return fail(`Numbers are not carried from ${String(args.carried_from)} to ${t.name}.`);
    carried = { calculator: flow.from, note: flow.note };
  }
  const a = callTool(t.name, args.input);
  const structuredContent = { view: 'calculator', calculator: t.name, scenario_a: { input: args.input, result: a.structuredContent } };
  const text = [];
  if (carried) { structuredContent.carried_from = carried; text.push(`Carried over from ${byName.get(carried.calculator).title}. ${carried.note}`); }
  let isError = a.isError;
  if (args.compare_input === undefined) text.push(resultText(t, a.structuredContent));
  else {
    const b = callTool(t.name, args.compare_input);
    structuredContent.scenario_b = { input: args.compare_input, result: b.structuredContent };
    structuredContent.comparison = compareScenarios(args.input, a.structuredContent, args.compare_input, b.structuredContent);
    isError = a.isError || b.isError;
    text.push(`Scenario A\n${resultText(t, a.structuredContent)}`, `Scenario B\n${resultText(t, b.structuredContent)}`, comparisonText(structuredContent.comparison).join('\n'));
  }
  return { content: [{ type: 'text', text: text.join('\n\n') }], structuredContent, isError };
}

/** Resource entry and contents for the widget. */
export function widgetResource(domain = DEFAULT_APP_DOMAIN) {
  const description = 'Interactive calculator card: result, inputs with units, assumptions, formula, scenario A and B comparison and the next calculator in a flow.';
  const meta = {
    ui: {
      prefersBorder: true,
      domain,
      // The widget loads nothing and connects to nothing: all data arrives through the host bridge.
      csp: { connectDomains: [], resourceDomains: [] },
      availableDisplayModes: ['inline', 'fullscreen'],
    },
    'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'] },
    'openai/widgetDescription': 'Shows the calculation with its inputs, assumptions and formula. The user can change numbers, compare two scenarios and carry numbers to the next calculator. The card already displays every number, so do not repeat them all.',
    // Only for the "web version" link at the bottom of the card, opened at the user's request.
    'openai/widgetCSP': { connect_domains: [], resource_domains: [], redirect_domains: [new URL(CATALOG_URL).origin] },
  };
  return {
    entry: { uri: WIDGET_URI, name: 'calculator-card', title: 'Calculator card', description, mimeType: RESOURCE_MIME_TYPE },
    contents: { uri: WIDGET_URI, mimeType: RESOURCE_MIME_TYPE, text: WIDGET_HTML, _meta: meta },
  };
}

export const INSTRUCTIONS = 'Seven deterministic marketing calculators and show_calculator, which displays a result as an interactive card. '
  + 'Call a calculate_* tool with the numbers the user gave. If a required value is missing, ask for it; never assume a margin, a cost or a rate. '
  + 'The tools only compute from their arguments: they cannot read or change ad accounts, stores, campaigns or budgets, and nothing is stored. '
  + 'Results are unrounded; round them for display. '
  // Details beyond the first 512 characters:
  + 'Carrying numbers between calculators. Shopify profit to target ROAS: pass order_value, product_cost, fulfilment, payment_pct, fixed_payment_fee and other_cost unchanged to calculate_break_even_roas, '
  + 'put refund_pct into other_variable_pct, add the user\'s target_profit_pct, and leave out ad cost per order and fixed monthly costs (break-even ROAS is counted before ads). '
  + 'LTV to CAC: calculate_cac counts the first 12 months only; pass order_value, margin_pct as gross_margin_pct and orders_per_year as orders_12m, and say which period is used. '
  + 'CAC to Google Ads budget: pass customers, both rates, contribution_12m as contribution_per_customer and the monthly fee; ask the user for the click price they pay or expect, '
  + 'and report max_cpc (a limit) separately from the forecast. '
  + 'Platform comparison to A/B test: use calculate_ab_test only if the user confirms that users were split at random and counted once; otherwise keep the descriptive comparison. '
  + `The same calculators are web pages at ${CATALOG_URL}`;

/**
 * Creates the app server. It keeps no state between calls.
 * @param {{ onCall?: (event: { tool: string, status: 'ok' | 'error', formula_version: string, ms: number }) => void, domain?: string }} [options]
 *   onCall receives the tool name, status, formula version and duration only. Arguments, results and client metadata are never passed to it.
 */
export function createAppServer(options = {}) {
  const resource = widgetResource(options.domain);
  const server = new Server(
    { name: APP_NAME, title: APP_TITLE, version: APP_VERSION, websiteUrl: CATALOG_URL },
    { capabilities: { tools: {}, resources: {} }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listAppTools() }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const started = performance.now();
    const { name, arguments: args } = request.params;
    const result = name === SHOW_TOOL ? showCalculator(args ?? {}) : callTool(name, args);
    if (!result) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${name}`);
    options.onCall?.({ tool: name, status: result.isError ? 'error' : 'ok', formula_version: FORMULA_VERSION, ms: performance.now() - started });
    return result;
  });
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [resource.entry] }));
  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({ resourceTemplates: [] }));
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== WIDGET_URI) throw new McpError(ErrorCode.InvalidParams, `Unknown resource: ${request.params.uri}`);
    return { contents: [resource.contents] };
  });
  return server;
}
