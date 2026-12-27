// Records real tool output from the app server into harness/fixtures/. The harness and the screenshots replay these files.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { connectClient } from '../harness/server.js';

const out = fileURLToPath(new URL('../harness/fixtures/', import.meta.url));
const show = (calculator, input, extra = {}) => ({ tool: 'show_calculator', arguments: { calculator, input, ...extra } });
const SHOP = { currency: 'USD', order_value: 80, product_cost: 28, fulfilment: 8, ad_cost_per_order: 18, orders_per_month: 300, fixed_monthly: 150, payment_pct: 2.9, fixed_payment_fee: 0.3, refund_pct: 5, other_cost: 2 };
const BUD = { currency: 'USD', customers: 10, close_rate_pct: 20, conversion_rate_pct: 5, cpc: 4, contribution_per_customer: 900, monthly_fee: 0, available_ad_spend: 2000 };
const SCENARIOS = {
  'google-ads-budget': { prompt: 'I need 10 new customers a month. 20% of leads buy, 5% of clicks become leads, a click costs $4, a customer brings $900.', ...show('calculate_google_ads_budget', BUD) },
  'cac': { prompt: 'What is the most I can pay for a customer? $1,000 order, 40% margin, 1.5 orders in the first year.', ...show('calculate_cac', { currency: 'USD', order_value: 1000, gross_margin_pct: 40, orders_12m: 1.5, close_rate_pct: 20, conversion_rate_pct: 3, customers: 20, shipping: 0, fees_returns_pct: 0, monthly_fee: 0, income_tax_pct: 0, ad_share_pct: 30 }) },
  'ltv': { prompt: 'Customers order $120 four times a year, margin 45%, 40% leave each year, I pay $135 per customer.', ...show('calculate_ltv', { currency: 'USD', order_value: 120, orders_per_year: 4, margin_pct: 45, annual_churn_pct: 40, paid_cac: 135, ad_share_pct: 30 }) },
  'break-even-roas': { prompt: 'What ROAS do I need to break even on an $80 order?', ...show('calculate_break_even_roas', { currency: 'USD', order_value: 80, product_cost: 32, fulfilment: 8, payment_pct: 3, other_variable_pct: 5, target_profit_pct: 10, ad_sales: 3000, ad_spend: 1000 }) },
  'ad-metrics-compare': { prompt: 'Compare two placements: A $500, 100,000 impressions, 1,000 clicks, 40 conversions; B $500, 40,000 impressions, 800 clicks, 50 conversions.', ...show('calculate_ad_metrics', { currency: 'USD', mode: 'compare', a: { cost: 500, impressions: 100000, clicks: 1000, conversions: 40 }, b: { cost: 500, impressions: 40000, clicks: 800, conversions: 50 } }) },
  'ad-metrics-cpm': { prompt: 'I paid $500 for 100,000 impressions. What is the CPM?', ...show('calculate_ad_metrics', { currency: 'USD', mode: 'cpm', cost: 500, impressions: 100000 }) },
  'shopify-profit': { prompt: 'Shopify order $80, product $28, fulfilment $8, ads $18 per order, 300 orders a month, $150 fixed costs, fees 2.9% + $0.30, 5% refunds, $2 other cost.', ...show('calculate_shopify_profit', SHOP) },
  'ab-test-evaluate': { prompt: 'A: 420 conversions from 14,000 users. B: 504 from 14,000. Is B better at 95% confidence?', ...show('calculate_ab_test', { confidence_pct: 95, mode: 'evaluate', n_a: 14000, x_a: 420, n_b: 14000, x_b: 504 }) },
  'ab-test-plan': { prompt: 'How many visitors do I need to detect a lift from 3% to 3.6%?', ...show('calculate_ab_test', { confidence_pct: 95, mode: 'plan', baseline_pct: 3, relative_mde_pct: 20, power_pct: 80, visitors_per_day: 1000 }) },
  'compare-budget': { prompt: 'Same plan, but what if a click costs $5 instead of $4?', ...show('calculate_google_ads_budget', BUD, { compare_input: { ...BUD, cpc: 5 } }) },
  'warning-roas': { prompt: 'Break-even ROAS when the product costs $70 of an $80 order.', ...show('calculate_break_even_roas', { currency: 'USD', order_value: 80, product_cost: 70, fulfilment: 8, payment_pct: 3, other_variable_pct: 5, target_profit_pct: 10, ad_sales: 3000, ad_spend: 1000 }) },
  'error-budget': { prompt: 'Plan a budget for 10 customers when 0% of leads buy.', ...show('calculate_google_ads_budget', { ...BUD, close_rate_pct: 0 }) },
  'error-missing': { prompt: 'I made $80,000 in revenue. What is my break-even ROAS?', ...show('calculate_break_even_roas', { currency: 'USD', order_value: 80 }) },
  'data-tool-direct': { prompt: 'Card attached to a data tool result (host that shows the calculate_ tool output directly).', tool: 'calculate_shopify_profit', arguments: SHOP },
};

await mkdir(out, { recursive: true });
const { client, close } = await connectClient();
for (const [name, s] of Object.entries(SCENARIOS)) {
  const result = await client.callTool({ name: s.tool, arguments: s.arguments });
  await writeFile(`${out}${name}.json`, `${JSON.stringify({ prompt: s.prompt, tool: s.tool, arguments: s.arguments, result }, null, 2)}\n`);
  console.log(`recorded ${name}: ${s.tool} ok=${(result.structuredContent.scenario_a?.result ?? result.structuredContent).ok}`);
}
await close();
