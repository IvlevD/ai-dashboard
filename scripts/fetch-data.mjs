#!/usr/bin/env node
// Fetches live data snapshots into public/data/*.json.
// Every output file has: { asOf, fetchedAt, status: 'live'|'snapshot'|'sample', source, sourceUrl, items }
// If a fetch fails, the previous JSON file is kept untouched (so the site never goes blank).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 ai-dashboard/0.1 (personal)';
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, { json = false, timeout = 30000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: ctl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return json ? await res.json() : await res.text();
  } finally { clearTimeout(t); }
}
async function save(name, data) {
  await fs.writeFile(path.join(OUT, name), JSON.stringify(data, null, 1));
  const n = Array.isArray(data.items) ? data.items.length : Object.keys(data.items || {}).length;
  console.log(`✓ ${name.padEnd(24)} ${String(n).padStart(4)} items  [${data.status}]`);
}
async function job(name, fn) {
  try { await save(name, await fn()); }
  catch (e) { console.warn(`✗ ${name}: ${e.message} (keeping previous file)`); }
}
// Next.js RSC payload -> plain text
function nextFlight(html) {
  const chunks = [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)].map((m) => m[1]);
  return chunks.map((c) => { try { return JSON.parse('"' + c + '"'); } catch { return ''; } }).join('');
}
function matchBracket(s, start) {
  const open = s[start], close = open === '[' ? ']' : '}';
  let d = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) d++;
    else if (ch === close && --d === 0) return s.slice(start, i + 1);
  }
  return null;
}
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

// ---------------- Stocks (Yahoo Finance chart API, unofficial, delayed) ----------------
const TICKERS = ['NVDA','AMD','AVGO','TSM','MSFT','GOOGL','META','AMZN','AAPL','ORCL','SMCI','ARM','MU','INTC','ASML','QCOM','MRVL','DELL','PLTR','CRWV','VRT','ANET','SNOW','TSLA'];
async function stocks() {
  // Quotes: CNBC public quote service (one batched request). Sparklines: Nasdaq public chart API (1 month daily).
  const j = await get(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${TICKERS.join('%7C')}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`, { json: true });
  const quotes = [].concat(j.FormattedQuoteResult.FormattedQuote).filter((q) => q.code === 0 || q.code === '0');
  const n = (s) => (s == null ? null : +String(s).replace(/[$,%]/g, ''));
  const to = new Date(), from = new Date(Date.now() - 35 * 864e5);
  const ymd = (d) => d.toISOString().slice(0, 10);
  const items = [];
  for (const q of quotes) {
    let spark = [];
    try {
      const c = await get(`https://api.nasdaq.com/api/quote/${q.symbol}/chart?assetclass=stocks&fromdate=${ymd(from)}&todate=${ymd(to)}`, { json: true });
      spark = (c.data?.chart || []).map((p) => +(+p.y).toFixed(2));
    } catch (e) { console.warn('  spark', q.symbol, e.message); }
    items.push({ symbol: q.symbol, name: q.onAirName || q.name, price: n(q.last), prevClose: n(q.previous_day_closing), change: n(q.change),
      changePct: n(q.change_pct), marketCap: q.mktcapView || null, spark, marketTime: q.last_time ? new Date(q.last_time).toISOString() : null });
    await sleep(120);
  }
  if (items.length < 5) throw new Error('too few quotes');
  const order = new Map(TICKERS.map((t, i) => [t, i]));
  items.sort((a, b) => order.get(a.symbol) - order.get(b.symbol));
  const asOf = items.map((i) => i.marketTime).filter(Boolean).sort().at(-1);
  return { asOf, fetchedAt: now(), status: 'live', delayed: true, source: 'CNBC quote service + Nasdaq chart API (unofficial, may be delayed)', sourceUrl: 'https://www.cnbc.com/quotes/NVDA', items };
}

// ---------------- News (RSS) ----------------
const FEEDS = [
  ['Hacker News', 'https://hnrss.org/frontpage?count=30'],
  ['The Verge AI', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
  ['TechCrunch AI', 'https://techcrunch.com/category/artificial-intelligence/feed/'],
  ['Ars Technica', 'https://feeds.arstechnica.com/arstechnica/technology-lab'],
  ['MIT Tech Review AI', 'https://www.technologyreview.com/topic/artificial-intelligence/feed'],
  ['Tom\'s Hardware', 'https://www.tomshardware.com/feeds/all'],
];
const AI_RE = /\b(ai|a\.i\.|llm|gpt|openai|anthropic|claude|gemini|deepmind|nvidia|gpu|model|chip|data ?cent(er|re)|agent|qwen|llama|mistral|deepseek|hugging ?face|inference|training|neural|robot|semiconductor|tsmc|amd|intel|hbm|dram|memory|xai|grok|copilot|stargate)\b/i;
async function news() {
  const xp = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' });
  const items = [];
  for (const [src, url] of FEEDS) {
    try {
      const x = xp.parse(await get(url));
      const entries = x.rss?.channel?.item ?? x.feed?.entry ?? [];
      for (const e of [].concat(entries).slice(0, 25)) {
        const title = (typeof e.title === 'object' ? e.title['#text'] : e.title || '').toString().trim();
        const link = typeof e.link === 'string' ? e.link : (Array.isArray(e.link) ? (e.link.find((l) => l['@rel'] !== 'replies') || e.link[0])['@href'] : e.link?.['@href']);
        const date = e.pubDate || e.published || e.updated || e['dc:date'];
        const strict = src === 'Hacker News' || src === "Tom's Hardware";
        if (!title || (strict && !AI_RE.test(title))) continue;
        items.push({ source: src, title: title.replace(/\s+/g, ' '), url: link, date: date ? new Date(date).toISOString() : null });
      }
    } catch (e) { console.warn('  feed', src, e.message); }
  }
  if (!items.length) throw new Error('no news');
  items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const seen = new Set();
  const dedup = items.filter((i) => { const k = i.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 60);
  return { asOf: dedup[0]?.date || now(), fetchedAt: now(), status: 'live', source: FEEDS.map((f) => f[0]).join(' · '), sourceUrl: 'https://hnrss.org/', items: dedup };
}

// ---------------- Hugging Face ----------------
const slimHF = (m) => ({ id: m.id, author: m.id.split('/')[0], name: m.id.split('/')[1], downloads: m.downloads, likes: m.likes,
  trending: m.trendingScore ?? null, pipeline: m.pipeline_tag || null, created: m.createdAt || null,
  gguf: (m.tags || []).includes('gguf'), base: ((m.tags || []).find((t) => t.startsWith('base_model:') && !t.includes(':quantized:') && !t.includes(':finetune:') && !t.includes(':adapter:') && !t.includes(':merge:')) || '').replace('base_model:', '') || null });
async function hfTrending() {
  const j = await get('https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=30&full=false&config=false', { json: true });
  return { asOf: now(), fetchedAt: now(), status: 'live', source: 'Hugging Face Hub API — trending', sourceUrl: 'https://huggingface.co/models?sort=trending', items: j.map(slimHF) };
}
async function hfAbliterated() {
  const qs = ['abliterated', 'uncensored', 'heretic'];
  const all = new Map(), trend = new Map();
  for (const q of qs) {
    for (const sort of ['downloads', 'trendingScore']) {
      const j = await get(`https://huggingface.co/api/models?search=${q}&sort=${sort}&direction=-1&limit=40`, { json: true });
      for (const m of j) (sort === 'downloads' ? all : trend).set(m.id, slimHF(m));
    }
  }
  const byDownloads = [...all.values()].sort((a, b) => b.downloads - a.downloads).slice(0, 25);
  const byTrending = [...trend.values()].sort((a, b) => (b.trending ?? 0) - (a.trending ?? 0)).slice(0, 25);
  return { asOf: now(), fetchedAt: now(), status: 'live', source: 'Hugging Face Hub API — search "abliterated" / "uncensored" / "heretic"', sourceUrl: 'https://huggingface.co/models?search=abliterated', items: { byDownloads, byTrending } };
}

// ---------------- Artificial Analysis (public leaderboard page, embedded data) ----------------
async function artificialAnalysis() {
  const html = await get('https://artificialanalysis.ai/leaderboards/models', { timeout: 45000 });
  const t = nextFlight(html) || html.replace(/\\"/g, '"');
  const out = new Map();
  let idx = 0;
  while ((idx = t.indexOf('{"slug":"', idx)) !== -1) {
    const s = matchBracket(t, idx); idx += 8;
    if (!s || !s.includes('"intelligenceIndex"')) continue;
    try {
      const o = JSON.parse(s);
      if (o.intelligenceIndex == null || o.deprecated) continue;
      if (!out.has(o.slug)) out.set(o.slug, { slug: o.slug, name: o.shortName || o.name, creator: o.modelCreatorName, color: o.modelCreatorColor,
        openWeights: !!o.isOpenWeights, reasoning: !!o.isReasoning, index: +o.intelligenceIndex.toFixed(1),
        priceIn: o.price1mInputTokens ?? null, priceOut: o.price1mOutputTokens ?? null, speed: o.outputSpeed ? Math.round(o.outputSpeed) : null,
        context: o.contextWindowTokens ?? null });
    } catch {}
  }
  const items = [...out.values()].sort((a, b) => b.index - a.index);
  if (items.length < 10) throw new Error('AA parse failed');
  return { asOf: now(), fetchedAt: now(), status: 'live', source: 'Artificial Analysis Intelligence Index (public leaderboard page)', sourceUrl: 'https://artificialanalysis.ai/leaderboards/models', items: items.slice(0, 80) };
}

// ---------------- OpenRouter weekly token usage ----------------
async function openrouter() {
  const html = await get('https://openrouter.ai/rankings', { timeout: 45000 });
  const t = nextFlight(html);
  const k = t.indexOf('"queryKey":["rankings","models"');
  const start = t.lastIndexOf('{"dehydratedAt"', k);
  const q = JSON.parse(matchBracket(t, start));
  const agg = new Map();
  for (const r of q.state.data) {
    const slug = r.model_permaslug.replace(/-\d{8}$/, '');
    agg.set(slug, (agg.get(slug) || 0) + Number(r.total_prompt_tokens) + Number(r.total_completion_tokens));
  }
  const items = [...agg.entries()].map(([slug, tokens]) => ({ slug, tokens })).sort((a, b) => b.tokens - a.tokens);
  return { asOf: now(), fetchedAt: now(), status: 'live', source: 'OpenRouter rankings — top models by tokens (week view)', sourceUrl: 'https://openrouter.ai/rankings', items };
}

// ---------------- Epoch AI data centers ----------------
async function datacenters() {
  const rows = parseCSV(await get('https://epoch.ai/data/data_centers/data_centers.csv'));
  const clean = (s) => (s || '').replace(/\s*#\w+/g, '').trim();
  const items = rows.map((r) => ({ name: r.Name, h100e: Math.round(+r['Current H100 equivalents'] || 0), powerMW: +r['Current power (MW)'] || null,
    costB: +(+r['Current total capital cost (2025 USD billions)'] || 0).toFixed(1), owner: clean(r.Owner), users: clean(r.Users),
    chips: r['Current chip types'] || '', country: r.Country, project: clean(r.Project) }))
    .filter((r) => r.h100e > 0).sort((a, b) => b.h100e - a.h100e);
  return { asOf: now(), fetchedAt: now(), status: 'live', source: 'Epoch AI — Frontier Data Centers dataset (CC BY 4.0)', sourceUrl: 'https://epoch.ai/data/data-centers', unit: 'H100-equivalents', items: items.slice(0, 30) };
}

// ---------------- Used GPU prices (gpusold.com — US eBay sold medians) ----------------
const GPUS = [
  // slug, label, kind, vramGB
  ['rtx-3060-12', 'RTX 3060 12GB', 'consumer', 12], ['rtx-3090-24', 'RTX 3090', 'consumer', 24], ['rtx-3090-ti', 'RTX 3090 Ti', 'consumer', 24],
  ['rtx-4060-ti-16', 'RTX 4060 Ti 16GB', 'consumer', 16], ['rtx-4070-ti-super', 'RTX 4070 Ti Super', 'consumer', 16], ['rtx-4080-super', 'RTX 4080 Super', 'consumer', 16],
  ['rtx-4090-24', 'RTX 4090', 'consumer', 24], ['rtx-5060-ti-16', 'RTX 5060 Ti 16GB', 'consumer', 16], ['rtx-5070', 'RTX 5070', 'consumer', 12],
  ['rtx-5070-ti', 'RTX 5070 Ti', 'consumer', 16], ['rtx-5080', 'RTX 5080', 'consumer', 16], ['rtx-5090', 'RTX 5090', 'consumer', 32],
  ['rx-7900-xtx', 'RX 7900 XTX', 'consumer', 24], ['rx-9070-xt', 'RX 9070 XT', 'consumer', 16], ['arc-b580', 'Arc B580', 'consumer', 12], ['arc-a770-16', 'Arc A770 16GB', 'consumer', 16],
  ['tesla-p40', 'Tesla P40', 'server', 24], ['tesla-p100-16', 'Tesla P100 16GB', 'server', 16], ['tesla-v100-16', 'Tesla V100 16GB', 'server', 16],
  ['tesla-v100-32', 'Tesla V100 32GB', 'server', 32], ['tesla-t4', 'Tesla T4', 'server', 16], ['instinct-mi50-16', 'Instinct MI50 16GB', 'server', 16],
  ['instinct-mi50-32', 'Instinct MI50 32GB', 'server', 32], ['a100-40', 'A100 40GB', 'server', 40], ['a40', 'A40 48GB', 'server', 48],
  ['quadro-rtx-8000', 'Quadro RTX 8000', 'workstation', 48], ['rtx-a6000', 'RTX A6000', 'workstation', 48], ['rtx-a5000', 'RTX A5000', 'workstation', 24], ['rtx-6000-ada', 'RTX 6000 Ada', 'workstation', 48],
  // 8 GB SKU; VRAM stored as 64 GB (unlocked). GPU Sold started tracking this slug in late 2026.
  ['cmp-170hx', 'CMP 170HX', 'mining', 64],
];
async function usedGpus() {
  const items = [];
  for (const [slug, label, kind, vram] of GPUS) {
    try {
      const html = await get(`https://gpusold.com/gpu/${slug}`);
      const t = nextFlight(html);
      const hi = t.indexOf('"history":[');
      const history = hi > -1 ? JSON.parse(matchBracket(t, hi + 10)) : [];
      const m = html.match(/sells for about \$([\d,]+)[^.]*?based on (\d+) sales in the last (\d+) days/);
      const r = html.match(/Most sell between \$([\d,]+) and \$([\d,]+)/);
      const num = (s) => +s.replace(/,/g, '');
      const median = m ? num(m[1]) : null; // null => no reliable "typical" price today
      const last = history.at(-1);
      const weekAgo = history.at(-8);
      const item = { slug, label, kind, vram, median, lastTape: last?.median ?? null, lastDate: last?.date ?? null,
        range: r ? [num(r[1]), num(r[2])] : null, sales: m ? +m[2] : null, windowDays: m ? +m[3] : null,
        change7d: last && weekAgo ? +(((last.median - weekAgo.median) / weekAgo.median) * 100).toFixed(1) : null,
        history: history.map((h) => [h.date, h.median, h.n]), url: `https://gpusold.com/gpu/${slug}` };
      if (slug === 'cmp-170hx') item.vramNote = '64 GB after the cmpunlocker driver patch (8 GB SKU); 8 GB stock. The 10 GB SKU unlocks to 40 GB.';
      items.push(item);
    } catch (e) { console.warn('  gpu', slug, e.message); }
    await sleep(400);
  }
  if (items.length < 8) throw new Error('too few GPUs');
  return { asOf: items.map((i) => i.lastDate).filter(Boolean).sort().at(-1), fetchedAt: now(), status: 'live', source: 'GPU Sold — US eBay sold-listing medians, shipping included', sourceUrl: 'https://gpusold.com/', items };
}

// ---------------- RAM + SSD indices (RAMList daily CSV) ----------------
async function ramIndex() {
  const rows = parseCSV(await get('https://ramlist.com/ram-price-index.csv'));
  const items = rows.map((r) => ({ date: r.date, index: +r.ram_index, ddr5PerGB: +r.ddr5_price_per_gb, ddr4PerGB: +r.ddr4_price_per_gb,
    ddr5_32: +r.ddr5_32gb_median, ddr5_64: +r.ddr5_64gb_median, ddr4_32: +r.ddr4_32gb_median, ddr4_64: +r.ddr4_64gb_median }));
  return { asOf: items.at(-1).date, fetchedAt: now(), status: 'live', source: 'RAMList RAM Price Index (consumer DDR4/DDR5, new, US retail; 100 = Jun 1 2026)', sourceUrl: 'https://ramlist.com/ram-price-index', items };
}
async function ssdIndex() {
  const rows = parseCSV(await get('https://ramlist.com/ssd-price-index.csv'));
  const n = (x) => (x === '' || x == null ? null : +x);
  const items = rows.map((r) => ({ date: r.date, index: n(r.ssd_index), nvme1: n(r.nvme_1tb_price_per_tb), nvme2: n(r.nvme_2tb_price_per_tb), nvme4: n(r.nvme_4tb_price_per_tb), sata1: n(r.sata_1tb_price_per_tb), sata2: n(r.sata_2tb_price_per_tb) }));
  return { asOf: items.at(-1).date, fetchedAt: now(), status: 'live', source: 'RAMList SSD Price Index (median $/TB, new drives, US retail; 100 = Sep 2 2026)', sourceUrl: 'https://ramlist.com/ssd-price-index', items };
}

// ---------------- NVIDIA CMP 170HX — cmp.wiki community price log (fallback if GPU Sold has no page) ----------------
// Uses only rows a member reported as an actual transaction (kind "paid" or "sold"), single USD price, any variant.
async function cmp170hx() {
  const html = await get('https://cmp.wiki/prices/', { timeout: 45000 });
  const un = (x) => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/&nbsp;/g, ' ').trim();
  const rows = [];
  for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const c = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => un(x[1]));
    if (c.length >= 6 && /^\d{4}-\d{2}-\d{2}$/.test(c[0])) rows.push({ date: c[0], variant: c[1], price: c[2], cur: c[3], kind: c[4], market: c[5] });
  }
  if (rows.length < 50) throw new Error('cmp.wiki parse failed');
  const tx = rows.filter((r) => r.cur === 'USD' && (r.kind === 'paid' || r.kind === 'sold') && /^[\d,]+$/.test(r.price)).map((r) => ({ ...r, usd: +r.price.replace(/,/g, '') }));
  const med = (a) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; };
  const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1)))] : null; };
  const weeks = new Map();
  for (const r of tx) { const d = new Date(r.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const k = d.toISOString().slice(0, 10); (weeks.get(k) || weeks.set(k, []).get(k)).push(r.usd); }
  const weekly = [...weeks.entries()].sort().map(([w, a]) => [w, med(a), a.length]);
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const recent = tx.filter((r) => r.date >= cutoff).map((r) => r.usd);
  return { asOf: rows.map((r) => r.date).sort().at(-1), fetchedAt: now(), status: 'live', source: 'cmp.wiki price log — member-reported USD paid/sold prices (all variants)', sourceUrl: 'https://cmp.wiki/prices/',
    note: 'Community reports, not an eBay sold median: thin, noisy, mixes 8 GB and 10 GB cards.',
    items: { median30d: med(recent), p25: q(recent, 0.25), p75: q(recent, 0.75), n30d: recent.length, nTotal: tx.length, weekly } };
}

// ---------------- Trending AI videos — keyless YouTube channel RSS, allowlisted channels only ----------------
async function youtube() {
  const cfg = JSON.parse(await fs.readFile(path.join(OUT, 'static', 'youtube-channels.json'), 'utf8'));
  let prev = null; try { prev = JSON.parse(await fs.readFile(path.join(OUT, 'youtube.json'), 'utf8')); } catch {}
  const prevBy = new Map((prev?.items || []).map((v) => [v.id, v]));
  const kw = new RegExp(`\\b(${cfg.keywords.join('|')})`, 'i');
  const xp = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' });
  const nowMs = Date.now(), since = nowMs - (cfg.windowDays || 7) * 864e5;
  const items = []; let ok = 0, shortsSkipped = 0, filtered = 0;
  for (const ch of cfg.channels) {
    try {
      const x = xp.parse(await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.id}`));
      ok++;
      for (const e of [].concat(x.feed?.entry ?? [])) {
        const id = e['yt:videoId']; const title = String(e.title ?? '').trim(); const pub = Date.parse(e.published);
        if (!id || !(pub >= since)) continue;
        const link = [].concat(e.link ?? []).map((l) => l['@href']).find(Boolean) || `https://www.youtube.com/watch?v=${id}`;
        if (/\/shorts\//.test(link) || /#shorts?\b/i.test(title)) { shortsSkipped++; continue; }
        if (ch.aiFilter && !kw.test(title)) { filtered++; continue; }
        const views = +(e['media:group']?.['media:community']?.['media:statistics']?.['@views'] ?? NaN);
        if (!Number.isFinite(views)) continue;
        const likes = +(e['media:group']?.['media:community']?.['media:starRating']?.['@count'] ?? NaN);
        const hours = Math.max(1, (nowMs - pub) / 36e5);
        const p = prevBy.get(id); let recentVph = null;
        if (p?.views != null && p.fetchedAt) { const dh = (nowMs - Date.parse(p.fetchedAt)) / 36e5; if (dh >= 1) recentVph = Math.max(0, Math.round((views - p.views) / dh)); }
        items.push({ id, title, url: `https://www.youtube.com/watch?v=${id}`, channel: ch.name, channelId: ch.id, published: new Date(pub).toISOString(),
          views, likes: Number.isFinite(likes) ? likes : null, vph: Math.round(views / hours), recentVph, fetchedAt: now(), thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` });
      }
    } catch (e) { console.warn('  yt', ch.name, e.message); }
  }
  if (!ok) throw new Error('no YouTube feeds');
  // best-effort Shorts check for what is left: youtube.com/shorts/<id> answers 200 for a Short, 303 for a normal video
  const keep = [];
  for (const v of items) {
    try { const r = await fetch(`https://www.youtube.com/shorts/${v.id}`, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) }); if (r.status === 200) { shortsSkipped++; continue; } } catch {}
    keep.push(v);
  }
  keep.sort((a, b) => b.vph - a.vph);
  return { asOf: now(), fetchedAt: now(), status: 'live', source: `YouTube channel RSS — ${ok}/${cfg.channels.length} allowlisted channels`, sourceUrl: 'https://www.youtube.com/feeds/videos.xml',
    windowDays: cfg.windowDays || 7, shortsSkipped, filtered, items: keep.slice(0, cfg.maxItems || 24) };
}

const only = process.argv.slice(2);
const jobs = { 'stocks.json': stocks, 'news.json': news, 'youtube.json': youtube, 'hf-trending.json': hfTrending, 'hf-abliterated.json': hfAbliterated,
  'aa-leaderboard.json': artificialAnalysis, 'openrouter.json': openrouter, 'datacenters.json': datacenters,
  'gpus-used.json': usedGpus, 'cmp170hx.json': cmp170hx, 'ram.json': ramIndex, 'ssd.json': ssdIndex };
await fs.mkdir(OUT, { recursive: true });
await Promise.all(Object.entries(jobs).filter(([k]) => !only.length || only.some((o) => k.startsWith(o))).map(([k, fn]) => job(k, fn)));
await fs.writeFile(path.join(OUT, 'meta.json'), JSON.stringify({ lastRefresh: now() }, null, 1));
console.log('done', now());
