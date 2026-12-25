import { type Tool, type Fields, type Metric, InputError, currencyField, money, count, div } from '../engine.ts';

const side = (name: string): Fields => ({
  cost: money(`platform ${name} ad spend`, `Ad spend on platform ${name}.`, { required: true }),
  impressions: count(`platform ${name} impressions`, `Impressions on platform ${name}.`, { required: true }),
  clicks: count(`platform ${name} clicks`, `Clicks on platform ${name}.`, { required: true }),
  conversions: count(`platform ${name} conversions`, `Conversions on platform ${name}. Use the same conversion type on both platforms.`, { required: true }),
});
const mode = (values: string) => ({ kind: 'enum' as const, label: 'mode', description: 'What to calculate: cpm, cost, impressions or compare.', required: true, values: [values] });

export const adMetrics: Tool = {
  name: 'calculate_ad_metrics', id: 'CPM', title: 'CPM, CPC & CTR Calculator', url: 'https://staspirogov.pro/tools/cpm-calculator/',
  summary: 'Solves CPM, campaign cost or impressions from the other two (modes cpm, cost, impressions) or compares two ad platforms by CPM, CTR, CPC, conversion rate and CPA (mode compare). Modes are mutually exclusive.',
  modeField: 'mode',
  modes: {
    cpm: { currency: currencyField, mode: mode('cpm'), cost: money('campaign cost', 'Total campaign cost.', { required: true }),
      impressions: count('impressions', 'Number of impressions.', { required: true, positive: true, zeroCode: 'ZERO_DENOMINATOR' }) },
    cost: { currency: currencyField, mode: mode('cost'), cpm: money('CPM', 'Price of 1,000 impressions.', { required: true }), impressions: count('impressions', 'Number of impressions.', { required: true }) },
    impressions: { currency: currencyField, mode: mode('impressions'), cost: money('campaign cost', 'Total campaign cost.', { required: true }),
      cpm: money('CPM', 'Price of 1,000 impressions.', { required: true, positive: true, zeroCode: 'ZERO_DENOMINATOR' }) },
    compare: { currency: currencyField, mode: mode('compare'),
      a: { kind: 'group', label: 'platform A', description: 'Platform A totals for the period.', required: true, fields: side('A') },
      b: { kind: 'group', label: 'platform B', description: 'Platform B totals for the same period, currency and conversion type.', required: true, fields: side('B') } },
  },
  units: { cpm: 'currency per 1,000 impressions', cost: 'currency', impressions: 'impressions', ctr_pct: 'percent of impressions', cpc: 'currency per click',
    cvr_pct: 'percent of clicks', cpa: 'currency per conversion', lower_cpa: 'a | b | tie | null' },
  run(v, out) {
    if (v.mode === 'cpm') out.set({ cpm: 1000 * v.cost / v.impressions });
    else if (v.mode === 'cost') out.set({ cost: v.cpm * v.impressions / 1000 });
    else if (v.mode === 'impressions') out.set({ impressions: 1000 * v.cost / v.cpm }).assume('Impressions are a continuous estimate, not rounded.');
    else {
      const one = (name: 'a' | 'b'): Record<string, Metric> => {
        const s = v[name];
        if (s.clicks > s.impressions) throw new InputError('INVALID_COUNT', `Platform ${name.toUpperCase()} has more clicks than impressions. Check that the numbers are not swapped.`, `${name}.clicks`);
        if (s.conversions > s.clicks) out.warn('CONVERSIONS_EXCEED_CLICKS', 'There are more conversions than clicks on one platform. That happens with view-through conversions; check that both platforms count the same way.');
        const mult = (x: number | null, k: number) => (x === null ? null : x * k);
        return { cpm: mult(div(s.cost, s.impressions), 1000), ctr_pct: mult(div(s.clicks, s.impressions), 100), cpc: div(s.cost, s.clicks),
          cvr_pct: mult(div(s.conversions, s.clicks), 100), cpa: div(s.cost, s.conversions) };
      };
      const a = one('a'), b = one('b'), ca = a.cpa as number | null, cb = b.cpa as number | null;
      const lower = ca === null || cb === null ? null : Math.abs(ca - cb) < 1e-9 ? 'tie' : ca < cb ? 'a' : 'b';
      out.set({ a, b, lower_cpa: lower });
      if (Object.values(a).includes(null) || Object.values(b).includes(null)) out.warn('INSUFFICIENT_DATA', 'Some metrics cannot be calculated because a platform has no impressions, clicks or conversions.');
      out.assume('The comparison is descriptive. It does not test statistical significance.', 'Both platforms must use the same conversion type, period and currency.');
    }
    out.assume('CPM is the price of 1,000 impressions, not of 1,000 people reached.');
  },
};
