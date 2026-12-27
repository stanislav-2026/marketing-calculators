// Assembles the widget into one self-contained HTML document: styles, script, shared flow and compare rules
// and the catalog built from the core. No external files, fonts, images or network addresses.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildCatalog } from './catalog.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
/** Makes an ES module usable as part of one inline script: drops the export keyword. */
const inlineModule = (source) => source.replace(/^export /gm, '');
const safeScript = (source) => source.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export const RESOURCE_MIME_TYPE = 'text/html;profile=mcp-app';

export function buildWidget() {
  const script = [inlineModule(read('./flows.js')), inlineModule(read('./compare.js')), read('../widget/widget.js')].join('\n');
  const html = read('../widget/widget.html')
    .replace('/*__CSS__*/', () => read('../widget/widget.css'))
    .replace('"__CATALOG__"', () => safeJson(buildCatalog()))
    .replace('/*__JS__*/', () => safeScript(script));
  // The URI is a cache key for hosts, so it changes whenever the document changes.
  const hash = createHash('sha256').update(html).digest('hex').slice(0, 12);
  return { html, uri: `ui://marketing-calculators/calculator-${hash}.html` };
}
