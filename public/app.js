import { compare, krwTickers, sigma5m } from './route.mjs';

const $ = (id) => document.getElementById(id);
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const won = (n) => '₩' + Math.round(n).toLocaleString('en-US');
const pct = (n, d = 2) => `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const CALL = { swap: 'Swap first', 'swap-safer': 'Swap first (too close)', deposit: 'Deposit token', check: 'Check deposits', 'no-data': 'No data' };
let tokens = [], running = 0;

async function json(url, opt) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}
// With the local server we use its cached proxy. On static hosting, CoinGecko's keyless API directly.
let proxied = null; const memo = new Map();
const chartPath = (id) => `/coins/${id}/market_chart?vs_currency=usd&days=1`;
// The keyless API allows a handful of calls a minute, so wait and retry instead of failing.
async function cg(path, ttl = 45_000) {
  for (let i = 0; ; i++) {
    try { return await cgOnce(path, ttl); }
    catch (e) { if (e.status !== 429 || i >= 4) throw e; say('CoinGecko is limiting requests. Trying again in 15 seconds…'); await new Promise((r) => setTimeout(r, 15_000)); }
  }
}
async function cgOnce(path, ttl) {
  const hit = memo.get(path); if (hit && hit.until > Date.now()) return hit.data;
  let data;
  if (proxied !== false) {
    try { data = await json('/api/cg' + path); proxied = true; } catch (e) { if (proxied || e.status !== 404) throw e; proxied = false; }
  }
  data ??= await json('https://api.coingecko.com/api/v3' + path);
  memo.set(path, { data, until: Date.now() + ttl }); return data;
}

function say(msg) { $('status').textContent = msg; }
function steps(el, rows) {
  el.replaceChildren(...rows.filter(Boolean).map(([a, b]) => { const li = document.createElement('li'); for (const s of [a, b]) { const x = document.createElement('span'); x.textContent = s; li.append(x); } return li; }));
}

function drawStrip(r) {
  const W = 900, H = 122, span = Math.max(Math.abs(r.edgePct) + 3 * r.riskPct, 3 * r.riskPct), x = (v) => W / 2 + (v / span) * (W / 2 - 10);
  const xs = [0]; for (let i = 0; i <= 120; i++) { xs.push(-span + (2 * span * i) / 120); const n = r.edgePct + r.riskPct * (i / 15 - 4); if (Math.abs(n) <= span) xs.push(n); }
  const pts = []; for (const v of xs.sort((a, b) => a - b)) { const y = Math.exp(-((v - r.edgePct) ** 2) / (2 * r.riskPct ** 2)); pts.push([x(v), 112 - y * 92, v]); }
  const area = (f) => { const p = pts.filter(([, , v]) => f(v)); return p.length < 2 ? '' : `M${p[0][0]},112 ` + p.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(' ') + ` L${p.at(-1)[0]},112Z`; };
  $('strip').innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${area((v) => v <= 0)}" fill="#1554c7" opacity=".85"/><path d="${area((v) => v >= 0)}" fill="#c9302c" opacity=".85"/><line x1="${W / 2}" x2="${W / 2}" y1="10" y2="118" stroke="#101a2b" stroke-width="2"/></svg><div class="axis"><span>swap pays more</span><span>same result</span><span>deposit pays more</span></div>`;
  $('strip').setAttribute('aria-label', `${Math.min(99, Math.max(1, Math.round(r.odds * 100)))}% chance that depositing still pays more`);
}

function show(t, amount, r, quote, at) {
  $('result').hidden = false;
  const v = $('verdict'), h = v.querySelector('h2'), p = v.querySelector('p'); v.dataset.v = r.verdict;
  for (const el of document.querySelectorAll('.lanes,.odds')) el.hidden = r.verdict === 'no-data';
  if (r.verdict === 'no-data') { h.textContent = 'No fresh Korean price for this token'; p.textContent = 'CoinGecko has no won trade from the last 30 minutes with order depth, so there is nothing safe to compare.'; $('sources').textContent = ''; return; }
  const diff = won(Math.abs(r.edgeKrw)), odds = r.odds == null ? null : Math.min(99, Math.max(1, Math.round(r.odds * 100)));
  const text = {
    swap: [`Swap on Solana first: ${diff} more`, `You lock the price now and only USDC travels to ${cap(r.swap.exchange)}.`],
    'swap-safer': ['Swap on Solana first: the gap is too small to trust', `Depositing looks ${diff} better, but ${odds == null ? 'we have no price history to judge it' : `there is only a ${odds}% chance it stays ahead`}.`],
    deposit: [`Deposit ${t.symbol} to ${cap(r.deposit.exchange)}: ${diff} more`, r.flags.includes('thin-dex') ? `Solana pools are too thin for this size: swapping would cost you ${(quote.priceImpactPct * 100).toFixed(1)}% in price impact. Confirm that Solana deposits are open before you send.` : `It stays ahead in about ${odds}% of cases. Confirm that Solana deposits are open before you send.`],
    check: [r.flags.includes('gap-too-wide') ? `${pct(r.edgePct)} looks good, but check deposits first` : `${pct(r.edgePct)} looks good, but your size is too large to be sure`, r.flags.includes('gap-too-wide') ? 'Gaps this wide often last because the exchange has paused deposits. Do not send until you have checked.' : `Your size is larger than the buy orders CoinGecko measures on ${cap(r.deposit.exchange)}. Sell in smaller pieces.`],
  }[r.verdict];
  [h.textContent, p.textContent] = text;

  const a = $('lane-swap'), b = $('lane-deposit'), usdcOut = quote.outAmount / 1e6;
  const impact = Number(quote.priceImpactPct) * 100;
  a.querySelector('.net').textContent = won(r.swap.netKrw); b.querySelector('.net').textContent = won(r.deposit.netKrw);
  const tail = (s) => [['Half the bid-ask spread', '−' + won(s.spreadKrw)], [`Selling into the order book (${s.slipPct.toFixed(2)}%)`, '−' + won(s.slipKrw)], ['Exchange fee', '−' + won(s.feeKrw)]];
  steps(a.querySelector('ol'), [[`Jupiter pays for ${amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${t.symbol}`, usdcOut.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' USDC'], ['Price impact, already included', impact.toFixed(2) + '%'], [`At the ${cap(r.swap.exchange)} USDC price`, won(r.swap.grossKrw)], ...tail(r.swap)]);
  steps(b.querySelector('ol'), [[`At the ${cap(r.deposit.exchange)} ${t.symbol} price`, won(r.deposit.grossKrw)], ...tail(r.deposit)]);
  if (r.riskPct != null) {
    drawStrip(r);
    $('oddstext').textContent = `Depositing is ${pct(r.edgePct)} against swapping. In ${$('wait').value} minutes ${t.symbol} typically moves ±${r.movePct.toFixed(2)}%, and our estimate is off by about ±0.37%. Together that gives a ${odds}% chance that depositing still pays more.`;
  } else { $('strip').replaceChildren(); $('oddstext').textContent = 'Not enough price history today to estimate this.'; }
  const rough = r.flags.includes('swap-depth') ? `Your size is larger than the USDC buy orders CoinGecko measures on ${cap(r.swap.exchange)}, so treat both totals as rough. ` : '';
  $('sources').textContent = rough + `Checked ${at.toLocaleTimeString('en-GB')}. Solana quote at slot ${quote.contextSlot.toLocaleString('en-US')} via ${quote.routePlan.map((x) => x.swapInfo.label).filter((x, i, l) => l.indexOf(x) === i).join(', ')}. Korean prices last traded ${new Date(r.deposit.tradedAt ?? at).toLocaleTimeString('en-GB')}.`;
}

async function run() {
  const t = tokens.find((x) => x.id === $('token').value), amount = Number($('amount').value.replaceAll(',', ''));
  if (!(amount > 0)) { say('Enter an amount above zero.'); $('amount').focus(); return; }
  const id = ++running, btn = document.querySelector('.go'); btn.disabled = true; say('Getting live prices…');
  try {
    const raw = BigInt(Math.floor(amount * 1e6)) * 10n ** BigInt(t.decimals) / 1000000n;
    if (raw <= 0n) throw new Error('small');
    const ex = 'exchange_ids=upbit,bithumb&depth=true';
    const [tk, us, chart] = await Promise.all([
      cg(`/coins/${t.id}/tickers?${ex}`), cg(`/coins/usd-coin/tickers?${ex}`),
      cg(chartPath(t.id), 300_000).catch(() => null),
    ]);
    if (id !== running) return;
    // Last, so a CoinGecko retry never leaves us with an old Solana quote.
    const quote = await json(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${t.mint}&outputMint=${USDC}&amount=${raw}&slippageBps=100`);
    if (id !== running) return;
    const token = krwTickers(tk), r = compare({ amount, usdcOut: quote.outAmount / 1e6, dexImpactPct: Math.max(0, quote.priceImpactPct * 100), token, usdc: krwTickers(us), fees: { upbit: +$('fee-upbit').value, bithumb: +$('fee-bithumb').value }, sigma: sigma5m(chart?.prices), waitMin: Math.max(1, +$('wait').value || 10) });
    if (r.deposit) r.deposit.tradedAt = token.find((x) => x.exchange === r.deposit.exchange)?.tradedAt;
    show(t, amount, r, quote, new Date()); say('');
  } catch (e) {
    if (id === running) say(e.message === 'small' ? 'That amount is too small to quote.' : e.status === 429 ? 'CoinGecko is limiting requests. Wait a minute, then compare again.' : e.status === 400 ? 'Jupiter has no route for this amount. Try a smaller one.' : 'Could not load live prices. Check your connection and compare again.');
  } finally { if (id === running) btn.disabled = false; }
}

async function fill(usd) {
  say('Getting the price…');
  try { const id = $('token').value, p = (await cg(chartPath(id), 300_000)).prices.at(-1)[1], n = usd / p; $('amount').value = n >= 1000 ? Math.round(n) : Number(n.toPrecision(5)); await run(); }
  catch (e) { say(e.status === 429 ? 'CoinGecko is limiting requests. Wait a minute and try again.' : 'Could not load the price. Enter an amount instead.'); }
}

async function wallet(addr) {
  const out = $('wstatus'), list = $('holdings'); list.replaceChildren();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { out.textContent = 'That is not a Solana address.'; return; }
  out.textContent = 'Reading the wallet…';
  try {
    const { tokens: held = {} } = await json(`https://lite-api.jup.ag/ultra/v1/holdings/${addr}`);
    const sum = new Map(Object.entries(held).map(([mint, acc]) => [mint, acc.filter((x) => !x.isFrozen).reduce((n, x) => n + x.uiAmount, 0)]));
    const own = tokens.filter((t) => sum.get(t.mint) > 0);
    out.textContent = own.length ? 'Choose a token to compare its full balance.' : 'No tokens here trade against won on Upbit or Bithumb.';
    list.replaceChildren(...own.map((t) => { const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.textContent = `${sum.get(t.mint).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t.symbol}`; b.onclick = () => { $('token').value = t.id; $('amount').value = sum.get(t.mint); scrollTo({ top: 0, behavior: 'smooth' }); run(); }; li.append(b); return li; }));
  } catch { out.textContent = 'Could not read the wallet. Try again in a minute.'; }
}

function board(b) {
  const rank = { deposit: 0, check: 1, 'swap-safer': 2, swap: 3 }, rows = b.rows.filter((r) => r.verdict in rank).sort((x, y) => rank[x.verdict] - rank[y.verdict] || y.edgePct - x.edgePct);
  if (!rows.length) return; $('boardsec').hidden = false;
  const ts = rows.map((r) => Date.parse(r.at)), f = (x) => new Date(x).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  $('boardnote').textContent = `Saved snapshot: $${b.sizeUsd.toLocaleString('en-US')} of each token, ${f(Math.min(...ts))} to ${f(Math.max(...ts))}. Choose a token to run it live.`;
  $('board').replaceChildren(...rows.map((r) => { const t = tokens.find((x) => x.id === r.id), tr = document.createElement('tr'); const td = (s, c) => { const d = document.createElement('td'); d.textContent = s; if (c) d.className = c; tr.append(d); return d; };
    const first = td(''); const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = t?.symbol ?? r.id; btn.onclick = () => { $('token').value = r.id; scrollTo({ top: 0, behavior: 'smooth' }); fill(b.sizeUsd); }; first.append(btn);
    td(won(r.swapKrw), 'n'); td(won(r.depositKrw), 'n'); td(pct(r.edgePct), 'n'); td((r.impactPct ?? 0).toFixed(1) + '%', 'n'); td(r.odds == null ? 'n/a' : Math.min(99, Math.max(1, Math.round(r.odds * 100))) + '%', 'n'); td(CALL[r.verdict], 'c-' + r.verdict); return tr; }));
}

$('form').onsubmit = (e) => { e.preventDefault(); run(); };
$('wform').onsubmit = (e) => { e.preventDefault(); wallet($('wallet').value.trim()); };
for (const b of document.querySelectorAll('[data-usd]')) b.onclick = () => fill(+b.dataset.usd);
$('token').onchange = () => fill(2000);
tokens = (await json('universe.json')).tokens;
$('token').replaceChildren(...tokens.map((t) => new Option(`${t.symbol} · ${t.name}`, t.id)));
const want = new URLSearchParams(location.search); $('token').value = tokens.some((t) => t.id === want.get('token')) ? want.get('token') : 'official-trump';
json('validation.json').then((v) => { const z = Object.values(v.summary).map((x) => x.inDepth); $('valid').textContent = `Checked against Upbit's real order book on ${v.at.slice(0, 10)}: across ${z[0].n} tokens, 90% of estimates were within ${Math.max(...z.map((x) => x.p90AbsPct)).toFixed(2)}%.`; }).catch(() => {});
json('board.json').then(board).catch(() => {});
fill(Number(want.get('usd')) || 2000);
