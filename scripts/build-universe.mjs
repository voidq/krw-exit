// Solana-first tokens that trade against KRW. CoinGecko decides both halves:
// /coins/list gives the mint, /exchanges/{id}/tickers gives the KRW pairs.
import { writeFile } from 'node:fs/promises';
import { cg, CG_GAP, getJson, sleep } from './net.mjs';

const STABLE = /^(usd|eur|pyusd|global-dollar|tether|paypal|ethena-usde|euro-coin)/;
// Home-chain assets CoinGecko lists with only a wrapped Solana contract.
const NOT_NATIVE = new Set(['zetachain']);
const coins = new Map((await cg('/coins/list?include_platform=true')).map((c) => [c.id, c]));
const found = new Map();
for (const ex of ['upbit', 'bithumb']) {
  for (let page = 1; page < 12; page++) {
    await sleep(CG_GAP);
    const { tickers } = await cg(`/exchanges/${ex}/tickers?page=${page}`);
    if (!tickers?.length) break;
    for (const t of tickers) {
      const c = coins.get(t.coin_id), p = c?.platforms ?? {};
      // First platform = home chain. Bridged copies (AAVE, LINK...) are dropped:
      // Korean exchanges take those deposits on another network.
      if (t.target !== 'KRW' || Object.keys(p)[0] !== 'solana' || STABLE.test(t.coin_id) || NOT_NATIVE.has(t.coin_id)) continue;
      const row = found.get(c.id) ?? { id: c.id, symbol: c.symbol.toUpperCase(), name: c.name, mint: p.solana, exchanges: [] };
      if (!row.exchanges.includes(ex)) row.exchanges.push(ex);
      found.set(c.id, row);
    }
  }
  console.log(ex, found.size);
}
const rows = [...found.values()];
for (let i = 0; i < rows.length; i += 50) {
  const part = rows.slice(i, i + 50);
  const info = await getJson(`https://lite-api.jup.ag/tokens/v2/search?query=${part.map((r) => r.mint).join(',')}`);
  for (const r of part) r.decimals = info.find((x) => x.id === r.mint)?.decimals ?? null;
}
const ok = rows.filter((r) => r.decimals != null).sort((a, b) => a.symbol.localeCompare(b.symbol));
await writeFile(new URL('../public/universe.json', import.meta.url), JSON.stringify({ builtAt: new Date().toISOString(), tokens: ok }, null, 1));
console.log('tokens', ok.length, 'dropped (no decimals)', rows.length - ok.length);
