import { type Tool, InputError, rate, count, num, pct, has } from '../engine.ts';
import { erfc, normInv } from '../math.ts';

const confidence = num('confidence level', 'Two-sided confidence level in percent, for example 95.', { default: 95, min: 50, max: 99.99 });
const mode = (value: string) => ({ kind: 'enum' as const, label: 'mode', description: 'plan to size a test before it starts, evaluate to read a finished test.', required: true, values: [value] });
const visitors = (g: string) => count(`visitors in ${g}`, `Independent users who saw version ${g}.`, { required: true, positive: true, zeroCode: 'INVALID_COUNT' });
const conversions = (g: string) => count(`conversions in ${g}`, `Users who converted in version ${g}.`, { required: true });
export const MIN_EVENTS = 5; // fewer successes or failures in a group: the normal approximation is not trusted

export const abTest: Tool = {
  name: 'calculate_ab_test', id: 'AB', title: 'A/B Test Calculator', url: 'https://staspirogov.pro/tools/ab-test-calculator/',
  summary: 'Mode plan: sample size per variant and test duration for a baseline conversion rate and a relative lift. Mode evaluate: difference, two-sided p-value and confidence interval for a finished 50/50 test. Modes are mutually exclusive.',
  modeField: 'mode',
  modes: {
    plan: { mode: mode('plan'), confidence_pct: confidence,
      baseline_pct: rate('baseline conversion rate', 'Current conversion rate of version A.', { required: true, positive: true, max: 99.999999 }),
      relative_mde_pct: num('relative lift to detect', 'Smallest relative lift worth detecting, in percent of the baseline: 20 means 3% → 3.6%.', { required: true, positive: true }),
      power_pct: num('statistical power', 'Chance to detect the lift if it is real, in percent.', { default: 80, min: 50, max: 99.99 }),
      visitors_per_day: num('visitors per day', 'Total daily visitors entering the test, both versions together.', { positive: true }) },
    evaluate: { mode: mode('evaluate'), confidence_pct: confidence, n_a: visitors('A'), x_a: conversions('A'), n_b: visitors('B'), x_b: conversions('B') },
  },
  units: { expected_pct: 'percent', absolute_mde_pp: 'percentage points', n_per_arm: 'users per variant', n_total: 'users', days: 'days', a_pct: 'percent', b_pct: 'percent',
    delta_pp: 'percentage points, B minus A', relative_lift_pct: 'percent of A', z: 'z-score', p_value: 'two-sided probability', ci_low_pp: 'percentage points', ci_high_pp: 'percentage points',
    decision: 'a | b | inconclusive | insufficient_data' },
  run(v, out) {
    const alpha = 1 - v.confidence_pct / 100, za = normInv(1 - alpha / 2);
    if (v.mode === 'plan') {
      const p1 = pct(v.baseline_pct), p2 = p1 * (1 + v.relative_mde_pct / 100);
      if (p2 >= 1) throw new InputError('OUT_OF_RANGE', 'With this lift the new version would convert 100% of visitors or more. Lower the lift.', 'relative_mde_pct');
      const zb = normInv(v.power_pct / 100), p = (p1 + p2) / 2;
      const n = Math.ceil(((za * Math.sqrt(2 * p * (1 - p)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) / (p2 - p1)) ** 2 - 1e-9);
      out.set({ expected_pct: p2 * 100, absolute_mde_pp: (p2 - p1) * 100, n_per_arm: n, n_total: 2 * n, days: has(v.visitors_per_day) ? Math.ceil(2 * n / v.visitors_per_day) : null });
      out.assume('Two-sided test of two proportions with a 50/50 split.', 'Each user is counted once and users are independent.',
        'Run whole weeks and decide once, at the planned sample size. Looking early and stopping on a good day inflates false positives.');
      return;
    }
    for (const g of ['a', 'b']) if (v[`x_${g}`] > v[`n_${g}`]) throw new InputError('INVALID_COUNT', `Version ${g.toUpperCase()} has more conversions than visitors.`, `x_${g}`);
    const a = v.x_a / v.n_a, b = v.x_b / v.n_b, delta = b - a;
    out.set({ a_pct: a * 100, b_pct: b * 100, delta_pp: delta * 100, relative_lift_pct: a > 0 ? (b / a - 1) * 100 : null });
    if (a === 0) out.warn('ZERO_BASELINE', 'Version A has no conversions, so the relative lift is not defined.');
    out.assume('Two-sided pooled z-test for the p-value and an unpooled normal interval for the difference.', 'Users must be randomised, independent and counted once.',
      'One comparison, checked once. Several variants, several metrics or early stopping need a correction.', 'A result without a proven difference does not prove the versions are equal.');
    if (Math.min(v.x_a, v.x_b, v.n_a - v.x_a, v.n_b - v.x_b) < MIN_EVENTS) {
      out.set({ z: null, p_value: null, ci_low_pp: null, ci_high_pp: null, decision: 'insufficient_data' });
      out.warn('SMALL_SAMPLE', `One version has fewer than ${MIN_EVENTS} conversions or fewer than ${MIN_EVENTS} non-conversions. That is too little for this test: collect more data.`);
      return;
    }
    const pool = (v.x_a + v.x_b) / (v.n_a + v.n_b), se0 = Math.sqrt(pool * (1 - pool) * (1 / v.n_a + 1 / v.n_b));
    const z = delta / se0, p = erfc(Math.abs(z) / Math.SQRT2), se = Math.sqrt(a * (1 - a) / v.n_a + b * (1 - b) / v.n_b);
    out.set({ z, p_value: p, ci_low_pp: (delta - za * se) * 100, ci_high_pp: (delta + za * se) * 100, decision: p < alpha ? (delta > 0 ? 'b' : 'a') : 'inconclusive' });
  },
};
