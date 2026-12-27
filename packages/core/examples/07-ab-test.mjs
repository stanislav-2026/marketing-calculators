// Size a test before it starts, then read a finished one.
import { calculateAbTest } from '@staspirogov/marketing-calculators';

const plan = calculateAbTest({ mode: 'plan', baseline_pct: 3, relative_mde_pct: 20, visitors_per_day: 1000 });
console.log(plan.metrics);

const finished = calculateAbTest({ mode: 'evaluate', n_a: 14000, x_a: 420, n_b: 14000, x_b: 504 });
const { a_pct, b_pct, delta_pp, relative_lift_pct, p_value, ci_low_pp, ci_high_pp, decision } = finished.metrics;
console.log({ a_pct, b_pct, delta_pp, relative_lift_pct, p_value, ci_low_pp, ci_high_pp, decision });
