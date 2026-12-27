# Connecting the Marketing Calculators MCP server to Claude

The quickest way is the hosted server: `https://mcp.staspirogov.pro/mcp`. It needs no key and no account. In Claude Code:

```bash
claude mcp add --transport http marketing-calculators https://mcp.staspirogov.pro/mcp
claude mcp list
```

The second command should show `marketing-calculators ... Connected`. For Claude in the browser, on the desktop or on the phone go to [section 3](#3-remote-connection-streamable-http). To keep your numbers on your own computer, run the server locally: [section 2](#2-local-connection-stdio).

What was tested and when is listed in [the last table](#clients-checked-so-far). Menu names in clients change; the official pages below are the reference.

Official documentation:

- Claude Code and MCP: <https://code.claude.com/docs/en/mcp>
- Custom connectors using remote MCP: <https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp>
- MCP transports: <https://modelcontextprotocol.io/specification/latest/basic/transports>
- MCP tools: <https://modelcontextprotocol.io/specification/latest/server/tools>
- MCP Inspector: <https://modelcontextprotocol.io/docs/tools/inspector>

## 1. Build from a clone (optional)

Needed only if you run the server from source. Node.js 20 or later.

```bash
git clone https://github.com/stanislav-2026/marketing-calculators.git
cd marketing-calculators/packages/core && npm ci && npm run build
cd ../mcp && npm ci
```

In the commands below, replace `/absolute/path/to/marketing-calculators` with the real path of the clone.

## 2. Local connection (stdio)

The server runs as a process on your computer. Numbers you type do not leave it through this server.

### Claude Code

With the published npm package, no clone is needed:

```bash
claude mcp add --transport stdio marketing-calculators -- npx -y @staspirogov/marketing-calculators-mcp
```

From a clone:

```bash
claude mcp add --transport stdio marketing-calculators -- node /absolute/path/to/marketing-calculators/packages/mcp/src/stdio.js
claude mcp get marketing-calculators
```

`claude mcp add` prints an `Added ...` line when the configuration is saved. Inside a session, `/mcp` shows the server status and its seven tools. To remove it: `claude mcp remove marketing-calculators`.

### Claude Desktop

Local servers are configured in `claude_desktop_config.json`. The official guide to that file and where to find it: <https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop>. The entry for this server:

```json
{
  "mcpServers": {
    "marketing-calculators": {
      "command": "node",
      "args": ["/absolute/path/to/marketing-calculators/packages/mcp/src/stdio.js"]
    }
  }
}
```

Restart Claude Desktop after saving. Local servers configured this way are not available in claude.ai in the browser.

## 3. Remote connection (Streamable HTTP)

Address: `https://mcp.staspirogov.pro/mcp`. The server offers the seven calculators and `show_calculator`, which also draws a result card in clients that support it. The numbers your assistant sends are processed on that server: it does not store them and does not write them to its log.

### Claude (claude.ai, Claude Desktop, mobile) on an individual plan

1. Open the connectors page: `claude.ai/customize/connectors`.
2. Click "+ Add", then "Add custom connector".
3. Enter the server URL with its path: `https://mcp.staspirogov.pro/mcp`. Click "Continue".
4. Check the name.
5. Under "Sign-in method" choose "No sign-in". The server has no accounts.
6. Click "Add", then enable the connector in a chat.

On Team and Enterprise plans an owner adds the connector first under Organization settings, Connectors; members then connect to it from the connectors page.

### Claude Code

```bash
claude mcp add --transport http marketing-calculators https://mcp.staspirogov.pro/mcp
```

For a local HTTP test use the local address instead: `claude mcp add --transport http marketing-calculators-local http://127.0.0.1:8787/mcp`.

## 4. Running your own public server

You do not need this section to use the calculators.

Requirements stated by the Claude documentation for custom connectors:

- The connection comes from Anthropic's cloud, not from the user's device, in every Claude client. The server must be reachable from the public internet.
- HTTPS on the standard port 443. A URL with another port is not accepted.

What this server needs on the host:

| Item | Value |
|---|---|
| DNS | Your host name, `mcp.example.com` below, pointing at the host (A and AAAA records as applicable) |
| TLS | A valid certificate for that name on the reverse proxy |
| Process | `node packages/mcp/src/http.js`, bound to `127.0.0.1`, run by a service manager as a user without a login shell |
| Environment | `MCP_HOST=127.0.0.1`, `MCP_PORT=8787`, `MCP_ALLOWED_HOSTS=mcp.example.com`, `MCP_TRUST_PROXY=1` |
| Reverse proxy | Forward `POST /mcp` and `GET /healthz` to `127.0.0.1:8787`; pass `Host`; append the client address to `X-Forwarded-For`; no response buffering changes are needed because responses are plain JSON |
| Proxy logging | Access log without request bodies and without query strings; no APM agent that captures payloads |
| Health check | `GET https://mcp.example.com/healthz` returns 200 and `{"status":"ok",...}` |
| Privacy text | The site's privacy policy must say that numbers sent to the remote server are processed on that host, what the proxy logs and for how long |

`MCP_ALLOWED_ORIGINS` can stay empty: connector traffic is server-to-server and carries no `Origin` header. Add an origin only for a browser-based client you control. The full variable table is in [packages/mcp/README.md](../packages/mcp/README.md).

Example service unit and proxy block. They are templates and were not run on a host:

```ini
# /etc/systemd/system/marketing-calculators-mcp.service
[Unit]
Description=Marketing Calculators MCP server
After=network.target

[Service]
User=mcp
WorkingDirectory=/opt/marketing-calculators/packages/mcp
Environment=MCP_HOST=127.0.0.1 MCP_PORT=8787 MCP_ALLOWED_HOSTS=mcp.example.com MCP_TRUST_PROXY=1
ExecStart=/usr/bin/node src/http.js
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name mcp.example.com;
    # ssl_certificate and ssl_certificate_key for this name

    client_max_body_size 64k;
    access_log off;   # or a format without $request_body and $args

    location = /mcp     { proxy_pass http://127.0.0.1:8787; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
    location = /healthz { proxy_pass http://127.0.0.1:8787; proxy_set_header Host $host; }
    location /          { return 404; }
}
```

Rollback: stop the service and remove the proxy block. The server holds no data, so there is nothing to migrate or restore.

## 5. Testing

Keep the two kinds of test apart in any report: Inspector shows that the server speaks the protocol; only a test inside a connected client shows that the client uses it.

### MCP Inspector (protocol level)

```bash
# stdio
npx @modelcontextprotocol/inspector --cli node /absolute/path/to/marketing-calculators/packages/mcp/src/stdio.js --method tools/list
npx @modelcontextprotocol/inspector --cli node /absolute/path/to/marketing-calculators/packages/mcp/src/stdio.js \
  --method tools/call --tool-name calculate_ad_metrics --tool-arg mode=cpm --tool-arg cost=500 --tool-arg impressions=100000

# HTTP, against a local process started with `npm start`
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:8787/mcp --transport http --method tools/list
```

Expected: seven tools; the call returns `"metrics": {"cpm": 5}`.

### In a connected client

Ask, in a new chat with the connector enabled:

> Use the marketing calculators. Average order value 80, product cost 32, fulfilment 8, payment fee 3%, other variable costs 5%, target profit 10%. What ROAS do I need?

Expected from `calculate_break_even_roas`: break-even ROAS 2.38, target ROAS 3.125 (shown as 3.13). Then ask for a Google Ads budget with a close rate of 0% and check that the answer reports the error (`ZERO_RATE`) and does not invent a number.

### Clients checked so far

| Client | Transport | Result | Date |
|---|---|---|---|
| SDK client `@modelcontextprotocol/sdk` 1.32.3 (automated tests) | stdio, Streamable HTTP on 127.0.0.1 | 7 tools listed, 47 acceptance cases match | 2026-12-25 |
| MCP Inspector 2.20.0, CLI mode | stdio | 7 tools listed, each of the 7 called, error case returned `ZERO_RATE` | 2026-12-25 |
| MCP Inspector 2.20.0, CLI mode | Streamable HTTP on 127.0.0.1 | one tool call returned the expected metrics | 2026-12-25 |
| MCP Inspector, browser UI | | not tested | |
| Claude Code 2.1.358, `claude mcp list` | stdio and the hosted server | both connected | 2026-12-27 |
| Claude Desktop | stdio | not tested | |
| SDK client against the hosted server | HTTPS | 8 tools listed, 47 acceptance cases match | 2026-12-25 |
| ChatGPT, developer mode | HTTPS | six test prompts answered through the tools | 2026-12-25 |
| Claude custom connector (remote) | HTTPS | not tested | |
