// Thin adapter for acceptance/compare.mjs: feeds every case to the real module and writes the raw answers. No expected values are read.
import { readFile, writeFile } from 'node:fs/promises';
const target = process.argv[2] || '../packages/core/src/index.ts', outFile = process.argv[3] || 'actual.json';
const { calculate } = await import(new URL(target, import.meta.url));
const { cases } = JSON.parse(await readFile(new URL('../acceptance/cases.json', import.meta.url), 'utf8'));
await writeFile(outFile, JSON.stringify(cases.map(({ id, tool, input }) => ({ id, result: calculate(tool, input) })), null, 2));
