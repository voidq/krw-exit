import test from 'node:test';
import assert from 'node:assert/strict';
import { sellSlippage, sellForKrw, krwTickers, sigma5m, normCdf, compare } from '../public/route.mjs';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const tk = (o = {}) => ({ exchange: 'upbit', last: 1000, lastUsd: 0.75, spreadPct: 0, depthDownUsd: 1e9, ...o });

test('using the whole 2% band costs 1% on average', () => {
  near(sellSlippage(50_000, 50_000).pct, 0.01);
  assert.equal(sellSlippage(50_000, 50_000).beyond, false);
  assert.equal(sellSlippage(50_001, 50_000).beyond, true);
});
test('missing depth is reported, never treated as free', () => {
  assert.deepEqual(sellSlippage(100, 0), { pct: null, beyond: true });
  assert.equal(sellForKrw(1, tk({ depthDownUsd: 0 }), 0.05), null);
});
test('spread, slippage and fee add up to gross minus net', () => {
  const r = sellForKrw(100, tk({ spreadPct: 0.2, depthDownUsd: 7500 }), 0.05);
  near(r.grossKrw - r.spreadKrw - r.slipKrw - r.feeKrw, r.netKrw, 1e-6);
  near(r.spreadKrw, 100, 1e-6);
  near(r.slipPct, 0.01, 1e-9);
});
test('stale, old and non-KRW tickers are dropped', () => {
  const now = Date.parse('2026-12-15T03:30:00Z');
  const base = { target: 'KRW', last: 1, is_stale: false, market: { identifier: 'upbit' }, converted_last: { usd: 1 }, last_traded_at: '2026-12-15T03:20:00Z' };
  const raw = { tickers: [base, { ...base, target: 'BTC' }, { ...base, is_stale: true }, { ...base, last_traded_at: '2026-12-15T02:00:00Z' }] };
  assert.equal(krwTickers(raw, { now }).length, 1);
});
test('sigma scales irregular gaps to five minutes and needs enough data', () => {
  assert.equal(sigma5m([[0, 1], [300_000, 1]]), null);
  const p = [...Array(100)].map((_, i) => [i * 300_000, i % 2 ? 1.01 : 1]);
  near(sigma5m(p), Math.log(1.01), 1e-4);
});
test('normal CDF matches known values', () => {
  near(normCdf(0), 0.5, 1e-7); near(normCdf(1.96), 0.9750021, 1e-6); near(normCdf(-1), 0.1586553, 1e-6);
});

const go = (last, extra = {}) => compare({
  amount: 100, usdcOut: 75, fees: { upbit: 0 }, sigma: 0.001, waitMin: 5,
  token: [tk({ last, ...extra })], usdc: [tk({ last: 1333.3333333 })],
});
test('verdicts', () => {
  assert.equal(go(990).verdict, 'swap');            // deposit pays less
  assert.equal(go(1010).verdict, 'deposit');        // +1%, total risk about 0.38%
  assert.equal(go(1002).verdict, 'swap-safer');     // +0.2% is smaller than our own error
  assert.equal(go(1000.5).verdict, 'swap-safer');   // +0.05%, inside the noise
  assert.equal(go(1100).verdict, 'check');          // +10% usually means blocked deposits
  assert.equal(go(1025, { depthDownUsd: 70 }).verdict, 'check'); // still ahead, but past measured depth
  assert.equal(go(1010, { depthDownUsd: 10 }).verdict, 'swap');  // thin book eats the whole gap
  assert.equal(compare({ amount: 1, usdcOut: 1, token: [], usdc: [], fees: {}, sigma: 0, waitMin: 1 }).verdict, 'no-data');
});
test('a wide gap caused by thin Solana pools is a deposit call, not a warning', () => {
  const base = { amount: 100, fees: { upbit: 0 }, sigma: 0.001, waitMin: 5, token: [tk()], usdc: [tk({ last: 1333.3333333 })] };
  const thin = compare({ ...base, usdcOut: 60, dexImpactPct: 20 }); // 20% lost to price impact
  assert.equal(thin.verdict, 'deposit'); assert.deepEqual(thin.flags, ['thin-dex']); near(thin.premiumPct, 0, 1e-6);
  const premium = compare({ ...base, usdcOut: 60, dexImpactPct: 0 }); // same edge, no impact to explain it
  assert.equal(premium.verdict, 'check'); near(premium.premiumPct, 25, 1e-6);
});
test('no volatility data never produces a deposit call', () => {
  const r = compare({ amount: 100, usdcOut: 75, fees: { upbit: 0 }, sigma: null, waitMin: 5, token: [tk({ last: 1010 })], usdc: [tk({ last: 1333.33 })] });
  assert.equal(r.verdict, 'swap-safer');
});
