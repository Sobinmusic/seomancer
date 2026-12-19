import init, {
  parse_sitemap_wasm,
  analyze_page_wasm,
  compile_report_wasm,
  export_csv_wasm,
  export_markdown_wasm,
  export_pdf_wasm
} from './pkg/seomancer_wasm.js';
import { buildWorkbook } from './excel-export.js';
import {
  analyzeSearchAndGa4,
  renderAnalyticsView,
  setAnalyticsSubTabState,
  buildDemoAnalyticsPayload
} from './analytics-dashboard.js';

let currentInsights = null;
let rawAnalyticsPayload = null;

let wasmReady = false;
let currentReport = null;
let bulkReports = [];
let activeCat = 'ALL';
let activeSev = 'ALL';
let sortField = 'status';
let sortAsc = true;
let soundEnabled = true;
let audioCtx = null;
let animTimer = null;
let abortFlag = false;
let currentMode = 'single';
let gscData = null;

const HISTORY_KEY = 'seomancer_history_v1';
const GSC_CLIENT_KEY = 'seomancer_gsc_client_id';
const DEFAULT_GSC_CLIENT_ID = '98257260320-3cso5k80es52i6s76hp7ljuc84m6flgb.apps.googleusercontent.com';
let gscAccessToken = '';
let gscTokenClient = null;

const ORACLE_FRAMES = [
  "   . * .\n  (  O  )\n   ` * '",
  "   * . *\n  ( (*) )\n   . * .",
  "   + . +\n  ( [@] )\n   ' . '",
  "   . + .\n  (  #  )\n   * . *"
];

const PUBLIC_PROXIES = [
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`
];

// ================= BOOT & TYPEWRITER =================
window.addEventListener('DOMContentLoaded', async () => {
  typewriterIntro();
  document.getElementById('cors-mode').addEventListener('change', (e) => {
    document.getElementById('custom-proxy').classList.toggle('hidden', e.target.value !== 'custom');
  });
  const savedClientId = localStorage.getItem(GSC_CLIENT_KEY) || '';
  const cidInput = document.getElementById('gsc-client-id');
  if (cidInput && savedClientId) cidInput.value = savedClientId;
  const originEl = document.getElementById('gsc-origin-hint');
  if (originEl && location.origin && location.origin !== 'null') originEl.textContent = location.origin;
  try {
    await init();
    wasmReady = true;
  } catch (err) {
    console.error('WASM init failed:', err);
  }
});

function typewriterIntro() {
  const txt = "100% Browser-Side Rust + WebAssembly SEO Oracle. Crawl up to 1,000 URLs concurrently and export multi-sheet Excel reports.";
  const el = document.getElementById('typewriter-intro');
  let i = 0;
  const t = setInterval(() => {
    el.textContent = txt.slice(0, ++i);
    if (i >= txt.length) clearInterval(t);
  }, 14);
}

// ================= SOUND (Web Audio 8-bit) =================
function beep(freq = 440, dur = 0.06, type = 'square') {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (_) {}
}

window.toggleSound = function () {
  soundEnabled = !soundEnabled;
  document.getElementById('sound-toggle').textContent = soundEnabled ? '[SOUND: ON]' : '[SOUND: OFF]';
  if (soundEnabled) beep(660, 0.07);
};

// ================= NAVIGATION =================
window.showView = function (name) {
  beep(520, 0.04);
  ['home', 'loading', 'results', 'history', 'compare', 'gsc'].forEach((v) => {
    const el = document.getElementById('view-' + v);
    if (el) el.classList.toggle('hidden', v !== name);
  });
};

window.toggleGscModal = function (open) {
  if (open) {
    window.showView('gsc');
  } else {
    window.showView(currentReport ? 'results' : 'home');
  }
};

window.setMode = function (mode) {
  beep(480, 0.04);
  currentMode = mode;
  document.getElementById('panel-single').classList.toggle('hidden', mode !== 'single');
  document.getElementById('panel-bulk').classList.toggle('hidden', mode !== 'bulk');
  document.getElementById('mode-single-btn').classList.toggle('active', mode === 'single');
  document.getElementById('mode-bulk-btn').classList.toggle('active', mode === 'bulk');
  document.getElementById('cast-btn').textContent = mode === 'single' ? 'Cast Audit' : 'Cast Bulk Queue';
};

window.resetHome = function () {
  document.getElementById('input-url').value = '';
  document.getElementById('input-sitemap').value = '';
  window.showView('home');
};

window.handleCastClick = function () {
  if (currentMode === 'bulk') castBulkAudit();
  else castAudit();
};

window.cancelAudit = function () {
  abortFlag = true;
  stopOracleAnim();
  window.showView('home');
};

// ================= FAST BROWSER FETCH (SMART HOST STRATEGY + RELAY) =================
const hostStrategyCache = new Map();
let relayAvailable = location.protocol === 'http:' || location.protocol === 'https:';

async function browserFetch(targetUrl, { timeoutMs = 9500, method = 'GET' } = {}) {
  const mode = document.getElementById('cors-mode').value;
  const customPrefix = document.getElementById('custom-proxy').value.trim();
  let hostKey = '';
  try {
    hostKey = new URL(targetUrl).hostname.toLowerCase();
  } catch (_) {}

  const tryFetch = async (fetchUrl, isRelay = false, reqMethod = 'GET') => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = performance.now();
    try {
      const resp = await fetch(fetchUrl, {
        method: isRelay ? 'GET' : reqMethod,
        signal: ctrl.signal,
        redirect: 'follow'
      });
      if (isRelay) {
        if (resp.status === 404) {
          relayAvailable = false;
          throw new Error('Relay endpoint not found');
        }
        const text = reqMethod === 'HEAD' ? '' : await resp.text();
        const realStatus = parseInt(resp.headers.get('X-Target-Status') || String(resp.status), 10);
        const finalUrl = resp.headers.get('X-Final-Url') || targetUrl;
        const ttfb = parseInt(resp.headers.get('X-TTFB-Ms') || String(Math.round(performance.now() - t0)), 10);
        const hdrLen = resp.headers.get('X-Content-Length');
        const sizeBytes = hdrLen ? parseInt(hdrLen, 10) : new Blob([text]).size;
        const xRobotsTag = resp.headers.get('X-Robots-Tag') || '';
        let redirectChain = [];
        try {
          const rawChain = resp.headers.get('X-Redirect-Chain');
          if (rawChain) redirectChain = JSON.parse(rawChain);
        } catch (_) {}
        return {
          ok: realStatus >= 200 && realStatus < 400,
          status: resp.status === 200 ? realStatus : 0,
          relayResponded: true,
          finalUrl,
          ttfb,
          text,
          xRobotsTag,
          redirectChain,
          sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0
        };
      }
      const text = reqMethod === 'HEAD' ? '' : await resp.text();
      const hdrLen = resp.headers.get('content-length');
      const sizeBytes = hdrLen ? parseInt(hdrLen, 10) : new Blob([text]).size;
      const ttfb = Math.round(performance.now() - t0);
      return {
        ok: resp.ok,
        status: resp.status,
        finalUrl: resp.url && !fetchUrl.includes('allorigins') && !fetchUrl.includes('corsproxy') && !fetchUrl.includes('codetabs')
          ? resp.url
          : targetUrl,
        ttfb,
        text,
        xRobotsTag: resp.headers.get('x-robots-tag') || '',
        redirectChain: resp.redirected && resp.url ? [`3xx ${targetUrl}`, `${resp.status} ${resp.url}`] : [],
        sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0
      };
    } finally {
      clearTimeout(timer);
    }
  };

  if (mode === 'custom' && customPrefix) {
    try {
      return await tryFetch(customPrefix + encodeURIComponent(targetUrl), false, method);
    } catch (e) {
      return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: e.message };
    }
  }

  const cachedStrategy = hostStrategyCache.get(hostKey);

  // 1. Try direct fetch unless we already know this host blocks CORS
  if (mode === 'direct' || cachedStrategy !== 'relay') {
    try {
      const direct = await tryFetch(targetUrl, false, method);
      if (direct.status > 0) {
        if (hostKey && !cachedStrategy) hostStrategyCache.set(hostKey, 'direct');
        return direct;
      }
    } catch (directErr) {
      if (mode === 'direct') {
        return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: directErr.message };
      }
    }
  }

  // 2. Try same-origin Vercel CORS relay (/api/proxy)
  if (relayAvailable) {
    try {
      const relayUrl = `/api/proxy?url=${encodeURIComponent(targetUrl)}${method === 'HEAD' ? '&method=HEAD' : ''}`;
      const relay = await tryFetch(relayUrl, true, method);
      if (hostKey && relay.status > 0) hostStrategyCache.set(hostKey, 'relay');
      if (relay.status > 0 || relay.relayResponded) {
        return relay;
      }
    } catch (_) {}
  }

  // 3. Fallback to public CORS proxies only when no same-origin relay is available (e.g. file://)
  for (const makeProxy of PUBLIC_PROXIES) {
    try {
      const res = await tryFetch(makeProxy(targetUrl), false, 'GET');
      if (res.status >= 200 && res.status < 400) return res;
    } catch (_) {}
  }

  return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: 'CORS/Network error' };
}

async function checkHeadOrFetch(targetUrl) {
  const res = await browserFetch(targetUrl, { timeoutMs: 7000, method: 'HEAD' });
  return { url: targetUrl, status: res.status, content_length: res.sizeBytes || null };
}

async function runPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!abortFlag) {
      const i = idx++;
      if (i >= items.length) break;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// ================= AUDIT ENGINE (RUST WASM) =================
function normalizeUrl(raw, base) {
  try {
    let s = raw.trim();
    if (!s) return null;
    if (!base && !/^https?:\/\//i.test(s)) s = 'https://' + s;
    const u = base ? new URL(s, base) : new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.toString();
  } catch (_) {
    return null;
  }
}

function canonicalHost(host) {
  const low = (host || '').toLowerCase();
  return low.startsWith('www.') ? low.slice(4) : low;
}

function dedupKey(u) {
  try {
    const p = new URL(u);
    let path = p.pathname;
    try { path = decodeURIComponent(path); } catch (_) {}
    path = path.toLowerCase();
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    let search = p.search;
    try { search = decodeURIComponent(search); } catch (_) {}
    return `${canonicalHost(p.hostname)}|${path}|${search.toLowerCase()}`;
  } catch (_) {
    return u.toLowerCase();
  }
}

function isLikelyHtml(u) {
  try {
    const path = new URL(u).pathname.toLowerCase();
    const skip = ['.jpg','.jpeg','.png','.gif','.webp','.avif','.svg','.ico','.css','.js','.woff','.woff2','.ttf','.eot','.pdf','.zip','.gz','.mp4','.mp3','.webm','.xml'];
    return !skip.some((ext) => path.endsWith(ext));
  } catch (_) {
    return false;
  }
}

async function runSingleAuditInBrowser(rawUrl, rawSitemap, maxPages) {
  if (!wasmReady) await init();
  wasmReady = true;
  abortFlag = false;

  const tStart = performance.now();
  const baseUrl = normalizeUrl(rawUrl);
  if (!baseUrl) throw new Error('Invalid target URL');
  const baseHost = canonicalHost(new URL(baseUrl).hostname);
  const concurrency = Math.max(4, Math.min(24, parseInt(document.getElementById('crawl-concurrency')?.value || '16', 10) || 16));

  const logs = [];
  let lastUiUpdate = 0;
  const log = (pct, phase, msg, forceUi = false) => {
    logs.push(msg);
    if (logs.length > 120) logs.shift();
    const now = performance.now();
    if (forceUi || now - lastUiUpdate > 120) {
      lastUiUpdate = now;
      updateLoadingUI({ progress_pct: pct, phase, logs });
    }
  };

  log(5, 'Init', `Awakening Rust/WASM crystal ball for ${baseUrl} (${concurrency} workers)`, true);

  // 1. robots.txt (also warms host CORS strategy cache)
  log(10, 'Robots', 'Consulting /robots.txt...', true);
  const robotsUrl = new URL('/robots.txt', baseUrl).toString();
  const robotsRes = await browserFetch(robotsUrl);
  let robotsOk = false;
  let robotsSitemaps = [];
  let robotsDisallows = 0;

  if (robotsRes.status === 200 && !robotsRes.text.trim().startsWith('<')) {
    robotsOk = true;
    for (const line of robotsRes.text.split(/\r?\n/)) {
      const tr = line.trim();
      const low = tr.toLowerCase();
      if (low.startsWith('sitemap:')) {
        const val = tr.slice(tr.indexOf(':') + 1).trim();
        if (val) robotsSitemaps.push(val);
      } else if (low.startsWith('disallow:')) {
        const val = tr.slice(tr.indexOf(':') + 1).trim();
        if (val) robotsDisallows++;
      }
    }
    log(15, 'Robots', `robots.txt found (${robotsDisallows} disallow rules, ${robotsSitemaps.length} sitemaps)`, true);
  } else {
    log(15, 'Robots', 'robots.txt missing or returned HTML.', true);
  }

  // 2. sitemap.xml (parallel discovery)
  log(20, 'Sitemap', 'Scrying sitemap.xml via Rust XML parser...', true);
  const smTargets = [];
  if (rawSitemap && rawSitemap.trim()) {
    const smNorm = normalizeUrl(rawSitemap);
    if (smNorm) smTargets.push(smNorm);
  } else if (robotsSitemaps.length > 0) {
    smTargets.push(...robotsSitemaps);
  } else {
    smTargets.push(
      new URL('/sitemap.xml', baseUrl).toString(),
      new URL('/sitemap_index.xml', baseUrl).toString(),
      new URL('/sitemap', baseUrl).toString()
    );
  }

  let sitemapFound = false;
  const sitemapUrls = [];
  const visitedSm = new Set();
  let smQueue = smTargets.map((u) => ({ u, depth: 0 }));

  while (smQueue.length > 0 && !abortFlag) {
    const batch = [];
    while (smQueue.length > 0 && batch.length < 8) {
      const item = smQueue.shift();
      if (item.depth <= 2 && !visitedSm.has(item.u)) {
        visitedSm.add(item.u);
        batch.push(item);
      }
    }
    if (!batch.length) break;
    const responses = await Promise.all(batch.map((item) => browserFetch(item.u)));
    for (let i = 0; i < batch.length; i++) {
      const smRes = responses[i];
      if (smRes.status === 200 && (smRes.text.includes('<urlset') || smRes.text.includes('<sitemapindex'))) {
        sitemapFound = true;
        const parsed = JSON.parse(parse_sitemap_wasm(smRes.text));
        for (const sub of parsed.sub_sitemaps || []) {
          if (!visitedSm.has(sub)) smQueue.push({ u: sub, depth: batch[i].depth + 1 });
        }
        for (const loc of parsed.urls || []) sitemapUrls.push(loc);
      }
    }
    if (sitemapUrls.length >= 2500) break;
  }
  log(28, 'Sitemap', `Discovered ${sitemapUrls.length} URL(s) from sitemap(s).`, true);

  // 3. Concurrent BFS Crawl (up to 1000 URLs, tracking Click Depth)
  const cap = Math.max(1, Math.min(1000, maxPages || 1000));
  const enqueued = new Set();
  const depthMap = new Map();
  const frontier = [];

  const pushUrl = (raw, depth = 99) => {
    const norm = normalizeUrl(raw, baseUrl);
    if (!norm) return;
    if (canonicalHost(new URL(norm).hostname) !== baseHost) return;
    if (!isLikelyHtml(norm)) return;
    const k = dedupKey(norm);
    const prevDepth = depthMap.get(k);
    if (prevDepth === undefined || depth < prevDepth) {
      depthMap.set(k, depth);
    }
    if (!enqueued.has(k)) {
      enqueued.add(k);
      frontier.push(norm);
    }
  };

  pushUrl(baseUrl, 0);
  for (const u of sitemapUrls) {
    if (enqueued.size >= cap) break;
    pushUrl(u, 99);
  }

  const crawledPages = [];
  const crawledFinalKeys = new Set();
  let claimed = 0;
  let activeWorkers = 0;
  let waiters = [];
  const notifyWaiters = () => {
    const list = waiters;
    waiters = [];
    for (const resolve of list) resolve();
  };

  const workerCount = Math.min(concurrency, cap);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!abortFlag) {
      if (claimed >= cap) break;
      if (frontier.length === 0) {
        if (activeWorkers === 0) break;
        await new Promise((res) => waiters.push(res));
        continue;
      }

      const target = frontier.shift();
      const targetDepth = depthMap.get(dedupKey(target)) ?? 99;
      claimed++;
      activeWorkers++;

      try {
        const res = await browserFetch(target);
        const finalKey = dedupKey(res.finalUrl || target);
        if (res.status === 200 && crawledFinalKeys.has(finalKey)) {
          continue;
        }
        if (res.status === 200) crawledFinalKeys.add(finalKey);

        const pageJson = analyze_page_wasm(
          target,
          res.finalUrl,
          res.status,
          res.ttfb,
          res.sizeBytes,
          res.text,
          baseHost,
          res.xRobotsTag || '',
          JSON.stringify(res.redirectChain || []),
          targetDepth
        );
        const pageData = JSON.parse(pageJson);
        if (pageData.status === 200) {
          const nextDepth = targetDepth < 99 ? targetDepth + 1 : 99;
          for (const link of pageData.internal_links || []) {
            if (enqueued.size < cap * 2) pushUrl(link, nextDepth);
          }
        }
        crawledPages.push(pageData);

        if (crawledPages.length % 5 === 0 || crawledPages.length === cap) {
          const pct = Math.min(76, 30 + Math.round((crawledPages.length * 46) / cap));
          log(pct, 'Crawling', `Crawled ${crawledPages.length}/${cap} pages (${frontier.length} queued)`);
        }
      } finally {
        activeWorkers--;
        notifyWaiters();
      }
    }
  });

  await Promise.all(workers);

  if (abortFlag) throw new Error('Audit aborted by user');
  log(78, 'Links', `Crawled ${crawledPages.length} pages. Checking sampled external links & images via HEAD...`, true);

  // 4. External links, images & uncrawled sitemap URLs (fast concurrent HEAD pool)
  const extSet = new Set();
  const imgSet = new Set();
  for (const p of crawledPages) {
    for (const e of p.external_links || []) if (e.startsWith('http')) extSet.add(e);
    for (const img of p.img_urls || []) if (img.startsWith('http')) imgSet.add(img);
  }

  const extSample = Array.from(extSet).slice(0, 40);
  const imgSample = Array.from(imgSet).slice(0, 40);
  const crawledKeys = new Set(crawledPages.map((p) => dedupKey(p.final_url)));
  const uncrawledSm = sitemapUrls.filter((u) => !crawledKeys.has(dedupKey(u))).slice(0, 25);

  const [extResults, imgResults, smResults] = await Promise.all([
    runPool(extSample, concurrency, checkHeadOrFetch),
    runPool(imgSample, concurrency, checkHeadOrFetch),
    runPool(uncrawledSm, concurrency, checkHeadOrFetch)
  ]);

  log(95, 'Scoring', 'Computing Mana Score & building multi-sheet data in Rust WASM...', true);
  const now = new Date();
  const id = `audit_${now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 15)}`;
  const compileInput = {
    id,
    base_url: baseUrl,
    sitemap_url: rawSitemap && rawSitemap.trim() ? rawSitemap.trim() : null,
    timestamp: now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    duration_secs: (performance.now() - tStart) / 1000.0,
    robots_ok: robotsOk,
    robots_has_sitemap: robotsSitemaps.length > 0,
    robots_disallows: robotsDisallows,
    robots_txt: robotsOk ? robotsRes.text : '',
    sitemap_found: sitemapFound,
    sitemap_urls_count: sitemapUrls.length,
    sitemap_urls: sitemapUrls.slice(0, 2500),
    pages: crawledPages,
    ext_results: extResults.filter(Boolean),
    img_results: imgResults.filter(Boolean),
    sm_results: smResults.filter(Boolean)
  };

  const report = JSON.parse(compile_report_wasm(JSON.stringify(compileInput)));
  if (gscData) applyGscToReport(report, gscData);
  saveReportToHistory(report);
  log(100, 'Done', `Audit complete! ${report.pages_crawled} pages in ${report.duration_secs}s | Mana Score: ${report.mana_score}/100`, true);
  return report;
}

async function castAudit() {
  const url = document.getElementById('input-url').value.trim();
  const sitemap = document.getElementById('input-sitemap').value.trim();
  const maxPages = parseInt(document.getElementById('input-max').value, 10) || 1000;
  if (!url) {
    beep(180, 0.15);
    alert('Enter a target URL first!');
    return;
  }
  bulkReports = [];
  document.getElementById('bulk-switcher').classList.add('hidden');
  document.getElementById('bulk-queue-status').textContent = '';

  beep(520, 0.06);
  setTimeout(() => beep(780, 0.09), 70);
  window.showView('loading');
  startOracleAnim();

  try {
    const report = await runSingleAuditInBrowser(url, sitemap, maxPages);
    stopOracleAnim();
    beep(880, 0.12);
    renderReport(report);
    window.showView('results');
  } catch (err) {
    stopOracleAnim();
    beep(160, 0.25);
    alert('Audit failed: ' + err.message);
    window.showView('home');
  }
}

async function castBulkAudit() {
  const raw = document.getElementById('input-bulk').value;
  const urls = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 1000);
  const maxPages = parseInt(document.getElementById('bulk-max').value, 10) || 1;
  if (!urls.length) {
    beep(180, 0.15);
    alert('Paste at least one URL!');
    return;
  }
  bulkReports = [];
  beep(520, 0.06);
  window.showView('loading');
  startOracleAnim();

  for (let i = 0; i < urls.length; i++) {
    if (abortFlag) break;
    document.getElementById('bulk-queue-status').textContent =
      `QUEUE PROGRESS: SITE ${i + 1} OF ${urls.length} (${urls[i]})`;
    try {
      const rep = await runSingleAuditInBrowser(urls[i], null, maxPages);
      bulkReports.push(rep);
      beep(740, 0.08);
    } catch (_) {}
  }

  stopOracleAnim();
  if (bulkReports.length > 0) {
    renderBulkSwitcher();
    renderReport(bulkReports[0]);
    window.showView('results');
  } else {
    window.showView('home');
  }
}

function renderBulkSwitcher() {
  const sw = document.getElementById('bulk-switcher');
  if (bulkReports.length <= 1) {
    sw.classList.add('hidden');
    return;
  }
  sw.classList.remove('hidden');
  sw.innerHTML = '<span style="font-weight:700;font-size:12px;align-self:center;">BULK QUEUE:</span>';
  bulkReports.forEach((rep, idx) => {
    const b = document.createElement('button');
    b.className = 'btn btn-sm' + (idx === 0 ? ' active' : '');
    b.textContent = `${rep.url.replace(/^https?:\/\//, '').slice(0, 28)} (${rep.mana_score})`;
    b.onclick = () => {
      sw.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      renderReport(rep);
    };
    sw.appendChild(b);
  });
}

// ================= MOCK DATA =================
window.loadMockReport = function () {
  beep(620, 0.08);
  const mock = {
    id: 'demo_scroll',
    url: 'https://demo-arcane-shop.example/',
    site_name: 'Arcane Shop',
    sitemap_url: 'https://demo-arcane-shop.example/sitemap.xml',
    timestamp: 'DEMO SCROLL (MOCK DATA)',
    mana_score: 74,
    pages_crawled: 2,
    curses_found: 3,
    warnings_found: 4,
    passed_count: 14,
    duration_secs: 1.8,
    total_words: 1120,
    categories: [
      { category: 'Technical', score: 78, pass_count: 5, warn_count: 2, fail_count: 1 },
      { category: 'On-Page', score: 72, pass_count: 2, warn_count: 2, fail_count: 1 },
      { category: 'Content', score: 85, pass_count: 2, warn_count: 0, fail_count: 0 },
      { category: 'Links', score: 68, pass_count: 2, warn_count: 0, fail_count: 1 },
      { category: 'Performance', score: 70, pass_count: 3, warn_count: 0, fail_count: 0 }
    ],
    checks: [
      {
        id: 'tech-https', name: 'HTTPS Encryption', category: 'Technical', status: 'PASS',
        summary: 'All crawled pages are served over HTTPS.',
        why_it_matters: 'HTTPS is a confirmed Google ranking signal and protects user data.',
        recommended_fix: 'Enforce HTTPS site-wide via 301 redirects.',
        affected_count: 0, affected_urls: []
      },
      {
        id: 'tech-schema', name: 'Schema / JSON-LD Structured Data', category: 'Technical', status: 'FAIL',
        summary: '1 invalid JSON-LD block failed syntax parsing.',
        why_it_matters: 'Invalid JSON-LD causes search engines to discard rich-result eligibility.',
        recommended_fix: 'Escape trailing commas and raw newlines inside application/ld+json.',
        affected_count: 1, affected_urls: ['https://demo-arcane-shop.example/products/crystal-orb']
      },
      {
        id: 'onpage-headings', name: 'H1-H6 Heading Hierarchy', category: 'On-Page', status: 'FAIL',
        summary: '1 page missing H1; 1 page skips heading levels.',
        why_it_matters: 'Logical heading hierarchy clarifies topical structure for bots and screen readers.',
        recommended_fix: 'Add one descriptive H1 per page and keep sequential H1 -> H2 -> H3 order.',
        affected_count: 2, affected_urls: ['https://demo-arcane-shop.example/', 'https://demo-arcane-shop.example/old-pricing']
      },
      {
        id: 'links-internal', name: 'Broken Internal Links & 4xx/5xx Pages', category: 'Links', status: 'FAIL',
        summary: '1 internal URL returned HTTP 404.',
        why_it_matters: 'Broken internal links waste crawl budget and leak link equity.',
        recommended_fix: 'Update broken hrefs or add 301 redirects to live equivalents.',
        affected_count: 1, affected_urls: ['https://demo-arcane-shop.example/old-pricing (HTTP 404)']
      },
      {
        id: 'onpage-title', name: 'Title Tags (Presence, Length & Uniqueness)', category: 'On-Page', status: 'WARN',
        summary: '1 missing, 1 outside 30-60 chars, 0 duplicate titles.',
        why_it_matters: 'Title tags drive SERP click-through rate and topical relevance.',
        recommended_fix: 'Write unique 30-60 character titles for every page.',
        affected_count: 2, affected_urls: ['https://demo-arcane-shop.example/']
      },
      {
        id: 'onpage-desc', name: 'Meta Descriptions', category: 'On-Page', status: 'WARN',
        summary: '1 missing, 0 outside 70-160 chars, 0 duplicate(s).',
        why_it_matters: 'Compelling meta descriptions improve organic CTR and SERP snippet control.',
        recommended_fix: 'Add unique 70-160 character meta descriptions summarizing each page.',
        affected_count: 1, affected_urls: ['https://demo-arcane-shop.example/old-pricing']
      }
    ],
    keywords: [
      { word: 'arcane', count: 48, density_pct: 2.15 },
      { word: 'audit', count: 35, density_pct: 1.56 },
      { word: 'scroll', count: 29, density_pct: 1.29 }
    ],
    pages: [
      {
        url: 'https://demo-arcane-shop.example/',
        requested_url: 'https://demo-arcane-shop.example/',
        redirected: false,
        status: 200,
        title: 'Arcane Shop Home — Technical SEO Artifacts & Tools',
        title_len: 50,
        title_duplicate: false,
        meta_desc: 'Explore browser-side technical SEO artifacts, crawling grimoires, and performance spells for modern web teams.',
        meta_desc_len: 109,
        desc_duplicate: false,
        canonicals: ['https://demo-arcane-shop.example/'],
        canonical_status: 'Self-Referencing',
        meta_robots: 'index, follow',
        indexable: true,
        viewport: 'width=device-width, initial-scale=1',
        html_lang: 'en',
        https: true,
        h1s: ['Intelligent Product Development & SEO'],
        heading_counts: [1, 2, 3, 4, 0, 0],
        heading_hierarchy: [
          'H3: Overview',
          'H4: AI & Intelligent Systems',
          'H4: Generative AI',
          'H1: Intelligent Product Development & SEO',
          'H2: Driving Transformation Across Industries',
          'H4: Healthcare',
          'H2: Results & Strategies',
          'H3: Agile, Insightful, Cost-Conscious',
          'H4: Testimonials & Success Stories',
          'H3: Explore'
        ],
        heading_issues: ['Starts with H3 before H1', 'Skipped level (H2 -> H4)'],
        total_imgs: 2,
        missing_alt_imgs: 1,
        empty_alt_imgs: 0,
        missing_alt_img_urls: ['https://demo-arcane-shop.example/img/hero.png'],
        images: [
          { src: 'https://demo-arcane-shop.example/img/hero.png', alt: '(Missing alt attribute)', status: 'Missing' },
          { src: 'https://demo-arcane-shop.example/img/logo.png', alt: 'Arcane Shop Logo', status: 'OK' }
        ],
        has_faq: false,
        viewport_ok: true,
        first_paragraph: 'Explore browser-side technical SEO artifacts, crawling grimoires, and performance spells.',
        internal_links_count: 24,
        external_links_count: 5,
        hash_links: 1,
        js_links: 0,
        empty_anchors: 0,
        nofollow_internal: 0,
        interlinks: [
          {
            anchor: 'technical SEO artifacts',
            target: 'https://demo-arcane-shop.example/artifacts',
            position: 'Explore browser-side technical SEO artifacts, crawling grimoires, and performance spells for modern web teams.'
          }
        ],
        json_ld_count: 1,
        schema_types: ['Organization', 'WebSite'],
        invalid_json_ld_count: 0,
        og_title: 'Arcane Shop Home',
        og_description: 'Browser-side technical SEO artifacts.',
        og_image: 'https://demo-arcane-shop.example/og.png',
        twitter_card: 'summary_large_image',
        word_count: 1120,
        duplicate_body: false,
        body_hash: 'a1b2c3d4e5f60001',
        ttfb_ms: 140,
        size_kb: 42.3,
        render_blocking: 1
      },
      {
        url: 'https://demo-arcane-shop.example/old-pricing',
        requested_url: 'https://demo-arcane-shop.example/old-pricing',
        redirected: false,
        status: 404,
        title: '',
        title_len: 0,
        title_duplicate: false,
        meta_desc: '',
        meta_desc_len: 0,
        desc_duplicate: false,
        canonicals: [],
        canonical_status: 'Non-200',
        meta_robots: '',
        indexable: false,
        viewport: '',
        html_lang: '',
        https: true,
        h1s: [],
        heading_counts: [0, 0, 0, 0, 0, 0],
        heading_hierarchy: [],
        heading_issues: ['Missing H1'],
        total_imgs: 0,
        missing_alt_imgs: 0,
        empty_alt_imgs: 0,
        missing_alt_img_urls: [],
        internal_links_count: 0,
        external_links_count: 0,
        hash_links: 0,
        js_links: 0,
        empty_anchors: 0,
        nofollow_internal: 0,
        json_ld_count: 0,
        schema_types: [],
        invalid_json_ld_count: 0,
        og_title: '',
        og_description: '',
        og_image: '',
        twitter_card: '',
        word_count: 0,
        duplicate_body: false,
        body_hash: '0',
        ttfb_ms: 90,
        size_kb: 4.1,
        render_blocking: 0
      }
    ],
    ext_results: [
      { url: 'https://schema.org/Organization', status: 200, content_length: 18400 },
      { url: 'https://expired-partner.example/ref', status: 404, content_length: 0 }
    ],
    img_results: [
      { url: 'https://demo-arcane-shop.example/img/hero.png', status: 200, content_length: 84000 }
    ],
    sm_results: []
  };
  bulkReports = [];
  document.getElementById('bulk-switcher').classList.add('hidden');
  renderReport(mock);
  window.showView('results');
};

// ================= LOADING ANIMATION =================
function startOracleAnim() {
  let frame = 0;
  const el = document.getElementById('oracle-anim');
  if (animTimer) clearInterval(animTimer);
  animTimer = setInterval(() => {
    frame = (frame + 1) % ORACLE_FRAMES.length;
    el.textContent = ORACLE_FRAMES[frame];
  }, 240);
}

function stopOracleAnim() {
  if (animTimer) clearInterval(animTimer);
  animTimer = null;
}

function updateLoadingUI(job) {
  const pct = job.progress_pct || 0;
  const blocks = Math.round((pct / 100) * 20);
  const bar = '█'.repeat(blocks) + '░'.repeat(20 - blocks);
  document.getElementById('loading-bar').textContent = `[${bar}] ${pct}%`;
  document.getElementById('loading-phase').textContent = (job.phase || 'CONSULTING THE ORACLE').toUpperCase() + '...';
  const logsEl = document.getElementById('loading-logs');
  logsEl.innerHTML = (job.logs || []).map((l) => `<div>&gt; ${esc(l)}</div>`).join('');
  logsEl.scrollTop = logsEl.scrollHeight;
}

// ================= RESULTS RENDERING =================
function renderReport(report) {
  if (gscData && !report.gsc_merged) applyGscToReport(report, gscData);
  currentReport = report;
  document.getElementById('nav-results').classList.remove('hidden');
  document.getElementById('issue-detail').classList.add('hidden');
  document.getElementById('results-wintitle').textContent = `SEOmancer // ${report.url}`;

  document.getElementById('res-mana').textContent = `${report.mana_score}`;
  const mBlocks = Math.round((report.mana_score / 100) * 12);
  document.getElementById('res-mana-bar').textContent = `[${'█'.repeat(mBlocks)}${'░'.repeat(12 - mBlocks)}] / 100`;
  document.getElementById('res-target').textContent = report.url;

  const catGrid = document.getElementById('res-categories');
  catGrid.innerHTML = '';
  report.categories.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'cat-box';
    div.innerHTML = `
      <div class="cat-head"><span>${esc(c.category)}</span><span>${c.score}/100</span></div>
      <div class="hatch-track"><div class="hatch-fill" style="width:${c.score}%"></div></div>
      <div style="font-size:11px;margin-top:6px;">[✓]${c.pass_count} [!]${c.warn_count} [X]${c.fail_count}</div>
    `;
    catGrid.appendChild(div);
  });

  document.getElementById('stat-curses').textContent = `Curses found: ${report.curses_found}`;
  document.getElementById('stat-warns').textContent = `Warnings: ${report.warnings_found}`;
  document.getElementById('stat-pass').textContent = `Passed: ${report.passed_count}`;
  document.getElementById('stat-pages').textContent = `Pages crawled: ${report.pages_crawled}`;
  document.getElementById('stat-time').textContent = `Time: ${report.duration_secs}s`;

  window.renderTable();
  renderSpellbook();
  renderPagesAndKeywords();
  if (rawAnalyticsPayload) {
    currentInsights = analyzeSearchAndGa4({ ...rawAnalyticsPayload, report });
    renderAnalyticsView(document.getElementById('analytics-container'), currentInsights);
  } else {
    renderAnalyticsView(document.getElementById('analytics-container'), null);
  }
}

window.setCatTab = function (cat, btn) {
  beep(500, 0.04);
  activeCat = cat;
  document.querySelectorAll('[data-cat]').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  const isSpell = cat === 'SPELLBOOK';
  const isPages = cat === 'PAGES';
  const isAnalytics = cat === 'ANALYTICS';
  document.getElementById('issues-container').classList.toggle('hidden', isSpell || isPages || isAnalytics);
  document.getElementById('spellbook-container').classList.toggle('hidden', !isSpell);
  document.getElementById('pages-container').classList.toggle('hidden', !isPages);
  document.getElementById('analytics-container').classList.toggle('hidden', !isAnalytics);
  if (isAnalytics) renderAnalyticsView(document.getElementById('analytics-container'), currentInsights);
  else if (!isSpell && !isPages) window.renderTable();
};

window.setSevFilter = function (sev, btn) {
  beep(460, 0.04);
  activeSev = sev;
  document.querySelectorAll('[data-sev]').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  window.renderTable();
};

window.sortTable = function (field) {
  beep(420, 0.03);
  if (sortField === field) sortAsc = !sortAsc;
  else { sortField = field; sortAsc = true; }
  window.renderTable();
};

function statusOrder(s) {
  return s === 'FAIL' ? 0 : s === 'WARN' ? 1 : 2;
}

function statusBadge(s) {
  if (s === 'FAIL') return '<span class="badge badge-fail badge-inv">[X] FAIL</span>';
  if (s === 'WARN') return '<span class="badge badge-warn badge-inv">[!] WARN</span>';
  return '<span class="badge badge-pass badge-inv">[✓] PASS</span>';
}

window.renderTable = function () {
  if (!currentReport) return;
  const q = (document.getElementById('search-issues').value || '').toLowerCase();
  const rows = currentReport.checks.filter((c) => {
    if (activeCat !== 'ALL' && activeCat !== 'SPELLBOOK' && activeCat !== 'PAGES' && c.category !== activeCat) return false;
    if (activeSev !== 'ALL' && c.status !== activeSev) return false;
    if (q && !(c.name.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q))) return false;
    return true;
  });

  rows.sort((a, b) => {
    let cmp = 0;
    if (sortField === 'status') cmp = statusOrder(a.status) - statusOrder(b.status);
    else if (sortField === 'category') cmp = a.category.localeCompare(b.category);
    else if (sortField === 'name') cmp = a.name.localeCompare(b.name);
    else if (sortField === 'affected') cmp = b.affected_count - a.affected_count;
    return sortAsc ? cmp : -cmp;
  });

  const tbody = document.getElementById('issues-tbody');
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:18px;">No matching checks in this filter.</td></tr>';
    return;
  }

  rows.forEach((c) => {
    const tr = document.createElement('tr');
    tr.className = 'issue-row';
    tr.tabIndex = 0;
    tr.innerHTML = `
      <td>${statusBadge(c.status)}</td>
      <td>${esc(c.category)}</td>
      <td><strong>${esc(c.name)}</strong></td>
      <td>${c.affected_count}</td>
      <td>${esc(c.summary)}</td>
    `;
    tr.onclick = () => openDetail(c);
    tr.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(c); } };
    tbody.appendChild(tr);
  });
};

function renderSpellbook() {
  if (!currentReport) return;
  const el = document.getElementById('spellbook-container');
  const actionable = currentReport.checks
    .filter((c) => c.status !== 'PASS')
    .sort((a, b) => statusOrder(a.status) - statusOrder(b.status));
  if (!actionable.length) {
    el.innerHTML = '<div class="detail-box"><strong>ZERO CURSES DETECTED!</strong> The site is pure and unhexed.</div>';
    return;
  }
  el.innerHTML = actionable.map((c, idx) => `
    <div class="detail-box" style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <strong>SPELL #${idx + 1}: ${esc(c.name)} (${esc(c.category)})</strong>
        ${statusBadge(c.status)}
      </div>
      <div style="margin-top:6px;"><strong>Curse:</strong> ${esc(c.summary)}</div>
      <div style="margin-top:4px;"><strong>Counter-Spell:</strong> ${esc(c.recommended_fix)}</div>
    </div>
  `).join('');
}

function renderPagesAndKeywords() {
  if (!currentReport) return;
  const el = document.getElementById('pages-container');
  const kwHtml = currentReport.keywords.map((k) => `
    <tr><td><strong>${esc(k.word)}</strong></td><td>${k.count}</td><td>${k.density_pct.toFixed(2)}%</td></tr>
  `).join('');
  const pgHtml = currentReport.pages.map((p, idx) => `
    <tr class="issue-row" onclick="inspectPage(${idx})">
      <td style="word-break:break-all;">${esc(p.url)}</td>
      <td>${p.status}</td>
      <td>${esc(p.title || '(none)')}</td>
      <td>${esc(p.canonical_status || '-')}</td>
      <td>${(p.heading_hierarchy || []).length}</td>
      <td>${p.word_count}</td>
      <td>${p.ttfb_ms} ms</td>
    </tr>
  `).join('');

  el.innerHTML = `
    <div class="detail-grid" style="grid-template-columns:1fr 2fr;">
      <div class="detail-box">
        <div class="field-label">Top Keyword Density (${currentReport.total_words} total words)</div>
        <div class="table-wrap" style="max-height:360px;overflow-y:auto;"><table><thead><tr><th>Word</th><th>Count</th><th>Density</th></tr></thead><tbody>${kwHtml || '<tr><td colspan="3">No keywords extracted</td></tr>'}</tbody></table></div>
      </div>
      <div class="detail-box">
        <div class="field-label">Crawled Pages (${currentReport.pages.length}) — Click a row to inspect H-Tags &amp; Meta</div>
        <div class="table-wrap" style="max-height:360px;overflow-y:auto;"><table><thead><tr><th>URL</th><th>HTTP</th><th>Title</th><th>Canonical</th><th>H-Tags</th><th>Words</th><th>Latency</th></tr></thead><tbody>${pgHtml}</tbody></table></div>
      </div>
    </div>
    <div id="page-inspector" class="detail-box hidden" style="margin-top:12px;"></div>
  `;
}

window.inspectPage = function (idx) {
  if (!currentReport || !currentReport.pages[idx]) return;
  beep(600, 0.04);
  const p = currentReport.pages[idx];
  const box = document.getElementById('page-inspector');
  const hTree = (p.heading_hierarchy || []).length
    ? p.heading_hierarchy.join('\n')
    : '(No H1-H6 headings found)';
  const serpTitle = p.title || '(Missing Title)';
  const serpDesc = p.meta_desc || '(Missing Meta Description)';
  const depthLabel = p.click_depth === 99 ? 'Sitemap-only' : `${p.click_depth ?? 0}`;
  const gscLine = (p.gsc_impressions !== undefined)
    ? `<div style="margin-top:6px;"><strong>GSC Data:</strong> ${p.gsc_clicks} Clicks | ${p.gsc_impressions} Impr | ${p.gsc_ctr} CTR | Pos ${p.gsc_position}</div>`
    : '';

  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
      <strong>PAGE INSPECTION: ${esc(p.url)}</strong>
      <button class="btn btn-sm" onclick="document.getElementById('page-inspector').classList.add('hidden')">Close</button>
    </div>
    <div class="serp-preview">
      <div style="font-size:10px;font-weight:700;margin-bottom:4px;">GOOGLE SERP SNIPPET PREVIEW</div>
      <div class="serp-url">${esc(p.url)}</div>
      <div class="serp-title">${esc(serpTitle.slice(0, 68))}${serpTitle.length > 68 ? '...' : ''}</div>
      <div class="serp-desc">${esc(serpDesc.slice(0, 165))}${serpDesc.length > 165 ? '...' : ''}</div>
    </div>
    <div class="detail-grid">
      <div class="detail-box">
        <div class="field-label">Meta, Canonical &amp; Tech</div>
        <div><strong>Title (${p.title_len ?? (p.title || '').length} chars, ~${p.title_px || 0}px / 580px):</strong> ${esc(p.title || '(missing)')}</div>
        <div style="margin-top:6px;"><strong>Meta Desc (${p.meta_desc_len ?? (p.meta_desc || '').length} chars, ~${p.meta_desc_px || 0}px / 920px):</strong> ${esc(p.meta_desc || '(missing)')}</div>
        <div style="margin-top:6px;"><strong>Canonical (${esc(p.canonical_status || 'N/A')}):</strong> ${esc((p.canonicals || []).join(' | ') || '(none)')}</div>
        <div style="margin-top:6px;"><strong>Indexable:</strong> ${p.indexable ? 'Yes' : 'No'} | <strong>Depth:</strong> ${esc(depthLabel)} | <strong>Inlinks:</strong> ${p.inlinks_count ?? 0}</div>
        <div style="margin-top:6px;"><strong>Robots:</strong> ${esc(p.meta_robots || '(none)')} | <strong>X-Robots-Tag:</strong> ${esc(p.x_robots_tag || '(none)')}</div>
        <div style="margin-top:6px;"><strong>Readability:</strong> ${p.readability_score ?? 0} (${esc(p.readability_grade || 'N/A')}) | <strong>Lang:</strong> ${esc(p.html_lang || '(none)')}</div>
        <div style="margin-top:6px;"><strong>Schema Types:</strong> ${esc((p.schema_types || []).join(', ') || '(none)')}</div>
        ${gscLine}
      </div>
      <div class="detail-box">
        <div class="field-label">H-Tag Hierarchy (${(p.heading_hierarchy || []).length} headings)</div>
        <div><strong>Issues:</strong> ${esc((p.heading_issues || []).join(' | ') || 'None')}</div>
        <pre class="htag-tree">${esc(hTree)}</pre>
      </div>
    </div>
  `;
  box.classList.remove('hidden');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

function openDetail(c) {
  beep(640, 0.05);
  document.getElementById('detail-title').textContent = `Spell Inspection // ${c.category}`;
  document.getElementById('detail-name').textContent = c.name;
  document.getElementById('detail-badge').innerHTML = statusBadge(c.status);
  document.getElementById('detail-what').textContent = c.summary;
  document.getElementById('detail-why').textContent = c.why_it_matters;
  document.getElementById('detail-fix').textContent = c.recommended_fix;
  document.getElementById('detail-count').textContent = c.affected_count;

  const listEl = document.getElementById('detail-urls');
  listEl.innerHTML = c.affected_urls && c.affected_urls.length
    ? c.affected_urls.map((u) => `<div>- ${esc(u)}</div>`).join('')
    : '<div>No affected URLs recorded.</div>';

  const panel = document.getElementById('issue-detail');
  panel.classList.remove('hidden');
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

window.closeDetail = function () {
  beep(360, 0.04);
  document.getElementById('issue-detail').classList.add('hidden');
};

// ================= CLIENT-SIDE EXPORTS (EXCEL + RUST WASM) =================
function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportFileBase(report) {
  let raw = (report.site_name || '').trim();
  if (!raw || raw.length > 32) {
    try {
      const host = new URL(report.url).hostname.toLowerCase().replace(/^www\./, '');
      const parts = host.split('.');
      raw = parts.length > 1 ? parts.slice(0, -1).join('_') : host;
    } catch (_) {
      raw = report.id || 'seomancer';
    }
  }
  const slug = raw
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `${slug || 'website'}_seo_audit`;
}

window.exportExcel = async function () {
  if (!currentReport) return;
  if (!window.ExcelJS) {
    alert('Excel export library failed to load. Please refresh the page.');
    return;
  }
  beep(740, 0.08);
  const wb = await buildWorkbook(currentReport, window.ExcelJS);
  const out = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${exportFileBase(currentReport)}.xlsx`
  );
};

window.exportCSV = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const csv = export_csv_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${exportFileBase(currentReport)}.csv`);
};

window.exportMarkdown = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const md = export_markdown_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${exportFileBase(currentReport)}.md`);
};

window.exportPDF = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const bytes = export_pdf_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `${exportFileBase(currentReport)}.pdf`);
};

// ================= HISTORY & COMPARE (localStorage, Quota-Safe) =================
function getHistoryList() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch (_) {
    return [];
  }
}

function slimReportForStorage(report) {
  if (!report || !Array.isArray(report.pages) || report.pages.length <= 40) return report;
  return {
    ...report,
    pages: report.pages.slice(0, 200).map((p) => ({
      ...p,
      heading_hierarchy: (p.heading_hierarchy || []).slice(0, 25),
      images: (p.images || []).slice(0, 10),
      interlinks: (p.interlinks || []).slice(0, 5),
      missing_alt_img_urls: []
    }))
  };
}

function saveReportToHistory(report) {
  const slim = slimReportForStorage(report);
  const list = getHistoryList().filter((r) => r.id !== slim.id);
  list.unshift(slim);
  if (list.length > 20) list.length = 20;
  while (list.length > 0) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
      return;
    } catch (_) {
      list.pop();
    }
  }
}

window.openHistory = function () {
  window.showView('history');
  const items = getHistoryList();
  const tbody = document.getElementById('history-tbody');
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:18px;">No saved audits yet. Cast an audit first!</td></tr>';
    return;
  }
  tbody.innerHTML = items.map((it) => `
    <tr>
      <td>${esc(it.timestamp)}</td>
      <td style="word-break:break-all;">${esc(it.url)}</td>
      <td><strong>${it.mana_score}/100</strong></td>
      <td>${it.pages_crawled}</td>
      <td>${it.curses_found}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-sm" onclick="loadSaved('${esc(it.id)}')">Open</button>
        <button class="btn btn-sm" onclick="deleteSaved('${esc(it.id)}')">Del</button>
      </td>
    </tr>
  `).join('');
};

window.loadSaved = function (id) {
  beep(580, 0.06);
  const rep = getHistoryList().find((r) => r.id === id);
  if (!rep) return;
  bulkReports = [];
  document.getElementById('bulk-switcher').classList.add('hidden');
  renderReport(rep);
  window.showView('results');
};

window.deleteSaved = function (id) {
  beep(280, 0.06);
  const list = getHistoryList().filter((r) => r.id !== id);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch (_) {}
  window.openHistory();
};

window.openCompare = function () {
  window.showView('compare');
  const items = getHistoryList();
  const opts = items.map((it) => `<option value="${esc(it.id)}">${esc(it.url)} | ${esc(it.timestamp)} (Mana ${it.mana_score})</option>`).join('');
  document.getElementById('cmp-a').innerHTML = opts || '<option value="">No audits</option>';
  document.getElementById('cmp-b').innerHTML = opts || '<option value="">No audits</option>';
  if (items.length >= 2) {
    document.getElementById('cmp-a').selectedIndex = 1;
    document.getElementById('cmp-b').selectedIndex = 0;
  }
};

window.runComparison = function () {
  const list = getHistoryList();
  const rA = list.find((r) => r.id === document.getElementById('cmp-a').value);
  const rB = list.find((r) => r.id === document.getElementById('cmp-b').value);
  if (!rA || !rB) return;
  beep(620, 0.07);

  const delta = rB.mana_score - rA.mana_score;
  const deltaStr = delta > 0 ? `+${delta}` : `${delta}`;

  const rows = rB.checks.map((cb) => {
    const ca = rA.checks.find((x) => x.id === cb.id);
    const stA = ca ? ca.status : '-';
    const stB = cb.status;
    let verdict = 'UNCHANGED';
    if (stA === 'FAIL' && stB !== 'FAIL') verdict = 'CURSE LIFTED!';
    else if (stA !== 'FAIL' && stB === 'FAIL') verdict = 'NEW CURSE!';
    else if (stA !== stB) verdict = `${stA} -> ${stB}`;
    return `<tr><td>${esc(cb.name)}</td><td>${stA}</td><td>${stB}</td><td><strong>${verdict}</strong></td></tr>`;
  }).join('');

  document.getElementById('compare-output').innerHTML = `
    <div class="stats-strip">
      <span>AUDIT A: ${rA.mana_score}/100 (${esc(rA.url)})</span>
      <span>AUDIT B: ${rB.mana_score}/100 (${esc(rB.url)})</span>
      <span>MANA DELTA: ${deltaStr}</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Check</th><th>Audit A</th><th>Audit B</th><th>Transition</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ================= GOOGLE SEARCH CONSOLE CSV MERGE =================
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function parseGscCsv(text) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return null;
  const headers = rows[0].map((h) => h.toLowerCase());
  const urlCol = headers.findIndex((h) => h === 'top pages' || h === 'page' || h === 'url' || h.includes('url'));
  if (urlCol < 0) return null;
  const clicksCol = headers.findIndex((h) => h.includes('click'));
  const imprCol = headers.findIndex((h) => h.includes('impression'));
  const ctrCol = headers.findIndex((h) => h.includes('ctr'));
  const posCol = headers.findIndex((h) => h.includes('position'));
  const is404Export = clicksCol < 0 && imprCol < 0;

  const metricsByKey = new Map();
  const gsc404Urls = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const u = (r[urlCol] || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) continue;
    const key = dedupKey(u);
    if (is404Export) {
      gsc404Urls.push(u);
    } else {
      metricsByKey.set(key, {
        url: u,
        clicks: clicksCol >= 0 ? Number(String(r[clicksCol] || '0').replace(/,/g, '')) || 0 : 0,
        impressions: imprCol >= 0 ? Number(String(r[imprCol] || '0').replace(/,/g, '')) || 0 : 0,
        ctr: ctrCol >= 0 ? String(r[ctrCol] || '') : '',
        position: posCol >= 0 ? Number(String(r[posCol] || '0').replace(/,/g, '')) || 0 : 0
      });
    }
  }
  return { metricsByKey, gsc404Urls, rowCount: rows.length - 1 };
}

function applyGscToReport(report, gsc) {
  if (!report || !gsc) return;
  let matched = 0;
  for (const p of report.pages || []) {
    const m = gsc.metricsByKey.get(dedupKey(p.url)) || gsc.metricsByKey.get(dedupKey(p.requested_url || p.url));
    if (m) {
      p.gsc_clicks = m.clicks;
      p.gsc_impressions = m.impressions;
      p.gsc_ctr = m.ctr;
      p.gsc_position = m.position;
      matched++;
    }
  }
  if (gsc.gsc404Urls && gsc.gsc404Urls.length) {
    report.gsc_404_urls = gsc.gsc404Urls;
  }
  if (gsc.queries && gsc.queries.length) {
    report.gsc_queries = gsc.queries;
  }
  if (gsc.inspections && gsc.inspections.length) {
    report.gsc_inspections = gsc.inspections;
  }
  report.gsc_merged = true;
  return matched;
}

function gscLog(msg) {
  const el = document.getElementById('gsc-api-log');
  if (!el) return;
  el.innerHTML += `<div>&gt; ${esc(msg)}</div>`;
  el.scrollTop = el.scrollHeight;
}

function getActiveGscToken() {
  const manual = (document.getElementById('gsc-access-token')?.value || '').trim();
  return manual || gscAccessToken;
}

window.connectGscOAuth = function () {
  const customId = (document.getElementById('gsc-client-id')?.value || '').trim();
  const clientId = customId || DEFAULT_GSC_CLIENT_ID;
  if (customId) localStorage.setItem(GSC_CLIENT_KEY, customId);
  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    alert('Google Sign-In is still loading or blocked by an ad blocker. Wait 2 seconds and try again.');
    return;
  }
  gscLog('Opening Google Sign-In (Search Console + GA4 read-only)...');
  gscTokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/userinfo.email',
    callback: async (resp) => {
      if (resp.error) {
        gscLog(`OAuth error: ${resp.error}`);
        alert('Google Sign-In failed: ' + resp.error);
        return;
      }
      gscAccessToken = resp.access_token;
      gscLog('Authenticated with Google! Loading your properties...');
      await window.loadGscSitesFromToken();
    }
  });
  gscTokenClient.requestAccessToken({ prompt: 'select_account' });
};

window.disconnectGscOAuth = function () {
  const tok = gscAccessToken;
  gscAccessToken = '';
  if (tok && window.google?.accounts?.oauth2?.revoke) {
    try { window.google.accounts.oauth2.revoke(tok, () => {}); } catch (_) {}
  }
  const badge = document.getElementById('gsc-user-badge');
  if (badge) badge.textContent = 'Status: Not signed in';
  document.getElementById('gsc-signout-btn')?.classList.add('hidden');
  document.getElementById('gsc-site-select').innerHTML = '<option value="">(Sign in with Google first)</option>';
  document.getElementById('ga4-property-select').innerHTML = '<option value="">(Sign in with Google first)</option>';
  gscLog('Signed out of Google Search Console & GA4.');
};

window.loadGscSitesFromToken = async function () {
  const token = getActiveGscToken();
  if (!token) {
    alert('Click "Sign in with Google" or paste an Access Token first.');
    return;
  }
  gscLog('Fetching verified GSC & GA4 properties...');
  try {
    const [gscResp, ga4Resp, userResp] = await Promise.all([
      fetch('https://www.googleapis.com/webmasters/v3/sites', {
        headers: { Authorization: `Bearer ${token}` }
      }),
      fetch('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', {
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => null),
      fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => null)
    ]);

    if (userResp && userResp.ok) {
      const u = await userResp.json();
      const badge = document.getElementById('gsc-user-badge');
      if (badge && u.email) badge.textContent = `Status: Signed in as ${u.email}`;
      document.getElementById('gsc-signout-btn')?.classList.remove('hidden');
    }

    const data = await gscResp.json();
    if (!gscResp.ok) {
      throw new Error(data.error?.message || `HTTP ${gscResp.status}`);
    }
    const entries = data.siteEntry || [];
    const sel = document.getElementById('gsc-site-select');
    const targetUrl = currentReport?.url || document.getElementById('input-url')?.value || '';
    let targetHost = '';
    try { targetHost = canonicalHost(new URL(normalizeUrl(targetUrl) || '').hostname); } catch (_) {}

    if (!entries.length) {
      sel.innerHTML = '<option value="">No verified GSC properties found on this account</option>';
    } else {
      let matchIdx = 0;
      sel.innerHTML = entries.map((s, idx) => {
        const siteUrl = s.siteUrl || '';
        if (targetHost && siteUrl.toLowerCase().includes(targetHost)) matchIdx = idx;
        return `<option value="${esc(siteUrl)}">${esc(siteUrl)} (${esc(s.permissionLevel || '')})</option>`;
      }).join('');
      sel.selectedIndex = matchIdx;
    }

    // Load GA4 Properties
    const ga4Sel = document.getElementById('ga4-property-select');
    let ga4Count = 0;
    if (ga4Resp && ga4Resp.ok) {
      const ga4Json = await ga4Resp.json();
      const props = [];
      for (const acc of ga4Json.accountSummaries || []) {
        for (const p of acc.propertySummaries || []) {
          const propId = (p.property || '').replace(/^properties\//, '');
          if (propId) props.push({ id: propId, name: `${p.displayName} (${acc.displayName})` });
        }
      }
      ga4Count = props.length;
      if (props.length) {
        let ga4Match = 0;
        ga4Sel.innerHTML = '<option value="">(None / Skip GA4)</option>' + props.map((p, i) => {
          if (targetHost && p.name.toLowerCase().includes(targetHost.split('.')[0])) ga4Match = i + 1;
          return `<option value="${esc(p.id)}">${esc(p.name)} [${esc(p.id)}]</option>`;
        }).join('');
        ga4Sel.selectedIndex = ga4Match;
      } else {
        ga4Sel.innerHTML = '<option value="">No GA4 properties found</option>';
      }
    } else if (ga4Resp) {
      ga4Sel.innerHTML = '<option value="">GA4 API not enabled / no access (optional)</option>';
    }

    gscLog(`Loaded ${entries.length} GSC site(s) and ${ga4Count} GA4 property(s).`);
  } catch (err) {
    gscLog(`Failed to load properties: ${err.message}`);
    alert('Google API error: ' + err.message);
  }
};

function formatDateYMD(d) {
  return d.toISOString().slice(0, 10);
}

function finalizeAnalyticsState(payload) {
  rawAnalyticsPayload = payload;
  currentInsights = analyzeSearchAndGa4({ ...payload, report: currentReport });

  const metricsByKey = new Map();
  for (const p of payload.gscPages || []) {
    metricsByKey.set(dedupKey(p.url), p);
  }

  gscData = {
    metricsByKey,
    gsc404Urls: gscData?.gsc404Urls || [],
    queries: payload.gscQueries || [],
    inspections: gscData?.inspections || [],
    insights: currentInsights,
    rowCount: metricsByKey.size
  };

  if (currentReport) {
    applyGscToReport(currentReport, gscData);
    currentReport.analytics_insights = currentInsights;
    renderPagesAndKeywords();
    renderAnalyticsView(document.getElementById('analytics-container'), currentInsights);
  }
  renderAnalyticsView(document.getElementById('gsc-dashboard-root'), currentInsights);
}

window.setAnalyticsSubTab = function (id) {
  beep(480, 0.04);
  setAnalyticsSubTabState(id);
  renderAnalyticsView(document.getElementById('gsc-dashboard-root'), currentInsights);
  renderAnalyticsView(document.getElementById('analytics-container'), currentInsights);
};

window.loadDemoAnalytics = function () {
  beep(640, 0.07);
  const demo = buildDemoAnalyticsPayload(currentReport);
  finalizeAnalyticsState(demo);
  gscLog('Loaded Demo GSC + GA4 analytics data & ran opportunity analysis!');
};

window.pullGscApiData = async function () {
  const token = getActiveGscToken();
  const siteUrl = document.getElementById('gsc-site-select')?.value;
  const ga4Id = document.getElementById('ga4-property-select')?.value;
  const days = parseInt(document.getElementById('gsc-days')?.value || '28', 10) || 28;
  if (!token) {
    alert('Connect Google or paste an Access Token first.');
    return;
  }
  if (!siteUrl && !ga4Id) {
    alert('Select at least one GSC property or GA4 property.');
    return;
  }

  const end = new Date();
  end.setDate(end.getDate() - 2);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const prevEnd = new Date(start);
  prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevStart.getDate() - (days - 1));

  const startDate = formatDateYMD(start);
  const endDate = formatDateYMD(end);
  const prevStartDate = formatDateYMD(prevStart);
  const prevEndDate = formatDateYMD(prevEnd);

  gscLog(`Analyzing ${days}d (${startDate}..${endDate}) vs previous (${prevStartDate}..${prevEndDate})...`);

  try {
    let gscDates = [], gscPrevDates = [], gscPages = [], gscPrevPages = [], gscQueries = [];
    if (siteUrl) {
      const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
      const qPost = (body) => fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error?.message || `GSC HTTP ${r.status}`);
        return j;
      });

      const [curDatesJ, prevDatesJ, curPagesJ, prevPagesJ, queriesJ] = await Promise.all([
        qPost({ startDate, endDate, dimensions: ['date'], rowLimit: 500 }),
        qPost({ startDate: prevStartDate, endDate: prevEndDate, dimensions: ['date'], rowLimit: 500 }),
        qPost({ startDate, endDate, dimensions: ['page'], rowLimit: 5000 }),
        qPost({ startDate: prevStartDate, endDate: prevEndDate, dimensions: ['page'], rowLimit: 5000 }),
        qPost({ startDate, endDate, dimensions: ['page', 'query'], rowLimit: 2500 })
      ]);

      gscDates = (curDatesJ.rows || []).map((r) => ({ date: r.keys[0], clicks: r.clicks || 0, impressions: r.impressions || 0 }));
      gscPrevDates = (prevDatesJ.rows || []).map((r) => ({ date: r.keys[0], clicks: r.clicks || 0, impressions: r.impressions || 0 }));
      const mapPage = (r) => ({
        url: r.keys?.[0] || '',
        clicks: r.clicks || 0,
        impressions: r.impressions || 0,
        ctr: `${((r.ctr || 0) * 100).toFixed(2)}%`,
        position: Number((r.position || 0).toFixed(1))
      });
      gscPages = (curPagesJ.rows || []).map(mapPage).filter((p) => p.url);
      gscPrevPages = (prevPagesJ.rows || []).map(mapPage).filter((p) => p.url);
      gscQueries = (queriesJ.rows || []).map((r) => ({
        page: r.keys?.[0] || '',
        query: r.keys?.[1] || '',
        clicks: r.clicks || 0,
        impressions: r.impressions || 0,
        ctr: `${((r.ctr || 0) * 100).toFixed(2)}%`,
        ctr_num: (r.ctr || 0) * 100,
        position: Number((r.position || 0).toFixed(1))
      }));
    }

    let ga4Dates = [], ga4Channels = [], ga4LandingPages = [];
    if (ga4Id) {
      const ga4Url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(ga4Id)}:runReport`;
      const gaPost = (body) => fetch(ga4Url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error?.message || `GA4 HTTP ${r.status}`);
        return j;
      });

      const [chJ, lpJ, dtJ] = await Promise.all([
        gaPost({
          dateRanges: [{ startDate, endDate }],
          dimensions: [{ name: 'sessionDefaultChannelGroup' }],
          metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagedSessions' }]
        }),
        gaPost({
          dateRanges: [{ startDate, endDate }],
          dimensions: [{ name: 'landingPagePlusQueryString' }],
          metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagementRate' }, { name: 'screenPageViews' }],
          limit: 1000
        }),
        gaPost({
          dateRanges: [{ startDate, endDate }],
          dimensions: [{ name: 'date' }],
          metrics: [{ name: 'sessions' }, { name: 'activeUsers' }],
          orderBys: [{ dimension: { dimensionName: 'date' } }]
        })
      ]);

      ga4Channels = (chJ.rows || []).map((r) => ({
        channel: r.dimensionValues?.[0]?.value || '',
        sessions: Number(r.metricValues?.[0]?.value || 0),
        users: Number(r.metricValues?.[1]?.value || 0),
        engagedSessions: Number(r.metricValues?.[2]?.value || 0)
      }));
      ga4LandingPages = (lpJ.rows || []).map((r) => ({
        landingPage: r.dimensionValues?.[0]?.value || '',
        sessions: Number(r.metricValues?.[0]?.value || 0),
        users: Number(r.metricValues?.[1]?.value || 0),
        engagementRate: Number(r.metricValues?.[2]?.value || 0),
        pageviews: Number(r.metricValues?.[3]?.value || 0)
      }));
      ga4Dates = (dtJ.rows || []).map((r) => {
        const raw = r.dimensionValues?.[0]?.value || '';
        const formatted = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : raw;
        return {
          date: formatted,
          sessions: Number(r.metricValues?.[0]?.value || 0),
          users: Number(r.metricValues?.[1]?.value || 0)
        };
      });
    }

    finalizeAnalyticsState({ gscDates, gscPrevDates, gscPages, gscPrevPages, gscQueries, ga4Dates, ga4Channels, ga4LandingPages });
    const statusEl = document.getElementById('gsc-status-home');
    if (statusEl) statusEl.textContent = `GSC+GA4 Ready (${gscPages.length} GSC pages, ${ga4LandingPages.length} GA4 pages)`;
    beep(780, 0.09);
    gscLog(`Analysis complete: ${gscPages.length} GSC pages, ${gscQueries.length} queries, ${ga4LandingPages.length} GA4 landing pages!`);
  } catch (err) {
    gscLog(`API error: ${err.message}`);
    alert('GSC / GA4 API failed: ' + err.message);
  }
};

window.inspectFlaggedUrlsGsc = async function () {
  const token = getActiveGscToken();
  const siteUrl = document.getElementById('gsc-site-select')?.value;
  if (!token || !siteUrl) {
    alert('Connect GSC and select a property first.');
    return;
  }
  if (!currentReport || !currentReport.pages?.length) {
    alert('Run or load an audit first so SEOmancer knows which URLs to inspect.');
    return;
  }

  // Pick up to 15 high-priority URLs (errors, noindex, orphans, or top pages)
  const candidates = [];
  const seen = new Set();
  const addCand = (u) => {
    if (u && !seen.has(u) && candidates.length < 15) {
      seen.add(u);
      candidates.push(u);
    }
  };
  for (const s of currentReport.sitemap_audit || []) addCand(s.url);
  for (const p of currentReport.pages) {
    if (p.status !== 200 || !p.indexable || p.redirected) addCand(p.url);
  }
  for (const p of currentReport.pages) addCand(p.url);

  gscLog(`Inspecting ${candidates.length} URL(s) via GSC URL Inspection API...`);
  const inspections = [];
  for (const inspectionUrl of candidates) {
    try {
      const resp = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inspectionUrl, siteUrl, languageCode: 'en-US' })
      });
      const data = await resp.json();
      if (!resp.ok) {
        inspections.push({
          url: inspectionUrl,
          verdict: 'ERROR',
          coverageState: data.error?.message || `HTTP ${resp.status}`,
          indexingState: '',
          lastCrawlTime: '',
          googleCanonical: '',
          userCanonical: ''
        });
        continue;
      }
      const idx = data.inspectionResult?.indexStatusResult || {};
      inspections.push({
        url: inspectionUrl,
        verdict: idx.verdict || '',
        coverageState: idx.coverageState || '',
        indexingState: idx.indexingState || '',
        lastCrawlTime: idx.lastCrawlTime || '',
        googleCanonical: idx.googleCanonical || '',
        userCanonical: idx.userCanonical || ''
      });
    } catch (e) {
      inspections.push({ url: inspectionUrl, verdict: 'ERROR', coverageState: e.message, indexingState: '', lastCrawlTime: '', googleCanonical: '', userCanonical: '' });
    }
  }

  gscData = gscData || { metricsByKey: new Map(), gsc404Urls: [], queries: [], rowCount: 0 };
  gscData.inspections = inspections;
  applyGscToReport(currentReport, gscData);
  beep(800, 0.08);
  gscLog(`URL Inspection complete (${inspections.length} URLs). Export XLSX to view 'GSC Index Inspection' sheet!`);
};

window.handleGscUpload = async function (event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const text = await file.text();
  const parsed = parseGscCsv(text);
  if (!parsed) {
    alert('Could not detect a URL/Page column in this CSV. Please export Pages.csv or 404 URLs from Google Search Console.');
    return;
  }
  gscData = parsed;
  const statusEl = document.getElementById('gsc-status-home');
  if (statusEl) statusEl.textContent = `GSC Loaded: ${parsed.rowCount} rows (${file.name})`;
  if (currentReport) {
    const matched = applyGscToReport(currentReport, gscData);
    renderPagesAndKeywords();
    beep(760, 0.08);
    alert(`Merged GSC CSV (${file.name}): matched ${matched} crawled page(s) and ${parsed.gsc404Urls.length} GSC 404 URL(s). Click XLSX (EXCEL) to export.`);
  }
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.closeDetail();
});
