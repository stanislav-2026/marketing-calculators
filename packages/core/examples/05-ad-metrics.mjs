// CPM of a campaign, then a comparison of two ad platforms.
import { calculateAdMetrics } from '@staspirogov/marketing-calculators';

const cpm = calculateAdMetrics({ currency: 'USD', mode: 'cpm', cost: 500, impressions: 100000 });
console.log(cpm.metrics);

const compare = calculateAdMetrics({
  currency: 'USD',
  mode: 'compare',
  a: { cost: 500, impressions: 100000, clicks: 1000, conversions: 40 },
  b: { cost: 500, impressions: 40000, clicks: 800, conversions: 50 },
});
console.log(compare.metrics);
