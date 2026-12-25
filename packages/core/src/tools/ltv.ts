import { type Tool, InputError, currencyField, money, rate, num, has, pct } from '../engine.ts';

export const MAX_YEARS = 5;

export const ltv: Tool = {
  name: 'calculate_ltv', id: 'LTV', title: 'Customer Lifetime Value Calculator', url: 'https://staspirogov.pro/tools/customer-lifetime-value-calculator/',
  summary: 'Estimates customer lifetime value in revenue and in contribution from order value, purchase frequency, margin and yearly churn, with the LTV to CAC ratio and payback time.',
  fields: {
    currency: currencyField,
    order_value: money('average order value', 'Average order value before sales tax.', { required: true, positive: true }),
    orders_per_year: num('purchases per year', 'Average purchases per customer per year.', { required: true, positive: true }),
    margin_pct: rate('margin', 'Contribution margin before advertising.', { required: true }),
    annual_churn_pct: rate('annual churn', 'Share of customers who stop buying each year. Give either this or monthly_churn_pct.'),
    monthly_churn_pct: rate('monthly churn', 'Share of customers who leave each month. Converted to a yearly rate as 1 − (1 − m)^12.'),
    paid_cac: money('ad cost per new customer', 'What the business pays in ads for one new customer.'),
    ad_share_pct: rate('share of contribution spent on ads', 'Share of lifetime contribution the business is ready to spend on acquisition.'),
  },
  units: { annual_churn_pct: 'percent per year', annual_revenue: 'currency per customer per year', annual_contribution: 'currency per customer per year', horizon_years: 'years',
    lifetime_revenue: 'currency per customer, over the horizon', ltv_profit: 'currency per customer, over the horizon', max_paid_cac: 'currency per customer',
    ltv_cac_ratio: 'ratio', payback_months: 'months', net_after_cac: 'currency per customer, over the horizon' },
  run(v, out) {
    if (has(v.annual_churn_pct) === has(v.monthly_churn_pct)) {
      throw new InputError('MISSING_FIELD', has(v.annual_churn_pct) ? 'Give either the annual churn or the monthly churn, not both.' : 'Enter annual churn.', 'annual_churn_pct');
    }
    const churn = has(v.annual_churn_pct) ? pct(v.annual_churn_pct) : 1 - (1 - pct(v.monthly_churn_pct)) ** 12;
    const raw = churn > 0 ? 1 / churn : Infinity, years = Math.min(MAX_YEARS, raw);
    const revenue = v.order_value * v.orders_per_year, contribution = revenue * pct(v.margin_pct), value = contribution * years;
    out.set({ annual_churn_pct: churn * 100, annual_revenue: revenue, annual_contribution: contribution, horizon_years: years, lifetime_revenue: revenue * years, ltv_profit: value });
    if (raw > MAX_YEARS) out.warn('HORIZON_CAPPED', `Lifetime is counted as ${MAX_YEARS} years at most. With this churn the formula gives a longer life, which nobody can promise.`);
    if (has(v.ad_share_pct)) out.set({ max_paid_cac: value * pct(v.ad_share_pct) });
    if (has(v.paid_cac)) {
      const cacv = v.paid_cac;
      if (cacv === 0) { out.set({ ltv_cac_ratio: null, payback_months: 0, net_after_cac: value }); out.warn('ZERO_CAC', 'With no acquisition cost the LTV to CAC ratio is not defined.'); }
      else {
        const payback = contribution > 0 ? 12 * cacv / contribution : null;
        out.set({ ltv_cac_ratio: value / cacv, payback_months: payback, net_after_cac: value - cacv });
        if (payback === null) out.warn('NO_PAYBACK', 'With no contribution per year the acquisition cost never pays back.');
        else if (payback > years * 12 + 1e-9) out.warn('PAYBACK_BEYOND_HORIZON', 'The acquisition cost pays back later than the customer is expected to stay, so each customer loses money.');
      }
    }
    out.assume(`Lifetime in years is 1 ÷ yearly churn, limited to ${MAX_YEARS} years.`, 'Order value, frequency and margin are assumed to stay the same every year. Nothing is discounted.',
      'Lifetime revenue is not profit: compare ad costs with lifetime contribution only.', 'Payback is simple: acquisition cost ÷ monthly contribution.');
  },
};
