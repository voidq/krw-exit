// Runs the comparison for every token at one size and saves public/board.json.
import { readFile, writeFile } from 'node:fs/promises';
import { cg, CG_GAP, jupQuote, sleep } from './net.mjs';
import { compare, krwTickers, sigma5m } from '../public/route.mjs';

const SIZE = Number(process.argv[2] ?? 2000), WAIT = 10, FEES = { upbit: 0.05, bithumb: 0.25 };
const { tokens } = JSON.parse(await readFile(new URL('../public/universe.json', import.meta.url)));
const rows = []; let usdc, usdcAt = 0;
for (const t of tokens) {
  try {
    if (Date.now() - usdcAt > 120_000) { usdc = krwTickers(await cg('/coins/usd-coin/tickers?exchange_ids=upbit,bithumb&depth=true')); usdcAt = Date.now(); await sleep(CG_GAP); }
    const chart = await cg(`/coins/${t.id}/market_chart?vs_currency=usd&days=1`); await sleep(CG_GAP);
    const token = krwTickers(await cg(`/coins/${t.id}/tickers?exchange_ids=upbit,bithumb&depth=true`)); await sleep(CG_GAP);
    const amount = SIZE / chart.prices.at(-1)[1];
    const q = await jupQuote(t.mint, Math.floor(amount * 10 ** t.decimals));
    const r = compare({ amount, usdcOut: q.outAmount / 1e6, dexImpactPct: Math.max(0, q.priceImpactPct * 100), token, usdc, fees: FEES, sigma: sigma5m(chart.prices), waitMin: WAIT });
    rows.push({ id: t.id, at: new Date().toISOString(), slot: q.contextSlot, verdict: r.verdict, edgePct: r.edgePct, premiumPct: r.premiumPct, impactPct: q.priceImpactPct * 100, riskPct: r.riskPct, odds: r.odds, flags: r.flags, swapKrw: r.swap?.netKrw, depositKrw: r.deposit?.netKrw, exchange: r.deposit?.exchange });
    console.log(t.symbol, r.verdict, r.edgePct?.toFixed(2), r.odds?.toFixed(2), 'impact', (q.priceImpactPct * 100).toFixed(1), r.flags?.join());
  } catch (e) { console.log(t.symbol, 'failed:', e.message); }
}
await writeFile(new URL('../public/board.json', import.meta.url), JSON.stringify({ sizeUsd: SIZE, waitMin: WAIT, fees: FEES, rows }, null, 1));
