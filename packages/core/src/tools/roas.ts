import { type Tool, InputError, currencyField, money, rate, has, pct } from '../engine.ts';

export const roas: Tool = {
  name: 'calculate_break_even_roas', id: 'ROAS', title: 'ROAS & Break-Even ROAS Calculator', url: 'https://staspirogov.pro/tools/break-even-roas-calculator/',
  summary: 'Finds contribution per order, break-even ROAS, the target ROAS for a wanted profit margin and, when ad sales and ad spend are given, the actual ROAS and profit after ads.',
  fields: {
    currency: currencyField,
    order_value: money('average order value', 'Average order value before sales tax.', { required: true, positive: true }),
    product_cost: money('product cost', 'Product cost per order.', { required: true }),
    fulfilment: money('fulfilment cost', 'Shipping and packaging the business pays per order.', { default: 0 }),
    payment_pct: rate('payment fee rate', 'Percentage part of the payment fee.', { default: 0 }),
    other_variable_pct: rate('other variable costs', 'Other costs that grow with order value, such as returns or marketplace fees.', { default: 0 }),
    fixed_payment_fee: money('fixed payment fee', 'Fixed part of the payment fee per order.', { default: 0 }),
    other_cost: money('other cost per order', 'Other fixed cost per order.', { default: 0 }),
    target_profit_pct: rate('target profit margin', 'Profit to keep after ads as a share of order value.'),
    actual_margin_pct: rate('actual contribution margin', 'Use this known contribution margin for the actual block instead of the calculated one.', { positive: true }),
    ad_sales: money('ad sales', 'Revenue attributed to ads for the period. Use together with ad_spend.'),
    ad_spend: money('ad spend', 'Ad spend for the same period and attribution basis. Use together with ad_sales.'),
  },
  units: { contribution: 'currency per order', contribution_margin_pct: 'percent of order value', break_even_roas: 'ratio (2.5 means 250%)', target_roas: 'ratio', break_even_cpa: 'currency per order',
    target_cpa: 'currency per order', actual_roas: 'ratio', profit_after_ads: 'currency for the period, before fixed costs', margin_source: 'calculated | input' },
  run(v, out) {
    if (has(v.ad_sales) !== has(v.ad_spend)) throw new InputError('MISSING_FIELD', 'Enter both ad sales and ad spend.', has(v.ad_sales) ? 'ad_spend' : 'ad_sales');
    const A = v.order_value;
    const C = A - v.product_cost - v.fulfilment - A * (pct(v.payment_pct) + pct(v.other_variable_pct)) - v.fixed_payment_fee - v.other_cost;
    const m = C / A, positive = C > 1e-9;
    out.set({ contribution: Math.abs(C) < 1e-9 ? 0 : C, contribution_margin_pct: Math.abs(m) < 1e-11 ? 0 : m * 100, break_even_roas: positive ? 1 / m : null, break_even_cpa: positive ? C : null });
    if (!positive) out.warn('NON_POSITIVE_CONTRIBUTION', 'Each order loses money before any advertising. No ROAS can make it profitable: change the price or the costs first.');
    if (has(v.target_profit_pct)) {
      const left = m - pct(v.target_profit_pct), ok = positive && left > 1e-11;
      out.set({ target_roas: ok ? 1 / left : null, target_cpa: ok ? left * A : null });
      if (positive && !ok) out.warn('UNREACHABLE_TARGET', 'The profit target is not lower than the contribution margin, so no ROAS reaches it. Lower the target or raise the margin.');
    }
    if (has(v.ad_sales)) {
      const margin = has(v.actual_margin_pct) ? pct(v.actual_margin_pct) : m;
      out.set({ actual_roas: v.ad_spend > 0 ? v.ad_sales / v.ad_spend : null, profit_after_ads: v.ad_sales * margin - v.ad_spend, margin_source: has(v.actual_margin_pct) ? 'input' : 'calculated' });
      if (v.ad_spend === 0) out.warn('ZERO_AD_SPEND', 'With no ad spend the actual ROAS is not defined.');
    }
    out.assume('Fixed costs such as rent, salaries and app subscriptions are excluded.', 'ROAS is a ratio: 2.5 means $2.50 of sales per $1 of ads.',
      'Ad sales and ad spend must cover the same period and attribution basis.');
  },
};
