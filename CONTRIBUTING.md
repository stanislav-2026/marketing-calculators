# Contributing

Bug reports and corrections are welcome. The project is small on purpose: seven calculators, one result format, no runtime dependencies in the core.

## Report a wrong number

Open an issue with:

1. the function name and the exact input object,
2. the result you got and the result you expected,
3. where the expected result comes from (a formula, a textbook, another tool).

Use made-up numbers. Do not paste figures from a real business or client account.

## Set up

Node.js 22.18 or later for development (the tests run the TypeScript sources directly). The built package runs on Node.js 20 or later.

```bash
cd packages/core
npm ci
npm run typecheck
npm run build
npm test
cd ../..
node tools/run-acceptance.mjs ../packages/core/dist/index.js actual.json
node acceptance/compare.mjs actual.json      # PASS 47/47 | FAIL 0

cd packages/mcp
npm ci
npm test
```

Repository checks, from the root:

```bash
node scripts/check-public.mjs     # no secrets, private paths or stray files
node scripts/check-links.mjs      # relative links in the docs resolve
node scripts/verify-pack.mjs      # pack the core, install it in an empty folder, run the examples
```

## Rules for changes

- Formulas live only in `packages/core/src/tools/`. The MCP server and every other integration call the core and do not copy formulas.
- A field is described once, in the field table of its calculator. Validation, error messages and JSON Schema are generated from that table.
- Any change that alters a result for an existing input needs a new `FORMULA_VERSION`, a changelog entry with a before and after example, and an update to `docs/formulas.md`.
- Existing acceptance cases are not edited to make a change pass. Add new cases instead and explain the difference.
- No runtime dependencies in the core, no network access, no telemetry, no install scripts.
- Dependency versions are pinned exactly and lock files are committed.
- Public text is plain English. No promises of business results.

## Pull requests

Keep a pull request to one topic. Describe what changed and how you checked it. CI runs the type check, the build, the tests, the acceptance comparison and the package check; it uses no secrets, so it also runs for forks.

By contributing you agree that your contribution is licensed under the MIT license of this repository.
