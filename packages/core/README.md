# Marketing Calculators: the calculation library

Seven marketing calculators as pure functions: Google Ads budget, customer acquisition cost, customer lifetime value, break-even ROAS, CPM/CPC/CTR, Shopify profit and A/B tests.

It is the calculation module behind the web calculators at <https://staspirogov.pro/tools/>. The same input gives the same numbers on the web pages, in this library and through the MCP server in this repository.

- TypeScript, ES modules, type declarations included
- No runtime dependencies, no DOM, no network access, no telemetry, no install scripts
- One result format for all seven, with units, warnings and assumptions
- Bad input returns an error code and a field name; it never returns NaN, Infinity or a guessed number

## One-minute example

```bash
npm install @staspirogov/marketing-calculators
```

```js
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
```

Output:

```
{
  contribution: 33.6,
  contribution_margin_pct: 42,
  break_even_roas: 2.3809523809524,
  target_roas: 3.125,
  actual_roas: 3,
  profit_after_ads: 260
}
```

`break_even_roas` of 2.38 means the ads must bring $2.38 of sales per $1 spent to cover product and order costs. Results are not rounded: round them when you display them.

## The seven calculators

| Calculator | Function and tool name | Required input | Metrics it can return | Web version |
|---|---|---|---|---|
| [Google Ads Budget Calculator](https://staspirogov.pro/tools/google-ads-budget-calculator/) | `calculateGoogleAdsBudget`<br>`calculate_google_ads_budget` | `customers`, `close_rate_pct`, `conversion_rate_pct`, `cpc` | `leads`, `clicks`, `monthly_ad_spend`, `daily_ad_spend`, `cpl`, `paid_cac`, `cost_per_customer_with_fee`, `total_monthly_cost`, `profit_after_ads`, `break_even_cpc`, `forecast_clicks`, `forecast_leads`, `forecast_customers`, `forecast_daily_ad_spend` | [Try online](https://staspirogov.pro/tools/google-ads-budget-calculator/) |
| [Customer Acquisition Cost Calculator](https://staspirogov.pro/tools/customer-acquisition-cost-calculator/) | `calculateCac`<br>`calculate_cac` | `order_value`, `gross_margin_pct`, `orders_12m`, `ad_share_pct` | `contribution_per_order`, `contribution_12m`, `max_paid_cac`, `first_order_limit`, `max_cpl`, `max_cpc`, `leads_needed`, `clicks_needed`, `budget_limit`, `max_cac_with_fee`, `profit_after_marketing`, `profit_after_tax`, `actual_paid_cac`, `actual_cac_with_fee`, `actual_zone` | [Try online](https://staspirogov.pro/tools/customer-acquisition-cost-calculator/) |
| [Customer Lifetime Value Calculator](https://staspirogov.pro/tools/customer-lifetime-value-calculator/) | `calculateLtv`<br>`calculate_ltv` | `order_value`, `orders_per_year`, `margin_pct` | `annual_churn_pct`, `annual_revenue`, `annual_contribution`, `horizon_years`, `lifetime_revenue`, `ltv_profit`, `max_paid_cac`, `ltv_cac_ratio`, `payback_months`, `net_after_cac` | [Try online](https://staspirogov.pro/tools/customer-lifetime-value-calculator/) |
| [ROAS & Break-Even ROAS Calculator](https://staspirogov.pro/tools/break-even-roas-calculator/) | `calculateBreakEvenRoas`<br>`calculate_break_even_roas` | `order_value`, `product_cost` | `contribution`, `contribution_margin_pct`, `break_even_roas`, `target_roas`, `break_even_cpa`, `target_cpa`, `actual_roas`, `profit_after_ads`, `margin_source` | [Try online](https://staspirogov.pro/tools/break-even-roas-calculator/) |
| [CPM, CPC & CTR Calculator](https://staspirogov.pro/tools/cpm-calculator/) | `calculateAdMetrics`<br>`calculate_ad_metrics` | `mode` (`cpm`, `cost`, `impressions`, `compare`) and the fields of that mode | `cpm`, `cost`, `impressions`, `ctr_pct`, `cpc`, `cvr_pct`, `cpa`, `lower_cpa` | [Try online](https://staspirogov.pro/tools/cpm-calculator/) |
| [Shopify Profit Calculator](https://staspirogov.pro/tools/shopify-profit-calculator/) | `calculateShopifyProfit`<br>`calculate_shopify_profit` | `order_value`, `product_cost`, `orders_per_month` | `payment_fee`, `refund_cost`, `gross_profit`, `gross_margin_pct`, `markup_pct`, `contribution`, `profit_per_order`, `margin_after_ads_pct`, `monthly_profit`, `break_even_ad_cost`, `break_even_roas`, `actual_roas`, `orders_to_cover_fixed` | [Try online](https://staspirogov.pro/tools/shopify-profit-calculator/) |
| [A/B Test Calculator](https://staspirogov.pro/tools/ab-test-calculator/) | `calculateAbTest`<br>`calculate_ab_test` | `mode` (`plan`, `evaluate`) and the fields of that mode | `expected_pct`, `absolute_mde_pp`, `n_per_arm`, `n_total`, `days`, `a_pct`, `b_pct`, `delta_pp`, `relative_lift_pct`, `z`, `p_value`, `ci_low_pp`, `ci_high_pp`, `decision` | [Try online](https://staspirogov.pro/tools/ab-test-calculator/) |

`calculateLtv` also needs exactly one of `annual_churn_pct` or `monthly_churn_pct`.

Every function takes one plain object and returns a result object. `calculate(tool, input)` does the same by tool name. Field-by-field input descriptions with ranges and defaults are in [`schemas/schemas.json`](https://github.com/stanislav-2026/marketing-calculators/blob/main/schemas/schemas.json) and are also available at run time through `inputSchema(name)`. The formulas are written out in [docs/formulas.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/formulas.md) and the limits of each calculator in [docs/limits.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/limits.md).

## Worked examples

Each example below is a file in [`packages/core/examples`](https://github.com/stanislav-2026/marketing-calculators/blob/main/packages/core/examples). The output shown is what the file printed when this README was built.

### Google Ads budget

```js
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
```

Output:

```
{
  leads: 50,
  clicks: 1000,
  monthly_ad_spend: 4000,
  paid_cac: 400,
  profit_after_ads: 5000,
  break_even_cpc: 9,
  forecast_customers: 5
}
```

### Customer acquisition cost

```js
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
```

Output:

```
{
  contribution_12m: 600,
  max_paid_cac: 180,
  first_order_limit: 120,
  max_cpl: 36,
  max_cpc: 1.08,
  budget_limit: 3600,
  profit_after_marketing: 8400
}
```

### Customer lifetime value

```js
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
```

Output:

```
{
  horizon_years: 2.5,
  lifetime_revenue: 1200,
  ltv_profit: 540,
  ltv_cac_ratio: 4,
  payback_months: 7.5
}
```

With monthly churn the result is higher than the common "monthly contribution ÷ monthly churn" formula: $1,044 against $800 for a $100 monthly order, 40% margin and 5% churn. See [why](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/formulas.md#yearly-or-monthly-churn-check-which-one-you-have).

### CPM, CPC and CTR

```js
// CPM of a campaign, then a comparison of two ad platforms.
import { calculateAdMetrics } from '@staspirogov/marketing-calculators';

const cpm = calculateAdMetrics({ currency: 'USD', mode: 'cpm', cost: 500, impressions: 100000 });
console.log(cpm.metrics);

const compare = calculateAdMetrics({
  currency: 'USD',
  mode: 'compare',
  a: { cost: 500, impressions: 100000, clicks: 1000, conversions: 40 },
  b: { cost: 500, impressions: 40000, clicks: 800, conversions: 50 },
});
console.log(compare.metrics);
```

Output:

```
{ cpm: 5 }
{
  a: { cpm: 5, ctr_pct: 1, cpc: 0.5, cvr_pct: 4, cpa: 12.5 },
  b: { cpm: 12.5, ctr_pct: 2, cpc: 0.625, cvr_pct: 6.25, cpa: 10 },
  lower_cpa: 'b'
}
```

### Shopify profit

```js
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
```

Output:

```
{
  contribution: 35.38,
  profit_per_order: 17.38,
  monthly_profit: 5064,
  break_even_roas: 2.2611644997174,
  actual_roas: 4.4444444444444,
  orders_to_cover_fixed: 9
}
```

### A/B test

```js
// Size a test before it starts, then read a finished one.
import { calculateAbTest } from '@staspirogov/marketing-calculators';

const plan = calculateAbTest({ mode: 'plan', baseline_pct: 3, relative_mde_pct: 20, visitors_per_day: 1000 });
console.log(plan.metrics);

const finished = calculateAbTest({ mode: 'evaluate', n_a: 14000, x_a: 420, n_b: 14000, x_b: 504 });
const { a_pct, b_pct, delta_pp, relative_lift_pct, p_value, ci_low_pp, ci_high_pp, decision } = finished.metrics;
console.log({ a_pct, b_pct, delta_pp, relative_lift_pct, p_value, ci_low_pp, ci_high_pp, decision });
```

Output:

```
{
  expected_pct: 3.6,
  absolute_mde_pp: 0.6,
  n_per_arm: 13914,
  n_total: 27828,
  days: 28
}
{
  a_pct: 3,
  b_pct: 3.6,
  delta_pp: 0.6,
  relative_lift_pct: 20,
  p_value: 0.0049517856642372,
  ci_low_pp: 0.18158424760296,
  ci_high_pp: 1.018415752397,
  decision: 'b'
}
```

## Install and use

Requires Node.js 20 or later, or any bundler or browser that supports ES modules. The package is ESM only; from CommonJS use `await import('@staspirogov/marketing-calculators')`.

```bash
npm install @staspirogov/marketing-calculators
```

```js
import { calculate, calculateLtv, toolNames, inputSchema, FORMULA_VERSION } from '@staspirogov/marketing-calculators';

calculateLtv({ order_value: 120, orders_per_year: 4, margin_pct: 45, annual_churn_pct: 40 });
calculate('calculate_ltv', { order_value: 120, orders_per_year: 4, margin_pct: 45, annual_churn_pct: 40 }); // the same call by name

toolNames;                      // the seven tool names
inputSchema('calculate_ltv');   // JSON Schema (draft 2020-12) of the input
FORMULA_VERSION;                // '1.0.0'
```

The schemas are also shipped as a file: `import schemas from '@staspirogov/marketing-calculators/schemas.json' with { type: 'json' }`.

To use it from a clone instead of npm, build it with `cd packages/core && npm ci && npm run build` and install that folder by its path.

## Input rules

- **Money** is a plain number in major units (`80`, not `"$80"` and not cents). `currency` is an ISO 4217 code and defaults to `USD`. All money fields of one call use that currency; nothing is converted.
- **Percentages** are fields ending in `_pct`, on a 0 to 100 scale: `3` means 3%.
- **Counts** (impressions, clicks, visitors, conversions, orders per month) are whole numbers.
- An omitted optional field is not the same as `0`. Optional blocks of the result appear only when their inputs are given.
- Unknown fields are rejected.
- `calculate_ad_metrics` and `calculate_ab_test` have modes. Set `mode` and send only the fields of that mode.

## Result

Success:

```js
calculate('calculate_ad_metrics', { currency: 'USD', mode: 'cpm', cost: 500, impressions: 100000 })
```

```json
{
  "ok": true,
  "tool": "calculate_ad_metrics",
  "formula_version": "1.0.0",
  "currency": "USD",
  "mode": "cpm",
  "metrics": {
    "cpm": 5
  },
  "warnings": [],
  "warning_details": [],
  "assumptions": [
    "CPM is the price of 1,000 impressions, not of 1,000 people reached."
  ]
}
```

- `metrics`: unrounded numbers. A metric that cannot be calculated is `null` and has a warning.
- `warnings`: machine-readable codes. `warning_details` has the same codes with an explanation.
- `assumptions`: what the numbers take for granted.
- `formula_version`: changes whenever a result changes for the same input.
- `currency` and `mode` are echoed when they apply. Units of every metric are listed per tool under `units` in `schemas/schemas.json`.

Failure:

```js
calculate('calculate_google_ads_budget', { customers: 10, close_rate_pct: 0, conversion_rate_pct: 5, cpc: 4 })
```

```json
{
  "ok": false,
  "tool": "calculate_google_ads_budget",
  "formula_version": "1.0.0",
  "error": {
    "code": "ZERO_RATE",
    "field": "close_rate_pct",
    "message": "Close rate must be above 0%."
  }
}
```

`calculate` does not throw on bad input. Check `ok` first.

### Error codes

| Code | Meaning |
|---|---|
| `UNKNOWN_TOOL` | The tool name is not one of the seven. |
| `INVALID_INPUT` | The input (or a nested group such as `a` in a platform comparison) is not an object. |
| `UNKNOWN_FIELD` | The input has a field the calculator does not know. |
| `MISSING_FIELD` | A required field is missing, or only one field of a pair was given (for example `ad_sales` without `ad_spend`). |
| `INVALID_TYPE` | A numeric field is not a finite number. Strings such as `"80"` are not accepted. |
| `INVALID_COUNT` | A count is not a whole number, or counts contradict each other (more conversions than visitors, more clicks than impressions, no visitors). |
| `OUT_OF_RANGE` | A value is outside its allowed range, or an option is not one of the allowed values. |
| `ZERO_RATE` | A rate that is used as a divisor is 0%. |
| `ZERO_DENOMINATOR` | A quantity that is used as a divisor is 0 (impressions or CPM in the CPM formulas). |
| `INVALID_MODE` | `mode` is missing or is not one of the modes of that calculator. |
| `INVALID_CURRENCY` | `currency` is not three upper-case letters. |

Warning codes (for example `NON_POSITIVE_CONTRIBUTION`, `UNREACHABLE_TARGET`, `SMALL_SAMPLE`) are described next to the formulas in [docs/formulas.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/formulas.md).

## Rounding

The library does not round. It removes binary floating-point noise only (33.599999999999994 becomes 33.6). Planning counts such as sample size and days are rounded up because they are plans; forecasts such as leads and clicks stay continuous. Round for display in your own interface. Details: [docs/formulas.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/formulas.md#rounding).

## MCP server

[`packages/mcp`](https://github.com/stanislav-2026/marketing-calculators/blob/main/packages/mcp) exposes the same seven calculators as read-only tools for MCP clients, over stdio and Streamable HTTP. Setup for Claude Code, Claude Desktop and remote connectors: [docs/claude-connector.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/docs/claude-connector.md).

## Tests

```bash
cd packages/core && npm ci && npm run build && npm test && cd ../..
node tools/run-acceptance.mjs ../packages/core/dist/index.js actual.json
node acceptance/compare.mjs actual.json
```

The last command prints `PASS 47/47 | FAIL 0`. The 47 acceptance cases in [`acceptance/cases.json`](https://github.com/stanislav-2026/marketing-calculators/blob/main/acceptance/cases.json) are synthetic and can be used to check any other implementation of the same formulas; see [acceptance/README.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/acceptance/README.md). The unit tests also cover error codes, the schemas and 4,000 random inputs per calculator mode to make sure no result contains NaN or Infinity.

Running the tests needs Node.js 22.18 or later because they execute the TypeScript sources directly. The built package runs on Node.js 20 or later.

## Versions

Semantic versioning. `FORMULA_VERSION` is separate from the package version and changes only when a result changes. See [CHANGELOG.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/CHANGELOG.md).

## Reporting a problem

Open an issue in this repository with the function name, the exact input and the result you expected. Use made-up numbers, not figures from a real business. For security reports see [SECURITY.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/SECURITY.md). To contribute, see [CONTRIBUTING.md](https://github.com/stanislav-2026/marketing-calculators/blob/main/CONTRIBUTING.md).

## What this is not

The calculators are arithmetic on the numbers you provide. They do not predict what an ad platform will deliver and they are not financial, tax or legal advice.

## Author

Stanislav Pirogov, performance marketer since 2013. All calculators: <https://staspirogov.pro/tools/>

## License

[MIT](https://github.com/stanislav-2026/marketing-calculators/blob/main/LICENSE)
