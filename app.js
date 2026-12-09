import init, {
  parse_sitemap_wasm,
  analyze_page_wasm,
  compile_report_wasm,
  export_csv_wasm,
  export_markdown_wasm,
  export_pdf_wasm
} from './pkg/seomancer_wasm.js';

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

const HISTORY_KEY = 'seomancer_history_v1';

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
  try {
    await init();
    wasmReady = true;
  } catch (err) {
    console.error('WASM init failed:', err);
  }
});

function typewriterIntro() {
  const txt = "100% Browser-Side Rust + WebAssembly SEO Oracle. Enter a URL & optional Sitemap to expose crawl curses, broken links, and performance hexes.";
  const el = document.getElementById('typewriter-intro');
  let i = 0;
  const t = setInterval(() => {
    el.textContent = txt.slice(0, ++i);
    if (i >= txt.length) clearInterval(t);
  }, 16);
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
  ['home', 'loading', 'results', 'history', 'compare'].forEach((v) => {
    document.getElementById('view-' + v).classList.toggle('hidden', v !== name);
  });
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

// ================= BROWSER FETCH (DIRECT + VERCEL RELAY + FALLBACK) =================
async function browserFetch(targetUrl, timeoutMs = 15000) {
  const mode = document.getElementById('cors-mode').value;
  const customPrefix = document.getElementById('custom-proxy').value.trim();

  const tryFetch = async (fetchUrl, isRelay = false) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = performance.now();
    try {
      const resp = await fetch(fetchUrl, { signal: ctrl.signal, redirect: 'follow' });
      const text = await resp.text();
      if (isRelay) {
        const realStatus = parseInt(resp.headers.get('X-Target-Status') || String(resp.status), 10);
        const finalUrl = resp.headers.get('X-Final-Url') || targetUrl;
        const ttfb = parseInt(resp.headers.get('X-TTFB-Ms') || String(Math.round(performance.now() - t0)), 10);
        return {
          ok: realStatus >= 200 && realStatus < 400,
          status: resp.status === 200 ? realStatus : 0,
          finalUrl,
          ttfb,
          text,
          sizeBytes: new Blob([text]).size
        };
      }
      const ttfb = Math.round(performance.now() - t0);
      return {
        ok: resp.ok,
        status: resp.status,
        finalUrl: resp.url && !fetchUrl.includes('allorigins') && !fetchUrl.includes('corsproxy') && !fetchUrl.includes('codetabs')
          ? resp.url
          : targetUrl,
        ttfb,
        text,
        sizeBytes: new Blob([text]).size
      };
    } finally {
      clearTimeout(timer);
    }
  };

  if (mode === 'custom' && customPrefix) {
    try {
      return await tryFetch(customPrefix + encodeURIComponent(targetUrl));
    } catch (e) {
      return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: e.message };
    }
  }

  // 1. Try direct fetch first (works for CORS-enabled sites)
  try {
    const direct = await tryFetch(targetUrl);
    if (direct.status > 0) return direct;
  } catch (directErr) {
    if (mode === 'direct') {
      return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: directErr.message };
    }
  }

  // 2. Try same-origin Vercel CORS relay (/api/proxy) if hosted on Vercel
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    try {
      const relay = await tryFetch(`/api/proxy?url=${encodeURIComponent(targetUrl)}`, true);
      if (relay.status > 0) return relay;
    } catch (_) {}
  }

  // 3. Fallback to public CORS proxies (skip 401/403/5xx proxy rejections)
  for (const makeProxy of PUBLIC_PROXIES) {
    try {
      const res = await tryFetch(makeProxy(targetUrl));
      if (res.status >= 200 && res.status < 400) return res;
    } catch (_) {}
  }

  return { ok: false, status: 0, finalUrl: targetUrl, ttfb: 0, text: '', sizeBytes: 0, error: 'CORS/Network error' };
}

async function checkHeadOrFetch(targetUrl) {
  const res = await browserFetch(targetUrl, 8000);
  return { url: targetUrl, status: res.status, content_length: res.sizeBytes || null };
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
    let path = p.pathname.toLowerCase();
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return `${canonicalHost(p.hostname)}|${path}|${p.search.toLowerCase()}`;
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

  const logs = [];
  const log = (pct, phase, msg) => {
    logs.push(msg);
    updateLoadingUI({ progress_pct: pct, phase, logs });
  };

  log(5, 'Init', `Awakening Rust/WASM crystal ball for ${baseUrl}`);

  // 1. robots.txt
  log(10, 'Robots', 'Consulting /robots.txt...');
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
    log(15, 'Robots', `robots.txt found (${robotsDisallows} disallow rules, ${robotsSitemaps.length} sitemaps)`);
  } else {
    log(15, 'Robots', 'robots.txt missing or returned HTML.');
  }

  // 2. sitemap.xml
  log(20, 'Sitemap', 'Scrying sitemap.xml via Rust XML parser...');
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
  const smQueue = smTargets.map((u) => ({ u, depth: 0 }));

  while (smQueue.length > 0 && !abortFlag) {
    const { u, depth } = smQueue.shift();
    if (depth > 2 || visitedSm.has(u)) continue;
    visitedSm.add(u);
    const smRes = await browserFetch(u);
    if (smRes.status === 200 && (smRes.text.includes('<urlset') || smRes.text.includes('<sitemapindex'))) {
      sitemapFound = true;
      const parsed = JSON.parse(parse_sitemap_wasm(smRes.text));
      for (const sub of parsed.sub_sitemaps || []) smQueue.push({ u: sub, depth: depth + 1 });
      for (const loc of parsed.urls || []) sitemapUrls.push(loc);
    }
  }
  log(28, 'Sitemap', `Discovered ${sitemapUrls.length} URL(s) from sitemap(s).`);

  // 3. BFS Crawl
  const cap = Math.max(1, Math.min(1000, maxPages || 25));
  const enqueued = new Set();
  const frontier = [];

  const pushUrl = (raw) => {
    const norm = normalizeUrl(raw, baseUrl);
    if (!norm) return;
    if (canonicalHost(new URL(norm).hostname) !== baseHost) return;
    if (!isLikelyHtml(norm)) return;
    const k = dedupKey(norm);
    if (!enqueued.has(k)) {
      enqueued.add(k);
      frontier.push(norm);
    }
  };

  pushUrl(baseUrl);
  for (const u of sitemapUrls.slice(0, cap)) pushUrl(u);

  const crawledPages = [];
  const batchSize = 6;

  while (frontier.length > 0 && crawledPages.length < cap && !abortFlag) {
    const batch = frontier.splice(0, Math.min(batchSize, cap - crawledPages.length));
    const results = await Promise.all(batch.map((u) => browserFetch(u)));
    for (let i = 0; i < batch.length; i++) {
      const res = results[i];
      const pageJson = analyze_page_wasm(
        batch[i],
        res.finalUrl,
        res.status,
        res.ttfb,
        res.sizeBytes,
        res.text,
        baseHost
      );
      const pageData = JSON.parse(pageJson);
      if (pageData.status === 200) {
        for (const link of pageData.internal_links || []) {
          if (crawledPages.length + frontier.length < cap * 2) pushUrl(link);
        }
      }
      crawledPages.push(pageData);
    }
    const pct = Math.min(75, 30 + Math.round((crawledPages.length * 45) / cap));
    log(pct, 'Crawling', `Consulting the oracle... crawled ${crawledPages.length}/${cap} pages`);
  }

  if (abortFlag) throw new Error('Audit aborted by user');

  // 4. External links & images
  log(78, 'Links', 'Checking sampled external links & image payloads...');
  const extSet = new Set();
  const imgSet = new Set();
  for (const p of crawledPages) {
    for (const e of p.external_links || []) if (e.startsWith('http')) extSet.add(e);
    for (const img of p.img_urls || []) if (img.startsWith('http')) imgSet.add(img);
  }

  const extSample = Array.from(extSet).slice(0, 20);
  const imgSample = Array.from(imgSet).slice(0, 25);

  const extResults = await Promise.all(extSample.map(checkHeadOrFetch));
  log(88, 'Performance', 'Measuring image payloads...');
  const imgResults = await Promise.all(imgSample.map(checkHeadOrFetch));

  // Sample uncrawled sitemap URLs
  const crawledKeys = new Set(crawledPages.map((p) => dedupKey(p.final_url)));
  const uncrawledSm = sitemapUrls.filter((u) => !crawledKeys.has(dedupKey(u))).slice(0, 15);
  const smResults = await Promise.all(uncrawledSm.map(checkHeadOrFetch));

  log(95, 'Scoring', 'Computing Mana Score in Rust WASM...');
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
    sitemap_found: sitemapFound,
    sitemap_urls_count: sitemapUrls.length,
    pages: crawledPages,
    ext_results: extResults,
    img_results: imgResults,
    sm_results: smResults
  };

  const report = JSON.parse(compile_report_wasm(JSON.stringify(compileInput)));
  saveReportToHistory(report);
  log(100, 'Done', `Audit complete! Mana Score: ${report.mana_score}/100`);
  return report;
}

async function castAudit() {
  const url = document.getElementById('input-url').value.trim();
  const sitemap = document.getElementById('input-sitemap').value.trim();
  const maxPages = parseInt(document.getElementById('input-max').value, 10) || 25;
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
  const urls = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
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
    sitemap_url: 'https://demo-arcane-shop.example/sitemap.xml',
    timestamp: 'DEMO SCROLL (MOCK DATA)',
    mana_score: 74,
    pages_crawled: 18,
    curses_found: 3,
    warnings_found: 5,
    passed_count: 12,
    duration_secs: 2.4,
    total_words: 9420,
    categories: [
      { category: 'Technical', score: 78, pass_count: 4, warn_count: 2, fail_count: 1 },
      { category: 'On-Page', score: 72, pass_count: 2, warn_count: 2, fail_count: 1 },
      { category: 'Content', score: 85, pass_count: 1, warn_count: 1, fail_count: 0 },
      { category: 'Links', score: 68, pass_count: 2, warn_count: 0, fail_count: 1 },
      { category: 'Performance', score: 70, pass_count: 3, warn_count: 0, fail_count: 0 }
    ],
    checks: [
      {
        id: 'tech-https', name: 'HTTPS Encryption', category: 'Technical', status: 'PASS',
        summary: 'All 18 crawled pages are served over HTTPS.',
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
        summary: '2 pages missing H1; 3 pages skip from H1 to H3.',
        why_it_matters: 'Logical heading hierarchy clarifies topical structure for bots and screen readers.',
        recommended_fix: 'Add one descriptive H1 per page and keep sequential H1 -> H2 -> H3 order.',
        affected_count: 5, affected_urls: ['https://demo-arcane-shop.example/contact', 'https://demo-arcane-shop.example/faq']
      },
      {
        id: 'links-internal', name: 'Broken Internal Links & 4xx/5xx Pages', category: 'Links', status: 'FAIL',
        summary: '2 internal URLs returned HTTP 404.',
        why_it_matters: 'Broken internal links waste crawl budget and leak link equity.',
        recommended_fix: 'Update broken hrefs or add 301 redirects to live equivalents.',
        affected_count: 2, affected_urls: ['https://demo-arcane-shop.example/old-pricing (HTTP 404)']
      },
      {
        id: 'onpage-title', name: 'Title Tags (Presence, Length & Uniqueness)', category: 'On-Page', status: 'WARN',
        summary: '0 missing, 4 outside 30-60 chars, 2 duplicate titles.',
        why_it_matters: 'Title tags drive SERP click-through rate and topical relevance.',
        recommended_fix: 'Write unique 30-60 character titles for every page.',
        affected_count: 6, affected_urls: ['https://demo-arcane-shop.example/blog/page/2']
      },
      {
        id: 'tech-robots', name: 'robots.txt & Sitemap Directive', category: 'Technical', status: 'WARN',
        summary: '/robots.txt exists but lacks a Sitemap: directive.',
        why_it_matters: 'Search engines use robots.txt to locate your XML sitemap.',
        recommended_fix: 'Add "Sitemap: https://demo-arcane-shop.example/sitemap.xml" to robots.txt.',
        affected_count: 1, affected_urls: ['https://demo-arcane-shop.example/robots.txt']
      },
      {
        id: 'content-thin', name: 'Word Count & Thin Content', category: 'Content', status: 'WARN',
        summary: 'Average 523 words/page; 2 pages under 300 words.',
        why_it_matters: 'Thin pages struggle to rank for competitive search queries.',
        recommended_fix: 'Expand thin pages with helpful details and FAQs.',
        affected_count: 2, affected_urls: ['https://demo-arcane-shop.example/terms (140 words)']
      }
    ],
    keywords: [
      { word: 'arcane', count: 48, density_pct: 2.15 },
      { word: 'audit', count: 35, density_pct: 1.56 },
      { word: 'scroll', count: 29, density_pct: 1.29 }
    ],
    pages: [
      { url: 'https://demo-arcane-shop.example/', status: 200, title: 'Arcane Shop Home', word_count: 840, ttfb_ms: 140, size_kb: 42.3 },
      { url: 'https://demo-arcane-shop.example/old-pricing', status: 404, title: '', word_count: 0, ttfb_ms: 90, size_kb: 4.1 }
    ]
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
}

window.setCatTab = function (cat, btn) {
  beep(500, 0.04);
  activeCat = cat;
  document.querySelectorAll('[data-cat]').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  const isSpell = cat === 'SPELLBOOK';
  const isPages = cat === 'PAGES';
  document.getElementById('issues-container').classList.toggle('hidden', isSpell || isPages);
  document.getElementById('spellbook-container').classList.toggle('hidden', !isSpell);
  document.getElementById('pages-container').classList.toggle('hidden', !isPages);
  if (!isSpell && !isPages) window.renderTable();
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
  const pgHtml = currentReport.pages.map((p) => `
    <tr>
      <td style="word-break:break-all;">${esc(p.url)}</td>
      <td>${p.status}</td>
      <td>${esc(p.title || '(none)')}</td>
      <td>${p.word_count}</td>
      <td>${p.ttfb_ms} ms</td>
      <td>${p.size_kb.toFixed(1)} KB</td>
    </tr>
  `).join('');

  el.innerHTML = `
    <div class="detail-grid" style="grid-template-columns:1fr 2fr;">
      <div class="detail-box">
        <div class="field-label">Top Keyword Density (${currentReport.total_words} total words)</div>
        <div class="table-wrap"><table><thead><tr><th>Word</th><th>Count</th><th>Density</th></tr></thead><tbody>${kwHtml || '<tr><td colspan="3">No keywords extracted</td></tr>'}</tbody></table></div>
      </div>
      <div class="detail-box">
        <div class="field-label">Crawled Pages (${currentReport.pages.length})</div>
        <div class="table-wrap" style="max-height:360px;overflow-y:auto;"><table><thead><tr><th>URL</th><th>HTTP</th><th>Title</th><th>Words</th><th>Latency</th><th>Size</th></tr></thead><tbody>${pgHtml}</tbody></table></div>
      </div>
    </div>
  `;
}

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

// ================= CLIENT-SIDE EXPORTS (RUST WASM) =================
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

window.exportCSV = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const csv = export_csv_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `seomancer_${currentReport.id}.csv`);
};

window.exportMarkdown = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const md = export_markdown_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `seomancer_${currentReport.id}.md`);
};

window.exportPDF = async function () {
  if (!currentReport) return;
  if (!wasmReady) await init();
  beep(700, 0.07);
  const bytes = export_pdf_wasm(JSON.stringify(currentReport));
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `seomancer_${currentReport.id}.pdf`);
};

// ================= HISTORY & COMPARE (localStorage) =================
function getHistoryList() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch (_) {
    return [];
  }
}

function saveReportToHistory(report) {
  const list = getHistoryList().filter((r) => r.id !== report.id);
  list.unshift(report);
  if (list.length > 25) list.length = 25;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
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
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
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

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.closeDetail();
});
