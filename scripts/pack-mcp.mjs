#!/usr/bin/env node
// Builds the npm tarball of the MCP server with the core as an exact version instead of file:../core.
// Then installs both tarballs into an empty folder and calls one tool over stdio. Publishes nothing.
// Usage: node scripts/pack-mcp.mjs [output-directory]      (build the core first: cd packages/core && npm run build)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = (name) => fileURLToPath(new URL(`../packages/${name}/`, import.meta.url));
const out = resolve(process.argv[2] ?? 'npm-out');
mkdirSync(out, { recursive: true });
const npm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const pack = (cwd) => JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', out], cwd))[0];

const core = JSON.parse(readFileSync(join(pkg('core'), 'package.json'), 'utf8'));
const mcp = JSON.parse(readFileSync(join(pkg('mcp'), 'package.json'), 'utf8'));
mcp.dependencies[core.name] = core.version;

const stage = mkdtempSync(join(tmpdir(), 'pack-mcp-'));
for (const entry of mcp.files) cpSync(join(pkg('mcp'), entry), join(stage, entry), { recursive: true });
writeFileSync(join(stage, 'package.json'), JSON.stringify(mcp, null, 2) + '\n');
const coreTar = pack(pkg('core'));
const mcpTar = pack(stage);
if (JSON.stringify(mcp.dependencies).includes('file:')) throw new Error('a local dependency is left in the package');
console.log(`${mcpTar.filename}: ${mcpTar.files.map((f) => f.path).join(', ')}`);

const app = mkdtempSync(join(tmpdir(), 'pack-mcp-app-'));
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'pack-mcp-app', version: '0.0.0', private: true, type: 'module' }));
npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', join(out, coreTar.filename), join(out, mcpTar.filename)], app);
writeFileSync(join(app, 'check.mjs'), `
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const client = new Client({ name: 'pack-check', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: 'node_modules/.bin/marketing-calculators-mcp' }));
const { tools } = await client.listTools();
const r = await client.callTool({ name: 'calculate_ad_metrics', arguments: { mode: 'cpm', cost: 500, impressions: 100000 } });
await client.close();
if (tools.length !== 7 || r.structuredContent.metrics.cpm !== 5) throw new Error('unexpected answer');
console.log('installed command: 7 tools, cpm 5');
`);
process.stdout.write(execFileSync(process.execPath, ['check.mjs'], { cwd: app, encoding: 'utf8' }));
console.log(`pack-mcp: OK (${out})`);
