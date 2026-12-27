# Hosted MCP server with a result card

An MCP server with the seven calculator tools of [`packages/mcp`](../mcp) plus `show_calculator`, a tool that displays a result as an interactive card (an MCP Apps UI resource).

This is the code behind the hosted server at `https://mcp.staspirogov.pro/mcp`. How to connect to it: [docs/claude-connector.md](../../docs/claude-connector.md).

## What is in the package

| Path | Purpose |
|---|---|
| `src/app.js` | The server: tool list, `show_calculator`, the widget resource and its metadata. Imports the tools from `@staspirogov/marketing-calculators-mcp` and adds to them; it does not copy them |
| `src/http.js`, `src/stdio.js` | Streamable HTTP and stdio entry points |
| `src/flows.js` | Which numbers go from one calculator to the next. Shared by the server and the widget |
| `src/compare.js` | Scenario A against scenario B: changed inputs, absolute and relative difference |
| `src/catalog.js` | Display data for the card: metric names, headline metrics, formula text |
| `widget/` | The card: one HTML document with inline CSS and JavaScript, no dependencies |
| `harness/` | Local test host that plays the chat client: sandboxed iframe, strict CSP, the host side of the bridge |
| `scripts/record-fixtures.mjs` | Records tool output for the test host |
| `test/` | `app.test.js` (server), `widget.test.js` (card in a browser) |

## Tools

Eight tools, all `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false`, `idempotentHint: true`.

- `calculate_google_ads_budget`, `calculate_cac`, `calculate_ltv`, `calculate_break_even_roas`, `calculate_ad_metrics`, `calculate_shopify_profit`, `calculate_ab_test`: unchanged from `packages/mcp` (same names, descriptions and schemas). They carry no card template, so the model can answer in text.
- `show_calculator`: takes `{ calculator, input, compare_input?, carried_from? }`, runs the calculator again on the server and returns `{ view, calculator, scenario_a, scenario_b?, comparison?, carried_from? }`. It is the only tool with `_meta.ui.resourceUri`. Because it recalculates from the arguments, the card cannot show a number the calculator did not produce. Its text result repeats everything for clients that do not render the card.

## The card

- Two to four headline numbers, warnings, and two collapsed sections: "Inputs and assumptions" and "Formula and all numbers" (unrounded values, formula version).
- "Edit numbers and compare": change inputs and recalculate, duplicate the scenario, compare A with B (absolute and percent change; no percent when the base is 0), reset, text report.
- One button for the next calculator when there is one: Shopify profit to target ROAS; LTV to CAC; CAC to Google Ads budget; platform comparison to A/B test. The panel shows what is carried over, what is left out and why, and what the user has to enter.
- One plain link to the web version of the same calculator. No other links, no forms for contact details, no promotion.

The card holds no formulas. It displays tool results and calls the tools again through the host (`tools/call`). Carrying numbers (copy by name) and the A/B difference (subtract two returned numbers) live in `src/flows.js` and `src/compare.js`, which the server uses too.

The card makes no network requests, sets no cookies, uses no browser storage and has no analytics. Its CSP metadata declares empty `connectDomains` and `resourceDomains`.

### Flow rules

| Flow | Carried | Not carried | Asked from the user |
|---|---|---|---|
| Shopify profit to target ROAS | order value, product cost, fulfilment, payment fee rate, fixed payment fee, refund rate (as other variable costs), other cost | ad cost per order, fixed monthly costs, orders per month | target profit margin |
| LTV to CAC | order value, margin, purchases per year (as purchases in 12 months, if at least 1), ad share; shipping and fees set to 0 | churn, lifetime value, actual CAC | customers and rates, if a budget is planned next. The note names the period: first 12 months |
| CAC to Google Ads budget | customers, close rate, conversion rate, monthly fee, contribution in 12 months (as contribution per customer) | the click limit: shown next to the form as a limit, never filled in as the click price | cost per click |
| Platform comparison to A/B test | impressions and clicks, or clicks and conversions, of A and B | cost | a tick that users were split at random and counted once. Without it there is no test, only the reason why |

Control for the first flow: order $80, product $28, fulfilment $8, fees 2.9% + $0.30, refunds 5%, other cost $2, target 10% gives break-even ROAS 2.26 and target ROAS 2.92. `test/app.test.js` and `test/widget.test.js` check it.

## Run

```bash
(cd ../core && npm ci && npm run build)
(cd ../mcp && npm ci)
npm ci
npm test            # needs Chrome; CHROME_PATH=/path/to/chrome if it is not /usr/bin/google-chrome
npm run harness     # prints a http://127.0.0.1:<port>/ address with the card in the test host
npm start           # Streamable HTTP on 127.0.0.1:8787, endpoint POST /mcp, health GET /healthz
npm run start:stdio
```

Harness query parameters: `fixture=<name from harness/fixtures>`, `theme=dark`, `tools=off` (host that cannot call tools), `fullscreen=off` (inline only), `mode=legacy` (host without the bridge).

After a change to tools or the card run `npm run record && npm test`.

### Environment variables of the HTTP server

The same as in [`packages/mcp`](../mcp/README.md) (`MCP_HOST`, `MCP_PORT`, `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS`, `MCP_MAX_BODY_BYTES`, `MCP_RATE_LIMIT_PER_MIN`, `MCP_TRUST_PROXY`, `MCP_REQUEST_TIMEOUT_MS`, `MCP_STATS_INTERVAL_S`), plus:

| Variable | Default | Meaning |
|---|---|---|
| `MCP_APP_DOMAIN` | `https://staspirogov.pro` | Value of `_meta.ui.domain` on the widget resource: the app's own domain |
| `MCP_OPENAI_CHALLENGE` | empty | Domain verification token from the OpenAI dashboard. When set, `GET /.well-known/openai-apps-challenge` returns it as plain text |

The server binds `127.0.0.1` by default and refuses a public bind without `MCP_ALLOWED_HOSTS`. Logs hold the tool name, status, formula version and timing only.

## Dependencies

Runtime: `@modelcontextprotocol/sdk` 1.32.3 and the two local packages. Tests: `ajv` 8.20.0, `playwright-core` 1.61.1 (drives the Chrome already installed; it downloads no browser). All versions are pinned. The widget has no dependencies: the bridge is a short piece of `postMessage` code in `widget/widget.js`, so no bundler is needed.

## Known limits

- `src/http.js` repeats the transport code of `packages/mcp/src/http.js`, because that module creates its own server and cannot be given another one.
- Metric names, headline metrics and formula text live in `src/catalog.js`, outside the core. A test fails when the core's formula version changes, as a reminder to review the text.
- The card was opened in ChatGPT in developer mode. Its buttons were not tested there, only in the local test host.
