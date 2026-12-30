import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Trending orchestration software, trending agent harnesses, and ComfyUI vision models.
// Orchestration / harnesses: ranked by GitHub stars gained in the last 7 UTC days (today included, partial),
//   from GitHub's stargazer history endpoint (GET /repos/{owner}/{repo}/stargazers/history).
// ComfyUI models: ranked by Hugging Face trendingScore, limited to repos whose weights an official
//   Comfy-Org workflow template downloads, or that Comfy-Org itself publishes.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 ai-dashboard/0.1 (personal)';
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;
const MAX_RETRY_WAIT = 5000;
const MAX_TOTAL_RETRY_WAIT = 20000;

// ------------------------------------------------------------------ GitHub
function ghHeaders() {
  const tok = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  return { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(tok ? { authorization: 'Bearer ' + tok } : {}) };
}
const ghAuthed = !!(process.env.GITHUB_TOKEN || process.env.GH_TOKEN);
let ghRequests = 0;
let ghStopped = null;
const ghLimits = {};
const retryBudget = { github: 0, other: 0 };

async function retrying(url, headers = {}, timeout = 20000, kind = 'json', bucket = 'other') {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...headers }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
      if (!res.ok) {
        let detail = '';
        try { const body = JSON.parse(await res.text()); detail = String(body.message || body.error || ''); } catch {}
        const e = new Error(res.status + ' ' + url + (detail ? ' (' + detail.slice(0, 160) + ')' : ''));
        e.status = res.status; e.headers = res.headers; e.detail = detail;
        throw e;
      }
      if (bucket === 'github') {
        ghRequests++;
        const remaining = res.headers.get('x-ratelimit-remaining');
        if (remaining != null) ghLimits[res.headers.get('x-ratelimit-resource') || 'core'] = { limit: +(res.headers.get('x-ratelimit-limit') || 0), remaining: +remaining };
      }
      return kind === 'json' ? await res.json() : await res.text();
    } catch (e) {
      const limited = isRateLimit(e);
      const transient = e.status ? e.status >= 500 || e.status === 408
        : e.name === 'TimeoutError' || e.name === 'AbortError' || e instanceof TypeError;
      if ((!limited && !transient) || attempt >= 2) throw e;
      let wait = 1000 * (attempt + 1);
      const retryAfter = e.headers?.get('retry-after');
      if (retryAfter) {
        const n = Number(retryAfter);
        wait = Number.isFinite(n) ? n * 1000 : Date.parse(retryAfter) - Date.now();
      } else if (limited && e.headers?.get('x-ratelimit-remaining') === '0') {
        const reset = +(e.headers?.get('x-ratelimit-reset') || 0) * 1000;
        if (reset) wait = reset - Date.now();
      }
      if (!Number.isFinite(wait)) throw e;
      wait = Math.max(0, wait);
      // Never wait longer than the cap, and never retry before the server allows it.
      if (wait > MAX_RETRY_WAIT || retryBudget[bucket] + wait > MAX_TOTAL_RETRY_WAIT) throw e;
      retryBudget[bucket] += wait;
      console.warn('  retrying ' + url.replace('https://api.github.com', '') + ' after ' + (e.status || e.name) + '; waiting ' + wait / 1000 + 's');
      await sleep(wait);
    }
  }
}
function isRateLimit(e) {
  if (e.status === 429) return true;
  return e.status === 403 && (e.headers?.get('x-ratelimit-remaining') === '0' || !!e.headers?.get('retry-after') || /rate limit|abuse detection|secondary/i.test(e.detail || ''));
}
const getJSON = (url, headers = {}, timeout = 20000) => retrying(url, headers, timeout, 'json', 'other');
const getText = (url, timeout = 20000) => retrying(url, {}, timeout, 'text', 'other');

async function gh(pathname) {
  if (ghStopped) throw ghStopped;
  try { return await retrying('https://api.github.com' + pathname, ghHeaders(), 20000, 'json', 'github'); }
  catch (e) {
    // An exhausted quota or a denied token affects every repository.
    if (isRateLimit(e) || e.status === 401 || e.status === 403) ghStopped = e;
    throw e;
  }
}

async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
  return out;
}

// Curated seeds. cat: 'orchestration' | 'harness'.
const SEEDS = [
  ['langchain-ai/langgraph', 'orchestration', 'LangGraph'],
  ['crewAIInc/crewAI', 'orchestration', 'CrewAI'],
  ['microsoft/autogen', 'orchestration', 'AutoGen'],
  ['microsoft/agent-framework', 'orchestration', 'Microsoft Agent Framework'],
  ['n8n-io/n8n', 'orchestration', 'n8n'],
  ['langgenius/dify', 'orchestration', 'Dify'],
  ['FoundationAgents/MetaGPT', 'orchestration', 'MetaGPT'],
  ['google/adk-python', 'orchestration', 'Google ADK (Python)'],
  ['openai/openai-agents-python', 'orchestration', 'OpenAI Agents SDK'],
  ['mastra-ai/mastra', 'orchestration', 'Mastra'],
  ['FlowiseAI/Flowise', 'orchestration', 'Flowise'],
  ['langflow-ai/langflow', 'orchestration', 'Langflow'],
  ['deepset-ai/haystack', 'orchestration', 'Haystack'],
  ['huggingface/smolagents', 'orchestration', 'smolagents'],
  ['agno-agi/agno', 'orchestration', 'Agno'],
  ['pydantic/pydantic-ai', 'orchestration', 'Pydantic AI'],
  ['microsoft/semantic-kernel', 'orchestration', 'Semantic Kernel'],
  ['agentscope-ai/agentscope', 'orchestration', 'AgentScope'],
  ['camel-ai/camel', 'orchestration', 'CAMEL'],
  ['openai/swarm', 'orchestration', 'OpenAI Swarm'],
  ['activepieces/activepieces', 'orchestration', 'Activepieces'],
  ['simstudioai/sim', 'orchestration', 'Sim'],
  ['triggerdotdev/trigger.dev', 'orchestration', 'Trigger.dev'],
  ['Significant-Gravitas/AutoGPT', 'orchestration', 'AutoGPT'],
  ['paperclipai/paperclip', 'orchestration', 'Paperclip'],
  ['stablyai/orca', 'orchestration', 'Orca'],
  ['pingdotgg/t3code', 'orchestration', 'T3 Code'],
  ['getpaseo/paseo', 'orchestration', 'Paseo'],
  ['OrchestratorInc/agent-orchestrator', 'orchestration', 'Agent Orchestrator'],
  ['anthropics/claude-code', 'harness', 'Claude Code'],
  ['openai/codex', 'harness', 'Codex CLI'],
  ['anomalyco/opencode', 'harness', 'OpenCode'],
  ['cline/cline', 'harness', 'Cline'],
  ['Aider-AI/aider', 'harness', 'Aider'],
  ['aaif-goose/goose', 'harness', 'Goose'],
  ['OpenHands/OpenHands', 'harness', 'OpenHands'],
  ['NousResearch/hermes-agent', 'harness', 'Hermes Agent'],
  ['google-gemini/gemini-cli', 'harness', 'Gemini CLI'],
  ['earendil-works/pi', 'harness', 'Pi'],
  ['Kilo-Org/kilocode', 'harness', 'Kilo Code'],
  ['deepseek-ai/deepseek-harness', 'harness', 'DeepSeek Harness'],
  ['openclaw/openclaw', 'harness', 'OpenClaw'],
  ['QwenLM/qwen-code', 'harness', 'Qwen Code'],
  ['charmbracelet/crush', 'harness', 'Crush'],
  ['continuedev/continue', 'harness', 'Continue'],
  ['openinterpreter/openinterpreter', 'harness', 'Open Interpreter'],
  ['langchain-ai/deepagents', 'harness', 'Deep Agents'],
  ['bytedance/deer-flow', 'harness', 'DeerFlow'],
  ['xai-org/grok-build', 'harness', 'Grok Build'],
  ['zai-org/ZCode', 'harness', 'ZCode'],
  ['1jehuang/jcode', 'harness', 'jcode'],
  ['CodebuffAI/freebuff', 'harness', 'Freebuff'],
  ['google-antigravity/antigravity-cli', 'harness', 'Antigravity CLI'],
];

const DISCOVERY = [
  'topic:agent-orchestration', 'topic:multi-agent', 'topic:agentic-workflow', 'topic:agent-framework',
  'topic:agent-harness', 'topic:coding-agent', 'topic:cli-agent', '"agent harness" in:description', '"coding agent" in:description',
];
const EXCLUDE_RE = /\b(awesome|curated|tutorial|course|book|guide|roadmap|interview|dataset|benchmark|leaderboard|evaluation harness|eval harness|paper|list of|collection of|plugin|skills?|best[- ]practices?|vocabulary|design|mcp|devtools|compress[a-z]*|proxy|studio|learning difficult)\b/i;
const EXCLUDE_REPOS = new Set(['affaan-m/ecc', 'gogs/gogs', 'infiniflow/ragflow', 'nocobase/nocobase', 'mintplex-labs/anything-llm', 'lobehub/lobehub', 'jnmetacode/agency-agents-zh', 'browser-use/video-use', 'neavo/linguagacha', 'gastownhall/beads', 'microsoft/tokeneconomizer', 'agentsmd/agents.md']);
const ORCH_RE = /(orchestrat|multi-?agent (framework|system)|agent(ic)? workflow|workflow (automation|builder|engine)|agent framework|framework for (building|orchestrating)[^.]{0,40}agents|manage (ai )?agents|fleet of (bots|agents)|control claude code, codex)/i;
const HARNESS_RE = /(coding agent|agent harness|agentic coding|ai pair programming|cli agent|runs in your terminal|personal (ai )?agent|ai agent for your (desktop|terminal))/i;

function classify(repo) {
  const text = (repo.description || '') + ' ' + (repo.topics || []).join(' ');
  const name = repo.full_name.toLowerCase();
  if (EXCLUDE_REPOS.has(name) || repo.archived || repo.fork) return null;
  if (EXCLUDE_RE.test(text) || /awesome/i.test(name)) return null;
  if ((repo.stargazers_count || 0) < 1500) return null;
  const topics = repo.topics || [];
  const orch = ORCH_RE.test(text) || topics.includes('agent-orchestration');
  const harn = HARNESS_RE.test(text) || topics.includes('coding-agent') || topics.includes('cli-agent');
  if (/workspace for coding agents|runtime your coding agents|cross-harness|orchestrate|supervising coding agents/i.test(repo.description || '')) return 'orchestration';
  if (orch && !harn) return 'orchestration';
  if (harn && !orch) return 'harness';
  if (orch && harn) return /orchestrat|workspace|runtime|fleet|manage/i.test(repo.description || '') ? 'orchestration' : 'harness';
  return null;
}

function dailySeries(history, endMs) {
  const byDay = new Map();
  for (const w of history) {
    if (!w || !Number.isFinite(w.week) || !Array.isArray(w.days)) throw new Error('unrecognized star history');
    w.days.forEach((d, i) => {
      if (!Number.isFinite(d) || d < 0) throw new Error('invalid star history count');
      byDay.set(new Date(w.week * 1000 + i * DAY).toISOString().slice(0, 10), d);
    });
  }
  const keys = [...byDay.keys()].sort();
  if (!keys.length) return [];
  const days = [];
  const last = Date.parse(new Date(endMs).toISOString().slice(0, 10) + 'T00:00:00Z');
  for (let t = Date.parse(keys[0] + 'T00:00:00Z'); t <= last; t += DAY) {
    const k = new Date(t).toISOString().slice(0, 10);
    days.push([k, byDay.get(k) || 0]);
  }
  return days;
}
const sum = (arr) => arr.reduce((a, [, d]) => a + d, 0);

async function repoTrend(fullName, endMs) {
  const info = await gh('/repos/' + fullName);
  if (info.archived) return { repo: info.full_name, archived: true };
  const hist = await gh('/repos/' + info.full_name + '/stargazers/history?per_page=30&page=1');
  if (!Array.isArray(hist) || !hist.length) throw new Error('empty star history');
  const days = dailySeries(hist, endMs);
  if (!days.length) throw new Error('empty star history');
  const last7 = days.slice(-7);
  return {
    repo: info.full_name, url: info.html_url, stars: info.stargazers_count, description: info.description || '',
    language: info.language || null, createdAt: info.created_at?.slice(0, 10) || null, archived: false,
    gained7d: sum(last7), gainedPrev7d: sum(days.slice(-14, -7)), gained28d: sum(days.slice(-28)),
    window: [last7[0]?.[0], last7.at(-1)?.[0]],
    daily: days.slice(-28).map(([d, n]) => [d, n]),
  };
}

export async function agentTooling() {
  const started = Date.now();
  console.log('  GitHub authentication: ' + (ghAuthed ? 'token' : 'none (unauthenticated)'));
  const cands = new Map();
  for (const [repo, cat, name] of SEEDS) cands.set(repo.toLowerCase(), { repo, cat, name, discovered: false });
  let discovered = 0, queriesOk = 0;
  for (const [qi, q] of DISCOVERY.entries()) {
    let j;
    try {
      j = await gh('/search/repositories?q=' + encodeURIComponent(q) + '&sort=stars&order=desc&per_page=40');
      if (!Array.isArray(j?.items) || j.incomplete_results) throw new Error('incomplete GitHub search results');
    } catch (e) { throw new Error('GitHub discovery failed for ' + q + ': ' + e.message); }
    queriesOk++;
    for (const r of j.items) {
      const key = r.full_name.toLowerCase();
      if (cands.has(key)) continue;
      const cat = classify(r);
      if (!cat) continue;
      cands.set(key, { repo: r.full_name, cat, name: r.name, discovered: true });
      discovered++;
    }
    if (qi < DISCOVERY.length - 1) await sleep(ghAuthed ? 2200 : 6500);
  }
  const list = [...cands.values()];
  const errors = [];
  const trends = await pool(list, 4, async (c) => {
    if (errors.length || ghStopped) return null;
    try {
      const t = await repoTrend(c.repo, started);
      await sleep(50);
      return t;
    } catch (e) {
      errors.push(c.repo + ': ' + e.message);
      console.warn('  stars', c.repo, e.message);
      return null;
    }
  });
  console.log('  GitHub requests: ' + ghRequests + '; rate limits: ' + JSON.stringify(ghLimits));
  if (errors.length) throw new Error('incomplete GitHub ranking; ' + errors[0]);
  const items = { orchestration: [], harness: [] };
  const seen = new Set();
  list.forEach((c, i) => {
    const t = trends[i];
    if (!t) throw new Error('incomplete GitHub ranking');
    if (t.archived || seen.has(t.repo.toLowerCase())) return;
    seen.add(t.repo.toLowerCase());
    items[c.cat].push({ ...t, name: c.name, discovered: c.discovered });
  });
  for (const k of Object.keys(items)) {
    if (!items[k].length) throw new Error('empty ' + k + ' ranking');
    items[k].sort((a, b) => b.gained7d - a.gained7d || b.stars - a.stars);
    items[k] = items[k].slice(0, 20).map((x, i) => ({ ...x, rank: i + 1 }));
  }
  const end = Date.parse(new Date(started).toISOString().slice(0, 10) + 'T00:00:00Z');
  const win = [new Date(end - 6 * DAY).toISOString().slice(0, 10), new Date(end).toISOString().slice(0, 10)];
  return {
    asOf: now(), fetchedAt: now(), status: 'live',
    source: 'GitHub stargazer history (stars gained per day)', sourceUrl: 'https://docs.github.com/en/rest/activity/starring',
    metric: 'GitHub stars gained in the last 7 UTC days (today partial)', windowDays: 7, window: win,
    candidates: cands.size, discovered, discoveryQueriesOk: queriesOk, failedRepos: 0, complete: true,
    githubAuth: { authenticated: ghAuthed, requests: ghRequests, rateLimits: ghLimits }, items,
  };
}

// ------------------------------------------------------------------ ComfyUI vision models
const TEMPLATE_REPO = 'Comfy-Org/workflow_templates';
const VISION_CATEGORIES = new Set(['Image', 'Image Tools', 'Video', 'Video Tools', 'Characters & Avatars', 'Product & Ads', 'Brand & Design']);
const AUX_RE = /(vae|text[_-]?encoders?|clip[_-]?vision|sigclip|t5xxl|umt5|small-decoder)/i;

function modelType(id, pipeline, cats, titles) {
  const s = (id + ' ' + (pipeline || '')).toLowerCase();
  const t = titles.join(' ').toLowerCase();
  if (/upscal|super-res|superres|seedvr|imagesr|vsr|esrgan/.test(s)) return 'Upscale / restore';
  if (/segment|sam-?3|birefnet|background|matte|rmbg/.test(s)) return 'Segmentation / matting';
  if (/depth|marigold|moge|lotus|sdpose/.test(s)) return 'Depth / geometry';
  if (/interpolat|rife|film/.test(s)) return 'Video';
  if (/video/.test(pipeline || '') || /wanvideo|video_comfy/i.test(id)) return 'Video';
  if (!/image/.test(pipeline || '')) {
    const vid = titles.filter((x) => /video/i.test(x)).length;
    if ((cats.has('Video') || cats.has('Video Tools')) && titles.length && vid * 2 >= titles.length) return 'Video';
    // Only used by video templates: it is a video model even if no template title says "video".
    if (cats.size && [...cats].every((c) => /^Video/.test(c) || c === 'Characters & Avatars') && [...cats].some((c) => /^Video/.test(c))) return 'Video';
  }
  if (/qwen3-vl|caption|image-text-to-text/.test(s)) return 'Vision-language';
  const edit = /edit/.test(s) || /edit/.test(t), gen = /text-to-image|text to image|generation/.test(s + ' ' + t);
  if (/edit/.test(s) || (edit && !gen)) return 'Image editing';
  if (edit && gen) return 'Image generation & editing';
  if (/video/.test(pipeline || '')) return 'Video';
  return 'Image generation';
}

export async function comfyVision() {
  const raw = 'https://raw.githubusercontent.com/' + TEMPLATE_REPO + '/main/templates/';
  const index = JSON.parse(await getText(raw + 'index.json', 45000));
  const templates = [];
  for (const c of index) for (const t of c.templates || []) templates.push({ ...t, category: c.title });
  const wanted = templates.filter((t) => t.openSource !== false && !/^api_/.test(t.name) && VISION_CATEGORIES.has(t.category));
  const refs = new Map();
  let fetched = 0;
  const templateErrors = [];
  await pool(wanted, 10, async (t) => {
    let txt;
    try { txt = await getText(raw + encodeURIComponent(t.name) + '.json'); } catch (e) { templateErrors.push(t.name + ': ' + e.message); return; }
    const ids = new Set();
    // Only the weights a template actually loads as its model count (diffusion models, checkpoints, LoRAs, upscalers,
    // segmentation/depth loaders). Text encoders, VAEs and CLIP vision files are shared support files, not the model.
    const PRIM = new Set(['diffusion_models', 'checkpoints', 'loras', 'upscale_models', 'latent_upscale_models', 'background_removal', 'geometry_estimation', 'detection', 'frame_interpolation', 'model_patches']);
    const walk = (o) => {
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (!o || typeof o !== 'object') return;
      const ms = o.properties?.models;
      if (Array.isArray(ms)) for (const m of ms) {
        if (!m || !PRIM.has(m.directory)) continue;
        const mm = /huggingface\.co\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\//.exec(m.url || '');
        if (mm) ids.add(mm[1]);
      }
      Object.values(o).forEach(walk);
    };
    try { walk(JSON.parse(txt)); } catch (e) { templateErrors.push(t.name + ': invalid template (' + e.message + ')'); return; }
    fetched++;
    // Fallback for templates without model metadata: HF links whose path is a model folder.
    if (!ids.size) for (const mm of txt.matchAll(/huggingface\.co\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/resolve\/[^/]+\/(?:split_files\/)?(diffusion_models|checkpoints|loras|upscale_models|latent_upscale_models)\//g)) ids.add(mm[1]);
    for (const id of ids) { if (!refs.has(id)) refs.set(id, []); refs.get(id).push(t); }
  });
  if (templateErrors.length || fetched !== wanted.length) throw new Error('incomplete ComfyUI templates: ' + fetched + '/' + wanted.length + '; ' + templateErrors[0]);
  const comfyOrg = await getJSON('https://huggingface.co/api/models?author=Comfy-Org&limit=200&sort=trendingScore&direction=-1');
  if (!Array.isArray(comfyOrg)) throw new Error('invalid Comfy-Org model list');
  const cands = new Map();
  for (const [id, ts] of refs) cands.set(id, { id, templates: ts, comfyOrg: id.startsWith('Comfy-Org/') });
  for (const m of comfyOrg) {
    const s = (m.pipeline_tag || '') + ' ' + (m.tags || []).join(' ') + ' ' + m.id;
    const audio = /audio|music|speech|tts/i.test(s) && !/video/i.test(m.pipeline_tag || '');
    const threeD = /3d/i.test((m.pipeline_tag || '') + ' ' + m.id) && !/body/i.test(m.id);
    if (audio || threeD) continue;
    if (!cands.has(m.id)) cands.set(m.id, { id: m.id, templates: refs.get(m.id) || [], comfyOrg: true });
  }
  const list = [...cands.values()];
  const infos = await pool(list, 8, async (c) => {
    try { return await getJSON('https://huggingface.co/api/models/' + c.id + '?expand%5B%5D=trendingScore&expand%5B%5D=downloads&expand%5B%5D=likes&expand%5B%5D=pipeline_tag&expand%5B%5D=tags&expand%5B%5D=createdAt'); }
    catch (e) { return { err: String(e.message), status: e.status }; }
  });
  const modelErrors = infos.flatMap((m, k) => !m || m.err ? [list[k].id + ': ' + (m?.err || 'missing response')] : []);
  if (modelErrors.length) throw new Error('incomplete Hugging Face model data: ' + modelErrors.length + ' failed; ' + modelErrors[0]);
  const byCanon = new Map();
  list.forEach((c, k) => {
    const m = infos[k];
    if (!m || m.err) return;
    const id = m.id || c.id;
    if (AUX_RE.test(id)) return;
    const pt = m.pipeline_tag || '';
    if (/audio|speech/.test(pt) || /image-to-3d|text-to-3d/.test(pt)) return;
    const tags = m.tags || [];
    if (tags.includes('text-to-audio') && !tags.some((x) => /video/.test(x))) return;
    const prevEntry = byCanon.get(id);
    byCanon.set(id, { id, m, templates: [...(prevEntry?.templates || []), ...c.templates], comfyOrg: id.startsWith('Comfy-Org/') || c.comfyOrg || !!prevEntry?.comfyOrg });
  });
  const items = [];
  for (const e of byCanon.values()) {
    const ts = [...new Map(e.templates.map((t) => [t.name, t])).values()];
    if (!ts.length && !e.comfyOrg) continue;
    if (!ts.length && e.comfyOrg) {
      const s = (e.id + ' ' + (e.m.pipeline_tag || '') + ' ' + (e.m.tags || []).join(' ')).toLowerCase();
      if (!/image|video|vision|depth|segment|upscal|sam|vl/.test(s)) continue;
      if (/3d|tatami|material/.test(s)) continue;
    }
    const cats = new Set(ts.map((t) => t.category));
    const best = [...ts].sort((a, b) => (b.usage || 0) - (a.usage || 0))[0];
    const support = best
      ? { kind: best.requiresCustomNodes?.length ? 'Official template (custom nodes)' : 'Official ComfyUI template', label: best.title, url: best.tutorialUrl || ('https://github.com/' + TEMPLATE_REPO + '/blob/main/templates/' + best.name + '.json'), templates: ts.length, customNodes: best.requiresCustomNodes || [] }
      : { kind: 'Comfy-Org repackaged weights', label: 'Comfy-Org on Hugging Face', url: 'https://huggingface.co/' + e.id, templates: 0, customNodes: [] };
    items.push({
      id: e.id, url: 'https://huggingface.co/' + e.id, author: e.id.split('/')[0],
      trending: e.m.trendingScore ?? 0, downloads: e.m.downloads ?? null, likes: e.m.likes ?? null,
      pipeline: e.m.pipeline_tag || null, createdAt: e.m.createdAt?.slice(0, 10) || null,
      type: modelType(e.id, e.m.pipeline_tag, cats, ts.map((t) => t.title)),
      categories: [...cats], support,
      templateUsage90d: ts.length ? ts.reduce((a, t) => a + (t.usage || 0), 0) : null,
    });
  }
  items.sort((a, b) => b.trending - a.trending || (b.downloads || 0) - (a.downloads || 0));
  const top = items.slice(0, 25).map((x, i) => ({ ...x, rank: i + 1 }));
  if (top.length < 5) throw new Error('too few verified ComfyUI models');
  return {
    asOf: now(), fetchedAt: now(), status: 'live',
    source: 'Hugging Face trending score; ComfyUI support verified via official Comfy-Org workflow templates and Comfy-Org repos',
    sourceUrl: 'https://huggingface.co/models?sort=trending',
    templatesUrl: 'https://github.com/' + TEMPLATE_REPO,
    metric: 'Hugging Face trending score', templatesChecked: fetched, verifiedModels: items.length,
    window: { ranking: 'Current Hugging Face trending snapshot', downloadsDays: 30 },
    complete: true,
    items: top,
  };
}

// ------------------------------------------------------------------ isolated, time-limited jobs
// Each collector runs in its own process, which the parent kills at the deadline.
// Only the parent writes data, and only after receiving a complete result.
export const TREND_LIMITS_MS = { 'agent-tooling.json': 180000, 'comfyui-vision.json': 120000 };

export function runTrendJob(name) {
  const hard = TREND_LIMITS_MS[name];
  if (!hard) return Promise.reject(new Error('unknown trend job ' + name));
  const override = Number(process.env.TREND_TIMEOUT_MS);
  const limit = override > 0 ? Math.min(hard, override) : hard;
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--trend-worker', name], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let settled = false;
    let result = null, failure = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      console.log('  ' + name + ' took ' + (durationMs / 1000).toFixed(1) + 's');
      if (failure) return reject(failure);
      if (!result) return reject(new Error(name + ' worker exited without a result'));
      const collectedBy = process.env.GITHUB_ACTIONS === 'true'
        ? { environment: 'github-actions', runId: process.env.GITHUB_RUN_ID || null, runAttempt: process.env.GITHUB_RUN_ATTEMPT || null }
        : { environment: 'local' };
      resolve({ ...result, collectedBy, durationMs });
    };
    const timer = setTimeout(() => {
      failure = new Error(name + ' timed out after ' + limit / 1000 + 's');
      result = null;
      child.kill('SIGKILL');
    }, limit);
    child.on('message', (m) => {
      if (failure) return;
      if (m?.error) failure = new Error(m.error);
      else if (m?.data?.complete === true) result = m.data;
      else failure = new Error(name + ' worker returned an incomplete result');
    });
    child.on('error', (e) => { failure = e; finish(); });
    child.on('close', finish);
  });
}

if (process.argv[2] === '--trend-worker' && process.send && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const name = process.argv[3];
  try {
    const fn = { 'agent-tooling.json': agentTooling, 'comfyui-vision.json': comfyVision }[name];
    if (!fn) throw new Error('unknown trend worker ' + name);
    const data = await fn();
    process.send({ data }, () => process.exit(0));
  } catch (e) {
    process.send({ error: String(e?.message || e) }, () => process.exit(1));
  }
}
