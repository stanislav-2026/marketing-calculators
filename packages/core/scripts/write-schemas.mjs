// Writes dist/schemas.json from the built module, so schemas and validation never drift apart.
import { writeFileSync } from 'node:fs';
import { tools, inputSchema, outputSchema, FORMULA_VERSION } from '../dist/index.js';
const out = { $schema: 'https://json-schema.org/draft/2020-12/schema', formula_version: FORMULA_VERSION, output: outputSchema,
  tools: Object.fromEntries(tools.map((t) => [t.name, { id: t.id, title: t.title, url: t.url, summary: t.summary, units: t.units, input: inputSchema(t.name), input_flat: inputSchema(t.name, true) }])) };
writeFileSync(new URL('../dist/schemas.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
