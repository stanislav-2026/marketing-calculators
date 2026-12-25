#!/usr/bin/env node
// Packs the core package, installs the tarball into an empty folder and runs the seven examples against the installed copy.
// Usage: node scripts/verify-pack.mjs [work-directory]      (build the core first: cd packages/core && npm run build)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../packages/core/', import.meta.url));
const base = process.argv[2] ? resolve(process.argv[2]) : tmpdir();
mkdirSync(base, { recursive: true });
const work = mkdtempSync(join(base, 'verify-pack-'));
const npm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const [packed] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', work], core));
const names = packed.files.map((f) => f.path).sort();
console.log(`tarball: ${packed.filename}, ${names.length} files, ${packed.size} bytes packed, ${packed.unpackedSize} bytes unpacked`);
for (const name of names) console.log(`  ${name}`);

const allowed = (name) => name === 'package.json' || name === 'README.md' || name === 'LICENSE' || name === 'CHANGELOG.md' || name.startsWith('dist/');
const extra = names.filter((name) => !allowed(name));
if (extra.length) throw new Error(`unexpected files in the tarball: ${extra.join(', ')}`);
for (const need of ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', 'dist/index.js', 'dist/index.d.ts', 'dist/schemas.json']) if (!names.includes(need)) throw new Error(`missing from the tarball: ${need}`);
const manifest = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) if (manifest.scripts?.[hook]) throw new Error(`install script not allowed: ${hook}`);
if (Object.keys(manifest.dependencies ?? {}).length) throw new Error('the core package must have no runtime dependencies');

const app = join(work, 'app');
mkdirSync(app);
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'verify-pack-app', version: '0.0.0', private: true, type: 'module' }, null, 2));
npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--offline', join(work, packed.filename)], app);
console.log(`installed into an empty project: ${readdirSync(join(app, 'node_modules', manifest.name.split('/')[0])).join(', ')}`);

cpSync(join(core, 'examples'), join(app, 'examples'), { recursive: true });
const examples = readdirSync(join(app, 'examples')).filter((f) => f.endsWith('.mjs')).sort();
if (examples.length !== 7) throw new Error(`expected 7 examples, found ${examples.length}`);
for (const file of examples) {
  const out = execFileSync(process.execPath, [join('examples', file)], { cwd: app, encoding: 'utf8' });
  if (!out.trim() || /NaN|Infinity|undefined/.test(out)) throw new Error(`${file}: unexpected output\n${out}`);
  console.log(`example ${file}: ok`);
}

writeFileSync(join(app, 'check.mjs'), `
import * as lib from '${manifest.name}';
import schemas from '${manifest.name}/schemas.json' with { type: 'json' };
const wrappers = ['calculateGoogleAdsBudget', 'calculateCac', 'calculateLtv', 'calculateBreakEvenRoas', 'calculateAdMetrics', 'calculateShopifyProfit', 'calculateAbTest'];
for (const name of [...wrappers, 'calculate', 'inputSchema']) if (typeof lib[name] !== 'function') throw new Error('missing export: ' + name);
if (lib.toolNames.length !== 7 || Object.keys(schemas.tools).length !== 7) throw new Error('expected seven tools');
const r = lib.calculate('calculate_break_even_roas', { order_value: 80, product_cost: 32, fulfilment: 8, payment_pct: 3, other_variable_pct: 5, target_profit_pct: 10 });
if (!r.ok || r.metrics.target_roas !== 3.125) throw new Error('unexpected result: ' + JSON.stringify(r));
const bad = lib.calculate('calculate_break_even_roas', { order_value: 0, product_cost: 32 });
if (bad.ok || bad.error.code !== 'OUT_OF_RANGE') throw new Error('unexpected error result: ' + JSON.stringify(bad));
console.log('import by package name: ok, formula version ' + lib.FORMULA_VERSION + ', target_roas ' + r.metrics.target_roas + ', error code ' + bad.error.code);
`);
process.stdout.write(execFileSync(process.execPath, ['check.mjs'], { cwd: app, encoding: 'utf8' }));
console.log(`verify-pack: OK (${work})`);
