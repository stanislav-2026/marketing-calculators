# Changelog

This project follows [Semantic Versioning](https://semver.org/). `FORMULA_VERSION` changes whenever any calculator returns a different result for the same input; such a change is listed here with an example of the result before and after.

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
