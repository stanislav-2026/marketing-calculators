# Changelog

This project follows [Semantic Versioning](https://semver.org/). `FORMULA_VERSION` changes whenever any calculator returns a different result for the same input; such a change is listed here with an example of the result before and after.

## MCP server 1.1.0

- `tools/list` is 36% smaller (31 KB before, 20 KB now), so the calculators take less of the assistant's context: shorter descriptions, input schemas without repeated unit reminders, and a compact result schema. Tool names, arguments, limits and results are unchanged.
- The CPM tool description now says to use it for simple questions too.
- The library `@staspirogov/marketing-calculators` stays at 1.0.0, formula version 1.0.0.

## 1.0.0

First public version.

### Core package

- Seven calculators as pure functions: Google Ads budget, customer acquisition cost, customer lifetime value, break-even ROAS, CPM/CPC/CTR, Shopify profit and A/B test.
- One dispatcher, `calculate(tool, input)`, and one result format for every calculator.
- Input validation with stable error codes. Unknown fields are rejected.
- JSON Schema for the input of every calculator and for the result, generated from the tables that validate input.
- Formula version 1.0.0.

### MCP server

- The seven calculators as read-only MCP tools over stdio and Streamable HTTP.
- `packages/chatgpt-app`: the server that runs at `https://mcp.staspirogov.pro/mcp`. It adds `show_calculator` and a result card for clients that support MCP Apps.

### Documentation

- LTV: an example of how monthly churn changes the result ($1,044 against $800).
