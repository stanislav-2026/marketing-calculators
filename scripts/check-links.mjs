#!/usr/bin/env node
// Checks that relative links in Markdown files point at files that exist. With --external it also requests every http(s) link.
// Usage: node scripts/check-links.mjs [--external]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const external = process.argv.includes('--external');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const markdown = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(path); } else if (name.endsWith('.md')) markdown.push(path);
  }
})(root);

const broken = [], urls = new Map();
let checked = 0;
for (const file of markdown) {
  const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
  const targets = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).concat([...text.matchAll(/<(https?:\/\/[^>\s]+)>/g)].map((m) => m[1]));
  for (const target of targets) {
    if (/^https?:\/\//.test(target)) { if (!urls.has(target)) urls.set(target, relative(root, file)); continue; }
    if (target.startsWith('#') || target.startsWith('mailto:')) continue;
    checked += 1;
    if (!existsSync(resolve(dirname(file), target.split('#')[0]))) broken.push(`${relative(root, file)}: ${target}`);
  }
}

if (external) {
  for (const [url, file] of urls) {
    checked += 1;
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (link check)' }, signal: AbortSignal.timeout(20000) });
      if (res.status >= 400) broken.push(`${file}: ${url} returned ${res.status}`);
    } catch (error) { broken.push(`${file}: ${url} failed (${error.name})`); }
  }
}

if (broken.length) { console.error(broken.join('\n')); console.error(`check-links: FAIL, ${broken.length} broken of ${checked}`); process.exit(1); }
console.log(`check-links: OK, ${checked} ${external ? 'relative and external' : 'relative'} links in ${markdown.length} files`);
