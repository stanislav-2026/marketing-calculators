#!/usr/bin/env node
// Compare JSON exported by a calculator adapter. Does not execute adapter code.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const fixturePath = fileURLToPath(new URL('./cases.json', import.meta.url));
const payload = JSON.parse(readFileSync(fixturePath, 'utf8'));
const all = payload.cases;
const {absolute, relative} = payload.tolerance;
const usage = 'Usage: node acceptance/compare.mjs <results.json> [--only=ROAS]';
const stop = msg => { console.error(msg); process.exit(2); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const [file, flag, ...rest] = process.argv.slice(2);
if (!file || rest.length || (flag && !/^--only=(BUD|CAC|LTV|ROAS|CPM|SHOP|AB)$/.test(flag))) stop(usage);
if (resolve(file) === fixturePath) stop('Supply a separate results file generated from your implementation.');
if (!(Number.isFinite(absolute) && Number.isFinite(relative) && absolute >= 0 && relative >= 0)) stop('Invalid tolerance');
if (!Array.isArray(all) || !all.length || new Set(all.map(c => c.id)).size !== all.length) stop('Invalid fixtures');
const scope = flag ? flag.slice(7) + '-' : '';
const cases = all.filter(t => t.id.startsWith(scope));
if (!cases.length) stop('No matching cases');
let actual;
try {
  actual = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
} catch (error) {
  stop('Cannot read JSON results: ' + error.message);
}
if (!Array.isArray(actual)) stop('Expected array of {id, result} objects.');
const records = new Map();
const ids = new Set(cases.map(c => c.id));
for (const row of actual) {
  if (!object(row) || typeof row.id !== 'string' || !object(row.result)) stop('Invalid shape, expected {id,result}.');
  if (records.has(row.id)) stop('Duplicate ID ' + row.id);
  if (!ids.has(row.id)) stop('Unknown ID or outside the selected scope: ' + row.id);
  records.set(row.id,row.result);
}

function check(expected, value, path, issues) {
  if (typeof expected === 'number') {
    const limit = absolute + relative * Math.abs(expected);
    if (!Number.isFinite(value) || Math.abs(expected - value) > limit)
      issues.push(path + ' expected ' + expected + ', got ' + JSON.stringify(value));
  } else if (object(expected)) {
    if (!object(value)) { issues.push(path + ' expected object'); return; }
    for (const [k,v] of Object.entries(expected)) {
      if (!Object.hasOwn(value,k)) { issues.push(path+'.'+k+' missing'); continue; }
      check(v, value[k], path+'.'+k, issues);
    }
  } else if (Array.isArray(expected)) {
    if (!Array.isArray(value)) { issues.push(path + ' expected list'); return; }
    for (const item of expected) if (!value.includes(item)) issues.push(path+' missing '+item);
  } else if (value !== expected) {
    issues.push(path + ' expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(value));
  }
}
let pass = 0;
for (const test of cases) {
  const issues = [];
  if (!records.has(test.id)) issues.push('no result');
  else check(test.expect, records.get(test.id), test.id, issues);
  if (issues.length) console.error('FAIL '+test.id+'  '+test.name+'\n  '+issues.join('\n  '));
  else pass++;
}
console.log('PASS '+pass+'/'+cases.length+' | FAIL '+(cases.length-pass));
if (pass !== cases.length) process.exitCode = 1;
