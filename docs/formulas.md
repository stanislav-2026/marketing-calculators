# Formulas

This guide describes what each of the seven calculators computes in formula version 1.0.0. The code in `packages/core/src/tools/` is the reference; if this text and the code disagree, the code is right and the text is a bug to report.

Conventions used below:

- Percent inputs (fields ending in `_pct`) are on a 0 to 100 scale. In the formulas they are already divided by 100.
- Money is in major units of one currency. Nothing is converted between currencies.
- A metric that cannot be calculated is `null` and comes with a warning code.
- Results are not rounded. See [Rounding](#rounding).

Limits and assumptions of every calculator are collected in [limits.md](limits.md).

## Google Ads budget: `calculate_google_ads_budget`

Works back from a monthly target of new customers `N`.

```
leads            = N / close_rate
clicks           = leads / conversion_rate
monthly_ad_spend = clicks × cpc
daily_ad_spend   = monthly_ad_spend / 30.4
cpl              = monthly_ad_spend / leads
paid_cac         = monthly_ad_spend / N
cost_per_customer_with_fee = (monthly_ad_spend + monthly_fee) / N
total_monthly_cost         = monthly_ad_spend + monthly_fee
```

With `contribution_per_customer`:

```
pool             = N × contribution_per_customer − monthly_fee
profit_after_ads = pool − monthly_ad_spend
break_even_cpc   = pool / clicks          (null when pool ≤ 0, warning FEE_NOT_COVERED)
```

`LOSS_AFTER_ADS` is raised when the pool is positive but smaller than the ad spend.

With `available_ad_spend` (reverse forecast):

```
forecast_clicks    = available_ad_spend / cpc     (null when cpc = 0, warning ZERO_CPC)
forecast_leads     = forecast_clicks × conversion_rate
forecast_customers = forecast_leads × close_rate
forecast_daily_ad_spend = available_ad_spend / 30.4
```

A close rate or conversion rate of 0 is an error (`ZERO_RATE`).

## Customer acquisition cost: `calculate_cac`

```
contribution_per_order = order_value × (gross_margin − fees_returns) − shipping
contribution_12m       = contribution_per_order × orders_12m
max_paid_cac           = max(0, contribution_12m × ad_share)
first_order_limit      = max(0, contribution_per_order × ad_share)
max_cpl                = max_paid_cac × close_rate          (when close_rate_pct is given)
max_cpc                = max_cpl × conversion_rate          (when both rates are given)
```

`NON_POSITIVE_CONTRIBUTION` is raised when the contribution per order is zero or negative.

With `customers` (`N`, new customers wanted per month):

```
leads_needed           = N / close_rate
clicks_needed          = leads_needed / conversion_rate
budget_limit           = N × max_paid_cac
max_cac_with_fee       = max_paid_cac + monthly_fee / N
profit_after_marketing = N × contribution_12m − budget_limit − monthly_fee
profit_after_tax       = profit_after_marketing × (1 − income_tax)   (tax applies to a positive result only)
```

With `actual_spend` and `actual_new_customers` (both or neither):

```
actual_paid_cac     = actual_spend / actual_new_customers
actual_cac_with_fee = actual_paid_cac + monthly_fee / actual_new_customers
actual_zone = safe   if actual_paid_cac ≤ first_order_limit
              max    if ≤ max_paid_cac
              over   if ≤ contribution_12m
              loss   otherwise
```

With zero actual new customers the three actual metrics are `null` (`NO_NEW_CUSTOMERS`).

## Customer lifetime value: `calculate_ltv`

Give exactly one of `annual_churn_pct` or `monthly_churn_pct`.

```
annual_churn        = annual_churn_pct, or 1 − (1 − monthly_churn)^12
horizon_years       = min(5, 1 / annual_churn)       (warning HORIZON_CAPPED when the cap applies)
annual_revenue      = order_value × orders_per_year
annual_contribution = annual_revenue × margin
lifetime_revenue    = annual_revenue × horizon_years
ltv_profit          = annual_contribution × horizon_years
max_paid_cac        = ltv_profit × ad_share                 (when ad_share_pct is given)
```

With `paid_cac`:

```
ltv_cac_ratio  = ltv_profit / paid_cac                 (null when paid_cac = 0, warning ZERO_CAC)
payback_months = 12 × paid_cac / annual_contribution   (null when contribution is 0, warning NO_PAYBACK)
net_after_cac  = ltv_profit − paid_cac
```

`PAYBACK_BEYOND_HORIZON` is raised when payback takes longer than the horizon.

### Yearly or monthly churn: check which one you have

Monthly churn is converted to a yearly rate first. Many spreadsheets use the shorter formula "monthly contribution ÷ monthly churn", and the two do not agree. For a $100 order placed 12 times a year at a 40% margin, with 5% monthly churn:

| Method | Calculation | Lifetime value |
|---|---|---|
| Common monthly formula | $40 a month ÷ 5% | $800 |
| `calculate_ltv` | yearly churn 1 − 0.95^12 = 45.96%; $480 a year ÷ 45.96% | $1,044 |

The result here is 31% higher. The function counts in whole years: a customer lost during the year still brings the full year's contribution. The monthly formula counts each month separately. For subscriptions and other monthly purchases the monthly figure is the more cautious one, so use it when you set a limit on acquisition cost.

## Break-even ROAS: `calculate_break_even_roas`

```
contribution = order_value − product_cost − fulfilment
               − order_value × (payment + other_variable)
               − fixed_payment_fee − other_cost
contribution_margin = contribution / order_value
break_even_roas = 1 / contribution_margin        (= order_value / contribution)
break_even_cpa  = contribution
```

When the contribution is zero or negative, `break_even_roas` and `break_even_cpa` are `null` (`NON_POSITIVE_CONTRIBUTION`).

With `target_profit_pct`:

```
target_roas = 1 / (contribution_margin − target_profit)
target_cpa  = (contribution_margin − target_profit) × order_value
```

Both are `null` with `UNREACHABLE_TARGET` when the target is not lower than the contribution margin.

With `ad_sales` and `ad_spend` (both or neither):

```
actual_roas      = ad_sales / ad_spend           (null when ad_spend = 0, warning ZERO_AD_SPEND)
profit_after_ads = ad_sales × margin − ad_spend
```

`margin` is the calculated contribution margin, or `actual_margin_pct` when it is given (`margin_source` says which).

ROAS is returned as a ratio: 2.5 means 250%.

## CPM, CPC and CTR: `calculate_ad_metrics`

Four mutually exclusive modes, chosen with `mode`.

```
mode cpm          cpm         = 1000 × cost / impressions     (impressions = 0 is an error, ZERO_DENOMINATOR)
mode cost         cost        = cpm × impressions / 1000
mode impressions  impressions = 1000 × cost / cpm             (cpm = 0 is an error, ZERO_DENOMINATOR)
```

Mode `compare` takes totals for platforms `a` and `b` and returns for each:

```
cpm     = 1000 × cost / impressions
ctr_pct = 100 × clicks / impressions
cpc     = cost / clicks
cvr_pct = 100 × conversions / clicks
cpa     = cost / conversions
```

A ratio with a zero denominator is `null` (`INSUFFICIENT_DATA`). `lower_cpa` is `a`, `b`, `tie`, or `null` when either CPA is missing. More clicks than impressions is an error (`INVALID_COUNT`). More conversions than clicks is allowed and raises `CONVERSIONS_EXCEED_CLICKS`.

## Shopify profit: `calculate_shopify_profit`

```
payment_fee  = order_value × payment + fixed_payment_fee
refund_cost  = order_value × refund
gross_profit = order_value − product_cost
gross_margin_pct = 100 × gross_profit / order_value
markup_pct       = 100 × gross_profit / product_cost          (null when product_cost = 0)
contribution     = order_value − product_cost − fulfilment − payment_fee − refund_cost − other_cost
profit_per_order = contribution − ad_cost_per_order
margin_after_ads_pct = 100 × profit_per_order / order_value
monthly_profit   = profit_per_order × orders_per_month − fixed_monthly
break_even_ad_cost = contribution                              (null when contribution ≤ 0)
break_even_roas    = order_value / contribution                (null when contribution ≤ 0)
actual_roas        = order_value / ad_cost_per_order           (null when ad cost is 0, warning ZERO_AD_SPEND)
orders_to_cover_fixed = ceil(fixed_monthly / profit_per_order) (0 when there are no fixed costs;
                                                                null with NO_FIXED_COST_COVER when profit per order ≤ 0)
```

## A/B test: `calculate_ab_test`

Two mutually exclusive modes. `z(q)` is the inverse standard normal CDF, `α = 1 − confidence`.

Mode `plan`, sample size for a two-sided test of two proportions with a 50/50 split:

```
p1 = baseline,  p2 = p1 × (1 + relative_mde),  p̄ = (p1 + p2) / 2
n_per_arm = ceil( ( z(1 − α/2) × √(2 p̄ (1 − p̄)) + z(power) × √(p1(1 − p1) + p2(1 − p2)) )² / (p2 − p1)² )
n_total   = 2 × n_per_arm
days      = ceil(n_total / visitors_per_day)        (null when visitors_per_day is not given)
expected_pct = 100 × p2,  absolute_mde_pp = 100 × (p2 − p1)
```

A lift that would take `p2` to 100% or more is an error (`OUT_OF_RANGE`).

Mode `evaluate`, for visitors `n` and conversions `x` in versions A and B:

```
a = x_a / n_a,  b = x_b / n_b,  delta = b − a
relative_lift_pct = 100 × (b / a − 1)               (null when a = 0, warning ZERO_BASELINE)
pooled = (x_a + x_b) / (n_a + n_b)
z       = delta / √( pooled (1 − pooled) (1/n_a + 1/n_b) )
p_value = two-sided normal tail of |z|
interval = delta ± z(1 − α/2) × √( a(1 − a)/n_a + b(1 − b)/n_b )
decision = b or a when p_value < α (by the sign of delta), otherwise inconclusive
```

If any group has fewer than 5 conversions or fewer than 5 non-conversions, `z`, `p_value` and the interval are `null`, the decision is `insufficient_data` and `SMALL_SAMPLE` is raised.

## Rounding

- The library does not round. Intermediate values and results keep full double precision, apart from one clean-up step that removes binary floating-point noise at the 14th significant digit (33.599999999999994 becomes 33.6).
- Thresholds (for example "is the contribution positive") are compared before any formatting.
- Counts that are plans are rounded up: `n_per_arm`, `days`, `orders_to_cover_fixed`. Forecasts such as leads and clicks stay continuous.
- Round for display in your own interface: money to the currency's precision, ratios to two decimals (3.125 shown as 3.13×), half up for positive values.

## Versioning

`FORMULA_VERSION` (also returned as `formula_version` in every result) changes whenever any result changes for the same input. The package version follows semantic versioning; a change of formula results is at least a minor release and is listed in the changelog with a before and after example.
