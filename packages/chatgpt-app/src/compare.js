// Scenario A against scenario B: which inputs differ and how far each result moved.
// Pure, no imports: the same source runs on the server (text answer) and inside the widget.
// It only subtracts and divides two numbers the calculators already returned.

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** { a: { cpm: 5 } } becomes { 'a.cpm': 5 }. */
export function flatten(object, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(object ?? {})) {
    if (isObject(value)) flatten(value, `${prefix}${key}.`, out); else out[prefix + key] = value;
  }
  return out;
}

const clean = (x) => Number(x.toPrecision(12));

/**
 * @returns {{ comparable: boolean, reason?: string, changed_inputs: {field: string, a: unknown, b: unknown}[],
 *   metrics: {key: string, a: unknown, b: unknown, abs: number|null, rel_pct: number|null, note?: string}[] }}
 */
export function compareScenarios(inputA, resultA, inputB, resultB) {
  const a = flatten(inputA), b = flatten(inputB);
  const changed_inputs = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((field) => a[field] !== b[field])
    .map((field) => ({ field, a: a[field] ?? null, b: b[field] ?? null }));
  if (!resultA?.ok || !resultB?.ok) {
    return { comparable: false, reason: 'One scenario has an input error, so there is nothing to compare yet.', changed_inputs, metrics: [] };
  }
  const ma = flatten(resultA.metrics), mb = flatten(resultB.metrics);
  const metrics = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].map((key) => {
    const x = ma[key] ?? null, y = mb[key] ?? null;
    if (typeof x !== 'number' || typeof y !== 'number') {
      const row = { key, a: x, b: y, abs: null, rel_pct: null };
      if (x === null || y === null) { if (x !== y) row.note = 'Not available in one scenario.'; }
      else if (x !== y) row.note = 'Changed.';
      return row;
    }
    const abs = clean(y - x);
    if (x === 0) return { key, a: x, b: y, abs, rel_pct: null, ...(abs === 0 ? {} : { note: 'The base is 0, so a relative change is not defined.' }) };
    return { key, a: x, b: y, abs, rel_pct: clean(abs / Math.abs(x) * 100) };
  });
  return { comparable: true, changed_inputs, metrics };
}
