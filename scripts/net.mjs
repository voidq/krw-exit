export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** GET JSON with backoff on 429/5xx. */
export async function getJson(url, { tries = 5, headers = {} } = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30_000) }).catch((e) => ({ ok: false, status: 0, e }));
    if (r.ok) return r.json();
    if (i + 1 >= tries || (r.status && r.status !== 429 && r.status < 500)) throw new Error(`${r.status} ${url}`);
    await sleep(15_000 * (i + 1));
  }
}
const KEY = process.env.COINGECKO_API_KEY, PRO = process.env.COINGECKO_PLAN === 'pro';
export const CG_GAP = KEY ? 2_200 : 13_000;
export const cg = (p) => getJson((KEY && PRO ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3') + p,
  { headers: KEY ? { [PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: KEY } : {} });
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const jupQuote = (mint, raw) => getJson(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${USDC}&amount=${raw}&slippageBps=100`, { tries: 3 });
