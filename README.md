# AI//OVERVIEW

Personal dark "mission control" dashboard for AI models, compute, GPUs and home-lab part prices.
Vite + vanilla TypeScript + ECharts. Static output, no backend.

```bash
npm install
npm run fetch     # pull live data into public/data/*.json  (≈20 s)
npm run dev       # http://localhost:5173
npm run build     # static site -> dist/
npm run preview   # serve dist/ on :4173
npm run shots     # screenshots at 3440x1440, 5120x1440, 932x430, 744x1133, 1133x744 (needs preview running)
```

Every panel footer shows a status badge — **LIVE** (fetched by script/browser), **STALE** (refresh failed or data is old; original date retained), **SNAPSHOT** (researched, dated),
**SPEC** (manufacturer spec), **CONFIG** (your own settings), **SAMPLE** (placeholder; none currently used) — plus an as-of date and a source link.

Layout breakpoints: ≥4200px 18-col (5120 super-ultrawide) · 2400–4199 12-col (3440 ultrawide) ·
1300–2399 8-col (desktop) · 900–1299 6-col (iPad mini landscape, iPhone Pro Max landscape; short-viewport
compaction below 500px tall) · 600–899 4-col (iPad mini portrait) · <600 single column.

See DEPLOY.md for Porkbun hosting + scheduled refresh.
