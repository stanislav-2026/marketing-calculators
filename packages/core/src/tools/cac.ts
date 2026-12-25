import { type Tool, InputError, currencyField, money, rate, num, count, has, pct } from '../engine.ts';

export const cac: Tool = {
  name: 'calculate_cac', id: 'CAC', title: 'Customer Acquisition Cost Calculator', url: 'https://staspirogov.pro/tools/customer-acquisition-cost-calculator/',
  summary: 'Finds the most a business can pay in ads for a new customer, a lead and a click from its margin and 12-month repeat purchases, and compares it with the actual paid CAC.',
  fields: {
    currency: currencyField,
    order_value: money('average order value', 'Average order value before sales tax.', { required: true, positive: true }),
    gross_margin_pct: rate('gross margin', 'Gross margin on an order.', { required: true }),
    shipping: money('shipping cost per order', 'Shipping and packaging the business pays per order.', { default: 0 }),
    fees_returns_pct: rate('fees and returns', 'Payment fees and returns as a share of order value.', { default: 0 }),
    orders_12m: num('purchases in 12 months', 'Average number of purchases one new customer makes in the first 12 months. At least 1.', { required: true, min: 1 }),
    ad_share_pct: rate('share of contribution spent on ads', 'Share of the customer contribution the business is ready to spend on advertising.', { required: true }),
    close_rate_pct: rate('close rate', 'Share of leads that become customers.', { positive: true, zeroCode: 'ZERO_RATE' }),
    conversion_rate_pct: rate('conversion rate', 'Share of clicks that become leads.', { positive: true, zeroCode: 'ZERO_RATE' }),
    customers: num('number of new customers', 'New customers wanted per month.', { positive: true }),
    monthly_fee: money('monthly management fee', 'Monthly cost of the marketer or agency.', { default: 0 }),
    income_tax_pct: rate('income tax rate', 'Rough tax rate applied to a positive result only. A simplification, not tax advice.', { default: 0 }),
    actual_spend: money('actual ad spend', 'Actual ad spend of the channel for the period. Use together with actual_new_customers.'),
    actual_new_customers: count('actual new customers', 'New customers the channel brought in the same period. Use together with actual_spend.'),
  },
  units: { contribution_per_order: 'currency per order', contribution_12m: 'currency per customer, first 12 months', max_paid_cac: 'currency per customer', first_order_limit: 'currency per customer',
    max_cpl: 'currency per lead', max_cpc: 'currency per click', leads_needed: 'leads per month', clicks_needed: 'clicks per month', budget_limit: 'currency per month',
    max_cac_with_fee: 'currency per customer', profit_after_marketing: 'currency, 12-month cohort', profit_after_tax: 'currency, 12-month cohort',
    actual_paid_cac: 'currency per customer', actual_cac_with_fee: 'currency per customer', actual_zone: 'safe | max | over | loss' },
  run(v, out) {
    if (has(v.actual_spend) !== has(v.actual_new_customers)) {
      const missing = has(v.actual_spend) ? 'actual_new_customers' : 'actual_spend';
      throw new InputError('MISSING_FIELD', 'Enter both the actual ad spend and the actual new customers.', missing);
    }
    const a = pct(v.ad_share_pct), F = v.monthly_fee, N = v.customers;
    const C = v.order_value * (pct(v.gross_margin_pct) - pct(v.fees_returns_pct)) - v.shipping, Y = C * v.orders_12m;
    const maxCac = Math.max(0, Y * a), first = Math.max(0, C * a);
    const maxCpl = has(v.close_rate_pct) ? maxCac * pct(v.close_rate_pct) : null;
    const maxCpc = maxCpl !== null && has(v.conversion_rate_pct) ? maxCpl * pct(v.conversion_rate_pct) : null;
    out.set({ contribution_per_order: C, contribution_12m: Y, max_paid_cac: maxCac, first_order_limit: first, max_cpl: maxCpl, max_cpc: maxCpc });
    if (C <= 1e-9) out.warn('NON_POSITIVE_CONTRIBUTION', 'Each order loses money before any advertising, so there is no budget for ads. Change the price or the costs first.');
    if (has(N)) {
      const leads = has(v.close_rate_pct) ? N / pct(v.close_rate_pct) : null, media = N * maxCac, profit = N * Y - media - F;
      out.set({ leads_needed: leads, clicks_needed: leads !== null && has(v.conversion_rate_pct) ? leads / pct(v.conversion_rate_pct) : null, budget_limit: media,
        max_cac_with_fee: maxCac + F / N, profit_after_marketing: profit, profit_after_tax: profit > 0 ? profit * (1 - pct(v.income_tax_pct)) : profit });
      if (profit < 0 && C > 1e-9) out.warn('FEE_NOT_COVERED', 'At this number of customers the management fee is higher than what is left after ads.');
    }
    if (has(v.actual_spend)) {
      const n = v.actual_new_customers;
      if (n === 0) { out.set({ actual_paid_cac: null, actual_cac_with_fee: null, actual_zone: null }); out.warn('NO_NEW_CUSTOMERS', 'There are no new customers from ads in this period, so the actual CAC is not defined.'); }
      else {
        const paid = v.actual_spend / n, eps = 1e-9;
        out.set({ actual_paid_cac: paid, actual_cac_with_fee: paid + F / n,
          actual_zone: paid <= first + eps ? 'safe' : paid <= maxCac + eps ? 'max' : paid <= Y + eps ? 'over' : 'loss' });
      }
    }
    out.assume('The limit is based on contribution from the first 12 months, not on the whole customer lifetime.', 'Paid CAC covers media spend of one channel. Company-wide CAC also includes other sales and marketing costs.',
      'The management fee is counted for the month in which the customers are won.', 'The tax estimate applies one flat rate to a positive result and ignores everything else.');
  },
};
