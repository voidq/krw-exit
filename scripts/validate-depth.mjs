// How good is the slippage estimate? Walk Upbit's real order book for the same
// tokens and sizes and compare. Writes public/validation.json. Read-only, no key.
import { readFile, writeFile } from 'node:fs/promises';
import { cg, CG_GAP, getJson, sleep } from './net.mjs';
import { krwTickers, sellForKrw } from '../public/route.mjs';

const { tokens } = JSON.parse(await readFile(new URL('../public/universe.json', import.meta.url)));
const SIZES = [500, 2_000, 10_000];
const rows = [];
for (const t of [...tokens.filter((x) => x.exchanges.includes('upbit')), { id: 'usd-coin', symbol: 'USDC' }]) {
  const raw = await cg(`/coins/${t.id}/tickers?exchange_ids=upbit&depth=true`).catch(() => null);
  const tk = krwTickers(raw)[0];
  const book = tk && await getJson(`https://api.upbit.com/v1/orderbook?markets=${tk.market}`, { tries: 2 }).catch(() => null);
  if (book?.[0]) {
    for (const usd of SIZES) {
      const amount = usd / tk.lastUsd, est = sellForKrw(amount, tk, 0);
      let left = amount, krw = 0;
      for (const u of book[0].orderbook_units) { const q = Math.min(left, u.bid_size); krw += q * u.bid_price; left -= q; if (!left) break; }
      if (!est || left > 0) { rows.push({ symbol: t.symbol, usd, skipped: left > 0 ? 'order book shown is too thin' : 'no depth' }); continue; }
      rows.push({ symbol: t.symbol, market: tk.market, usd, beyond: est.beyondDepth, estKrw: Math.round(est.netKrw), bookKrw: Math.round(krw), errPct: +((est.netKrw / krw - 1) * 100).toFixed(3) });
    }
  }
  await sleep(CG_GAP);
}
const stat = (l) => { const a = l.map((r) => Math.abs(r.errPct)).sort((x, y) => x - y), s = l.map((r) => r.errPct).sort((x, y) => x - y);
  return { n: a.length, medianAbsPct: a[a.length >> 1], p90AbsPct: a[Math.floor(a.length * 0.9)], medianBiasPct: s[s.length >> 1] }; };
const used = rows.filter((r) => 'errPct' in r);
const summary = Object.fromEntries(SIZES.map((z) => [z, { inDepth: stat(used.filter((r) => r.usd === z && !r.beyond)), beyond: used.filter((r) => r.usd === z && r.beyond).length, skipped: rows.filter((r) => r.usd === z && r.skipped).length }]));
await writeFile(new URL('../public/validation.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), summary, rows }, null, 1));
console.log(JSON.stringify(summary, null, 1));
console.log(used.sort((a, b) => Math.abs(b.errPct) - Math.abs(a.errPct)).slice(0, 12).map((r) => `${r.symbol} $${r.usd} ${r.errPct}% beyond=${r.beyond}`).join('\n'));
