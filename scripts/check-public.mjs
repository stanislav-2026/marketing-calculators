#!/usr/bin/env node
// Fails if the repository holds something that must not be public: secrets, private paths, environment files,
// non-English text in the Cyrillic script, e-mail addresses or stray build and log files.
// Usage: node scripts/check-public.mjs [directory]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const FORBIDDEN_NAMES = [/^\.env(\..*)?$/, /\.(pem|key|p12|pfx|sqlite|db|log|tgz)$/i, /^(id_rsa|id_ed25519|credentials\.json|service[_-]account.*\.json|\.npmrc)$/i];
const RULES = [
  ['Cyrillic text', /[\u0400-\u04FF]/],
  ['private server path', /\/root\/|\/home\/[a-z0-9_-]+\/|[A-Z]:\\Users\\/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['access token', /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|ya29\.[A-Za-z0-9_-]{20,})/],
  ['hard-coded credential', /(api[_-]?key|secret|token|passw(or)?d|authorization)["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i],
  ['e-mail address', /[A-Za-z0-9._%+-]+@(?!example\.(com|org)\b)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/],
  ['commit attribution line', /[Cc]o-[Aa]uthored-[Bb]y/],
];

const problems = [];
let files = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name), rel = relative(root, path);
    if (statSync(path).isDirectory()) { if (!SKIP_DIRS.has(name)) walk(path); continue; }
    files += 1;
    if (FORBIDDEN_NAMES.some((re) => re.test(name))) { problems.push(`${rel}: file of this kind must not be in the repository`); continue; }
    const buffer = readFileSync(path);
    if (buffer.includes(0)) { problems.push(`${rel}: binary file`); continue; }
    const lines = buffer.toString('utf8').split('\n');
    lines.forEach((line, i) => { for (const [label, re] of RULES) if (re.test(line)) problems.push(`${rel}:${i + 1}: ${label}`); });
  }
})(root);

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`check-public: FAIL, ${problems.length} problem(s) in ${files} files`);
  process.exit(1);
}
console.log(`check-public: OK, ${files} files, 0 problems`);
