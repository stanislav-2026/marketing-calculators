# Limits and assumptions

What each calculator does not cover. Every result also lists its assumptions in the `assumptions` array.

| Calculator | Limits |
|---|---|
| Google Ads budget | Conversion rate, close rate and click price are assumed constant at any volume. A month is 30.4 days. Leads, clicks and customers are continuous forecasts, not rounded plans. It does not predict what an ad platform will deliver. |
| Customer acquisition cost | The limit uses contribution from the first 12 months, not the whole customer lifetime. Paid CAC is the media spend of one channel; company-wide CAC includes other sales and marketing costs. The tax estimate is one flat rate applied to a positive result and is not tax advice. |
| Customer lifetime value | Lifetime is 1 ÷ yearly churn, capped at 5 years. Order value, frequency and margin are assumed constant every year. Nothing is discounted. Monthly churn is converted to a yearly rate, which gives a higher value than "monthly contribution ÷ monthly churn" ([example](formulas.md#yearly-or-monthly-churn-check-which-one-you-have)). Payback is acquisition cost ÷ monthly contribution. |
| Break-even ROAS | Fixed costs such as rent, salaries and subscriptions are excluded. Ad sales and ad spend must cover the same period and attribution basis. |
| CPM, CPC and CTR | CPM is the price of 1,000 impressions, not of 1,000 people reached. The platform comparison is descriptive: it is not a significance test, and both platforms must use the same conversion type, period and currency. |
| Shopify profit | Ad cost per order and ROAS are blended over all orders of the store. Refunds are a share of order value and assume the product cost is not recovered. Sales tax is excluded. The calculator reads no store data. |
| A/B test | Two versions, a 50/50 split, a binary outcome, each user counted once and independent. One comparison checked once: several variants, several metrics or early stopping need a correction that is not applied. Fewer than 5 conversions or non-conversions in a group gives no p-value. A result without a proven difference does not prove the versions are equal. |

## For all seven

- One currency per calculation. Nothing is converted.
- Input ranges: money, counts and plain numbers are from 0 to 1 trillion unless a field says otherwise; percentages are 0 to 100. A few fields must be above zero (for example order value and the rates used as divisors).
- Unknown fields are rejected, so a typo in a field name is an error and not a silently ignored value.
- Numbers are IEEE 754 doubles. Results are exact to about 14 significant digits, which is far more than money needs but is not arbitrary-precision decimal arithmetic.
- The calculators are arithmetic on the numbers you provide. They are not financial, tax or legal advice and they do not promise business results.
