import { type Tool, currencyField, money, rate, count, pct, div, tidy } from '../engine.ts';

export const shopify: Tool = {
  name: 'calculate_shopify_profit', id: 'SHOP', title: 'Shopify Profit Calculator', url: 'https://staspirogov.pro/tools/shopify-profit-calculator/',
  summary: 'Calculates profit per order and per month for an online store after product cost, fulfilment, payment fees, refunds, advertising and fixed monthly costs, with break-even ROAS.',
  fields: {
    currency: currencyField,
    order_value: money('average order value', 'Average order value before sales tax.', { required: true, positive: true }),
    product_cost: money('product cost', 'Product cost per order.', { required: true }),
    fulfilment: money('fulfilment cost', 'Shipping and packaging the store pays per order.', { default: 0 }),
    payment_pct: rate('payment fee rate', 'Percentage part of the payment fee, for example 2.9.', { default: 0 }),
    fixed_payment_fee: money('fixed payment fee', 'Fixed part of the payment fee per order, for example 0.30.', { default: 0 }),
    refund_pct: rate('refund rate', 'Refunds as a share of order value. Do not also subtract actual refunds elsewhere.', { default: 0 }),
    other_cost: money('other cost per order', 'Other cost per order.', { default: 0 }),
    ad_cost_per_order: money('ad cost per order', 'Ad spend divided by all orders (a blended figure).', { default: 0 }),
    orders_per_month: count('orders per month', 'Orders per month.', { required: true }),
    fixed_monthly: money('fixed monthly costs', 'Fixed monthly costs such as the Shopify plan, apps and salaries.', { default: 0 }),
  },
  units: { payment_fee: 'currency per order', refund_cost: 'currency per order', gross_profit: 'currency per order', gross_margin_pct: 'percent of order value', markup_pct: 'percent of product cost',
    contribution: 'currency per order, before ads', profit_per_order: 'currency per order, after ads', margin_after_ads_pct: 'percent of order value', monthly_profit: 'currency per month',
    break_even_ad_cost: 'currency per order', break_even_roas: 'ratio', actual_roas: 'ratio, blended over all orders', orders_to_cover_fixed: 'orders per month' },
  run(v, out) {
    const A = v.order_value, fee = A * pct(v.payment_pct) + v.fixed_payment_fee, refund = A * pct(v.refund_pct);
    const C = A - v.product_cost - v.fulfilment - fee - refund - v.other_cost, per = C - v.ad_cost_per_order, gross = A - v.product_cost;
    const markup = div(gross, v.product_cost);
    let cover: number | null;
    if (v.fixed_monthly === 0) cover = 0;
    else if (per > 1e-9) cover = Math.ceil(tidy(v.fixed_monthly / per));
    else { cover = null; out.warn('NO_FIXED_COST_COVER', 'Each order leaves nothing after ads, so no number of orders covers the fixed costs.'); }
    out.set({ payment_fee: fee, refund_cost: refund, gross_profit: gross, gross_margin_pct: gross / A * 100, markup_pct: markup === null ? null : markup * 100, contribution: C, profit_per_order: per,
      margin_after_ads_pct: per / A * 100, monthly_profit: per * v.orders_per_month - v.fixed_monthly, break_even_ad_cost: C > 1e-9 ? C : null, break_even_roas: C > 1e-9 ? A / C : null,
      actual_roas: div(A, v.ad_cost_per_order), orders_to_cover_fixed: cover });
    if (C <= 1e-9) out.warn('NON_POSITIVE_CONTRIBUTION', 'Each order loses money before any advertising. Change the price or the costs first.');
    if (v.ad_cost_per_order === 0) out.warn('ZERO_AD_SPEND', 'With no ad cost the ROAS is not defined.');
    out.assume('Ad cost per order and ROAS are blended over all orders of the store. Campaign ROAS needs revenue attributed to that campaign.',
      'Refunds are estimated as a share of order value and assume the product cost is not recovered.', 'Fixed monthly costs stay even with zero orders.', 'Sales tax is excluded.');
  },
};
