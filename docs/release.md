# Release and rollback

Nothing in this repository publishes by itself. CI builds and tests only and holds no publishing credentials. A release is a manual, deliberate sequence.

## Before the first public release

- Confirm the npm scope and package names (`@staspirogov/marketing-calculators`, `@staspirogov/marketing-calculators-mcp`) and that the publishing account owns the scope.
- Confirm the license (MIT in this repository).
- `packages/mcp` depends on the core as `file:../core`, which works in a clone and must not be published. `node scripts/pack-mcp.mjs <directory>` builds a tarball with the exact core version instead. Publish that tarball, not the folder.

## Repository settings

- Description: `Marketing calculators with documented formulas: ROAS, CAC, LTV, ad budget, A/B tests. Web app, TypeScript library and MCP server.`
- Website: `https://staspirogov.pro/tools/`
- Topics: `marketing-calculators`, `roas`, `customer-acquisition-cost`, `google-ads`, `ecommerce`, `ab-testing`, `mcp`, `model-context-protocol`, `typescript`, `marketing-analytics`, `ppc`
- Enable private vulnerability reporting (Settings, Security), which `SECURITY.md` refers to.
- Protect `main`: require the CI checks.

## Release steps

1. Update `CHANGELOG.md`. If any result changed, raise `FORMULA_VERSION` in `packages/core/src/engine.ts` and add a before and after example.
2. Set the same version in `packages/core/package.json` (and `packages/mcp/package.json` when the server changed).
3. Run everything locally:
   ```bash
   cd packages/core && npm ci && npm run typecheck && npm run build && npm test && cd ../..
   node tools/run-acceptance.mjs ../packages/core/dist/index.js actual.json && node acceptance/compare.mjs actual.json
   cp packages/core/dist/schemas.json schemas/schemas.json
   node scripts/check-public.mjs && node scripts/check-links.mjs && node scripts/verify-pack.mjs
   cd packages/mcp && npm ci && npm test && cd ../..
   ```
4. Look at what would be published: `cd packages/core && npm pack --dry-run`.
5. Commit, wait for CI to pass on `main`, then tag: `git tag v1.0.0 && git push origin v1.0.0`.
6. Publish the core, then the MCP server. Prefer npm trusted publishing from a protected CI environment (<https://docs.npmjs.com/trusted-publishers/>); otherwise publish from a clean clone of the tag with two-factor authentication: `npm publish` in `packages/core`, then `node scripts/pack-mcp.mjs out` and `npm publish out/<file>.tgz`.
7. Create the GitHub release from the tag with the notes below.
8. Record the tag, the commit and the npm versions.

## Rollback

A published npm version cannot be replaced, and unpublishing is restricted. Plan for a corrective release instead.

- **Wrong numbers or a broken package.** Mark the bad version: `npm deprecate @staspirogov/marketing-calculators@1.0.1 "Wrong result in <function>, use 1.0.2"`. Publish a fixed version with a higher number. If the fix is not ready, re-publish the last good code under a new version number.
- **Last known good version.** Keep it written down with its tag and commit. Once the package is on npm, consumers can pin it exactly: `npm install @staspirogov/marketing-calculators@1.0.0`; until then they pin the git tag.
- **Repository.** Revert the commit on `main` with `git revert`; do not rewrite public history. Tags that were pushed stay as they are.
- **Leaked secret.** Rotate it at the provider first. Removing it from history does not make it safe again.

## Draft release note for 1.0.0

> **Marketing Calculators 1.0.0**
>
> First public version: seven marketing calculators as pure functions, with the same formulas as the web calculators at https://staspirogov.pro/tools/.
>
> - Google Ads budget, customer acquisition cost, customer lifetime value, break-even ROAS, CPM/CPC/CTR, Shopify profit, A/B test
> - One call, `calculate(tool, input)`, and one result format with units, warnings and assumptions
> - Input validation with stable error codes; JSON Schema for every input
> - No runtime dependencies, no network access, no telemetry
> - An MCP server that exposes the same seven calculators to MCP clients over stdio and Streamable HTTP
>
> Formula version 1.0.0. Results are unrounded; see docs/formulas.md for the formulas and docs/limits.md for what the calculators do not cover.
