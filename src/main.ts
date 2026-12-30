import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
echarts.use([BarChart, LineChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, CanvasRenderer]);

// ------------------------------------------------------------------ utils
type Status = 'live' | 'snapshot' | 'sample' | 'spec' | 'config' | 'stale';
const D: Record<string, any> = {};
const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector(s) as T;
const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const C = { cyan: '#22d3ee', lime: '#a3e635', pink: '#f472b6', violet: '#a78bfa', amber: '#fbbf24', red: '#fb7185', green: '#4ade80', blue: '#60a5fa', mut: '#8b95a5', dim: '#5b6575', line: 'rgba(148,163,184,.12)' };
const PALETTE = [C.cyan, C.lime, C.pink, C.violet, C.amber, C.blue, C.green, C.red, '#2dd4bf', '#f97316', '#e879f9', '#94a3b8'];
const KIND_C: Record<string, string> = { consumer: C.cyan, server: C.amber, workstation: C.violet, mining: C.pink };
const SV_PAL = PALETTE.filter((c) => c !== C.pink && c !== C.cyan);
const PINNED = ['rtx-3090-24', 'cmp-170hx'];
/** keep top-n but always include pinned cards, then re-sort */
function withPinned(all: any[], n: number, desc: boolean): any[] {
  const sorted = [...all].sort((a, b) => (desc ? b.value - a.value : a.value - b.value));
  const top = sorted.slice(0, n);
  for (const x of sorted) if (x.slug && PINNED.includes(x.slug) && !top.includes(x)) top.push(x);
  return top.map((x) => (PINNED.includes(x.slug) ? { ...x, name: '◆ ' + x.name } : x)).sort((a, b) => (desc ? b.value - a.value : a.value - b.value));
}
const usd = (n: number | null | undefined, d = 0) => (n == null || isNaN(+n) ? '—' : '$' + (+n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const compact = (n: number) => Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n: number | null | undefined, d = 1) => (n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(d)}%`);
const cls = (n: number | null | undefined) => (n == null || Math.abs(n) < 0.005 ? 'flat' : n > 0 ? 'up' : 'down');
const tz = 'America/New_York';
const fmtDate = (s?: string | null) => {
  if (!s) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const d = new Date(s); if (isNaN(+d)) return s;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz, timeZoneName: 'short' });
};
const ago = (s?: string | null) => {
  if (!s) return ''; const m = (Date.now() - +new Date(s)) / 6e4;
  if (m < 60) return `${Math.max(1, Math.round(m))}m`; if (m < 1440) return `${Math.round(m / 60)}h`; return `${Math.round(m / 1440)}d`;
};
function spark(vals: number[], w = 70, h = 20, color?: string) {
  const v = vals.filter((x) => x != null && !isNaN(x)); if (v.length < 2) return '';
  const mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - mn) / r) * (h - 4)).toFixed(1)}`).join(' ');
  const c = color || (v.at(-1)! >= v[0] ? C.green : C.red);
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><polygon points="0,${h} ${pts} ${w},${h}" fill="url(#${id})"/><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
}
// Freshness is evaluated in the browser too, so a stopped publishing workflow becomes visible.
const dayAge = (date?: string | null) => {
  if (!date) return 0;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date(date).toLocaleDateString('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const age = (Date.parse(today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 864e5;
  return Number.isFinite(age) ? age : 0;
};
function datasetStale(d: any): string {
  if (!d) return '';
  if (d.stale) return `Refresh failed${d.error ? ': ' + d.error : ''}. Showing the last saved data.`;
  if (d.fetchedAt && Date.now() - Date.parse(d.fetchedAt) > 24 * 3600e3) return 'This source has not been refreshed for more than 24 hours.';
  if ((d === D.gpus || d === D.serverAsks || d === D.gpusNew) && d.status === 'live' && dayAge(d.asOf) > 3) return 'The latest source data is more than 3 days old.';
  return '';
}
function cardStale(x: any): string {
  if (!x) return '';
  if (x.stale) return `Refresh failed${x.error ? ': ' + x.error : ''}. Last saved price data: ${fmtDate(x.lastDate)}.`;
  if (x.reported) return datasetStale(D.cmp) || (dayAge(x.lastDate) > 14 ? `Latest community report: ${fmtDate(x.lastDate)}.` : '');
  if (datasetStale(D.gpus)) return `${datasetStale(D.gpus)} Last price data: ${fmtDate(x.lastDate)}.`;
  if (!x.lastDate || dayAge(x.lastDate) > 3) return `GPU Sold has no recent daily price for this card. Last price data: ${fmtDate(x.lastDate)}.`;
  return '';
}
const staleCards = (items: any[]) => items.filter((x) => cardStale(x));
const staleCardNote = (items: any[]) => {
  const old = staleCards(items);
  if (!old.length) return '';
  if (datasetStale(D.gpus) && old.length > 3) return ` ${badge('stale')} <span class="stale-text">Showing last saved GPU prices; see each card for its date.</span>`;
  return ` ${badge('stale')} <span class="stale-text">` + old.map((x) => `${esc(x.label)} (as of ${esc(fmtDate(x.lastDate))})`).join(', ') + '.</span>';
};

const badge = (s: Status) => `<span class="badge ${s}">${s.toUpperCase()}</span>`;

async function load(name: string) {
  try { const r = await fetch(`./data/${name}?v=${Math.floor(Date.now() / 6e5)}`); if (!r.ok) throw 0; return await r.json(); }
  catch { return null; }
}

// ------------------------------------------------------------------ chart helpers
const charts = new Set<echarts.ECharts>();
const AX = { axisLine: { lineStyle: { color: C.line } }, axisTick: { show: false }, axisLabel: { color: C.mut, fontFamily: 'JetBrains Mono Variable', fontSize: 11 }, splitLine: { lineStyle: { color: 'rgba(148,163,184,.07)' } } };
const TT = { backgroundColor: 'rgba(10,12,17,.95)', borderColor: 'rgba(148,163,184,.25)', textStyle: { color: '#e6edf3', fontFamily: 'JetBrains Mono Variable', fontSize: 11.5 }, extraCssText: 'border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.6);backdrop-filter:blur(8px)' };
function mkChart(el: HTMLElement, opt: any) {
  const old = echarts.getInstanceByDom(el); if (old) { charts.delete(old); old.dispose(); }
  const ch = echarts.init(el, undefined, { renderer: 'canvas' });
  ch.setOption({ backgroundColor: 'transparent', animationDuration: 700, textStyle: { fontFamily: 'JetBrains Mono Variable' }, tooltip: { ...TT }, ...opt });
  charts.add(ch); return ch;
}
const ro = new ResizeObserver(() => charts.forEach((c) => c.resize()));
function grad(c: string, horizontal = true) {
  return new echarts.graphic.LinearGradient(0, 0, horizontal ? 1 : 0, horizontal ? 0 : 1, [{ offset: 0, color: c + '33' }, { offset: 1, color: c }]);
}
function hbar(el: HTMLElement, rows: { name: string; value: number; color?: string; extra?: string }[], o: { fmt?: (v: number) => string; min?: number; tip?: (r: any) => string } = {}) {
  const r = [...rows].reverse();
  return mkChart(el, {
    grid: { left: 8, right: 54, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: 'value', ...AX, min: o.min, axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: { type: 'category', data: r.map((x) => x.name), ...AX, axisLabel: { ...AX.axisLabel, color: '#c9d1d9', width: 170, overflow: 'truncate', fontFamily: 'Space Grotesk Variable', fontSize: 11.5 } },
    tooltip: { ...TT, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(34,211,238,.06)' } }, formatter: (p: any) => { const x = r[p[0].dataIndex]; return o.tip ? o.tip(x) : `<b>${esc(x.name)}</b><br/>${o.fmt ? o.fmt(x.value) : x.value}${x.extra ? '<br/>' + x.extra : ''}`; } },
    series: [{ type: 'bar', barWidth: '62%', data: r.map((x) => ({ value: x.value, itemStyle: { color: grad(x.color || C.cyan), borderRadius: [0, 4, 4, 0], shadowColor: (x.color || C.cyan) + '66', shadowBlur: 8 } })),
      label: { show: true, position: 'right', color: '#e6edf3', fontFamily: 'JetBrains Mono Variable', fontSize: 11, formatter: (p: any) => (o.fmt ? o.fmt(p.value) : p.value) } }],
  });
}

// ------------------------------------------------------------------ panel scaffold
interface PanelDef { id: string; title: string; idx: string; accent: string; span: [number, number, number, number, number?]; tabs?: string[]; }
function panel(def: PanelDef) {
  const el = document.createElement('section');
  el.className = 'panel'; el.id = def.id;
  const [xl, lg, md, sm, xxl] = def.span;
  el.style.cssText = `--xl:${xl};--lg:${lg};--md:${md};--sm:${sm};--xxl:${xxl ?? Math.round(xl * 1.5)};--accent:${def.accent}`;
  el.innerHTML = `<div class="p-head"><div class="p-title"><span class="idx">${def.idx}</span><h2>${esc(def.title)}</h2></div>${def.tabs ? `<div class="tabs" role="tablist">${def.tabs.map((t, i) => `<button role="tab" aria-selected="${i === 0}" data-i="${i}">${esc(t)}</button>`).join('')}</div>` : ''}</div><div class="p-body"></div><div class="p-foot"></div>`;
  $('#bento').appendChild(el);
  return el;
}
interface FootPart { status: Status; asOf?: string | null; src?: string; url?: string; extra?: string; data?: any; }
function footData(p: FootPart, el: HTMLElement) {
  if (p.data) return p.data;
  if (p.status !== 'live') return null;
  if (p.url === 'https://gpusold.com/') return D.gpus;
  if (p.url === 'https://cmp.wiki/prices/') return D.cmp;
  if (el.id === 'videos') return D.yt;
  if (p.src?.startsWith('RSS:')) return D.news;
  return ['stocks', 'news', 'hfTrending', 'hfAblit', 'aa', 'or', 'dc', 'gpus', 'ram', 'ssd', 'yt'].map((k) => D[k]).find((d) => d && p.url && d.sourceUrl === p.url);
}
function foot(el: HTMLElement, parts: FootPart[], note?: string) {
  const f = $('.p-foot', el);
  f.innerHTML = parts.map((p) => {
    const d = footData(p, el);
    const reason = datasetStale(d);
    const status: Status = reason ? 'stale' : p.status;
    const asOf = p.asOf || (reason && d ? d.asOf || d.fetchedAt : null);
    const b = reason ? `<span class="badge stale" title="${esc(reason)}">STALE</span>` : badge(status);
    return `${b}${asOf ? `<span>as of ${esc(fmtDate(asOf))}</span>` : ''}${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.src || 'source')}</a>` : p.src ? `<span>${esc(p.src)}</span>` : ''}${p.extra ? `<span>${p.extra}</span>` : ''}${reason ? `<span class="stale-text">${d?.stale ? 'refresh failed; last saved data' : 'not recently updated'}</span>` : ''}`;
  }).join('<span style="opacity:.4">·</span>') + (note ? `<span class="note">${note}</span>` : '');
}
function tabs(el: HTMLElement, render: (i: number) => void) {
  const btns = el.querySelectorAll<HTMLButtonElement>('.tabs button');
  btns.forEach((b) => b.addEventListener('click', () => { btns.forEach((x) => x.setAttribute('aria-selected', String(x === b))); render(+b.dataset.i!); }));
  render(0);
}
const body = (el: HTMLElement) => $('.p-body', el);
const missing = (el: HTMLElement, what: string) => { body(el).innerHTML = `<div class="empty">no ${esc(what)} data — run <code>npm run fetch</code></div>`; };

// ------------------------------------------------------------------ tickers
function renderTickers() {
  const st = D.stocks;
  const sTrack = $('#ticker-stocks .tk-track');
  if (st?.items?.length) {
    const html = st.items.map((q: any) => `<a class="tk-item" href="https://www.google.com/finance/quote/${q.symbol}" target="_blank" rel="noopener" title="${esc(q.name)}"><span class="tk-sym">${q.symbol}</span><span class="tk-px">${usd(q.price, 2)}</span><span class="${cls(q.changePct)}">${q.changePct > 0 ? '▲' : q.changePct < 0 ? '▼' : '■'} ${pct(q.changePct, 2)}</span>${spark(q.spark, 54, 16)}</a>`).join('')
      + `<span class="tk-item"><span class="badge ${datasetStale(st) ? 'stale' : 'live'}">${datasetStale(st) ? 'STALE' : 'DELAYED'}</span><span class="tk-time">close ${esc(fmtDate(st.asOf))} · ${esc(st.source)}</span></span>`;
    sTrack.innerHTML = html + html;
    sTrack.style.setProperty('--dur', `${Math.max(60, st.items.length * 5)}s`);
  } else sTrack.innerHTML = `<span class="tk-item"><span class="badge sample">NO DATA</span> run npm run fetch</span>`;
  const nw = D.news; const nTrack = $('#ticker-news .tk-track');
  if (nw?.items?.length) {
    const html = nw.items.slice(0, 40).map((n: any) => `<a class="tk-item" href="${esc(n.url)}" target="_blank" rel="noopener"><span class="tk-src">${esc(n.source)}</span><span class="tk-news">${esc(n.title)}</span><span class="tk-time">${ago(n.date)}</span></a>`).join('');
    nTrack.innerHTML = html + html;
    nTrack.style.setProperty('--dur', `${Math.max(120, Math.min(40, nw.items.length) * 9)}s`);
  }
}

// ------------------------------------------------------------------ panels
function kpiPanel() {
  const el = panel({ id: 'kpi', title: 'Pulse', idx: '00', accent: C.cyan, span: [12, 8, 6, 4, 18] });
  const aa = D.aa?.items?.[0], lm = D.lmarena?.items?.[0], dc = D.dc?.items?.[0];
  const g = (s: string) => D.gpus?.items?.find((x: any) => x.slug === s);
  const g3090 = g('rtx-3090-24'), gp40 = g('tesla-p40'), cmp = g('cmp-170hx');
  const ram = D.ram?.items, ssd = D.ssd?.items, nv = D.stocks?.items?.find((x: any) => x.symbol === 'NVDA');
  const r0 = ram?.at(-31) ?? ram?.[0], r1 = ram?.at(-1);
  const k = (label: string, value: string, sub: string, c: string, st: Status, sp = '', asOf?: string | null) => `<div class="kpi" style="--c:${c}"><div class="k-badge">${badge(st)}</div><div class="k-l">${label}</div><div class="k-row"><div class="k-v" title="${value}">${value}</div>${sp}</div><div class="k-s" title="${sub}${st === 'stale' ? ' · stale, as of ' + esc(fmtDate(asOf)) : ''}">${st === 'stale' ? `<span class="stale-text">stale · as of ${esc(fmtDate(asOf))}</span> · ` : ''}${sub}</div></div>`;
  body(el).innerHTML = `<div class="kpis">${[
    aa ? k('#1 AA Intelligence', esc(aa.name), `index ${aa.index} · ${esc(aa.creator)}`, C.cyan, (datasetStale(D.aa)) ? 'stale' : 'live', '', D.aa.asOf) : '',
    lm ? k('#1 LMArena text', esc(lm.model), `Elo ${lm.score} ±${lm.ci}`, C.violet, 'snapshot') : '',
    dc ? k('Biggest AI cluster', compact(dc.h100e) + ' H100e', `${esc(dc.name)} · ${dc.powerMW} MW`, C.amber, (datasetStale(D.dc)) ? 'stale' : 'live', '', D.dc.asOf) : '',
    nv ? k('NVDA', usd(nv.price, 2), `${pct(nv.changePct, 2)} · cap ${nv.marketCap ?? '—'}`, nv.changePct >= 0 ? C.green : C.red, (datasetStale(D.stocks)) ? 'stale' : 'live', spark(nv.spark, 64, 22), D.stocks.asOf) : '',
    g3090 ? k('Used RTX 3090', usd(g3090.median), `${pct(g3090.change7d)} 7d · ${g3090.sales} sold/${g3090.windowDays}d`, C.lime, (cardStale(g3090)) ? 'stale' : 'live', spark(g3090.history.map((h: any) => h[1]).slice(-60), 64, 22), g3090.lastDate) : '',
    gp40 ? k('Used Tesla P40', usd(gp40.median), `${pct(gp40.change7d)} 7d · $${(gp40.median / 24).toFixed(0)}/GB VRAM`, C.amber, (cardStale(gp40)) ? 'stale' : 'live', spark(gp40.history.map((h: any) => h[1]).slice(-60), 64, 22), gp40.lastDate) : '',
    cmp && priceOf(cmp) != null ? k('CMP 170HX · 8→64GB unlock', usd(priceOf(cmp)), cmp.median == null ? `no typical price · last daily price ${esc(fmtDate(cmp.lastDate))}` : `${cmp.reported ? `reported paid, n=${cmp.sales}/${cmp.windowDays || 30}d` : `${pct(cmp.change7d)} 7d · ${cmp.sales} sold/${cmp.windowDays}d`} · $${Math.round(cmp.median / cmp.vram)}/GB @64GB`, C.pink, (cardStale(cmp)) ? 'stale' : 'live', spark(cmp.history.map((h: any) => h[1]).slice(-60), 64, 22, C.pink), cmp.lastDate) : '',
    r1 ? k('DDR5 $/GB', usd(r1.ddr5PerGB, 2), `${pct(((r1.ddr5PerGB - r0.ddr5PerGB) / r0.ddr5PerGB) * 100)} 30d · 32GB kit ${usd(r1.ddr5_32)}`, C.pink, (datasetStale(D.ram)) ? 'stale' : 'live', spark(ram.map((x: any) => x.ddr5PerGB), 64, 22, C.pink), D.ram.asOf) : '',
    ssd?.length ? k('2TB NVMe $/TB', usd(ssd.at(-1).nvme2, 2), `4TB ${usd(ssd.at(-1).nvme4, 2)}/TB · 1TB ${usd(ssd.at(-1).nvme1, 2)}/TB`, C.blue, (datasetStale(D.ssd)) ? 'stale' : 'live', spark(ssd.map((x: any) => x.nvme2).filter(Boolean), 64, 22, C.blue), D.ssd.asOf) : '',
  ].join('')}</div>`;
  $('.p-foot', el).remove();
}

function frontierPanel() {
  const el = panel({ id: 'frontier', title: 'Frontier leaderboards', idx: '01', accent: C.cyan, span: [4, 4, 3, 4, 6], tabs: ['AA Index', 'LMArena', 'OpenRouter'] });
  tabs(el, (i) => {
    const b = body(el); b.innerHTML = '<div class="chart"></div>'; const ch = $('.chart', b);
    if (i === 0) {
      if (!D.aa) return missing(el, 'Artificial Analysis');
      // keep the best variant per model family (strip reasoning-effort suffix)
      const seen = new Set<string>(); const rows: any[] = [];
      for (const m of D.aa.items) { const base = m.name.replace(/\s*\(.*\)\s*$/, ''); if (seen.has(base)) continue; seen.add(base); rows.push(m); if (rows.length >= 14) break; }
      hbar(ch, rows.map((m) => ({ name: m.name, value: m.index, color: m.openWeights ? C.lime : C.cyan, extra: `${esc(m.creator)}${m.openWeights ? ' · open weights' : ''}<br/>$${m.priceIn ?? '?'} / $${m.priceOut ?? '?'} per 1M tok · ${m.speed ?? '?'} tok/s` })), { fmt: (v) => v.toFixed(1), min: 20 });
      foot(el, [{ status: 'live', asOf: D.aa.fetchedAt, src: 'Artificial Analysis Intelligence Index', url: D.aa.sourceUrl }], 'Best variant per model shown · lime = open weights');
    } else if (i === 1) {
      const lm = D.lmarena; if (!lm) return missing(el, 'LMArena');
      const rows = lm.items.filter((x: any) => x.rank <= 15);
      hbar(ch, rows.map((m: any) => ({ name: m.model, value: m.score, color: C.violet, extra: `${esc(m.org)} · ±${m.ci} · ${m.votes.toLocaleString()} votes${m.preliminary ? ' · preliminary' : ''}` })), { min: 1440 });
      foot(el, [{ status: 'snapshot', asOf: lm.asOf, src: 'LMArena Text Arena', url: lm.sourceUrl }], esc(lm.note));
    } else {
      const or = D.or; if (!or) return missing(el, 'OpenRouter');
      hbar(ch, or.items.slice(0, 14).map((m: any) => ({ name: m.slug, value: m.tokens, color: C.pink })), { fmt: (v) => compact(v) + ' tok' });
      foot(el, [{ status: 'live', asOf: or.fetchedAt, src: 'OpenRouter rankings (weekly tokens)', url: or.sourceUrl }], 'Real-world usage: tokens routed through OpenRouter, not a quality score');
    }
  });
}

function openModelsPanel() {
  const el = panel({ id: 'open', title: 'Open weights & HF trending', idx: '02', accent: C.lime, span: [4, 4, 3, 4, 6], tabs: ['Open (AA)', 'HF trending'] });
  tabs(el, (i) => {
    const b = body(el);
    if (i === 0) {
      if (!D.aa) return missing(el, 'AA');
      const seen = new Set<string>(); const rows: any[] = [];
      for (const m of D.aa.items.filter((x: any) => x.openWeights)) { const base = m.name.replace(/\s*\(.*\)\s*$/, ''); if (seen.has(base)) continue; seen.add(base); rows.push(m); if (rows.length >= 14) break; }
      b.innerHTML = '<div class="chart"></div>';
      hbar($('.chart', b), rows.map((m) => ({ name: m.name, value: m.index, color: C.lime, extra: `${esc(m.creator)} · $${m.priceIn ?? '?'}/$${m.priceOut ?? '?'} per 1M` })), { fmt: (v) => v.toFixed(1), min: 20 });
      foot(el, [{ status: 'live', asOf: D.aa.fetchedAt, src: 'Artificial Analysis (open-weights filter)', url: D.aa.sourceUrl }]);
    } else {
      const t = D.hfTrending; if (!t) return missing(el, 'Hugging Face');
      b.innerHTML = `<div class="scroll"><ul class="hf-list">${t.items.slice(0, 25).map((m: any, k: number) => `<li><span class="rank">${k + 1}</span><a class="hf-name" href="https://huggingface.co/${esc(m.id)}" target="_blank" rel="noopener" title="${esc(m.id)}"><span class="hf-author">${esc(m.author)}/</span>${esc(m.name)}${m.gguf ? '<span class="pill gguf">GGUF</span>' : ''}${m.pipeline ? `<span class="pill">${esc(m.pipeline)}</span>` : ''}</a><span class="hf-stat">▲${m.trending ?? '—'} · ♥${compact(m.likes)} · ↓${compact(m.downloads)}</span></li>`).join('')}</ul></div>`;
      foot(el, [{ status: 'live', asOf: t.fetchedAt, src: 'Hugging Face trending', url: t.sourceUrl, extra: t.client ? '(refreshed in browser)' : '' }]);
    }
  });
}

function ablitPanel() {
  const el = panel({ id: 'ablit', title: 'Abliterated / uncensored', idx: '03', accent: C.pink, span: [4, 4, 3, 4, 6], tabs: ['Downloads', 'Trending'] });
  tabs(el, (i) => {
    const a = D.hfAblit; if (!a) return missing(el, 'Hugging Face');
    const rows = i === 0 ? a.items.byDownloads : a.items.byTrending;
    body(el).innerHTML = `<div class="scroll"><ul class="hf-list">${rows.slice(0, 25).map((m: any, k: number) => `<li><span class="rank">${k + 1}</span><a class="hf-name" href="https://huggingface.co/${esc(m.id)}" target="_blank" rel="noopener" title="${esc(m.id)}${m.base ? ' ← ' + esc(m.base) : ''}"><span class="hf-author">${esc(m.author)}/</span>${esc(m.name)}${m.gguf ? '<span class="pill gguf">GGUF</span>' : ''}</a><span class="hf-stat">${i === 0 ? '↓' + compact(m.downloads) : '▲' + (m.trending ?? '—')} · ♥${compact(m.likes)}</span></li>`).join('')}</ul></div>`;
    foot(el, [{ status: 'live', asOf: a.fetchedAt, src: 'HF search: abliterated · uncensored · heretic', url: a.sourceUrl, extra: a.client ? '(refreshed in browser)' : '' }], 'Downloads = last 30 days (HF API)');
  });
}

function dcPanel() {
  const el = panel({ id: 'dc', title: 'AI datacenter leaderboard', idx: '04', accent: C.amber, span: [4, 4, 3, 4, 6], tabs: ['Today', '2030 planned'] });
  tabs(el, (i) => {
    const b = body(el); b.innerHTML = '<div class="chart"></div>'; const ch = $('.chart', b);
    const notes = D.dcNotes;
    if (i === 0) {
      if (!D.dc) return missing(el, 'Epoch AI');
      const ownerC: Record<string, string> = { SpaceXAI: C.amber, Oracle: C.red, Amazon: '#f97316', Microsoft: C.blue, Google: C.green, Meta: C.violet };
      hbar(ch, D.dc.items.slice(0, 14).map((d: any) => ({ name: d.name, value: d.h100e, color: ownerC[d.owner] || C.cyan, d })), {
        fmt: (v) => compact(v),
        tip: (x) => { const d = x.d; const rep = notes?.reported?.find((r: any) => r.site === d.name); return `<b>${esc(d.name)}</b><br/>${d.h100e.toLocaleString()} H100-equivalents<br/>${d.powerMW} MW · $${d.costB}B capex<br/>owner ${esc(d.owner || '—')} · users ${esc(d.users || '—')}<br/>chips ${esc(d.chips || '—')} · ${esc(d.country)}${rep ? `<br/><span style="color:${C.amber}">reported: ${esc(rep.chips)}</span>` : ''}`; } });
      foot(el, [{ status: 'live', asOf: D.dc.fetchedAt, src: 'Epoch AI data centers', url: D.dc.sourceUrl }, ...(notes ? [{ status: 'snapshot' as Status, asOf: notes.asOf, src: 'reported chip counts', url: notes.reported[0].sourceUrl }] : [])],
        'Ranked by H100-equivalents (Epoch estimate of installed compute) — raw GPU counts are rarely disclosed. Colossus 2: ≈770k Blackwell GPUs reported Oct 31.');
    } else {
      const p = notes?.planned2030; if (!p) return missing(el, 'planned');
      hbar(ch, p.items.map((d: any) => ({ name: d.name, value: d.h100e, color: C.amber })), { fmt: (v) => compact(v) });
      foot(el, [{ status: 'snapshot', asOf: notes.asOf, src: p.source, url: p.sourceUrl }]);
    }
  });
}

const owned = (slug: string) => !!D.rig?.items?.some((r: any) => r.slug === slug);
const gpuBy = (slug: string) => D.gpus?.items?.find((x: any) => x.slug === slug);
const priceOf = (g: any) => g?.median ?? g?.lastTape ?? null;

function usedGpuPanel() {
  const el = panel({ id: 'used', title: 'GPU prices — used (eBay sold)', idx: '05', accent: C.lime, span: [5, 5, 6, 4, 8] });
  const g = D.gpus; if (!g) return missing(el, 'GPU');
  const specs = D.specs?.items || {};
  const groups: [string, string][] = [['consumer', 'Consumer'], ['workstation', 'Workstation'], ['server', 'Server / datacenter'], ['mining', 'Mining → AI']];
  const cs = D.cmpSnap;
  const max = Math.max(...g.items.map((x: any) => priceOf(x) || 0));
  body(el).innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>GPU</th><th class="num">VRAM</th><th class="num">Median</th><th class="num">Typical range</th><th class="num">7d</th><th>Trend (≈90d)</th><th class="num">$/GB</th><th class="num">Sold</th></tr></thead><tbody>${groups.map(([k, label]) => `<tr class="grp"><td colspan="8">${label}</td></tr>` + g.items.filter((x: any) => x.kind === k).map((x: any) => {
    const p = priceOf(x); const thin = x.median == null;
    const stale = cardStale(x);
    const tag = (stale ? `<span class="pill stale" title="${esc(stale)}">stale · ${esc(fmtDate(x.lastDate))}</span>` : '') + (x.slug === 'cmp-100-210' ? `<a class="pill notable" href="${esc(x.specUrl || 'https://www.techpowerup.com/gpu-specs/cmp-100hx-210.c4495')}" target="_blank" rel="noopener" title="${esc(x.specs || '')}">HBM2 · PCIe 1.0 x1 ↗</a>` : '') + (x.slug === 'cmp-170hx' ? `<a class="pill notable" href="https://cmp.wiki/wiki/Unlocks" target="_blank" rel="noopener" title="${esc(cs?.verdict || '8 GB SKU unlocks to 64 GB via the cmpunlocker driver patch')}">8→64GB unlock ↗</a>` : '');
    return `<tr class="${PINNED.includes(x.slug) ? 'pin' : ''}"><td class="name"><a href="${esc(x.url)}" target="_blank" rel="noopener"${x.specs ? ` title="${esc(x.specs)}"` : ''}>${esc(x.label)}</a>${tag}${owned(x.slug) ? '<span class="pill own" title="In your fleet (my-rig.json)">yours</span>' : ''}</td><td class="num">${x.vramNote ? `<span title="${esc(x.vramNote)}">${x.vram}GB*</span>` : x.vram + 'GB'}</td><td class="num bar-cell"><div class="bar" style="width:${((p || 0) / max) * 100}%"></div><span>${usd(p)}${thin ? `<span class="pill" title="${esc(x.noPriceReason || 'Too few recent sales for a typical price; last tape median shown')}">thin</span>` : ''}${x.reported ? '<span class="pill" title="Median of member-reported USD paid/sold prices on cmp.wiki, last 30 days; not an eBay sold median">rep</span>' : ''}</span></td><td class="num" style="color:var(--dim)">${x.range ? `${usd(x.range[0])}–${usd(x.range[1])}` : '—'}</td><td class="num ${cls(x.change7d)}">${pct(x.change7d)}</td><td>${spark(x.history.map((h: any) => h[1]).slice(-90), 90, 20)}</td><td class="num">${p ? '$' + Math.round(p / x.vram) : '—'}</td><td class="num" style="color:var(--mut)">${x.sales ?? '—'}${x.windowDays ? `<span style="color:var(--dim)">/${x.windowDays}d</span>` : ''}</td></tr>`;
  }).join('')).join('')}${gpuBy('cmp-100-210') ? `<tr class="callout"><td colspan="8"><b>CMP 100-210.</b> Stock: Volta GV100, 16 GB HBM2, 829.4 GB/s, 250 W max (8-pin EPS), PCIe 1.0 x1. <a href="https://www.techpowerup.com/gpu-specs/cmp-100hx-210.c4495" target="_blank" rel="noopener">TechPowerUp specs ↗</a> · Price: ${gpuBy('cmp-100-210').median != null ? 'GPU Sold US eBay sold median' : 'GPU Sold latest daily sold median'}, <a href="${esc(gpuBy('cmp-100-210').url)}" target="_blank" rel="noopener">as of ${esc(fmtDate(gpuBy('cmp-100-210').lastDate))}</a>.</td></tr>` : ''}${cs ? `<tr class="callout"><td colspan="8"><b>Notable: CMP 170HX.</b> ${esc(cs.verdict)} ${cs.links.map((l: any) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(' · ')}</td></tr>` : ''}</tbody></table></div>`;
  const cmpUsed = gpuBy('cmp-170hx');
  const cmpFallback = !!cmpUsed?.reported;
  foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold — US eBay sold medians incl. shipping', url: g.sourceUrl }, ...(cmpFallback && D.cmp ? [{ status: 'live' as Status, asOf: D.cmp.asOf, src: 'CMP 170HX: cmp.wiki price log (GPU Sold unavailable)', url: D.cmp.sourceUrl }] : [])], cmpFallback
    ? ('* CMP 170HX VRAM = 64 GB unlocked (8 GB SKU, 8 GB stock); range = 30-day IQR of reports.' + staleCardNote(g.items))
    : ('* CMP 170HX VRAM = 64 GB unlocked (8 GB SKU, 8 GB stock). Median is the GPU Sold 8 GB page (US eBay sold, shipping included); some sales in that tape are unlocked 8 GB cards, locked cards, or 10 GB listings.' + staleCardNote(g.items)));
}

function itemSourceRetail(x: any) {
  if (x.slug === 'rtx-3090-24') return 'itc';
  if (String(x.newSrc || '').startsWith('vga.live')) return 'vga';
  if (String(x.newSrc || '').startsWith('BasketPrice')) return 'basket';
  return 'rtx';
}
function newVsUsedPanel() {
  const el = panel({ id: 'newused', title: 'New vs used vs MSRP', idx: '06', accent: C.cyan, span: [4, 4, 3, 4, 6] });
  const n = D.gpusNew; if (!n) return missing(el, 'new GPU');
  const rows = n.items.map((x: any) => ({ ...x, used: priceOf(gpuBy(x.slug)) }));
  body(el).innerHTML = '<div class="chart"></div>';
  mkChart($('.chart', el), {
    legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 11 }, itemWidth: 10, itemHeight: 8 },
    grid: { left: 6, right: 10, top: 26, bottom: 4, containLabel: true },
    xAxis: { type: 'category', data: rows.map((r: any) => r.label.replace('RTX ', '').replace(' 16GB', '').replace(' 12GB', '')), ...AX, axisLabel: { ...AX.axisLabel, interval: 0, rotate: 0, fontSize: 11, formatter: (v: string) => (v === '3090' ? '{pin|3090}' : v), rich: { pin: { color: C.lime, fontWeight: 700, fontFamily: 'JetBrains Mono Variable', fontSize: 11 } } } },
    yAxis: { type: 'log', logBase: 2, ...AX, min: 256, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + compact(v) } },
    tooltip: { ...TT, trigger: 'axis', formatter: (p: any) => { const r = rows[p[0].dataIndex]; return `<b>${esc(r.label)}</b><br/>MSRP ${usd(r.msrp)}${r.msrpSrc ? ` <span style="opacity:.6">(${esc(r.msrpSrc)})</span>` : ''}<br/>New ${r.newLow ? usd(r.newLow) : 'n/a'} <span style="opacity:.6">${esc(r.newSrc || '')}</span>${r.stale ? `<br/><b>STALE new price · as of ${esc(fmtDate(r.asOf || n.asOf))}</b>` : ''}<br/>Used median ${usd(r.used)} · as of ${esc(fmtDate(gpuBy(r.slug)?.lastDate))}${cardStale(gpuBy(r.slug)) ? ' <b>STALE</b>' : ''}${r.note ? `<br/><span style="opacity:.7;white-space:normal;display:inline-block;max-width:280px">${esc(r.note)}</span>` : ''}`; } },
    series: [
      { name: 'MSRP', type: 'bar', data: rows.map((r: any) => r.msrp), itemStyle: { color: 'rgba(148,163,184,.35)', borderRadius: [3, 3, 0, 0] }, barGap: '10%' },
      { name: 'New (lowest)', type: 'bar', data: rows.map((r: any) => r.newLow), itemStyle: { color: grad(C.cyan, false), borderRadius: [3, 3, 0, 0] } },
      { name: 'Used median', type: 'bar', data: rows.map((r: any) => r.used), itemStyle: { color: grad(C.lime, false), borderRadius: [3, 3, 0, 0] } },
    ],
  });
  const dateForNew = (name: string) => {
    const key = name === 'IT Creations' ? 'itc' : name === 'vga.live' ? 'vga' : 'rtx';
    return n.items.filter((x: any) => itemSourceRetail(x) === key).map((x: any) => x.asOf || n.asOf).sort().at(-1) || n.asOf;
  };
  const sourceRetail = (key: string) => {
    const xs = n.items.filter((x: any) => itemSourceRetail(x) === key);
    const failed = xs.length > 0 && xs.every((x: any) => x.stale);
    return { ...n, stale: !!n.stale || failed, error: n.error || (failed ? xs[0].error : undefined), asOf: xs[0]?.asOf || n.asOf };
  };
  const dynamicNew = !!n.fetchedAt;
  const staleNew = n.items.filter((x: any) => x.stale);
  const retail: FootPart[] = dynamicNew
    ? [
        { status: 'live', asOf: dateForNew('rtx.live'), src: 'new: rtx.live (retail asking prices)', url: 'https://rtx.live/', data: sourceRetail('rtx') },
        { status: 'live', asOf: dateForNew('vga.live'), src: 'new: vga.live (retail asking prices)', url: 'https://vga.live/', data: sourceRetail('vga') },
        { status: 'live', asOf: dateForNew('IT Creations'), src: 'RTX 3090: IT Creations', url: 'https://www.itcreations.com/product/132529', data: sourceRetail('itc') },
      ]
    : [{ status: n.stale ? 'stale' : 'snapshot', asOf: n.asOf, src: 'rtx.live', url: 'https://rtx.live/' }, { status: n.stale ? 'stale' : 'snapshot', asOf: n.asOf, src: 'BasketPrice', url: 'https://www.basketprice.com/gpu' }];
  foot(el, [...retail, { status: 'live', asOf: D.gpus?.asOf, src: 'used: GPU Sold', url: 'https://gpusold.com/' }], 'Log scale. New = lowest in-stock US retail. RTX 3090 "new" = leftover reseller stock (<a href="https://www.itcreations.com/product/132529" target="_blank" rel="noopener">IT Creations</a>); mainstream retail is gone. MSRP <a href="https://www.nvidia.com/en-us/geforce/news/introducing-rtx-30-series-graphics-cards/" target="_blank" rel="noopener">$1,499</a>.' + (staleNew.length ? ' Stale new prices: ' + staleNew.map((x: any) => `${esc(x.label)} (as of ${esc(fmtDate(x.asOf || n.asOf))}${x.newSrc ? ', ' + esc(String(x.newSrc).split(',')[0]) : ''})`).join(', ') + '.' : '') + staleCardNote(n.items.map((x: any) => gpuBy(x.slug)).filter(Boolean)));
}

function valuePanel() {
  const el = panel({ id: 'value', title: 'Local-AI value: perf per dollar', idx: '07', accent: C.violet, span: [4, 4, 3, 4, 6], tabs: ['Scatter', 'GB/s per $1k', '$ / GB VRAM'] });
  const g = D.gpus, specs = D.specs?.items;
  tabs(el, (i) => {
    if (!g || !specs) return missing(el, 'GPU/spec');
    const rows = g.items.map((x: any) => ({ ...x, p: priceOf(x), bw: specs[x.slug] })).filter((x: any) => x.p && x.bw);
    const b = body(el); b.innerHTML = '<div class="chart"></div>'; const ch = $('.chart', b);
    if (i === 0) {
      mkChart(ch, {
        grid: { left: 6, right: 20, top: 28, bottom: 6, containLabel: true },
        xAxis: { type: 'log', ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + compact(v) } },
        yAxis: { type: 'value', name: 'GB/s', nameTextStyle: { color: C.dim, fontSize: 11 }, ...AX },
        tooltip: { ...TT, formatter: (p: any) => { const x = p.data.x; return `<b>${esc(x.label)}</b>${owned(x.slug) ? ' <span style="color:#a3e635">· you own this</span>' : ''}<br/>${usd(x.p)} ${x.reported ? 'reported paid (cmp.wiki)' : 'used'} · ${cardStale(x) ? '<b>STALE</b> · ' : ''}as of ${esc(fmtDate(x.lastDate))}<br/> ${x.vram} GB${x.vramNote ? ' (unlocked; 8 GB stock)' : ''}<br/>${x.bw} GB/s → <b>${Math.round((x.bw / x.p) * 1000)}</b> GB/s per $1k<br/>$${Math.round(x.p / x.vram)}/GB VRAM`; } },
        series: ['consumer', 'workstation', 'server', 'mining'].map((k) => ({ name: k, type: 'scatter', data: rows.filter((x: any) => x.kind === k).map((x: any) => ({ value: [x.p, x.bw], x, symbolSize: 6 + Math.sqrt(x.vram) * 3.2 })),
          itemStyle: { color: KIND_C[k] + 'cc', borderColor: KIND_C[k], borderWidth: 1, shadowBlur: 12, shadowColor: KIND_C[k] },
          label: { show: ch.clientWidth > 480, position: 'top', color: '#c9d1d9', fontSize: 9.5, formatter: (p: any) => p.data.x.label.replace('Tesla ', '').replace('Instinct ', '').replace('RTX ', '').replace('Quadro ', '') },
          labelLayout: { hideOverlap: true } })).concat([{ name: 'pinned', type: 'scatter', z: 5, silent: true, data: rows.filter((x: any) => PINNED.includes(x.slug)).map((x: any) => ({ value: [x.p, x.bw], symbolSize: 10 + Math.sqrt(x.vram) * 3.2 })), itemStyle: { color: 'transparent', borderColor: '#fff', borderWidth: 1.5, borderType: 'dashed' } as any,
          label: { show: ch.clientWidth <= 480, position: 'right', color: '#fff', fontWeight: 700, fontSize: 10, formatter: (p: any) => (p.dataIndex === 0 && rows.filter((x: any) => PINNED.includes(x.slug))[0] ? rows.filter((x: any) => PINNED.includes(x.slug))[p.dataIndex].label.replace('RTX ', '') : rows.filter((x: any) => PINNED.includes(x.slug))[p.dataIndex].label) } } as any]),
        legend: { bottom: 0, right: 0, textStyle: { color: C.mut, fontSize: 11 }, itemWidth: 8, itemHeight: 8, show: false },
      });
    } else if (i === 1) {
      const r = withPinned(rows.map((x: any) => ({ slug: x.slug, name: x.label, value: Math.round((x.bw / x.p) * 1000), color: KIND_C[x.kind] })), 14, true);
      hbar(ch, r, { fmt: (v) => v + ' GB/s' });
    } else {
      const r = withPinned(rows.map((x: any) => ({ slug: x.slug, name: `${x.label} (${x.vram}GB${x.vramNote ? ' unlocked' : ''})`, value: Math.round(x.p / x.vram), color: KIND_C[x.kind] })), 14, false);
      hbar(ch, r, { fmt: (v) => '$' + v + '/GB' });
    }
    const cmpRep = !!gpuBy('cmp-170hx')?.reported;
    foot(el, [{ status: 'live', asOf: g.asOf, src: 'used prices: GPU Sold', url: g.sourceUrl }, { status: 'spec', src: 'bandwidth: TechPowerUp GPU DB', url: D.specs.sourceUrl }, ...(cmpRep && D.cmp ? [{ status: 'live' as Status, src: 'CMP 170HX price: cmp.wiki reports', url: D.cmp.sourceUrl }] : []), { status: 'spec' as Status, src: '170HX 1,493 GB/s', url: 'https://askgeek.io/en/gpus/NVIDIA/CMP-170HX-8-GB' }], 'x = used price (log) · y = memory bandwidth (≈ single-user LLM decode speed) · bubble = VRAM. cyan consumer · violet workstation · amber server · pink mining. Dashed ring = pinned (RTX 3090, CMP 170HX). 170HX uses its unlocked 64 GB; PCIe Gen1–2 makes model loads slow.' + staleCardNote(g.items));
  });
}

function serverTrendPanel() {
  const el = panel({ id: 'server', title: 'Server GPU sale trends', idx: '08', accent: C.amber, span: [4, 4, 3, 4, 6], tabs: ['Indexed', '$ (log)', 'Asks'] });
  const g = D.gpus;
  tabs(el, (i) => {
    const b = body(el);
    if (i === 2) {
      const a = D.serverAsks; if (!a) return missing(el, 'asks');
      b.innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>Card</th><th class="num">Median ask</th><th class="num">Change</th></tr></thead><tbody>${a.items.map((x: any) => `<tr><td class="name">${esc(x.label)}${x.stale ? `<span class="pill stale" title="${esc(x.error || '')}">stale · ${esc(fmtDate(x.asOf || a.asOf))}</span>` : ''}</td><td class="num">${usd(x.ask)}</td><td class="num" style="color:var(--mut)">${esc(x.chg)}</td></tr>`).join('')}</tbody></table></div>`;
      return foot(el, [{ status: a.status === 'live' ? 'live' : a.stale ? 'stale' : 'snapshot', asOf: a.asOf, src: 'CresvaMent eBay asking-price index', url: a.sourceUrl, data: a }], 'Asking prices, not sold prices — higher-end datacenter cards rarely sell enough on eBay for a sold median.');
    }
    if (!g) return missing(el, 'GPU');
    const sv = g.items.filter((x: any) => (x.kind === 'server' || x.slug === 'rtx-3090-24' || x.slug === 'cmp-100-210' || (i === 1 && x.slug === 'cmp-170hx')) && x.history.length > 5);
    const recorded = [...new Set(sv.flatMap((x: any) => x.history.map((h: any) => h[0])))].sort() as string[];
    // Preserve missing calendar days as gaps; never interpolate or carry prices forward.
    const dates: string[] = [];
    if (recorded.length) {
      const end = Date.parse(recorded.at(-1)! + 'T00:00:00Z');
      for (let t = Date.parse(recorded[0] + 'T00:00:00Z'); t <= end; t += 864e5) dates.push(new Date(t).toISOString().slice(0, 10));
    }
    b.innerHTML = '<div class="chart"></div>';
    mkChart($('.chart', b), {
      legend: { top: 0, left: 0, right: 0, type: 'scroll', data: [...sv].sort((a: any, b: any) => Number(b.kind === 'mining') - Number(a.kind === 'mining')).map((x: any) => x.label.replace('Tesla ', '').replace('Instinct ', '') + (x.slug === 'rtx-3090-24' ? ' (ref)' : x.slug === 'cmp-170hx' && x.reported ? ' (weekly, reported)' : '') + (cardStale(x) ? ` (stale · ${String(x.lastDate || '').slice(5)})` : '')), textStyle: { color: C.mut, fontSize: 11 }, itemWidth: 12, itemHeight: 3, pageTextStyle: { color: C.mut }, pageIconColor: C.cyan },
      grid: { left: 6, right: 12, top: 30, bottom: 6, containLabel: true },
      xAxis: { type: 'category', data: dates, boundaryGap: false, ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: string) => v.slice(5) } },
      yAxis: i === 0 ? { type: 'value', ...AX, scale: true, axisLabel: { ...AX.axisLabel, formatter: (v: number) => v.toFixed(0) } } : { type: 'log', ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + compact(v) } },
      tooltip: { ...TT, trigger: 'axis', valueFormatter: (v: number) => (v == null ? '—' : i === 0 ? v.toFixed(1) : usd(v)) },
      series: sv.map((x: any, k: number) => {
        const m = new Map(x.history.map((h: any) => [h[0], h[1]])); const first = x.history[0][1];
        const ref = x.slug === 'rtx-3090-24', cm = x.slug === 'cmp-170hx', c100 = x.slug === 'cmp-100-210', old = !!cardStale(x);
        return { name: x.label.replace('Tesla ', '').replace('Instinct ', '') + (ref ? ' (ref)' : cm && x.reported ? ' (weekly, reported)' : '') + (old ? ` (stale · ${String(x.lastDate || '').slice(5)})` : ''), type: 'line', smooth: 0.3, showSymbol: true, symbolSize: cm && x.reported ? 4 : 0, connectNulls: !!(cm && x.reported), z: ref || cm || c100 ? 4 : 2, lineStyle: { width: ref || cm || c100 ? 2.4 : 1.8, type: ref || old || c100 ? 'dashed' : 'solid' }, color: ref ? C.cyan : cm ? C.pink : c100 ? '#f0abfc' : SV_PAL[k % SV_PAL.length],
          data: dates.map((d, j) => {
            const v = m.get(d) as number | null | undefined;
            if (v == null) return null;
            const value = i === 0 ? +((v / first) * 100).toFixed(1) : v;
            const isolated = m.get(dates[j - 1]) == null && m.get(dates[j + 1]) == null;
            return isolated ? { value, symbol: 'circle', symbolSize: 4 } : value;
          }) };
      }),
    });
    const cmpRep = !!gpuBy('cmp-170hx')?.reported;
    foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold daily sold medians', url: g.sourceUrl }, ...(cmpRep && D.cmp ? [{ status: 'live' as Status, asOf: D.cmp.asOf, src: 'CMP 170HX: cmp.wiki price log', url: D.cmp.sourceUrl }] : [])], ((i === 0 ? 'Indexed: 100 = first tracked day for each card (window differs per card, ≈2–4 months). Dashed = RTX 3090 consumer reference. CMP 170HX is on the $ tab only: its post-unlock run would flatten this scale.' : (cmpRep ? 'Dashed = RTX 3090 consumer reference. Pink = CMP 170HX, weekly median of member-reported paid/sold prices (<a href="https://cmp.wiki/prices/" target="_blank" rel="noopener">cmp.wiki</a>), not eBay sold data.' : 'Dashed = RTX 3090 consumer reference. Pink = CMP 170HX, GPU Sold daily US eBay sold medians for the 8 GB page (shipping included).') ) + ' Dashed light pink = CMP 100-210. Gaps = no recorded daily price.' + staleCardNote(sv)));
  });
}

function popularityPanel() {
  const el = panel({ id: 'pop', title: 'Popularity — units sold / week', idx: '09', accent: C.cyan, span: [3, 3, 3, 4, 4] });
  const g = D.gpus; if (!g) return missing(el, 'GPU');
  const rows = withPinned(g.items.filter((x: any) => x.sales && x.windowDays && !x.reported && !x.noPriceReason).map((x: any) => ({ slug: x.slug, name: x.label, value: +((x.sales / x.windowDays) * 7).toFixed(1), color: KIND_C[x.kind] })), 14, true);
  body(el).innerHTML = '<div class="chart"></div>';
  hbar($('.chart', el), rows, { fmt: (v) => v.toFixed(0) });
  foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold sale counts (US eBay)', url: g.sourceUrl }], 'Tracked AI-relevant cards only; normalised from each card\'s 14/30-day window.' + staleCardNote(g.items.filter((x: any) => rows.some((r: any) => r.name.replace(/^◆ /, '') === x.label))));
}

function videosPanel() {
  const el = panel({ id: 'videos', title: 'Trending AI videos — known creators, last 7 days', idx: '16', accent: C.red, span: [12, 8, 6, 4, 18] });
  const y = D.yt; if (!y?.items?.length) return missing(el, 'YouTube');
  const fmtAge = (iso: string) => { const h = (Date.now() - +new Date(iso)) / 36e5; return h < 24 ? `${Math.max(1, Math.round(h))}h` : `${Math.round(h / 24)}d`; };
  body(el).innerHTML = `<div class="yt">${y.items.map((v: any, i: number) => `<a class="yt-card" href="${esc(v.url)}" target="_blank" rel="noopener" title="${esc(v.title)}">
    <div class="yt-th"><img loading="lazy" src="${esc(v.thumb)}" alt=""/><span class="yt-rank">${i + 1}</span><span class="yt-vph">${compact(v.vph)}/h</span></div>
    <div class="yt-t">${esc(v.title)}</div>
    <div class="yt-m"><span class="yt-ch">${esc(v.channel)}</span><span>${compact(v.views)} views</span><span>${fmtAge(v.published)}</span>${v.recentVph != null ? `<span class="yt-now" title="views/hour since the previous fetch">now ${compact(v.recentVph)}/h</span>` : ''}</div></a>`).join('')}</div>`;
  // show only complete rows so the strip never ends ragged
  const grid = $('.yt', el) as HTMLElement;
  const fit = () => {
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    const want = +getComputedStyle(grid).getPropertyValue('--yt-rows') || 2;
    const rows = Math.max(1, Math.min(want, Math.floor(y.items.length / cols)));
    grid.style.gridTemplateRows = `repeat(${rows}, auto)`;
    [...grid.children].forEach((c, i) => ((c as HTMLElement).style.display = i < cols * rows ? '' : 'none'));
  };
  fit(); new ResizeObserver(fit).observe(el);
  foot(el, [{ status: 'live', asOf: y.asOf, src: y.source, url: 'https://github.com/IvlevD/ai-dashboard/blob/main/public/data/static/youtube-channels.json' }],
    `Ranked by views per hour since publish (badge). Allowlist of 12 verified channels; Fireship & Lex Fridman kept only when the title matches AI keywords. Shorts excluded best-effort (RSS /shorts/ link, #shorts title, /shorts/ URL check), so a Short can occasionally slip through. RSS view counts can lag YouTube by hours. "now" = views/h since the previous 3-hourly fetch.`);
}

function boxesPanel() {
  const el = panel({ id: 'boxes', title: 'Local AI boxes', idx: '10', accent: C.violet, span: [5, 4, 3, 4, 5], tabs: ['$ / GB memory', 'Table'] });
  const bx = D.boxes;
  tabs(el, (i) => {
    if (!bx) return missing(el, 'boxes');
    const b = body(el);
    if (i === 0) {
      b.innerHTML = '<div class="chart"></div>';
      const r = bx.items.map((x: any) => ({ name: x.name, value: Math.round(x.price / x.memGB), color: x.type.startsWith('unified') ? C.violet : C.cyan, x })).sort((a: any, c: any) => a.value - c.value);
      hbar($('.chart', b), r, { fmt: (v) => '$' + v + '/GB', tip: (o) => `<b>${esc(o.x.name)}</b><br/>${usd(o.x.price)} · ${o.x.memGB} GB ${esc(o.x.type)}<br/>${o.x.bwGBs ? o.x.bwGBs + ' GB/s' : 'bandwidth n/a'}${o.x.note ? '<br/>' + esc(o.x.note) : ''}` });
    } else {
      b.innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>Box</th><th class="num">Price</th><th class="num">Memory</th><th class="num">GB/s</th><th class="num">$/GB</th></tr></thead><tbody>${bx.items.map((x: any) => `<tr><td class="name" title="${esc(x.type)}">${esc(x.name)}</td><td class="num">${usd(x.price)}</td><td class="num">${x.memGB} GB</td><td class="num">${x.bwGBs ?? '—'}</td><td class="num">$${Math.round(x.price / x.memGB)}</td></tr>`).join('')}</tbody></table></div>`;
    }
    foot(el, [{ status: 'snapshot', asOf: bx.asOf, src: 'Underclassic local AI computers', url: bx.sourceUrl }], 'violet = unified memory · cyan = discrete VRAM');
  });
}

function ramPanel() {
  const el = panel({ id: 'ram', title: 'RAM prices', idx: '11', accent: C.pink, span: [4, 4, 3, 4, 5], tabs: ['$/GB', 'Kits'] });
  const r = D.ram;
  tabs(el, (i) => {
    if (!r) return missing(el, 'RAM');
    body(el).innerHTML = '<div class="chart"></div>';
    const s = (name: string, key: string, c: string) => ({ name, type: 'line', smooth: 0.25, showSymbol: false, data: r.items.map((x: any) => x[key] || null), color: c, lineStyle: { width: 2, shadowBlur: 10, shadowColor: c }, areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: c + '40' }, { offset: 1, color: c + '00' }]) } });
    mkChart($('.chart', el), {
      legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 11 }, itemWidth: 12, itemHeight: 3 },
      grid: { left: 6, right: 10, top: 26, bottom: 6, containLabel: true },
      xAxis: { type: 'category', data: r.items.map((x: any) => x.date), boundaryGap: false, ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: string) => v.slice(5) } },
      yAxis: { type: 'value', ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + v } },
      tooltip: { ...TT, trigger: 'axis', valueFormatter: (v: number) => usd(v, 2) },
      series: i === 0 ? [s('DDR5 $/GB', 'ddr5PerGB', C.pink), s('DDR4 $/GB', 'ddr4PerGB', C.violet)] : [s('DDR5 32GB', 'ddr5_32', C.pink), s('DDR5 64GB', 'ddr5_64', C.amber), s('DDR4 32GB', 'ddr4_32', C.violet), s('DDR4 64GB', 'ddr4_64', C.cyan)],
    });
    const l = r.items.at(-1);
    foot(el, [{ status: 'live', asOf: r.asOf, src: 'RAMList RAM Price Index', url: r.sourceUrl, extra: `index ${l.index.toFixed(1)} (100 = Jun 1 2026)` }], 'Consumer DIMMs, new, US retail medians. Some series step when the tracked basket changes.');
  });
}

function serverRamPanel() {
  const el = panel({ id: 'sram', title: 'Server RAM & DRAM spot', idx: '12', accent: C.amber, span: [4, 4, 3, 4, 4] });
  const m = D.serverMem; if (!m) return missing(el, 'server memory');
  const ch = m.contractChange;
  body(el).innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>DDR5 ECC RDIMM (new)</th><th class="num">Price</th><th class="num">$/GB</th></tr></thead><tbody>${m.rdimmDDR5.items.map((x: any) => `<tr><td class="name">${x.label}${x.note ? `<span class="pill" title="${esc(x.note)}">stale</span>` : ''}</td><td class="num">${usd(x.price)}</td><td class="num">$${(x.price / parseInt(x.label)).toFixed(0)}</td></tr>`).join('')}
  <tr class="grp"><td colspan="3">DDR4 ECC RDIMM — used (R730-compatible)</td></tr>${m.rdimmDDR4Used.items.map((x: any) => `<tr><td class="name"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label.replace(' (used)', ''))}</a></td><td class="num">${usd(x.low)}<span style="color:var(--dim)"> low</span></td><td class="num">${usd(x.medianAsk)}<span style="color:var(--dim)"> ask</span></td></tr>`).join('')}
  <tr class="grp"><td colspan="3">DRAM chips (TrendForce)</td></tr>${m.dramSpot.items.map((x: any) => `<tr><td class="name">${esc(x.label)}</td><td class="num" colspan="2">${usd(x.price, 2)}</td></tr>`).join('')}
  <tr><td class="name">${esc(ch.label)}</td><td class="num" colspan="2">${usd(ch.from, 2)} → <b style="color:var(--red)">${usd(ch.to, 0)}</b> <span style="color:var(--dim)">${ch.fromDate}→${ch.toDate}</span></td></tr></tbody></table></div>`;
  foot(el, [{ status: 'snapshot', asOf: m.rdimmDDR5.asOf, src: 'Capital & Compute', url: m.rdimmDDR5.sourceUrl }, { status: 'snapshot', asOf: m.rdimmDDR4Used.asOf, src: 'DIMMsum', url: m.rdimmDDR4Used.sourceUrl }, { status: 'snapshot', asOf: m.dramSpot.asOf, src: 'TrendForce', url: m.dramSpot.sourceUrl }, { status: 'snapshot', src: "Tom's Hardware", url: ch.sourceUrl }]);
}

function ssdPanel() {
  const el = panel({ id: 'ssd', title: 'SSD prices ($/TB)', idx: '13', accent: C.blue, span: [5, 4, 3, 4, 9] });
  const s = D.ssd; if (!s) return missing(el, 'SSD');
  body(el).innerHTML = '<div class="chart"></div>';
  const items = s.items.filter((x: any) => x.nvme1 || x.nvme2 || x.nvme4);
  const ln = (name: string, key: string, c: string) => ({ name, type: 'line', smooth: 0.25, showSymbol: false, connectNulls: true, data: items.map((x: any) => x[key]), color: c, lineStyle: { width: 2, shadowBlur: 8, shadowColor: c } });
  mkChart($('.chart', el), {
    legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 11 }, itemWidth: 12, itemHeight: 3 },
    grid: { left: 6, right: 10, top: 26, bottom: 6, containLabel: true },
    xAxis: { type: 'category', data: items.map((x: any) => x.date), boundaryGap: false, ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: string) => v.slice(5) } },
    yAxis: { type: 'value', ...AX, scale: true, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + v } },
    tooltip: { ...TT, trigger: 'axis', valueFormatter: (v: number) => (v == null ? '—' : usd(v, 2) + '/TB') },
    series: [ln('1TB NVMe', 'nvme1', C.cyan), ln('2TB NVMe', 'nvme2', C.blue), ln('4TB NVMe', 'nvme4', C.violet), ln('1TB SATA', 'sata1', C.amber), ln('2TB SATA', 'sata2', C.mut)],
  });
  foot(el, [{ status: 'live', asOf: s.asOf, src: 'RAMList SSD Price Index', url: s.sourceUrl, extra: `index ${s.items.at(-1).index}` }], 'PCIe 4.0 NVMe & SATA, new, US retail median $/TB.');
}

function rigPanel() {
  const el = panel({ id: 'rig', title: 'Your fleet', idx: '14', accent: C.lime, span: [3, 4, 3, 4, 4] });
  const r = D.rig; if (!r) return missing(el, 'rig');
  let total = 0, priced = 0;
  const gpus = r.items.filter((x: any) => x.vramGB);
  const vram = gpus.reduce((a: number, x: any) => a + x.vramGB, 0);
  const uni = r.items.reduce((a: number, x: any) => a + (x.unifiedGB || 0), 0);
  const sysRam = r.items.reduce((a: number, x: any) => a + (x.ramGB || 0), 0);
  body(el).innerHTML = `<div class="rig">${r.items.map((x: any) => {
    const g = x.slug ? gpuBy(x.slug) : null; const p = priceOf(g); if (p) { total += p; priced++; }
    const mem = x.unifiedGB ? `${x.unifiedGB} GB unified` : `${x.ramGB} GB${x.ramNote ? ' ' + x.ramNote : ''} RAM`;
    const spec = [x.cpu, x.kind === 'mac' && x.gpu ? x.gpu : null, mem, x.storage ? x.storage + ' SSD' : null].filter(Boolean).join(' · ');
    const right = g ? `<div class="r-v">${p ? usd(p) : '—'}</div><div class="r-c ${cls(g.change7d)}">${pct(g.change7d)} 7d</div>`
      : `<div class="r-v r-u">${x.unifiedGB ? x.unifiedGB + ' GB' : '—'}</div><div class="r-c" style="color:var(--dim)">${x.unifiedGB ? 'unified' : ''}</div>`;
    return `<div class="rig-card"><div class="r-l"><div class="r-n">${esc(x.name)}${g && cardStale(g) ? `<span class="pill stale" title="${esc(cardStale(g))}">stale · ${esc(fmtDate(g.lastDate))}</span>` : ''}${x.role ? `<span class="pill">${esc(x.role)}</span>` : ''}</div><div class="r-r" title="${esc(spec)}">${esc(spec)}</div>${x.vramGB ? `<div class="r-g">${esc(x.gpu)} · ${x.vramGB} GB</div>` : ''}</div><div>${right}</div></div>`;
  }).join('')}<div class="rig-card rig-sum"><div><div class="r-n">Fleet totals</div><div class="r-r">${gpus.length} GPUs · ${vram} GB VRAM · ${uni} GB unified · ${sysRam} GB system RAM</div></div><div><div class="r-v" style="color:var(--cyan)">${usd(total)}</div><div class="r-c" style="color:var(--dim)">GPU resale (${priced})</div></div></div></div>`;
  foot(el, [{ status: 'config', asOf: r.asOf, src: 'my-rig.json' }, { status: 'live', asOf: D.gpus?.asOf, src: 'used values: GPU Sold', url: 'https://gpusold.com/' }], 'GPU resale = used eBay sold median per discrete card; Macs shown by unified memory.' + staleCardNote(r.items.map((x: any) => x.slug ? gpuBy(x.slug) : null).filter(Boolean)));
}

function headlinesPanel() {
  const el = panel({ id: 'news', title: 'Headlines', idx: '15', accent: C.pink, span: [3, 8, 3, 4, 9] });
  const n = D.news; if (!n) return missing(el, 'news');
  body(el).innerHTML = `<div class="scroll"><ul class="hf-list news-list">${n.items.slice(0, 30).map((x: any) => `<li><span class="rank">${ago(x.date)}</span><a class="hf-name" href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.title)}">${esc(x.title)}</a><span class="hf-stat tk-src">${esc(x.source)}</span></li>`).join('')}</ul></div>`;
  foot(el, [{ status: 'live', asOf: n.fetchedAt, src: 'RSS: ' + n.source, url: n.sourceUrl }]);
}

// ------------------------------------------------------------------ client-side live refresh (CORS-friendly, keyless)
async function clientRefreshHF() {
  try {
    const slim = (m: any) => ({ id: m.id, author: m.id.split('/')[0], name: m.id.split('/')[1], downloads: m.downloads, likes: m.likes, trending: m.trendingScore ?? null, pipeline: m.pipeline_tag || null, gguf: (m.tags || []).includes('gguf') });
    const r = await fetch('https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=30');
    if (!r.ok) return;
    const j = await r.json();
    if (Array.isArray(j) && j.length) { D.hfTrending = { ...D.hfTrending, items: j.map(slim), fetchedAt: new Date().toISOString(), client: true }; const t = $('#open .tabs button[aria-selected="true"]') as HTMLButtonElement; if (t?.dataset.i === '1') t.click(); }
  } catch { /* offline or blocked: keep snapshot */ }
}


// ------------------------------------------------------------------ trending orchestration / harnesses / ComfyUI vision models
const dayLabel = (d?: string | null) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');
function trendTable(rows: any[], kind: 'repo' | 'comfy') {
  if (kind === 'repo') {
    return `<div class="scroll"><table class="tbl trend"><thead><tr><th>#</th><th>Project</th><th class="num" title="GitHub stars gained in the last 7 UTC days">★ gained 7d</th><th class="num" title="Change vs the 7 days before">vs prev 7d</th><th>Daily ★ (28d)</th><th class="num" title="Total stars (all time, not the trend metric)">Total ★</th></tr></thead><tbody>${rows.map((x) => {
      const delta = x.gainedPrev7d ? ((x.gained7d - x.gainedPrev7d) / x.gainedPrev7d) * 100 : null;
      return `<tr><td class="rank">${x.rank}</td><td class="name"><a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.repo)} — ${esc(x.description)}">${esc(x.name)}</a><span class="tp-repo">${esc(x.repo)}</span>${x.discovered ? '<span class="pill" title="Found by GitHub topic/keyword search, not in the curated list">discovered</span>' : ''}${x.stale ? `<span class="pill stale" title="${esc(x.error || 'refresh failed')}">stale</span>` : ''}</td><td class="num bar-cell"><div class="bar" style="width:${((x.gained7d / Math.max(1, rows[0].gained7d)) * 100).toFixed(1)}%"></div><span>+${(+x.gained7d).toLocaleString('en-US')}</span></td><td class="num ${cls(delta)}">${delta == null ? '—' : pct(delta, 0)}</td><td>${spark((x.daily || []).map((d: any) => d[1]), 80, 18, C.cyan)}</td><td class="num" style="color:var(--mut)">${compact(x.stars)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  return `<div class="scroll"><table class="tbl trend comfy"><thead><tr><th>#</th><th>Model</th><th>Type</th><th>ComfyUI support</th><th class="num" title="Hugging Face trending score">▲ trend</th><th class="num" title="Hugging Face downloads, last 30 days">↓ 30d</th></tr></thead><tbody>${rows.map((x) => `<tr><td class="rank">${x.rank}</td><td class="name"><a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.id)}">${esc(x.id.split('/')[1])}</a><span class="tp-repo">${esc(x.author)}</span></td><td><span class="pill tp-type">${esc(x.type)}</span></td><td class="tp-sup"><a href="${esc(x.support.url)}" target="_blank" rel="noopener" title="${esc(x.support.kind)}${x.support.customNodes?.length ? ' · ' + esc(x.support.customNodes.join(', ')) : ''}">${esc(x.support.label)} ↗</a><span class="tp-kind">${esc(x.support.kind)}${x.support.templates > 1 ? ` · ${x.support.templates} templates` : ''}</span></td><td class="num bar-cell"><div class="bar" style="width:${((x.trending / Math.max(1, rows[0].trending)) * 100).toFixed(1)}%"></div><span>${x.trending}</span></td><td class="num" style="color:var(--mut)">${x.downloads == null ? '—' : compact(x.downloads)}</td></tr>`).join('')}</tbody></table></div>`;
}
function agentTrendPanel(kind: 'orchestration' | 'harness') {
  const orch = kind === 'orchestration';
  const el = panel({ id: orch ? 'orch' : 'harness', title: orch ? 'Trending orchestration software' : 'Trending agent harnesses', idx: orch ? '17' : '18', accent: orch ? C.violet : C.cyan, span: [4, 4, 3, 4, 6] });
  const d = D.agentTooling; const rows = d?.items?.[kind];
  if (!rows?.length) { missing(el, orch ? 'orchestration' : 'harness'); return; }
  body(el).innerHTML = trendTable(rows, 'repo');
  const w = d.window ? `${dayLabel(d.window[0])} – ${dayLabel(d.window[1])} UTC` : 'last 7 UTC days';
  foot(el, [{ status: 'live', asOf: d.fetchedAt, src: 'GitHub stargazer history', url: d.sourceUrl, data: d }],
    `Ranked by GitHub stars gained, ${w} (today partial). Total ★ is all-time and not the trend metric. ${orch ? 'Agent orchestration frameworks, multi-agent coordinators and AI workflow tools.' : 'Agent/coding harnesses that run models (not evaluation harnesses).'} Candidates: curated list + GitHub topic/keyword search (${d.discovered ?? 0} discovered this run).${d.failedRepos ? ` ${d.failedRepos} repo refresh(es) failed; their last saved counts are marked stale.` : ''}`);
}
function comfyVisionPanel() {
  const el = panel({ id: 'comfy', title: 'ComfyUI vision models — trending', idx: '19', accent: C.lime, span: [4, 8, 6, 4, 6] });
  const d = D.comfyVision;
  if (!d?.items?.length) { missing(el, 'ComfyUI model'); return; }
  body(el).innerHTML = trendTable(d.items, 'comfy');
  foot(el, [{ status: 'live', asOf: d.fetchedAt, src: 'Hugging Face trending score', url: d.sourceUrl, data: d }, { status: 'live', asOf: d.fetchedAt, src: 'Comfy-Org workflow templates', url: d.templatesUrl, data: d }],
    `Ranked by Hugging Face trending score, window: current snapshot at fetch time (no fixed window published). Downloads: last 30 days. Image, video and vision models only, and only where ComfyUI support is verified: the weights are loaded by an official open-source ComfyUI template (hosted partner-API templates excluded) or published by Comfy-Org. ${d.verifiedModels ?? '—'} verified repos checked across ${d.templatesChecked ?? '—'} templates. Community fine-tunes not referenced by an official template are left out.`);
}

// ------------------------------------------------------------------ boot
function clock() {
  const n = new Date();
  $('#clock').textContent = n.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz, hour12: false }) + ' ET';
}
async function boot() {
  clock(); setInterval(clock, 15000);
  const files: Record<string, string> = { stocks: 'stocks.json', news: 'news.json', hfTrending: 'hf-trending.json', hfAblit: 'hf-abliterated.json', aa: 'aa-leaderboard.json', or: 'openrouter.json', dc: 'datacenters.json', gpus: 'gpus-used.json', ram: 'ram.json', ssd: 'ssd.json', meta: 'meta.json',
    lmarena: 'static/lmarena.json', gpusNew: 'static/gpus-new.json', specs: 'static/gpu-specs.json', boxes: 'static/local-boxes.json', serverMem: 'static/server-memory.json', serverAsks: 'static/server-gpu-asks.json', dcNotes: 'static/datacenter-notes.json', yt: 'youtube.json', rig: 'static/my-rig.json', cmp: 'cmp170hx.json', cmpSnap: 'static/cmp-170hx.json', agentTooling: 'agent-tooling.json', comfyVision: 'comfyui-vision.json' };
  files.serverAsks = 'server-gpu-asks.json';
  files.gpusNew = 'gpus-new.json';
  await Promise.all(Object.entries(files).map(async ([k, f]) => (D[k] = await load(f))));
  D.serverAsks ??= await load('static/server-gpu-asks.json');
  D.gpusNew ??= await load('static/gpus-new.json');
  // CMP 170HX: prefer GPU Sold eBay sold medians (tracked on /gpu/cmp-170hx). Fall back to the cmp.wiki report series if that page is missing.
  const CMP_VRAM_NOTE = '64 GB after the cmpunlocker driver patch (8 GB SKU); 8 GB stock. The 10 GB SKU unlocks to 40 GB.';
  if (gpuBy('cmp-170hx')) {
    const card = gpuBy('cmp-170hx');
    card.kind = 'mining';
    card.vram = 64;
    card.vramNote = card.vramNote || CMP_VRAM_NOTE;
  } else if (D.gpus?.items && D.cmp?.items) {
    const c = D.cmp.items;
    D.gpus.items.push({ slug: 'cmp-170hx', label: 'CMP 170HX', kind: 'mining', vram: 64, vramNote: CMP_VRAM_NOTE, reported: true,
      median: c.median30d, lastTape: null, lastDate: D.cmp.asOf, range: c.p25 != null ? [c.p25, c.p75] : null, sales: c.n30d, windowDays: 30, change7d: null,
      history: c.weekly, url: D.cmp.sourceUrl });
  }
  const lr = D.meta?.lastRefresh;
  const failedFeeds = Object.values(D).filter((d: any) => d && typeof d === 'object' && d.stale).length;
  $('#refresh').innerHTML = `<span class="dot"></span>data refreshed ${lr ? esc(fmtDate(lr)) + ` (${ago(lr)} ago)` : '—'}${failedFeeds ? ` · <span class="stale-text">${failedFeeds} stale source${failedFeeds === 1 ? '' : 's'}</span>` : ''}`;
  $('#foot-meta').textContent = lr ? `last fetch ${fmtDate(lr)}` : '';
  renderTickers();
  kpiPanel(); frontierPanel(); openModelsPanel(); ablitPanel(); videosPanel();
  dcPanel(); usedGpuPanel(); valuePanel();
  serverTrendPanel(); newVsUsedPanel(); popularityPanel(); rigPanel();
  agentTrendPanel('orchestration'); agentTrendPanel('harness'); comfyVisionPanel();
  boxesPanel(); ramPanel(); ssdPanel(); serverRamPanel(); headlinesPanel();
  ro.observe(document.body);
  document.fonts?.ready.then(() => charts.forEach((c) => c.resize()));
  if (!new URLSearchParams(location.search).has('static')) clientRefreshHF();
  // reload page data every 30 min when left open on a wall display
  setTimeout(() => location.reload(), 30 * 60 * 1000);
}
boot();
