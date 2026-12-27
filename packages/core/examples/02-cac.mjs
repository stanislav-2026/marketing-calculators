// What is the most this business can pay in ads for a customer, a lead and a click?
import { calculateCac } from '@staspirogov/marketing-calculators';

const result = calculateCac({
  currency: 'USD',
  order_value: 1000,
  gross_margin_pct: 40,
  orders_12m: 1.5,          // purchases per new customer in the first 12 months
  ad_share_pct: 30,         // share of contribution the business will spend on ads
  close_rate_pct: 20,
  conversion_rate_pct: 3,
  customers: 20,            // new customers wanted per month
});

const { contribution_12m, max_paid_cac, first_order_limit, max_cpl, max_cpc, budget_limit, profit_after_marketing } = result.metrics;
console.log({ contribution_12m, max_paid_cac, first_order_limit, max_cpl, max_cpc, budget_limit, profit_after_marketing });
