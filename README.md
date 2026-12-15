# KRW Exit

**You hold a Solana token and want Korean won. Which way out pays more?**

1. Swap to USDC on Solana now, send the USDC to a Korean exchange, sell it for won.
2. Send the token itself to the exchange and sell it there.

Korean prices drift away from the rest of the market (the "kimchi premium"), and the drift is different for every token. KRW Exit works out the won you would actually receive each way, then tells you whether the difference is big enough to survive the wait.

Built for the Long Tail hackathon, Trading & Financial Markets track. Everything here was written during the hackathon.

On 15 December 2026, selling $2,000 on Solana lost 17% to 32% to price impact for six of the 33 tokens we could compare. For most of the others the two routes were too close to call, and the app says so.

![A thinly traded token](docs/thin-pools.png)

![A liquid token, where both routes pay about the same](docs/too-close.png)

[Live demo](https://voidq.github.io/krw-exit/) · [Demo video](docs/demo.mp4)

## Run it

You need Node 20 or newer. There is nothing to install.

```bash
npm start        # http://localhost:5180
npm test
```

It runs without an API key on CoinGecko's keyless public API, which allows only a few calls a minute. The page waits and retries when it hits that limit. For faster results copy `.env.example` to `.env` and add a CoinGecko key. The key stays on the server and never reaches the browser.

`public/` also works on any static host. There it calls CoinGecko's keyless API directly.

## How CoinGecko API is used

CoinGecko is the only source of Korean prices and order depth in the app. Without it there is no product.

| Endpoint | What it decides |
|---|---|
| `/coins/{id}/tickers?exchange_ids=upbit,bithumb&depth=true` | Won price, spread and `cost_to_move_down_usd` for the token and for USDC |
| `/coins/{id}/market_chart?days=1` | How far the token usually moves while a deposit is on its way |
| `/coins/list?include_platform=true` | Solana mint of each token, and whether Solana is its home chain |
| `/exchanges/{id}/tickers` | Which tokens trade against won |

Prices older than 30 minutes or marked stale by CoinGecko are dropped. If depth is missing, the app says it has no data. It never treats missing depth as free liquidity.

## How Solana is used

- The swap side is a live Jupiter quote for your exact amount, so it includes real on-chain liquidity and price impact. The page shows the slot and the pools used.
- Paste a public address to list the tokens in that wallet that trade against won. This is read-only. Nothing is signed.

## How the numbers work

**Selling on an exchange.** `cost_to_move_down_usd` is how much selling moves the price 2%. If buy orders are spread evenly over that band, selling a fraction *f* of it costs *f* × 1% on average. Half the spread and the exchange fee come off as well. Past the measured band the result is flagged.

**The wait.** A deposit takes time. The app takes the token's 5-minute volatility over the last day, scales it to your waiting time, and adds our own estimate error. It then shows the odds that depositing still wins. It recommends depositing only at 85% or better. This assumes normally distributed moves with no trend, so sudden crashes are underestimated.

**Wide gaps have two causes, so the app splits them.** Part of a gap can be price impact in thin Solana pools, which depositing really avoids. The rest is a true difference between the two markets. When that second part is above 3% the app does not recommend depositing, because such gaps often last only while deposits are paused.

### Checked against a real order book

`npm run validate` walks Upbit's live order book and compares the proceeds with our estimate. Run on 15 December 2026, 34 markets:

| Sale size | Median error | 90% within | Outside measured depth |
|---|---|---|---|
| $500 | 0.25% | 0.57% | 0 |
| $2,000 | 0.28% | 0.51% | 0 |
| $10,000 | 0.26% | 0.66% | 3 |

Every row is in `public/validation.json`. The error includes the few minutes by which CoinGecko's cached price can lag the book. Only Upbit was checked, not Bithumb.

## Limits

- It cannot see whether an exchange is accepting deposits, or on which network. Check before you send.
- Fees and waiting time are starting assumptions. You can change them on the page.
- CoinGecko lists only some Bithumb pairs, so most comparisons use Upbit.
- The table of all tokens is a saved snapshot with its time shown. Single comparisons are live.
- This is an estimate, not financial advice.

## Files

```
public/route.mjs    the maths, shared by page, scripts and tests
public/app.js       the page
server.mjs          static files and an allow-listed, cached CoinGecko proxy
scripts/            build the token list, the snapshot table and the validation
test/               unit tests
```

Data by [CoinGecko API](https://www.coingecko.com/en/api). Solana quotes by Jupiter. Built with help from Claude Code. MIT licence.
