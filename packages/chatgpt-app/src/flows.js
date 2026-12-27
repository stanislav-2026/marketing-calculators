// Carrying numbers from one calculator to the next. Pure data and one function, no imports:
// the same source runs on the server and is inlined into the widget, so both apply identical rules.
// Nothing here calculates: values are copied by name, set to a fixed value or left for the user to type.

export const FLOWS = [
  {
    from: 'calculate_shopify_profit', to: 'calculate_break_even_roas',
    button: 'Calculate my target ROAS',
    copy: { currency: 'currency', order_value: 'order_value', product_cost: 'product_cost', fulfilment: 'fulfilment', payment_pct: 'payment_pct',
      fixed_payment_fee: 'fixed_payment_fee', other_variable_pct: 'refund_pct', other_cost: 'other_cost' },
    leftOut: ['ad_cost_per_order', 'fixed_monthly', 'orders_per_month'],
    ask: ['target_profit_pct'],
    note: 'Ad cost per order and fixed monthly costs are left out on purpose: break-even ROAS is counted from what an order leaves before ads, so they are not subtracted a second time. '
      + 'The refund rate goes into other variable costs. Set the profit you want to keep after ads.',
  },
  {
    from: 'calculate_ltv', to: 'calculate_cac',
    button: 'Check my CAC limit',
    copy: { currency: 'currency', order_value: 'order_value', gross_margin_pct: 'margin_pct', orders_12m: 'orders_per_year', ad_share_pct: 'ad_share_pct' },
    atLeast: { orders_12m: 1 },
    set: { shipping: 0, fees_returns_pct: 0 },
    leftOut: ['annual_churn_pct', 'monthly_churn_pct', 'paid_cac'],
    ask: ['orders_12m', 'ad_share_pct'],
    suggest: ['customers', 'close_rate_pct', 'conversion_rate_pct', 'monthly_fee'],
    note: 'Period: this step counts the first 12 months only, so value from later years is not carried over and the lifetime limit is not used as first-year income. '
      + 'Purchases per year stand in for purchases in 12 months. Shipping and fees are set to 0 because the LTV margin already includes them. '
      + 'Add the number of customers, the close rate and the conversion rate if you want to plan a budget next.',
  },
  {
    from: 'calculate_cac', to: 'calculate_google_ads_budget',
    button: 'Plan my Google Ads budget',
    copy: { currency: 'currency', customers: 'customers', close_rate_pct: 'close_rate_pct', conversion_rate_pct: 'conversion_rate_pct', monthly_fee: 'monthly_fee' },
    copyMetrics: { contribution_per_customer: 'contribution_12m' },
    needMetrics: ['max_cpc', 'leads_needed'],
    needHint: 'Add the number of customers, the close rate and the conversion rate to this calculation first.',
    keep: { max_cpc: 'max_cpc' },
    ask: ['cpc'],
    note: 'Period: contribution per customer here is what one customer brings in the first 12 months. '
      + 'The click price is not carried over: enter the price you pay now or expect to pay.',
  },
  {
    from: 'calculate_ad_metrics', fromMode: 'compare', to: 'calculate_ab_test',
    button: 'Test this difference',
    set: { mode: 'evaluate' },
    choice: {
      label: 'Metric to test',
      options: {
        ctr: { label: 'Click-through rate: clicks out of impressions', copy: { n_a: 'a.impressions', x_a: 'a.clicks', n_b: 'b.impressions', x_b: 'b.clicks' } },
        cvr: { label: 'Conversion rate: conversions out of clicks', copy: { n_a: 'a.clicks', x_a: 'a.conversions', n_b: 'b.clicks', x_b: 'b.conversions' } },
      },
    },
    confirm: 'Users were split at random between A and B, and each user is counted once.',
    refusal: 'Two platforms with different audiences are not a randomized test, so a significance test would not show that one of them causes better results. Keep the descriptive comparison.',
    leftOut: ['a.cost', 'b.cost'],
    ask: [],
    note: 'These are the totals of the two groups you confirmed were split at random, with each user counted once.',
  },
];

/** Flows that start at a calculator (and mode, when the flow is tied to one). */
export function flowsFrom(calculator, mode) {
  return FLOWS.filter((f) => f.from === calculator && (!f.fromMode || f.fromMode === mode));
}
export function findFlow(from, to) {
  return FLOWS.find((f) => f.from === from && f.to === to);
}

const read = (object, path) => path.split('.').reduce((o, key) => (o !== null && typeof o === 'object' ? o[key] : undefined), object);
const filled = (v) => v !== undefined && v !== null && v !== '';

/**
 * Builds the input of the next calculator from a finished calculation.
 * @param flow one entry of FLOWS
 * @param input arguments the source calculator was called with
 * @param result its successful result ({ ok: true, metrics })
 * @param options { choice?: string, confirmed?: boolean }
 * @returns {{ ok: true, input: object, carried: {field: string, from: string, value: unknown}[], fixed: {field: string, value: unknown}[], ask: string[], keep: object }
 *          | { ok: false, reason: string }}
 */
export function applyFlow(flow, input, result, options = {}) {
  if (!result || result.ok !== true) return { ok: false, reason: 'Fix the calculation first: there is no result to carry over.' };
  if (flow.confirm && options.confirmed !== true) return { ok: false, reason: flow.refusal };
  for (const key of flow.needMetrics ?? []) if (!filled(result.metrics[key])) return { ok: false, reason: flow.needHint };
  let copy = { ...(flow.copy ?? {}) };
  if (flow.choice) {
    const option = flow.choice.options[options.choice];
    if (!option) return { ok: false, reason: `Choose one: ${Object.values(flow.choice.options).map((o) => o.label).join('; ')}.` };
    copy = { ...copy, ...option.copy };
  }
  const next = {}, carried = [], fixed = [];
  for (const [target, source] of Object.entries(copy)) {
    const value = read(input, source);
    if (!filled(value)) continue;
    if (flow.atLeast && target in flow.atLeast && !(value >= flow.atLeast[target])) continue;
    next[target] = value; carried.push({ field: target, from: source, value });
  }
  for (const [target, metric] of Object.entries(flow.copyMetrics ?? {})) {
    const value = result.metrics[metric];
    if (filled(value)) { next[target] = value; carried.push({ field: target, from: `result.${metric}`, value }); }
  }
  for (const [target, value] of Object.entries(flow.set ?? {})) { next[target] = value; fixed.push({ field: target, value }); }
  const keep = {};
  for (const [name, metric] of Object.entries(flow.keep ?? {})) if (filled(result.metrics[metric])) keep[name] = result.metrics[metric];
  return { ok: true, input: next, carried, fixed, ask: (flow.ask ?? []).filter((field) => !filled(next[field])), keep };
}
