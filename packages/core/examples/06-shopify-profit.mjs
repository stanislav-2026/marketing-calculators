// What is left per order and per month after product cost, fees, refunds, ads and fixed costs?
import { calculateShopifyProfit } from '@staspirogov/marketing-calculators';

const result = calculateShopifyProfit({
  currency: 'USD',
  order_value: 80,
  product_cost: 28,
  fulfilment: 8,
  payment_pct: 2.9,
  fixed_payment_fee: 0.3,
  refund_pct: 5,
  other_cost: 2,
  ad_cost_per_order: 18,
  orders_per_month: 300,
  fixed_monthly: 150,
});

const { contribution, profit_per_order, monthly_profit, break_even_roas, actual_roas, orders_to_cover_fixed } = result.metrics;
console.log({ contribution, profit_per_order, monthly_profit, break_even_roas, actual_roas, orders_to_cover_fixed });
