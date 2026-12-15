// Static files + a small allow-listed, cached proxy. Keeps the CoinGecko key off the client.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const envFile = path.join(ROOT, '..', '.env');
if (existsSync(envFile)) for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const KEY = process.env.COINGECKO_API_KEY, PRO = process.env.COINGECKO_PLAN === 'pro';
const CG = KEY && PRO ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const ALLOW = [
  [/^\/coins\/[a-z0-9-]+\/tickers$/, 45],
  [/^\/coins\/[a-z0-9-]+\/market_chart$/, 300],
];
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const cache = new Map();

async function cg(url) {
  const p = url.pathname.slice('/api/cg'.length), rule = ALLOW.find(([re]) => re.test(p));
  if (!rule) return { status: 404, body: '{"error":"path not allowed"}' };
  const id = p + url.search, hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit;
  const headers = { accept: 'application/json' };
  if (KEY) headers[PRO ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = KEY;
  const r = await fetch(CG + id, { headers, signal: AbortSignal.timeout(20_000) });
  const out = { status: r.status, body: await r.text(), until: Date.now() + rule[1] * 1000 };
  if (r.ok) { if (cache.size > 500) cache.clear(); cache.set(id, out); }
  return out;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/cg/')) {
      const r = await cg(url);
      res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(r.body);
    }
    const file = path.join(ROOT, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-cache' });
    res.end(body);
  } catch (e) {
    const missing = e.code === 'ENOENT' || e.code === 'EISDIR';
    res.writeHead(missing ? 404 : 502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: missing ? 'not found' : 'upstream request failed' }));
  }
}).listen(process.env.PORT || 5180, '127.0.0.1', function () { console.log(`KRW Exit on http://localhost:${this.address().port}`); });
