# Acceptance cases

`cases.json` holds 47 synthetic inputs with the expected parts of the answer. `compare.mjs` checks a results file against them. It needs Node.js 20 or later and no packages, and it does not contain the formulas.

No case uses real business data.

## Run

From the repository root, after building the core package:

```bash
node tools/run-acceptance.mjs ../packages/core/dist/index.js actual.json
node acceptance/compare.mjs actual.json
```

Expected output: `PASS 47/47 | FAIL 0`.

One group only: write a results file with that group's IDs and pass `--only=ROAS` (or `BUD`, `CAC`, `LTV`, `CPM`, `SHOP`, `AB`).

## Results file

A JSON array of `{ "id": "ROAS-01", "result": { ... } }`, where `result` is what `calculate(tool, input)` returned for the `tool` and `input` of that case. To check another implementation (a spreadsheet, a plugin, a remote server), write an adapter that feeds each `input` to it and saves the raw answers. The adapter must not read `expect`.

## How results are compared

- Only the fields listed in `expect` are compared. Extra fields are allowed.
- Numbers must match within `0.000001 + 0.000000001 × |expected|`. A string where a number is expected fails.
- `null` in `expect` must be returned as an explicit `null`.
- Every warning code listed in `expect.warnings` must be present; order does not matter.
- Exit code 0: all compared fields match. 1: a mismatch or a missing result. 2: wrong file structure, unknown or repeated ID.

| Group | Cases | Covers |
|---|---:|---|
| BUD | 6 | Funnel, budget, management fee, rounding |
| CAC | 6 | Limits, sales, variable costs, percentages |
| LTV | 7 | Churn, horizon, zero CAC, payback |
| ROAS | 7 | Margin, unreachable target, profit, hand-off from the Shopify calculator |
| CPM | 7 | Three directions of the CPM formula, platform comparison, zeros |
| SHOP | 6 | Fees, advertising, loss, fixed costs |
| AB | 8 | Power, p-value, confidence interval, small samples |

The cases do not replace tests of an interface, of HTTP behaviour or of privacy.
