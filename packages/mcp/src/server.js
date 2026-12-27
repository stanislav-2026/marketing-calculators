// MCP server for Marketing Calculators by Stanislav Pirogov — https://staspirogov.pro/tools/
// Seven read-only tools. Every number comes from the core package; this file holds no formulas.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js';
import { calculate, tools, inputSchema, outputSchema, FORMULA_VERSION } from '@staspirogov/marketing-calculators';

export const SERVER_NAME = 'marketing-calculators';
export const SERVER_VERSION = '1.1.0';
export const CATALOG_URL = 'https://staspirogov.pro/tools/';

/** When to pick each tool and what it does not cover. Formulas, fields and units live in the core package. */
const GUIDE = {
  calculate_google_ads_budget: {
    when: 'Use when someone knows how many new customers they want per month and needs the Google Ads budget that takes, or wants to know what a fixed budget can bring.',
    limits: 'It assumes conversion rate, close rate and click price stay the same at any volume. It is a plan, not a forecast of what Google Ads will deliver.',
  },
  calculate_cac: {
    when: 'Use when someone asks how much they can afford to pay for a customer, a lead or a click, or whether their current paid CAC is too high.',
    limits: 'The limit uses contribution from the first 12 months only. Paid CAC here is media spend of one channel, not company-wide CAC.',
  },
  calculate_ltv: {
    when: 'Use when someone asks what a customer is worth over time, what the LTV to CAC ratio is, or how long acquisition cost takes to pay back.',
    limits: 'Give exactly one of annual_churn_pct or monthly_churn_pct. Lifetime is capped at 5 years, nothing is discounted, and inputs are assumed constant every year.',
  },
  calculate_break_even_roas: {
    when: 'Use when someone asks what ROAS they need to break even or to keep a profit margin, or whether an actual ROAS is profitable.',
    limits: 'Fixed costs are excluded. ad_sales and ad_spend must be given together and cover the same period and attribution basis.',
  },
  calculate_ad_metrics: {
    when: 'Use for any CPM question, however simple (find CPM, campaign cost or impressions from the other two), and whenever two ad platforms or campaigns are compared by CPM, CTR, CPC, conversion rate or CPA.',
    limits: 'Set mode to exactly one of cpm, cost, impressions or compare, and send only the fields of that mode. The comparison is descriptive and is not a significance test.',
  },
  calculate_shopify_profit: {
    when: 'Use when a store owner asks what is left per order and per month after product cost, fulfilment, payment fees, refunds, ads and fixed costs.',
    limits: 'Ad cost per order and ROAS are blended over all orders. Sales tax is excluded. It reads no store data: every number is typed in by the user.',
  },
  calculate_ab_test: {
    when: 'Use mode plan to size a test before it starts, and mode evaluate to read a finished 50/50 test of two versions.',
    limits: 'Set mode to exactly one of plan or evaluate, and send only the fields of that mode. Two proportions only, users counted once, one comparison checked once. Fewer than 5 conversions or non-conversions in a group returns insufficient_data instead of a p-value.',
  },
};

// Repeated in every tool, because some clients do not pass the server instructions to the model. Keep it short: clients load the whole list.
const NOTE = 'Money: plain numbers in one currency. Fields ending in _pct use a 0 to 100 scale, so 3 means 3%. Ask the user for missing required values; do not guess them.';

const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** Result schema for clients: the fields a program relies on. The full schema is `outputSchema` in the core package. */
const text = { type: 'string' };
const RESULT_SCHEMA = {
  type: 'object',
  required: outputSchema.required,
  properties: {
    ok: { type: 'boolean' },
    formula_version: text,
    metrics: { type: 'object', description: 'Unrounded. null: cannot be calculated, see warnings.' },
    units: { type: 'object' },
    warnings: { type: 'array', items: text },
    assumptions: { type: 'array', items: text },
    error: { type: 'object', properties: { code: text, field: text, message: text } },
  },
};

/** Shortens a core input schema for tools/list: drops the unit reminders that NOTE already gives and the technical upper limit. The core still checks both. */
function compact(schema) {
  const { description, maximum, properties, ...rest } = schema;
  const out = { ...rest };
  if (description) {
    out.description = description
      .replace(' Money in major units, without a currency sign.', '')
      .replace(' Percent on a 0 to 100 scale: 3 means 3%.', '')
      .replace(' Whole number.', '')
      .replace(/^ISO 4217 code for every money field.*$/, 'ISO 4217 code.');
  }
  if (maximum !== undefined && maximum < 1e12) out.maximum = maximum;
  if (properties) out.properties = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, compact(v)]));
  return out;
}

const byName = new Map(tools.map((t) => [t.name, t]));

/** Tool definitions for tools/list. Schemas are generated by the core from the tables that validate input. */
export function listTools() {
  return tools.map((t) => ({
    name: t.name,
    title: t.title,
    description: `${t.summary} ${GUIDE[t.name].when} Limits: ${GUIDE[t.name].limits} ${NOTE}`,
    inputSchema: compact(inputSchema(t.name, true)),
    outputSchema: RESULT_SCHEMA,
    annotations: ANNOTATIONS,
  }));
}

const show = (v) => (v === null ? 'not available' : String(v));

function metricLines(metrics, units, prefix = '') {
  const lines = [];
  for (const [key, value] of Object.entries(metrics)) {
    if (value !== null && typeof value === 'object') lines.push(...metricLines(value, units, `${prefix}${key}.`));
    else lines.push(`- ${prefix}${key}: ${show(value)}${units[key] ? ` (${units[key]})` : ''}`);
  }
  return lines;
}

/** Short plain-text version of a result for clients that do not read structured content. */
export function resultText(t, r) {
  if (!r.ok) {
    return `Error ${r.error.code}${r.error.field ? ` in field ${r.error.field}` : ''}: ${r.error.message}\nNothing was calculated. Fix the input and call ${t.name} again.\nWeb version: ${t.url}`;
  }
  const head = [t.title, r.mode ? `mode ${r.mode}` : '', r.currency ?? '', `formula version ${r.formula_version}`].filter(Boolean).join(' | ');
  const lines = [head, 'Metrics (unrounded):', ...metricLines(r.metrics, t.units)];
  if (r.warning_details.length) lines.push('Warnings:', ...r.warning_details.map((w) => `- ${w.code}: ${w.message}`));
  if (r.assumptions.length) lines.push('Assumptions:', ...r.assumptions.map((a) => `- ${a}`));
  lines.push(`Web version: ${t.url}`);
  return lines.join('\n');
}

/** Runs one tool call and shapes the MCP result. Returns undefined for a name that is not one of the seven tools. */
export function callTool(name, args) {
  const t = byName.get(name);
  if (!t) return undefined;
  const r = calculate(name, args ?? {});
  const structuredContent = r.ok ? { ...r, units: t.units, calculator_url: t.url } : { ...r, calculator_url: t.url };
  return {
    content: [{ type: 'text', text: resultText(t, r) }, { type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: !r.ok,
  };
}

/**
 * Creates a server with the seven tools. It keeps no state between calls.
 * @param {{ onCall?: (event: { tool: string, status: 'ok' | 'error', formula_version: string, ms: number }) => void }} [options]
 *   onCall receives the tool name, status, formula version and duration only. Arguments and results are never passed to it.
 */
export function createServer(options = {}) {
  const server = new Server(
    { name: SERVER_NAME, title: 'Marketing Calculators by Stanislav Pirogov', version: SERVER_VERSION, websiteUrl: CATALOG_URL },
    {
      capabilities: { tools: {} },
      instructions: 'Seven deterministic marketing calculators. Each call only computes numbers from the arguments it receives: nothing is stored, fetched or sent anywhere else. '
        + 'Pass the numbers the user gave and ask for missing required values instead of inventing them. Results are unrounded; round them for display. '
        + 'A null metric could not be calculated and has a warning. Invalid input returns an error with a code, the field and a message. '
        + `The same calculators are available as web pages at ${CATALOG_URL}`,
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listTools() }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const started = performance.now();
    const result = callTool(request.params.name, request.params.arguments);
    if (!result) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
    options.onCall?.({ tool: request.params.name, status: result.isError ? 'error' : 'ok', formula_version: FORMULA_VERSION, ms: performance.now() - started });
    return result;
  });
  return server;
}
