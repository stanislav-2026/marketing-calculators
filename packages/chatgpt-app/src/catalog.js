// Everything the widget needs to draw forms and results, built from the core field tables.
// The formula lines below are a plain-English description for the "Formula" disclosure. They calculate nothing:
// every number on screen comes from a tool call. FORMULA_TEXT_VERSION must equal the core FORMULA_VERSION
// (a test checks it), so a change of formulas in the core forces a review of this text.
import { tools, FORMULA_VERSION } from '@staspirogov/marketing-calculators';
import { CATALOG_URL } from '@staspirogov/marketing-calculators-mcp';
import { FLOWS } from './flows.js';

export const FORMULA_TEXT_VERSION = '1.0.0';

/** Metric names for people. Anything not listed is made from the key (break_even_roas becomes "Break-even ROAS"). */
const LABELS = {
  leads: 'Leads needed', clicks: 'Clicks needed', cpl: 'Cost per lead', paid_cac: 'Paid CAC', break_even_cpc: 'Break-even click price',
  contribution_12m: 'Contribution in 12 months', max_paid_cac: 'Most you can pay per customer', max_cpl: 'Most you can pay per lead', max_cpc: 'Most you can pay per click',
  ltv_profit: 'Lifetime value (contribution)', ltv_cac_ratio: 'LTV to CAC', net_after_cac: 'Left after acquisition cost', horizon_years: 'Lifetime counted',
  contribution: 'Contribution per order', break_even_roas: 'Break-even ROAS', target_roas: 'Target ROAS', actual_roas: 'Actual ROAS', break_even_cpa: 'Break-even CPA', target_cpa: 'Target CPA',
  cpm: 'CPM', cpc: 'CPC', cpa: 'CPA', ctr_pct: 'CTR', cvr_pct: 'Conversion rate', lower_cpa: 'Lower CPA',
  profit_per_order: 'Profit per order after ads', margin_after_ads_pct: 'Margin after ads', break_even_ad_cost: 'Break-even ad cost per order', orders_to_cover_fixed: 'Orders to cover fixed costs',
  expected_pct: 'Expected rate of version B', absolute_mde_pp: 'Smallest difference to detect', n_per_arm: 'Sample size per version', n_total: 'Total sample size', days: 'Test duration',
  a_pct: 'Conversion rate A', b_pct: 'Conversion rate B', delta_pp: 'Difference, B minus A', relative_lift_pct: 'Relative lift', z: 'z-score', p_value: 'p-value',
  ci_low_pp: 'Confidence interval, low', ci_high_pp: 'Confidence interval, high', decision: 'Reading',
};

/** The 2 to 4 numbers shown first. The widget takes the first four that the result contains. */
const HEADLINE = {
  calculate_google_ads_budget: ['monthly_ad_spend', 'daily_ad_spend', 'paid_cac', 'break_even_cpc', 'clicks'],
  calculate_cac: ['max_paid_cac', 'max_cpl', 'max_cpc', 'actual_paid_cac', 'first_order_limit', 'contribution_12m'],
  calculate_ltv: ['ltv_profit', 'ltv_cac_ratio', 'payback_months', 'max_paid_cac', 'lifetime_revenue', 'horizon_years'],
  calculate_break_even_roas: ['break_even_roas', 'target_roas', 'contribution', 'actual_roas', 'break_even_cpa'],
  calculate_ad_metrics: ['cpm', 'cost', 'impressions', 'lower_cpa', 'a.cpa', 'b.cpa'],
  calculate_shopify_profit: ['profit_per_order', 'monthly_profit', 'break_even_roas', 'actual_roas'],
  calculate_ab_test: ['n_per_arm', 'n_total', 'days', 'decision', 'delta_pp', 'p_value', 'relative_lift_pct', 'expected_pct'],
};

const FORMULAS = {
  calculate_google_ads_budget: [
    'Leads = customers ÷ close rate',
    'Clicks = leads ÷ conversion rate',
    'Monthly ad spend = clicks × cost per click',
    'Daily ad spend = monthly ad spend ÷ 30.4 days',
    'Paid CAC = monthly ad spend ÷ customers',
    'Cost per customer with fee = (monthly ad spend + management fee) ÷ customers',
    'Profit after ads = customers × contribution per customer − management fee − monthly ad spend',
    'Break-even click price = (customers × contribution per customer − management fee) ÷ clicks',
    'Forecast for a given budget: clicks = budget ÷ cost per click, leads = clicks × conversion rate, customers = leads × close rate',
  ],
  calculate_cac: [
    'Contribution per order = order value × (gross margin − fees and returns) − shipping',
    'Contribution in 12 months = contribution per order × purchases in 12 months',
    'Most you can pay per customer = contribution in 12 months × share spent on ads (not below 0)',
    'First-order limit = contribution per order × share spent on ads (not below 0)',
    'Most you can pay per lead = limit per customer × close rate',
    'Most you can pay per click = limit per lead × conversion rate',
    'Budget limit = customers × limit per customer',
    'Actual paid CAC = actual ad spend ÷ actual new customers',
  ],
  calculate_ltv: [
    'Yearly churn = annual churn, or 1 − (1 − monthly churn)^12',
    'Lifetime in years = 1 ÷ yearly churn, counted as 5 years at most',
    'Annual revenue = order value × purchases per year',
    'Annual contribution = annual revenue × margin',
    'Lifetime value (contribution) = annual contribution × lifetime in years',
    'Most you can pay per customer = lifetime value × share spent on ads',
    'LTV to CAC = lifetime value ÷ ad cost per new customer',
    'Payback in months = 12 × ad cost per new customer ÷ annual contribution',
  ],
  calculate_break_even_roas: [
    'Contribution per order = order value − product cost − fulfilment − order value × (payment fee rate + other variable costs) − fixed payment fee − other cost',
    'Contribution margin = contribution ÷ order value',
    'Break-even ROAS = order value ÷ contribution',
    'Target ROAS = 1 ÷ (contribution margin − target profit margin)',
    'Break-even CPA = contribution per order',
    'Target CPA = (contribution margin − target profit margin) × order value',
    'Actual ROAS = ad sales ÷ ad spend',
    'Profit after ads = ad sales × contribution margin − ad spend',
  ],
  calculate_ad_metrics: [
    'CPM = 1,000 × cost ÷ impressions',
    'Cost = CPM × impressions ÷ 1,000',
    'Impressions = 1,000 × cost ÷ CPM',
    'Comparison: CTR = clicks ÷ impressions, CPC = cost ÷ clicks, conversion rate = conversions ÷ clicks, CPA = cost ÷ conversions',
  ],
  calculate_shopify_profit: [
    'Payment fee = order value × payment fee rate + fixed payment fee',
    'Refund cost = order value × refund rate',
    'Contribution before ads = order value − product cost − fulfilment − payment fee − refund cost − other cost',
    'Profit per order = contribution − ad cost per order',
    'Monthly profit = profit per order × orders per month − fixed monthly costs',
    'Break-even ROAS = order value ÷ contribution',
    'Actual ROAS = order value ÷ ad cost per order',
    'Orders to cover fixed costs = fixed monthly costs ÷ profit per order, rounded up',
  ],
  calculate_ab_test: [
    'Plan: expected rate of B = baseline × (1 + relative lift)',
    'Plan: sample size per version = ((z for confidence × √(2 × p × (1 − p)) + z for power × √(p1 × (1 − p1) + p2 × (1 − p2))) ÷ (p2 − p1))², rounded up; p is the mean of the two rates',
    'Plan: days = total sample size ÷ visitors per day, rounded up',
    'Evaluate: rate = conversions ÷ visitors for each version; difference = B − A',
    'Evaluate: p-value from a two-sided pooled z-test of two proportions',
    'Evaluate: confidence interval = difference ± z × √(a × (1 − a) ÷ visitors A + b × (1 − b) ÷ visitors B)',
    'Evaluate: with fewer than 5 conversions or 5 non-conversions in a version no p-value is given',
  ],
};

const field = (f) => ({
  kind: f.kind, label: f.label, description: f.description,
  ...(f.required ? { required: true } : {}), ...(f.positive ? { positive: true } : {}),
  ...(f.min !== undefined ? { min: f.min } : {}), ...(f.max !== undefined ? { max: f.max } : {}),
  ...(f.default !== undefined ? { default: f.default } : {}), ...(f.values ? { values: [...f.values] } : {}),
  ...(f.fields ? { fields: fieldTable(f.fields) } : {}),
});
const fieldTable = (fields) => Object.fromEntries(Object.entries(fields).map(([name, f]) => [name, field(f)]));

/** Static data inlined into the widget HTML. Contains no user data. */
export function buildCatalog() {
  return {
    formula_version: FORMULA_VERSION,
    catalog_url: CATALOG_URL,
    labels: LABELS,
    calculators: Object.fromEntries(tools.map((t) => [t.name, {
      id: t.id, title: t.title, url: t.url,
      ...(t.modes ? { modeField: t.modeField, modes: Object.fromEntries(Object.entries(t.modes).map(([m, f]) => [m, fieldTable(f)])) } : { fields: fieldTable(t.fields) }),
      units: t.units, headline: HEADLINE[t.name], formula: FORMULAS[t.name],
    }])),
    flows: FLOWS,
  };
}
