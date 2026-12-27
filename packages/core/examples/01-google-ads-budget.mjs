// How much Google Ads budget do 10 new customers a month take?
import { calculateGoogleAdsBudget } from '@staspirogov/marketing-calculators';

const result = calculateGoogleAdsBudget({
  currency: 'USD',
  customers: 10,                   // new customers wanted per month
  close_rate_pct: 20,              // 20% of leads become customers
  conversion_rate_pct: 5,          // 5% of clicks become leads
  cpc: 4,                          // average cost per click
  contribution_per_customer: 900,  // margin one customer brings before ads
  available_ad_spend: 2000,        // optional: what would $2,000 bring?
});

const { leads, clicks, monthly_ad_spend, paid_cac, profit_after_ads, break_even_cpc, forecast_customers } = result.metrics;
console.log({ leads, clicks, monthly_ad_spend, paid_cac, profit_after_ads, break_even_cpc, forecast_customers });
