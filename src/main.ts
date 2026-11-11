import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
echarts.use([BarChart, LineChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, CanvasRenderer]);

// ------------------------------------------------------------------ utils
type Status = 'live' | 'snapshot' | 'sample' | 'spec' | 'config';
const D: Record<string, any> = {};
const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector(s) as T;
const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const C = { cyan: '#22d3ee', lime: '#a3e635', pink: '#f472b6', violet: '#a78bfa', amber: '#fbbf24', red: '#fb7185', green: '#4ade80', blue: '#60a5fa', mut: '#8b95a5', dim: '#5b6575', line: 'rgba(148,163,184,.12)' };
const PALETTE = [C.cyan, C.lime, C.pink, C.violet, C.amber, C.blue, C.green, C.red, '#2dd4bf', '#f97316', '#e879f9', '#94a3b8'];
const KIND_C: Record<string, string> = { consumer: C.cyan, server: C.amber, workstation: C.violet };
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
const badge = (s: Status) => `<span class="badge ${s}">${s.toUpperCase()}</span>`;

async function load(name: string) {
  try { const r = await fetch(`./data/${name}?v=${Math.floor(Date.now() / 6e5)}`); if (!r.ok) throw 0; return await r.json(); }
  catch { return null; }
}

// ------------------------------------------------------------------ chart helpers
const charts = new Set<echarts.ECharts>();
const AX = { axisLine: { lineStyle: { color: C.line } }, axisTick: { show: false }, axisLabel: { color: C.mut, fontFamily: 'JetBrains Mono Variable', fontSize: 10.5 }, splitLine: { lineStyle: { color: 'rgba(148,163,184,.07)' } } };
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
      label: { show: true, position: 'right', color: '#e6edf3', fontFamily: 'JetBrains Mono Variable', fontSize: 10.5, formatter: (p: any) => (o.fmt ? o.fmt(p.value) : p.value) } }],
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
function foot(el: HTMLElement, parts: { status: Status; asOf?: string | null; src?: string; url?: string; extra?: string }[], note?: string) {
  const f = $('.p-foot', el);
  f.innerHTML = parts.map((p) => `${badge(p.status)}${p.asOf ? `<span>as of ${esc(fmtDate(p.asOf))}</span>` : ''}${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.src || 'source')}</a>` : p.src ? `<span>${esc(p.src)}</span>` : ''}${p.extra ? `<span>${p.extra}</span>` : ''}`).join('<span style="opacity:.4">·</span>') + (note ? `<span class="note">${note}</span>` : '');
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
      + `<span class="tk-item"><span class="badge live">DELAYED</span><span class="tk-time">close ${esc(fmtDate(st.asOf))} · ${esc(st.source)}</span></span>`;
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
  const g3090 = g('rtx-3090-24'), gp40 = g('tesla-p40');
  const ram = D.ram?.items, ssd = D.ssd?.items, nv = D.stocks?.items?.find((x: any) => x.symbol === 'NVDA');
  const r0 = ram?.at(-31) ?? ram?.[0], r1 = ram?.at(-1);
  const k = (label: string, value: string, sub: string, c: string, st: Status, sp = '') => `<div class="kpi" style="--c:${c}"><div class="k-badge">${badge(st)}</div><div class="k-l">${label}</div><div class="k-row"><div class="k-v" title="${value}">${value}</div>${sp}</div><div class="k-s" title="${sub}">${sub}</div></div>`;
  body(el).innerHTML = `<div class="kpis">${[
    aa ? k('#1 AA Intelligence', esc(aa.name), `index ${aa.index} · ${esc(aa.creator)}`, C.cyan, 'live') : '',
    lm ? k('#1 LMArena text', esc(lm.model), `Elo ${lm.score} ±${lm.ci}`, C.violet, 'snapshot') : '',
    dc ? k('Biggest AI cluster', compact(dc.h100e) + ' H100e', `${esc(dc.name)} · ${dc.powerMW} MW`, C.amber, 'live') : '',
    nv ? k('NVDA', usd(nv.price, 2), `${pct(nv.changePct, 2)} · cap ${nv.marketCap ?? '—'}`, nv.changePct >= 0 ? C.green : C.red, 'live', spark(nv.spark, 64, 22)) : '',
    g3090 ? k('Used RTX 3090', usd(g3090.median), `${pct(g3090.change7d)} 7d · ${g3090.sales} sold/${g3090.windowDays}d`, C.lime, 'live', spark(g3090.history.map((h: any) => h[1]).slice(-60), 64, 22)) : '',
    gp40 ? k('Used Tesla P40', usd(gp40.median), `${pct(gp40.change7d)} 7d · $${(gp40.median / 24).toFixed(0)}/GB VRAM`, C.amber, 'live', spark(gp40.history.map((h: any) => h[1]).slice(-60), 64, 22)) : '',
    r1 ? k('DDR5 $/GB', usd(r1.ddr5PerGB, 2), `${pct(((r1.ddr5PerGB - r0.ddr5PerGB) / r0.ddr5PerGB) * 100)} 30d · 32GB kit ${usd(r1.ddr5_32)}`, C.pink, 'live', spark(ram.map((x: any) => x.ddr5PerGB), 64, 22, C.pink)) : '',
    ssd?.length ? k('2TB NVMe $/TB', usd(ssd.at(-1).nvme2, 2), `4TB ${usd(ssd.at(-1).nvme4, 2)}/TB · 1TB ${usd(ssd.at(-1).nvme1, 2)}/TB`, C.blue, 'live', spark(ssd.map((x: any) => x.nvme2).filter(Boolean), 64, 22, C.blue)) : '',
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

const gpuBy = (slug: string) => D.gpus?.items?.find((x: any) => x.slug === slug);
const priceOf = (g: any) => g?.median ?? g?.lastTape ?? null;

function usedGpuPanel() {
  const el = panel({ id: 'used', title: 'GPU prices — used (eBay sold)', idx: '05', accent: C.lime, span: [5, 5, 6, 4, 8] });
  const g = D.gpus; if (!g) return missing(el, 'GPU');
  const specs = D.specs?.items || {};
  const groups: [string, string][] = [['consumer', 'Consumer'], ['workstation', 'Workstation'], ['server', 'Server / datacenter']];
  const max = Math.max(...g.items.map((x: any) => priceOf(x) || 0));
  body(el).innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>GPU</th><th class="num">VRAM</th><th class="num">Median</th><th class="num">Typical range</th><th class="num">7d</th><th>Trend (≈90d)</th><th class="num">$/GB</th><th class="num">Sold</th></tr></thead><tbody>${groups.map(([k, label]) => `<tr class="grp"><td colspan="8">${label}</td></tr>` + g.items.filter((x: any) => x.kind === k).map((x: any) => {
    const p = priceOf(x); const thin = x.median == null;
    return `<tr><td class="name"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a></td><td class="num">${x.vram}GB</td><td class="num bar-cell"><div class="bar" style="width:${((p || 0) / max) * 100}%"></div><span>${usd(p)}${thin ? '<span class="pill" title="Too few recent sales for a typical price; last tape median shown">thin</span>' : ''}</span></td><td class="num" style="color:var(--dim)">${x.range ? `${usd(x.range[0])}–${usd(x.range[1])}` : '—'}</td><td class="num ${cls(x.change7d)}">${pct(x.change7d)}</td><td>${spark(x.history.map((h: any) => h[1]).slice(-90), 90, 20)}</td><td class="num">${p ? '$' + Math.round(p / x.vram) : '—'}</td><td class="num" style="color:var(--mut)">${x.sales ?? '—'}${x.windowDays ? `<span style="color:var(--dim)">/${x.windowDays}d</span>` : ''}</td></tr>`;
  }).join('')).join('')}</tbody></table></div>`;
  foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold — US eBay sold medians incl. shipping', url: g.sourceUrl }], specs ? '' : '');
}

function newVsUsedPanel() {
  const el = panel({ id: 'newused', title: 'New vs used vs MSRP', idx: '06', accent: C.cyan, span: [4, 4, 3, 4, 6] });
  const n = D.gpusNew; if (!n) return missing(el, 'new GPU');
  const rows = n.items.map((x: any) => ({ ...x, used: priceOf(gpuBy(x.slug)) }));
  body(el).innerHTML = '<div class="chart"></div>';
  mkChart($('.chart', el), {
    legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 10.5 }, itemWidth: 10, itemHeight: 8 },
    grid: { left: 6, right: 10, top: 26, bottom: 4, containLabel: true },
    xAxis: { type: 'category', data: rows.map((r: any) => r.label.replace('RTX ', '').replace(' 16GB', '').replace(' 12GB', '')), ...AX, axisLabel: { ...AX.axisLabel, interval: 0, rotate: 0, fontSize: 10 } },
    yAxis: { type: 'log', logBase: 2, ...AX, min: 256, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + compact(v) } },
    tooltip: { ...TT, trigger: 'axis', valueFormatter: (v: number) => usd(v) },
    series: [
      { name: 'MSRP', type: 'bar', data: rows.map((r: any) => r.msrp), itemStyle: { color: 'rgba(148,163,184,.35)', borderRadius: [3, 3, 0, 0] }, barGap: '10%' },
      { name: 'New (lowest)', type: 'bar', data: rows.map((r: any) => r.newLow), itemStyle: { color: grad(C.cyan, false), borderRadius: [3, 3, 0, 0] } },
      { name: 'Used median', type: 'bar', data: rows.map((r: any) => r.used), itemStyle: { color: grad(C.lime, false), borderRadius: [3, 3, 0, 0] } },
    ],
  });
  foot(el, [{ status: 'snapshot', asOf: n.asOf, src: 'rtx.live', url: 'https://rtx.live/' }, { status: 'snapshot', src: 'BasketPrice', url: 'https://www.basketprice.com/gpu' }, { status: 'live', src: 'used: GPU Sold', url: 'https://gpusold.com/' }], 'Log scale. New = lowest in-stock US retail; memory shortage has pushed street prices far above MSRP.');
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
        yAxis: { type: 'value', name: 'GB/s', nameTextStyle: { color: C.dim, fontSize: 10 }, ...AX },
        tooltip: { ...TT, formatter: (p: any) => { const x = p.data.x; return `<b>${esc(x.label)}</b><br/>${usd(x.p)} used · ${x.vram} GB<br/>${x.bw} GB/s → <b>${Math.round((x.bw / x.p) * 1000)}</b> GB/s per $1k<br/>$${Math.round(x.p / x.vram)}/GB VRAM`; } },
        series: ['consumer', 'workstation', 'server'].map((k) => ({ name: k, type: 'scatter', data: rows.filter((x: any) => x.kind === k).map((x: any) => ({ value: [x.p, x.bw], x, symbolSize: 6 + Math.sqrt(x.vram) * 3.2 })),
          itemStyle: { color: KIND_C[k] + 'cc', borderColor: KIND_C[k], borderWidth: 1, shadowBlur: 12, shadowColor: KIND_C[k] },
          label: { show: ch.clientWidth > 480, position: 'top', color: '#c9d1d9', fontSize: 9.5, formatter: (p: any) => p.data.x.label.replace('Tesla ', '').replace('Instinct ', '').replace('RTX ', '').replace('Quadro ', '') } })),
        legend: { bottom: 0, right: 0, textStyle: { color: C.mut, fontSize: 10 }, itemWidth: 8, itemHeight: 8, show: false },
      });
    } else if (i === 1) {
      const r = rows.map((x: any) => ({ name: x.label, value: Math.round((x.bw / x.p) * 1000), color: KIND_C[x.kind] })).sort((a: any, b: any) => b.value - a.value).slice(0, 14);
      hbar(ch, r, { fmt: (v) => v + ' GB/s' });
    } else {
      const r = rows.map((x: any) => ({ name: `${x.label} (${x.vram}GB)`, value: Math.round(x.p / x.vram), color: KIND_C[x.kind] })).sort((a: any, b: any) => a.value - b.value).slice(0, 14);
      hbar(ch, r, { fmt: (v) => '$' + v + '/GB' });
    }
    foot(el, [{ status: 'live', asOf: g.asOf, src: 'used prices: GPU Sold', url: g.sourceUrl }, { status: 'spec', src: 'bandwidth: TechPowerUp GPU DB', url: D.specs.sourceUrl }], 'x = used price (log) · y = memory bandwidth (≈ single-user LLM decode speed) · bubble = VRAM. cyan consumer · violet workstation · amber server');
  });
}

function serverTrendPanel() {
  const el = panel({ id: 'server', title: 'Server GPU sale trends', idx: '08', accent: C.amber, span: [4, 4, 3, 4, 6], tabs: ['Indexed', '$ (log)', 'Asks'] });
  const g = D.gpus;
  tabs(el, (i) => {
    const b = body(el);
    if (i === 2) {
      const a = D.serverAsks; if (!a) return missing(el, 'asks');
      b.innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>Card</th><th class="num">Median ask</th><th class="num">Change</th></tr></thead><tbody>${a.items.map((x: any) => `<tr><td class="name">${esc(x.label)}</td><td class="num">${usd(x.ask)}</td><td class="num" style="color:var(--mut)">${esc(x.chg)}</td></tr>`).join('')}</tbody></table></div>`;
      return foot(el, [{ status: 'snapshot', asOf: a.asOf, src: 'CresvaMent eBay asking-price index', url: a.sourceUrl }], 'Asking prices, not sold prices — higher-end datacenter cards rarely sell enough on eBay for a sold median.');
    }
    if (!g) return missing(el, 'GPU');
    const sv = g.items.filter((x: any) => x.kind === 'server' && x.history.length > 5);
    const dates = [...new Set(sv.flatMap((x: any) => x.history.map((h: any) => h[0])))].sort() as string[];
    b.innerHTML = '<div class="chart"></div>';
    mkChart($('.chart', b), {
      legend: { top: 0, left: 0, right: 0, type: 'scroll', textStyle: { color: C.mut, fontSize: 10 }, itemWidth: 12, itemHeight: 3, pageTextStyle: { color: C.mut }, pageIconColor: C.cyan },
      grid: { left: 6, right: 12, top: 30, bottom: 6, containLabel: true },
      xAxis: { type: 'category', data: dates, boundaryGap: false, ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: string) => v.slice(5) } },
      yAxis: i === 0 ? { type: 'value', ...AX, scale: true, axisLabel: { ...AX.axisLabel, formatter: (v: number) => v.toFixed(0) } } : { type: 'log', ...AX, axisLabel: { ...AX.axisLabel, formatter: (v: number) => '$' + compact(v) } },
      tooltip: { ...TT, trigger: 'axis', valueFormatter: (v: number) => (v == null ? '—' : i === 0 ? v.toFixed(1) : usd(v)) },
      series: sv.map((x: any, k: number) => {
        const m = new Map(x.history.map((h: any) => [h[0], h[1]])); const first = x.history[0][1];
        return { name: x.label.replace('Tesla ', '').replace('Instinct ', ''), type: 'line', smooth: 0.3, showSymbol: false, connectNulls: true, lineStyle: { width: 1.8 }, color: PALETTE[k % PALETTE.length],
          data: dates.map((d) => { const v = m.get(d) as number | undefined; return v == null ? null : i === 0 ? +((v / first) * 100).toFixed(1) : v; }) };
      }),
    });
    foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold daily sold medians', url: g.sourceUrl }], i === 0 ? 'Indexed: 100 = first tracked day for each card (window differs per card, ≈2–4 months).' : '');
  });
}

function popularityPanel() {
  const el = panel({ id: 'pop', title: 'Popularity — units sold / week', idx: '09', accent: C.cyan, span: [3, 3, 3, 4, 4] });
  const g = D.gpus; if (!g) return missing(el, 'GPU');
  const rows = g.items.filter((x: any) => x.sales && x.windowDays).map((x: any) => ({ name: x.label, value: +((x.sales / x.windowDays) * 7).toFixed(1), color: KIND_C[x.kind] })).sort((a: any, b: any) => b.value - a.value).slice(0, 14);
  body(el).innerHTML = '<div class="chart"></div>';
  hbar($('.chart', el), rows, { fmt: (v) => v.toFixed(0) });
  foot(el, [{ status: 'live', asOf: g.asOf, src: 'GPU Sold sale counts (US eBay)', url: g.sourceUrl }], 'Tracked AI-relevant cards only; normalised from each card\'s 14/30-day window.');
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
      legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 10 }, itemWidth: 12, itemHeight: 3 },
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
    legend: { top: 0, right: 0, textStyle: { color: C.mut, fontSize: 10 }, itemWidth: 12, itemHeight: 3 },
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
  let total = 0;
  body(el).innerHTML = `<div class="rig">${r.items.map((x: any) => {
    const g = x.slug ? gpuBy(x.slug) : null; const p = priceOf(g); if (p) total += p;
    const nw = D.gpusNew?.items?.find((n: any) => n.slug === x.slug);
    return `<div class="rig-card"><div><div class="r-n">${esc(x.name)}</div><div class="r-r">${esc(x.gpu)} · ${esc(x.mem)} · ${esc(x.role)}</div></div><div><div class="r-v">${p ? usd(p) : '<span style="color:var(--dim);font-size:13px">not tracked</span>'}</div><div class="r-c ${cls(g?.change7d)}">${g ? `${pct(g.change7d)} 7d` : ''}${nw ? ` <span style="color:var(--dim)">· new ${usd(nw.newLow)}</span>` : ''}</div></div>${g ? `<div style="grid-column:1/-1">${spark(g.history.map((h: any) => h[1]), 300, 22, C.lime).replace('width="300"', 'width="100%" preserveAspectRatio="none"')}</div>` : ''}</div>`;
  }).join('')}<div class="rig-card"><div><div class="r-n">GPU resale value</div><div class="r-r">tracked cards only</div></div><div class="r-v" style="color:var(--cyan)">${usd(total)}</div></div></div>`;
  foot(el, [{ status: 'config', src: 'my-rig.json' }, { status: 'live', asOf: D.gpus?.asOf, src: 'used values: GPU Sold', url: 'https://gpusold.com/' }]);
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

// ------------------------------------------------------------------ boot
function clock() {
  const n = new Date();
  $('#clock').textContent = n.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz, hour12: false }) + ' ET';
}
async function boot() {
  clock(); setInterval(clock, 15000);
  const files: Record<string, string> = { stocks: 'stocks.json', news: 'news.json', hfTrending: 'hf-trending.json', hfAblit: 'hf-abliterated.json', aa: 'aa-leaderboard.json', or: 'openrouter.json', dc: 'datacenters.json', gpus: 'gpus-used.json', ram: 'ram.json', ssd: 'ssd.json', meta: 'meta.json',
    lmarena: 'static/lmarena.json', gpusNew: 'static/gpus-new.json', specs: 'static/gpu-specs.json', boxes: 'static/local-boxes.json', serverMem: 'static/server-memory.json', serverAsks: 'static/server-gpu-asks.json', dcNotes: 'static/datacenter-notes.json', rig: 'static/my-rig.json' };
  await Promise.all(Object.entries(files).map(async ([k, f]) => (D[k] = await load(f))));
  const lr = D.meta?.lastRefresh;
  $('#refresh').innerHTML = `<span class="dot"></span>data refreshed ${lr ? esc(fmtDate(lr)) + ` (${ago(lr)} ago)` : '—'}`;
  $('#foot-meta').textContent = lr ? `last fetch ${fmtDate(lr)}` : '';
  renderTickers();
  kpiPanel(); frontierPanel(); openModelsPanel(); ablitPanel();
  dcPanel(); usedGpuPanel(); valuePanel();
  serverTrendPanel(); newVsUsedPanel(); popularityPanel(); rigPanel();
  boxesPanel(); ramPanel(); ssdPanel(); serverRamPanel(); headlinesPanel();
  ro.observe(document.body);
  document.fonts?.ready.then(() => charts.forEach((c) => c.resize()));
  if (!new URLSearchParams(location.search).has('static')) clientRefreshHF();
  // reload page data every 30 min when left open on a wall display
  setTimeout(() => location.reload(), 30 * 60 * 1000);
}
boot();
