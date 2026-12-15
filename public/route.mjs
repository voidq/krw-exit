// Pure route maths. No network, no DOM. Shared by the page, the scripts and the tests.

/**
 * Average slippage of a market sell, from CoinGecko's `cost_to_move_down_usd`
 * (USD of selling that moves the price 2%).
 * Assumes resting bids are spread evenly over that 2% band, so the average
 * fill sits halfway to the worst fill. Past the band we have no data: `beyond`.
 */
export function sellSlippage(sizeUsd, depthUsd) {
  if (!(sizeUsd >= 0)) throw new RangeError('sizeUsd must be >= 0');
  if (!(depthUsd > 0)) return { pct: null, beyond: true };
  const used = sizeUsd / depthUsd;
  return { pct: Math.min((used * 0.02) / 2, 0.99), beyond: used > 1 };
}

/**
 * Standard error of our KRW estimate against Upbit's real order book, in percent.
 * Measured by `npm run validate` (see validation.json): 90% of estimates
 * land within about 0.6%, which is 1.645 standard errors.
 */
export const MODEL_ERR_PCT = 0.37;

/** KRW received for selling `amount` units on one KRW ticker. */
export function sellForKrw(amount, t, feePct) {
  const grossKrw = amount * t.last;
  const halfSpread = (t.spreadPct ?? 0) / 200;
  const sizeUsd = amount * t.lastUsd;
  const slip = sellSlippage(sizeUsd, t.depthDownUsd);
  if (slip.pct === null) return null;
  const spreadKrw = grossKrw * halfSpread;
  const slipKrw = (grossKrw - spreadKrw) * slip.pct;
  const feeKrw = (grossKrw - spreadKrw - slipKrw) * (feePct / 100);
  return {
    exchange: t.exchange, grossKrw, spreadKrw, slipKrw, feeKrw,
    netKrw: grossKrw - spreadKrw - slipKrw - feeKrw,
    beyondDepth: slip.beyond, slipPct: slip.pct * 100,
  };
}

/** Odds needed before we tell anyone to take the slower, riskier route. */
export const MIN_ODDS = 0.85;

/** Keep KRW pairs that are fresh, and flatten the fields we use. */
export function krwTickers(raw, { now = Date.now(), maxAgeMin = 30 } = {}) {
  return (raw?.tickers ?? [])
    .filter((t) => t.target === 'KRW' && !t.is_stale && t.last > 0)
    .filter((t) => now - Date.parse(t.last_traded_at) <= maxAgeMin * 60_000)
    .map((t) => ({
      exchange: t.market.identifier,
      last: t.last,
      lastUsd: t.converted_last.usd,
      spreadPct: t.bid_ask_spread_percentage ?? 0,
      depthDownUsd: t.cost_to_move_down_usd ?? 0,
      tradedAt: t.last_traded_at,
      url: t.trade_url,
      market: t.trade_url?.match(/KRW-[A-Z0-9]+/)?.[0] ?? `KRW-${t.base}`,
    }));
}

/** Standard deviation of 5-minute log returns, from /market_chart?days=1 prices. */
export function sigma5m(prices) {
  const r = [];
  for (let i = 1; i < (prices?.length ?? 0); i++) {
    const [t0, p0] = prices[i - 1], [t1, p1] = prices[i];
    const mins = (t1 - t0) / 60_000;
    if (p0 > 0 && p1 > 0 && mins > 0.5 && mins < 30) r.push(Math.log(p1 / p0) / Math.sqrt(mins / 5));
  }
  if (r.length < 24) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1));
}

/** Normal CDF (Abramowitz & Stegun 26.2.17, error < 7.5e-8). */
export function normCdf(x) {
  const k = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail = (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) *
    k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}

const best = (list) => list.filter(Boolean).sort((a, b) => b.netKrw - a.netKrw)[0] ?? null;

/**
 * Compare both ways out.
 *  swap:    token -> USDC on Solana now, deposit USDC, sell USDC/KRW.
 *  deposit: deposit the token itself, sell TOKEN/KRW. Price can move while you wait.
 *
 * A wide edge has two very different causes, so we split it. `dexImpactPct` is what thin
 * Solana pools cost you: depositing really avoids that. What is left (`premiumPct`) is a
 * true price gap between markets, and a wide one often means deposits are paused.
 */
export function compare({ amount, usdcOut, dexImpactPct = 0, token, usdc, fees, sigma, waitMin, modelErrPct = MODEL_ERR_PCT }) {
  const fee = (x) => fees[x] ?? 0.25;
  const swap = usdcOut > 0 ? best(usdc.map((t) => sellForKrw(usdcOut, t, fee(t.exchange)))) : null;
  const deposit = best(token.map((t) => sellForKrw(amount, t, fee(t.exchange))));
  if (!swap || !deposit) return { swap, deposit, verdict: 'no-data' };

  const edgeKrw = deposit.netKrw - swap.netKrw;
  const edgePct = (edgeKrw / swap.netKrw) * 100;
  // Two reasons the edge may not be real: price moves while you wait, and our own estimate error.
  const movePct = sigma == null ? null : sigma * Math.sqrt(waitMin / 5) * 100;
  const riskPct = movePct == null ? null : Math.hypot(movePct, modelErrPct);
  // Odds that the deposit route still wins after the wait, with no drift assumed.
  const odds = riskPct == null ? null : normCdf(edgePct / riskPct);

  const premiumPct = ((deposit.netKrw * (1 - dexImpactPct / 100)) / swap.netKrw - 1) * 100;

  const flags = [];
  if (deposit.beyondDepth) flags.push('deposit-depth');
  if (swap.beyondDepth) flags.push('swap-depth');
  if (premiumPct > 3) flags.push('gap-too-wide');
  if (dexImpactPct > 3) flags.push('thin-dex');

  let verdict;
  if (edgePct <= 0) verdict = 'swap';
  else if (flags.includes('gap-too-wide') || flags.includes('deposit-depth')) verdict = 'check';
  else if (odds == null || odds < MIN_ODDS) verdict = 'swap-safer';
  else verdict = 'deposit';
  return { swap, deposit, edgeKrw, edgePct, premiumPct, movePct, riskPct, odds, flags, verdict };
}
