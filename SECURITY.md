# Security

## Supported versions

The latest published 1.x version receives fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use "Report a vulnerability" on the Security tab of this repository (GitHub private vulnerability reporting). If that is not available, use the contact options at <https://staspirogov.pro/about/>.

Include the affected package and version, what an attacker could do, and steps to reproduce. Use made-up numbers in examples.

## Scope

- **Core package.** Pure functions. It has no runtime dependencies, does not read files or environment variables, does not use the network and has no install scripts. Relevant reports: a crash or hang on some input, a result of NaN or Infinity, a validation bypass.
- **MCP server.** Public arithmetic without accounts. It stores nothing and does not log request bodies, results, client addresses or headers. Relevant reports: a way around the Origin or Host checks, the body limit or the rate limit; anything that makes the server read files, call other services or write request data to logs.

The repository contains no secrets and none are needed to build, test or run it.
