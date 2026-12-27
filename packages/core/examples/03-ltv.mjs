// What is a customer worth over time, and does the acquisition cost pay back?
import { calculateLtv } from '@staspirogov/marketing-calculators';

const result = calculateLtv({
  currency: 'USD',
  order_value: 120,
  orders_per_year: 4,
  margin_pct: 45,
  annual_churn_pct: 40,   // 40% of customers stop buying each year
  paid_cac: 135,          // ad cost per new customer
});

const { horizon_years, lifetime_revenue, ltv_profit, ltv_cac_ratio, payback_months } = result.metrics;
console.log({ horizon_years, lifetime_revenue, ltv_profit, ltv_cac_ratio, payback_months });
