// Local test host for the calculator card. Binds 127.0.0.1 only. It plays the part of the chat client:
// serves the widget in a sandboxed iframe under a strict CSP, speaks the host side of the MCP Apps bridge,
// and answers tools/call from an in-process copy of the app server. Nothing is sent outside this machine.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { WIDGET_HTML, createAppServer } from '../src/app.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const WIDGET_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const HOST_CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; base-uri 'none'";

export async function connectClient() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createAppServer();
  await server.connect(a);
  const client = new Client({ name: 'harness-host', version: '1.0.0' });
  await client.connect(b);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

export async function startHarness({ port = 0 } = {}) {
  const { client, close } = await connectClient();
  const send = (res, status, type, body, extra = {}) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra }); res.end(body); };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', await readFile(here('./host.html')), { 'content-security-policy': HOST_CSP });
      if (req.method === 'GET' && url.pathname === '/host.js') return send(res, 200, 'text/javascript; charset=utf-8', await readFile(here('./host.js')));
      if (req.method === 'GET' && url.pathname === '/widget') return send(res, 200, 'text/html; charset=utf-8', WIDGET_HTML, { 'content-security-policy': WIDGET_CSP });
      const fx = /^\/fixtures\/([a-z0-9-]+)\.json$/.exec(url.pathname);
      if (req.method === 'GET' && fx) return send(res, 200, 'application/json', await readFile(here(`./fixtures/${fx[1]}.json`)));
      if (req.method === 'POST' && url.pathname === '/rpc') {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 65536) return send(res, 413, 'text/plain', 'too large'); }
        const { name, arguments: args } = JSON.parse(raw);
        try { return send(res, 200, 'application/json', JSON.stringify({ result: await client.callTool({ name, arguments: args ?? {} }) })); }
        catch (error) { return send(res, 200, 'application/json', JSON.stringify({ error: { code: error.code ?? -32000, message: error.message } })); }
      }
      send(res, 404, 'text/plain', 'not found');
    } catch (error) { send(res, 500, 'text/plain', error.code === 'ENOENT' ? 'missing file' : 'error'); }
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, stop: async () => { await new Promise((r) => server.close(r)); await close(); } };
}

if (process.argv[1] === here('./server.js')) {
  const h = await startHarness({ port: Number(process.env.HARNESS_PORT) || 0 });
  console.log(`Harness: ${h.url}/?fixture=shopify-profit  (add &theme=dark, &mode=legacy, &tools=off)`);
}
