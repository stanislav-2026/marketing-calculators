#!/usr/bin/env node
// Streamable HTTP entry point of the ChatGPT app server. Same transport rules as packages/mcp/src/http.js, which this file mirrors
// because that module cannot yet be given another server factory. Stateless: every POST /mcp gets its own server and transport.
// Request bodies, results, client addresses and headers are never written to logs.
import { createServer as createHttpServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { FORMULA_VERSION, toolNames } from '@staspirogov/marketing-calculators';
import { createAppServer, APP_NAME as SERVER_NAME, APP_VERSION as SERVER_VERSION, DEFAULT_APP_DOMAIN, WIDGET_URI } from './app.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const list = (value) => (value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const int = (value, fallback) => (value === undefined || value === '' || !Number.isFinite(Number(value)) ? fallback : Math.max(0, Math.floor(Number(value))));

/** Reads settings from environment variables. See README.md for the full table. */
export function configFromEnv(env = process.env) {
  return {
    host: env.MCP_HOST || '127.0.0.1',
    port: int(env.MCP_PORT, 8787),
    allowedOrigins: list(env.MCP_ALLOWED_ORIGINS),
    allowedHosts: list(env.MCP_ALLOWED_HOSTS),
    maxBodyBytes: int(env.MCP_MAX_BODY_BYTES, 65536),
    rateLimitPerMinute: int(env.MCP_RATE_LIMIT_PER_MIN, 600),
    trustProxy: env.MCP_TRUST_PROXY === '1',
    requestTimeoutMs: int(env.MCP_REQUEST_TIMEOUT_MS, 10000),
    statsIntervalSeconds: int(env.MCP_STATS_INTERVAL_S, 300),
    appDomain: env.MCP_APP_DOMAIN || DEFAULT_APP_DOMAIN,
    // Domain verification token from the OpenAI dashboard. It is served publicly as plain text, so it is not a secret.
    domainChallenge: /^[\x21-\x7e]{1,512}$/.test(env.MCP_OPENAI_CHALLENGE ?? '') ? env.MCP_OPENAI_CHALLENGE : '',
  };
}

const hostName = (header) => { try { return new URL(`http://${header}`).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return ''; } };

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(text);
}
const rpcError = (res, status, code, message, headers) => json(res, status, { jsonrpc: '2.0', error: { code, message }, id: null }, headers);

/** Fixed one-minute window per client address. IPv6 clients are grouped by /64. Addresses stay in memory only. */
function rateLimiter(limit) {
  const hits = new Map();
  const key = (ip) => (ip.includes(':') && !ip.startsWith('::ffff:') ? ip.split(':').slice(0, 4).join(':') : ip);
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset <= now) hits.delete(k); }, 60000);
  sweep.unref();
  return {
    stop: () => clearInterval(sweep),
    /** Returns 0 when the request may proceed, otherwise the number of seconds to wait. */
    check(ip) {
      if (!limit) return 0;
      const now = Date.now(), k = key(ip);
      let entry = hits.get(k);
      if (!entry || entry.reset <= now) {
        if (hits.size >= 50000) hits.clear();
        entry = { count: 0, reset: now + 60000 };
        hits.set(k, entry);
      }
      entry.count += 1;
      return entry.count > limit ? Math.max(1, Math.ceil((entry.reset - now) / 1000)) : 0;
    },
  };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, done = false;
    const finish = (fn, value) => { if (!done) { done = true; fn(value); } };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { finish(reject, Object.assign(new Error('too large'), { status: 413 })); req.resume(); return; }
      if (!done) chunks.push(chunk);
    });
    req.on('end', () => finish(resolve, Buffer.concat(chunks)));
    req.on('error', (error) => finish(reject, error));
  });
}

/**
 * Starts the HTTP server.
 * @param {Partial<ReturnType<typeof configFromEnv>> & { log?: (line: string) => void }} [options]
 * @returns {Promise<{ url: string, port: number, close: () => Promise<void> }>}
 */
export async function startHttpServer(options = {}) {
  const cfg = { ...configFromEnv({}), ...options };
  const loopbackBind = LOOPBACK.has(cfg.host);
  if (!loopbackBind && cfg.allowedHosts.length === 0) {
    throw new Error('MCP_ALLOWED_HOSTS is required when MCP_HOST is not a loopback address. Set it to the public host name, for example mcp.example.com.');
  }
  const log = cfg.log ?? ((line) => process.stderr.write(line + '\n'));
  const limiter = rateLimiter(cfg.rateLimitPerMinute);

  // Aggregate counters only: tool name, status, formula version and timing. No arguments, results, addresses or headers.
  let calls = {}, rejected = {};
  const onCall = ({ tool, status, ms }) => {
    const c = (calls[tool] ??= { ok: 0, error: 0, ms_total: 0, ms_max: 0 });
    c[status] += 1; c.ms_total += ms; c.ms_max = Math.max(c.ms_max, ms);
  };
  const reject = (status) => { rejected[status] = (rejected[status] ?? 0) + 1; };
  const flush = () => {
    if (Object.keys(calls).length === 0 && Object.keys(rejected).length === 0) return;
    const tools = Object.fromEntries(Object.entries(calls).map(([name, c]) => [name, { ok: c.ok, error: c.error, avg_ms: Number((c.ms_total / (c.ok + c.error)).toFixed(3)), max_ms: Number(c.ms_max.toFixed(3)) }]));
    log(JSON.stringify({ event: 'stats', window_s: cfg.statsIntervalSeconds, server_version: SERVER_VERSION, formula_version: FORMULA_VERSION, tools, rejected_http: rejected }));
    calls = {}; rejected = {};
  };
  const stats = cfg.statsIntervalSeconds ? setInterval(flush, cfg.statsIntervalSeconds * 1000) : null;
  stats?.unref();

  const hostAllowed = (header, port) => {
    const name = hostName(header ?? '');
    if (cfg.allowedHosts.length) return cfg.allowedHosts.includes(name) || cfg.allowedHosts.includes((header ?? '').toLowerCase()) || (loopbackBind && LOOPBACK.has(name) && allowsPort(header, port));
    return LOOPBACK.has(name) && allowsPort(header, port);
  };
  const allowsPort = (header, port) => { try { const p = new URL(`http://${header}`).port; return p === '' ? port === 80 : Number(p) === port; } catch { return false; } };
  const originAllowed = (origin, port) => {
    if (cfg.allowedOrigins.includes(origin.toLowerCase())) return true;
    if (!loopbackBind) return false;
    try { const u = new URL(origin); return u.protocol === 'http:' && LOOPBACK.has(u.hostname.replace(/^\[|\]$/g, '')) && Number(u.port || 80) === port; } catch { return false; }
  };
  const clientIp = (req) => {
    const forwarded = cfg.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean).pop() : undefined;
    return forwarded || req.socket.remoteAddress || 'unknown';
  };

  const http = createHttpServer(async (req, res) => {
    const port = http.address().port;
    const path = (req.url ?? '').split('?')[0];
    try {
      if (!hostAllowed(req.headers.host, port)) { reject(403); return rpcError(res, 403, -32000, 'Forbidden: host not allowed.'); }
      const origin = req.headers.origin;
      if (origin !== undefined && !originAllowed(origin, port)) { reject(403); return rpcError(res, 403, -32000, 'Forbidden: origin not allowed.'); }
      const cors = origin === undefined ? {} : {
        'access-control-allow-origin': origin, vary: 'Origin', 'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id', 'access-control-max-age': '600',
      };

      if (path === '/healthz') {
        if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' }, { allow: 'GET, HEAD' });
        return json(res, 200, { status: 'ok', name: SERVER_NAME, version: SERVER_VERSION, formula_version: FORMULA_VERSION, tools: toolNames.length + 1, widget: WIDGET_URI });
      }
      if (path === '/.well-known/openai-apps-challenge' && cfg.domainChallenge && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(cfg.domainChallenge), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(req.method === 'HEAD' ? undefined : cfg.domainChallenge);
      }
      if (path !== '/mcp') return json(res, 404, { error: 'Not found. The MCP endpoint is POST /mcp.' });

      const wait = limiter.check(clientIp(req));
      if (wait) { reject(429); return rpcError(res, 429, -32000, 'Too many requests. Try again later.', { 'retry-after': String(wait), ...cors }); }
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
      // Stateless server: there is no session to resume or delete and no server-initiated stream to open.
      if (req.method !== 'POST') { reject(405); return rpcError(res, 405, -32000, 'Method not allowed. Use POST.', { allow: 'POST, OPTIONS', ...cors }); }

      if (Number(req.headers['content-length'] ?? 0) > cfg.maxBodyBytes) { reject(413); res.setHeader('connection', 'close'); return rpcError(res, 413, -32000, `Request body is larger than ${cfg.maxBodyBytes} bytes.`, cors); }
      let message;
      try { message = JSON.parse((await readBody(req, cfg.maxBodyBytes)).toString('utf8')); } catch (error) {
        if (error.status === 413) { reject(413); res.setHeader('connection', 'close'); return rpcError(res, 413, -32000, `Request body is larger than ${cfg.maxBodyBytes} bytes.`, cors); }
        reject(400); return rpcError(res, 400, -32700, 'Parse error: the body is not valid JSON.', cors);
      }
      if (Array.isArray(message) && message.length > 20) { reject(400); return rpcError(res, 400, -32600, 'Too many messages in one request.', cors); }

      for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
      res.setHeader('cache-control', 'no-store');
      const server = createAppServer({ onCall, domain: cfg.appDomain });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
      await server.connect(transport);
      await transport.handleRequest(req, res, message);
    } catch {
      // The error object is not logged: it can carry parts of the request.
      reject(500);
      if (!res.headersSent) rpcError(res, 500, -32603, 'Internal server error.'); else res.end();
    }
  });
  http.requestTimeout = cfg.requestTimeoutMs;
  http.headersTimeout = Math.min(cfg.requestTimeoutMs, 10000);
  http.keepAliveTimeout = 5000;
  http.maxHeadersCount = 64;

  await new Promise((resolve, rejectListen) => { http.once('error', rejectListen); http.listen(cfg.port, cfg.host, resolve); });
  const { port } = http.address();
  return {
    port,
    url: `http://${cfg.host.includes(':') ? `[${cfg.host}]` : cfg.host}:${port}/mcp`,
    close: () => new Promise((resolve) => { if (stats) clearInterval(stats); limiter.stop(); flush(); http.close(() => resolve()); http.closeAllConnections(); }),
  };
}

const isMain = (() => { try { return realpathSync(process.argv[1] ?? '') === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) {
  try {
    const running = await startHttpServer(configFromEnv());
    process.stderr.write(JSON.stringify({ event: 'listening', url: running.url, healthz: running.url.replace(/\/mcp$/, '/healthz'), server_version: SERVER_VERSION, formula_version: FORMULA_VERSION }) + '\n');
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { running.close().then(() => process.exit(0)); });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
