// What ROAS breaks even, what ROAS keeps a 10% profit, and is the current ROAS enough?
import { calculateBreakEvenRoas } from '@staspirogov/marketing-calculators';

const result = calculateBreakEvenRoas({
  currency: 'USD',
  order_value: 80,
  product_cost: 32,
  fulfilment: 8,
  payment_pct: 3,
  other_variable_pct: 5,
  target_profit_pct: 10,
  ad_sales: 3000,   // revenue attributed to ads for the period
  ad_spend: 1000,   // ad spend for the same period
});

const { contribution, contribution_margin_pct, break_even_roas, target_roas, actual_roas, profit_after_ads } = result.metrics;
console.log({ contribution, contribution_margin_pct, break_even_roas, target_roas, actual_roas, profit_after_ads });
