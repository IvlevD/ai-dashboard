# Deploying AI//OVERVIEW on Porkbun Static Hosting

The site is 100% static: `npm run build` writes everything to `dist/` with **relative asset paths**
(`vite.config.ts` uses `base: './'`), so the folder works at a domain root or in a sub-folder.
Data lives in `dist/data/*.json` and is just more static files.

## Current setup — hub repo `IvlevD/sites` (Nov 2026)

Porkbun GitHub Connect points at **`IvlevD/sites` → `main`** (one repo per domain; subdomain rows map to folders).
The workflow publishes `dist/` into `sites/ai/` (replacing only that folder) using the deploy key stored as the
`SITES_DEPLOY_KEY` Actions secret, and Porkbun's subdomain row `ai` → `/ai` serves it at `ai.<domain>`.
The `deploy` branch below is still published as well, for now. See the `sites` repo README.

## Option A — GitHub Connect + scheduled refresh (single-site setup)

Porkbun's GitHub Connect watches **one repo + one branch** and serves that branch's **root** as-is
(it doesn't run a build step). So a GitHub Action builds the site and pushes `dist/` to a `deploy` branch:

1. Create a GitHub repo (private is fine) and push this folder to `main`
   (`node_modules/`, `dist/` are git-ignored).
2. In the repo: **Settings → Actions → General → Workflow permissions → Read and write**.
3. Run the workflow once: **Actions → "Refresh data & publish" → Run workflow**. It creates the `deploy` branch.
4. Porkbun: **Domain Management → your domain → Static Hosting icon → GitHub Connect → connect**,
   pick the repo, then choose branch **`deploy`**. (Porkbun KB: https://kb.porkbun.com/article/145-how-to-connect-static-hosting-to-github)

From then on `.github/workflows/refresh-data.yml`:
- runs every 3 hours (cron `17 */3 * * *`, UTC), on every push to `main`, and on demand;
- runs `npm run fetch` (any source that fails keeps its previous JSON — the site never goes blank);
- builds, commits the refreshed `public/data/*.json` back to `main`, and force-pushes `dist/` to `deploy`;
- Porkbun picks up the `deploy` commit automatically.

Change the cadence by editing the cron line. GitHub may delay scheduled runs a little and pauses
schedules on repos with no activity for 60 days (the data commits count as activity).

## Option B — manual upload

```bash
npm ci
npm run fetch      # refresh data/*.json
npm run build      # -> dist/
```
Upload the **contents** of `dist/` (not the folder itself) in Porkbun's Static Hosting file upload
(Porkbun KB: https://kb.porkbun.com/article/137-how-to-set-up-static-hosting). Repeat to refresh.

## What refreshes where

| Data | How it refreshes |
|---|---|
| Stocks, news, HF trending + abliterated, Artificial Analysis, OpenRouter usage, Epoch datacenters, used-GPU prices, RAM/SSD indices | `npm run fetch` (GitHub Action) → `public/data/*.json` |
| HF trending | also re-fetched **in the browser** on page load (HF API is keyless + CORS-friendly) |
| LMArena, new-GPU retail, local AI boxes, server RAM, server-GPU asks, datacenter notes | hand-researched snapshots in `public/data/static/*.json` — edit the JSON (keep `asOf` + `sourceUrl`) |
| GPU memory-bandwidth specs, "Your fleet" | static reference/config JSON |

The page itself also reloads every 30 minutes when left open on a wall display.

## Notes / caveats
- Quotes come from CNBC's public quote service + Nasdaq's chart API (unofficial, keyless, may be delayed).
  Yahoo's chart API is rate-limited from shared IPs. If quotes break, the ticker shows the last good snapshot.
- Some sources are scraped from public pages (Artificial Analysis, OpenRouter, GPU Sold). If a site changes its
  markup the fetcher logs `✗ ... keeping previous file` and the panel keeps its last snapshot with its as-of date.
- LMArena is behind a Cloudflare bot check, so it isn't scraped; update `public/data/static/lmarena.json` by hand.
- Self-host alternative: any static server works (e.g. Caddy/nginx in a Proxmox LXC on the R730 serving `dist/`,
  with a cron job running `npm run fetch && npm run build`).
