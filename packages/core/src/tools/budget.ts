import { type Tool, currencyField, money, rate, num, has, pct, div } from '../engine.ts';

export const DAYS_PER_MONTH = 30.4; // Google Ads bills a month as 30.4 average days

export const budget: Tool = {
  name: 'calculate_google_ads_budget', id: 'BUD', title: 'Google Ads Budget Calculator', url: 'https://staspirogov.pro/tools/google-ads-budget-calculator/',
  summary: 'Works back from a monthly target of new customers to leads, clicks and the monthly and daily Google Ads budget. Optionally forecasts what a given budget can buy.',
  fields: {
    currency: currencyField,
    customers: num('number of new customers', 'Target number of new customers per month.', { required: true, positive: true }),
    close_rate_pct: rate('close rate', 'Share of leads that become customers. For a store with no lead step use 100.', { required: true, positive: true, zeroCode: 'ZERO_RATE' }),
    conversion_rate_pct: rate('conversion rate', 'Share of ad clicks that become leads (or orders for a store).', { required: true, positive: true, zeroCode: 'ZERO_RATE' }),
    cpc: money('cost per click', 'Expected or actual average cost per click.', { required: true }),
    contribution_per_customer: money('contribution per customer', 'Contribution margin one new customer brings before advertising.'),
    monthly_fee: money('monthly management fee', 'Fixed monthly fee for managing the ads.', { default: 0 }),
    available_ad_spend: money('available ad spend', 'Optional monthly media budget for the reverse forecast.'),
  },
  units: { leads: 'leads per month', clicks: 'clicks per month', monthly_ad_spend: 'currency per month', daily_ad_spend: 'currency per day', cpl: 'currency per lead',
    paid_cac: 'currency per customer', cost_per_customer_with_fee: 'currency per customer', total_monthly_cost: 'currency per month', profit_after_ads: 'currency per month',
    break_even_cpc: 'currency per click', forecast_clicks: 'clicks per month', forecast_leads: 'leads per month', forecast_customers: 'customers per month', forecast_daily_ad_spend: 'currency per day' },
  run(v, out) {
    const r = pct(v.close_rate_pct), cv = pct(v.conversion_rate_pct), N = v.customers, F = v.monthly_fee;
    const leads = N / r, clicks = leads / cv, media = clicks * v.cpc;
    out.set({ leads, clicks, monthly_ad_spend: media, daily_ad_spend: media / DAYS_PER_MONTH, cpl: media / leads, paid_cac: media / N,
      cost_per_customer_with_fee: (media + F) / N, total_monthly_cost: media + F });
    if (has(v.contribution_per_customer)) {
      const pool = N * v.contribution_per_customer - F;
      out.set({ profit_after_ads: pool - media, break_even_cpc: pool > 0 ? pool / clicks : null });
      if (pool <= 0) out.warn('FEE_NOT_COVERED', 'The management fee alone is higher than the contribution from these customers, so even free clicks would not pay off.');
      else if (pool - media < 0) out.warn('LOSS_AFTER_ADS', 'At this click price the ads and the fee cost more than the contribution from the customers they bring.');
    }
    if (has(v.available_ad_spend)) {
      const c = div(v.available_ad_spend, v.cpc);
      out.set({ forecast_clicks: c, forecast_leads: c === null ? null : c * cv, forecast_customers: c === null ? null : c * cv * r, forecast_daily_ad_spend: v.available_ad_spend / DAYS_PER_MONTH });
      if (c === null) out.warn('ZERO_CPC', 'With a zero cost per click the number of clicks a budget buys is not defined.');
    }
    out.assume('Leads, clicks and customers are continuous forecasts, not rounded plans.', `The daily budget is the monthly budget divided by ${DAYS_PER_MONTH} days.`,
      'Conversion rate, close rate and click price are assumed to stay the same at any volume.', 'Media spend and the management fee are shown separately.');
  },
};
