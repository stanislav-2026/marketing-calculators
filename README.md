# Marketing Calculators

Free marketing calculators that show their work: the formula, the units and the assumptions behind every number.

**[Open the calculators](https://staspirogov.pro/tools/)** · [Google Sheets template](https://docs.google.com/spreadsheets/d/1hkmSx0pzNXiUOwVi4bV15puzT4fIjieDJ3Bl1KFi5D4/copy) · [Use with an AI assistant](#use-it-with-an-ai-assistant) · [Use in code](#use-it-in-code) · [Formulas](docs/formulas.md)

![CI](https://github.com/stanislav-2026/marketing-calculators/actions/workflows/ci.yml/badge.svg)

## What you can work out

| Question | Calculator |
|---|---|
| How much should I spend on Google Ads to get 10 customers a month? | [Google Ads budget](https://staspirogov.pro/tools/google-ads-budget-calculator/) |
| What is the most I can pay for a new customer, a lead or a click? | [Customer acquisition cost](https://staspirogov.pro/tools/customer-acquisition-cost-calculator/) |
| What is a customer worth over time? | [Customer lifetime value](https://staspirogov.pro/tools/customer-lifetime-value-calculator/) |
| At what ROAS do my ads stop losing money? | [Break-even ROAS](https://staspirogov.pro/tools/break-even-roas-calculator/) |
| Which of two ad platforms is cheaper once conversions are counted? | [CPM, CPC and CTR](https://staspirogov.pro/tools/cpm-calculator/) |
| What does my store earn per order after ads and refunds? | [Shopify profit](https://staspirogov.pro/tools/shopify-profit-calculator/) |
| How many visitors does my A/B test need, and is the result real? | [A/B test](https://staspirogov.pro/tools/ab-test-calculator/) |

The web versions need no account, and the numbers you type stay in your browser.

## Example

An order is worth $80. The product costs $32, fulfilment $8, payment fees are 3% and other variable costs 5%. Ads cost $1,000 and brought $3,000 in sales.

| Result | Value |
|---|---|
| Contribution per order | $33.60 |
| Break-even ROAS | 2.38 |
| Actual ROAS | 3.00 |
| Profit after ads | $260 |

The ads make money, because 3.00 is above 2.38. Fixed costs such as rent and salaries are not included, and the calculator says so next to the result.

## Use it with an AI assistant

The hosted MCP server lets an assistant call the calculators instead of doing the arithmetic itself. It needs no key.

```text
https://mcp.staspirogov.pro/mcp
```

**Claude Code**

```bash
claude mcp add --transport http marketing-calculators https://mcp.staspirogov.pro/mcp
```

**Claude and other clients:** add the address above as a custom remote connector. Menu names differ between clients, see [the connector guide](docs/claude-connector.md).

Then ask: *"My average order is $80, product cost $32, shipping $8. What ROAS do I need to break even?"*

The hosted server receives the numbers your assistant sends. To keep them on your computer, [run the server locally](docs/claude-connector.md#2-local-connection-stdio).

## Use it in code

TypeScript, ES modules, no runtime dependencies. Works in Node.js 20 or later and in the browser.

```bash
git clone https://github.com/stanislav-2026/marketing-calculators.git
cd marketing-calculators/packages/core && npm ci && npm run build
cd /path/to/your-project && npm install /path/to/marketing-calculators/packages/core
```

```js
import { calculateBreakEvenRoas } from '@staspirogov/marketing-calculators';

const result = calculateBreakEvenRoas({
  currency: 'USD',
  order_value: 80,
  product_cost: 32,
  fulfilment: 8,
  payment_pct: 3,
  other_variable_pct: 5,
  ad_sales: 3000,
  ad_spend: 1000,
});

if (result.ok) {
  console.log(result.metrics.break_even_roas); // 2.3809523809524
  console.log(result.assumptions);
}
```

Bad input returns an error code and the name of the field. You never get `NaN` or a guessed number.

- [All functions, inputs and results](packages/core/README.md)
- [JSON Schemas](schemas/schemas.json)
- [Runnable examples](packages/core/examples)
- [Source of the hosted MCP server and its result card](packages/chatgpt-app)

## Can I trust the numbers?

- Every formula is written out in [docs/formulas.md](docs/formulas.md).
- With monthly churn, LTV comes out higher than in many spreadsheets: $1,044 against $800 in [this example](docs/formulas.md#yearly-or-monthly-churn-check-which-one-you-have).
- What each calculator leaves out is listed in [docs/limits.md](docs/limits.md).
- [47 acceptance cases](acceptance) check the results. You can run them against your own implementation.
- `formula_version` changes when the same input would give a different result.

Calculators do arithmetic on the numbers you provide. They do not predict what an ad platform will deliver, and they are not financial, tax or legal advice.

## Contributing

Found a wrong number? [Open an issue](https://github.com/stanislav-2026/marketing-calculators/issues) with the input, the result and what you expected. Please use made-up numbers. Code changes: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Author

Built by [Stanislav Pirogov](https://staspirogov.pro/about/), a performance marketer since 2013. If you want a second pair of eyes on your ad economics, [get in touch](https://staspirogov.pro/).

## License

[MIT](LICENSE)
