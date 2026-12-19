function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pctDelta(cur, prev) {
  if (!prev) return null;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
}

function deltaBadge(delta, invert = false) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return '';
  const sign = delta > 0 ? '+' : '';
  const good = invert ? delta < 0 : delta > 0;
  return `<span class="badge ${good ? 'badge-fail' : 'badge-pass'}">${sign}${delta}% vs prev</span>`;
}

function normPathOrUrl(u) {
  try {
    const p = new URL(u);
    let path = p.pathname.toLowerCase();
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return path + (p.search || '').toLowerCase();
  } catch (_) {
    let s = String(u || '').trim().toLowerCase();
    if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
  }
}

export function analyzeSearchAndGa4({
  gscDates = [],
  gscPrevDates = [],
  gscPages = [],
  gscPrevPages = [],
  gscQueries = [],
  ga4Dates = [],
  ga4Channels = [],
  ga4LandingPages = [],
  report = null
}) {
  const sum = (arr, k) => arr.reduce((a, b) => a + (Number(b[k]) || 0), 0);

  const curClicks = gscDates.length ? sum(gscDates, 'clicks') : sum(gscPages, 'clicks');
  const prevClicks = sum(gscPrevDates, 'clicks');
  const curImpr = gscDates.length ? sum(gscDates, 'impressions') : sum(gscPages, 'impressions');
  const prevImpr = sum(gscPrevDates, 'impressions');
  const avgCtr = curImpr > 0 ? Number(((curClicks / curImpr) * 100).toFixed(2)) : 0;
  const avgPos = gscPages.length
    ? Number((gscPages.reduce((a, p) => a + (p.position || 0) * (p.impressions || 1), 0) / Math.max(1, sum(gscPages, 'impressions'))).toFixed(1))
    : 0;

  const ga4Sessions = sum(ga4Channels.length ? ga4Channels : ga4LandingPages, 'sessions');
  const ga4Users = sum(ga4Channels.length ? ga4Channels : ga4LandingPages, 'users');
  const ga4Pageviews = sum(ga4LandingPages, 'pageviews');
  const ga4EngagementRate = ga4LandingPages.length
    ? Number(((ga4LandingPages.reduce((a, r) => a + (r.engagementRate || 0) * (r.sessions || 1), 0) / Math.max(1, ga4Sessions)) * 100).toFixed(1))
    : 0;

  // Low-CTR Quick Wins (Pos <= 10, Impr >= 50, CTR < 2.5%)
  const lowCtrWins = gscQueries
    .filter((q) => q.position <= 10.5 && q.impressions >= 50 && q.ctr_num < 2.5)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 60);

  // Striking Distance (Pos 4.5 - 20, Impr >= 40)
  const strikingDistance = gscQueries
    .filter((q) => q.position >= 4.5 && q.position <= 20 && q.impressions >= 40)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 60);

  // Traffic Decay (Current vs Previous period per page)
  const prevPageMap = new Map(gscPrevPages.map((p) => [normPathOrUrl(p.url), p]));
  const decayPages = [];
  for (const cur of gscPages) {
    const prev = prevPageMap.get(normPathOrUrl(cur.url));
    if (!prev) continue;
    const clickDiff = cur.clicks - prev.clicks;
    const imprDiff = cur.impressions - prev.impressions;
    if (clickDiff < -3 || imprDiff < -50) {
      decayPages.push({
        url: cur.url,
        curClicks: cur.clicks,
        prevClicks: prev.clicks,
        clickDiff,
        curImpr: cur.impressions,
        prevImpr: prev.impressions,
        imprDiff,
        pos: cur.position
      });
    }
  }
  decayPages.sort((a, b) => a.clickDiff - b.clickDiff || a.imprDiff - b.imprDiff);

  // Crawl x Traffic Correlation
  const crawlTrafficIssues = [];
  if (report && Array.isArray(report.pages)) {
    const gscByPath = new Map(gscPages.map((p) => [normPathOrUrl(p.url), p]));
    const ga4ByPath = new Map(ga4LandingPages.map((p) => [normPathOrUrl(p.landingPage), p]));
    for (const p of report.pages) {
      const k = normPathOrUrl(p.url);
      const g = gscByPath.get(k);
      const a = ga4ByPath.get(k);
      const impr = g?.impressions ?? p.gsc_impressions ?? 0;
      const clicks = g?.clicks ?? p.gsc_clicks ?? 0;
      const sessions = a?.sessions ?? p.ga4_sessions ?? 0;
      if (impr === 0 && sessions === 0) continue;

      const issues = [];
      if (p.status !== 200) issues.push(`HTTP ${p.status}`);
      if (!p.indexable && p.status === 200) issues.push('Noindex');
      if (!p.title) issues.push('Missing Title');
      else if (p.title_len > 60 || p.title_len < 30) issues.push(`Title ${p.title_len}c`);
      if (!p.meta_desc) issues.push('Missing Meta Desc');
      if (p.heading_issues && p.heading_issues.length) issues.push(p.heading_issues[0]);
      if (p.invalid_json_ld_count > 0) issues.push('Invalid Schema');
      else if (p.schema_warnings && p.schema_warnings.length) issues.push(p.schema_warnings[0]);
      if (p.missing_alt_imgs > 0) issues.push(`${p.missing_alt_imgs} Missing Alt`);
      if (p.size_kb > 500) issues.push(`${Math.round(p.size_kb)}KB HTML`);

      if (issues.length > 0) {
        crawlTrafficIssues.push({
          url: p.url,
          impressions: impr,
          clicks,
          sessions,
          position: g?.position ?? p.gsc_position ?? '-',
          issues: issues.join(' | ')
        });
      }
    }
    crawlTrafficIssues.sort((a, b) => (b.impressions + b.sessions * 10) - (a.impressions + a.sessions * 10));
  }

  // Merge daily series
  const ga4DateMap = new Map(ga4Dates.map((d) => [d.date, d]));
  const dailySeries = gscDates.map((d) => {
    const g4 = ga4DateMap.get(d.date);
    return {
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      sessions: g4 ? g4.sessions : 0
    };
  });
  if (!dailySeries.length && ga4Dates.length) {
    for (const d of ga4Dates) {
      dailySeries.push({ date: d.date, clicks: 0, impressions: 0, sessions: d.sessions });
    }
  }

  return {
    kpis: {
      clicks: curClicks,
      clicksDelta: pctDelta(curClicks, prevClicks),
      impressions: curImpr,
      impressionsDelta: pctDelta(curImpr, prevImpr),
      avgCtr,
      avgPos,
      ga4Sessions,
      ga4Users,
      ga4EngagementRate,
      ga4Pageviews,
      hasGa4: ga4Channels.length > 0 || ga4LandingPages.length > 0
    },
    lowCtrWins,
    strikingDistance,
    decayPages: decayPages.slice(0, 50),
    crawlTrafficIssues: crawlTrafficIssues.slice(0, 80),
    ga4Channels,
    ga4LandingPages: ga4LandingPages.slice(0, 100),
    dailySeries
  };
}

function buildSvgTrendChart(dailySeries) {
  if (!dailySeries || dailySeries.length < 2) {
    return '<div style="font-size:12px;">Not enough daily points for chart.</div>';
  }
  const w = 720;
  const h = 150;
  const padX = 24;
  const padY = 16;
  const maxClicks = Math.max(1, ...dailySeries.map((d) => d.clicks));
  const maxSessions = Math.max(1, ...dailySeries.map((d) => d.sessions));
  const hasSessions = dailySeries.some((d) => d.sessions > 0);
  const stepX = (w - padX * 2) / Math.max(1, dailySeries.length - 1);

  const clickPoints = dailySeries.map((d, i) => {
    const x = (padX + i * stepX).toFixed(1);
    const y = (h - padY - ((d.clicks / maxClicks) * (h - padY * 2))).toFixed(1);
    return `${x},${y}`;
  }).join(' ');

  const sessionPoints = hasSessions
    ? dailySeries.map((d, i) => {
        const x = (padX + i * stepX).toFixed(1);
        const y = (h - padY - ((d.sessions / maxSessions) * (h - padY * 2))).toFixed(1);
        return `${x},${y}`;
      }).join(' ')
    : '';

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:8px;">
      <span class="field-label" style="margin:0;">Daily Trend (${esc(dailySeries[0].date)} -> ${esc(dailySeries[dailySeries.length - 1].date)})</span>
      <span style="font-size:11px;font-weight:700;">[━━] GSC Clicks (peak ${maxClicks}/day)${hasSessions ? ` &nbsp; [╌╌] GA4 Sessions (peak ${maxSessions}/day)` : ''}</span>
    </div>
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:150px;border:1px solid #000;background:#fff;display:block;">
      <line x1="${padX}" y1="${h - padY}" x2="${w - padX}" y2="${h - padY}" stroke="#000" stroke-width="1" />
      <line x1="${padX}" y1="${padY}" x2="${padX}" y2="${h - padY}" stroke="#000" stroke-width="1" />
      ${sessionPoints ? `<polyline fill="none" stroke="#000" stroke-width="1.5" stroke-dasharray="5,4" points="${sessionPoints}" />` : ''}
      <polyline fill="none" stroke="#000" stroke-width="2.5" points="${clickPoints}" />
    </svg>
  `;
}

let activeAnalyticsSubTab = 'LOW_CTR';

export function renderAnalyticsView(containerEl, insights) {
  if (!containerEl) return;
  if (!insights) {
    containerEl.innerHTML = `
      <div class="detail-box">
        <strong>No Search Console or GA4 data loaded yet.</strong>
        <p style="margin:6px 0 10px 0;">Connect your Google Search Console &amp; GA4 properties (or load Demo Analytics) to see traffic trends, Low-CTR Quick Wins, Striking Distance keywords, Traffic Decay, and Crawl × Traffic priorities.</p>
        <button class="btn btn-sm btn-primary" onclick="toggleGscModal(true)">Open GSC &amp; GA4 Hub</button>
        <button class="btn btn-sm" onclick="loadDemoAnalytics()">Load Demo GSC + GA4</button>
      </div>
    `;
    return;
  }

  const k = insights.kpis;
  const kpiCards = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">GSC Clicks</div>
        <div class="kpi-val">${k.clicks.toLocaleString()}</div>
        <div class="kpi-delta">${deltaBadge(k.clicksDelta)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">GSC Impressions</div>
        <div class="kpi-val">${k.impressions.toLocaleString()}</div>
        <div class="kpi-delta">${deltaBadge(k.impressionsDelta)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg CTR / Pos</div>
        <div class="kpi-val">${k.avgCtr}%</div>
        <div class="kpi-delta">Avg Position: ${k.avgPos}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">GA4 Sessions</div>
        <div class="kpi-val">${k.hasGa4 ? k.ga4Sessions.toLocaleString() : '--'}</div>
        <div class="kpi-delta">${k.hasGa4 ? `${k.ga4Users.toLocaleString()} active users` : 'Connect GA4 property'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">GA4 Engagement</div>
        <div class="kpi-val">${k.hasGa4 ? k.ga4EngagementRate + '%' : '--'}</div>
        <div class="kpi-delta">${k.hasGa4 ? `${k.ga4Pageviews.toLocaleString()} views` : 'Optional'}</div>
      </div>
    </div>
  `;

  const tabs = [
    { id: 'LOW_CTR', label: `Low-CTR Quick Wins (${insights.lowCtrWins.length})` },
    { id: 'STRIKING', label: `Striking Distance (${insights.strikingDistance.length})` },
    { id: 'DECAY', label: `Traffic Decay (${insights.decayPages.length})` },
    { id: 'CORRELATE', label: `Crawl × Traffic Fixes (${insights.crawlTrafficIssues.length})` },
    { id: 'GA4', label: `GA4 Channels & Pages (${insights.ga4LandingPages.length})` }
  ];

  const tabBtns = tabs.map((t) =>
    `<button class="btn btn-sm ${activeAnalyticsSubTab === t.id ? 'active' : ''}" onclick="setAnalyticsSubTab('${t.id}')">${esc(t.label)}</button>`
  ).join('');

  let tableHtml = '';
  if (activeAnalyticsSubTab === 'LOW_CTR') {
    const rows = insights.lowCtrWins.map((q) => `
      <tr>
        <td><strong>${esc(q.query)}</strong></td>
        <td style="word-break:break-all;">${esc(q.page)}</td>
        <td>${q.impressions.toLocaleString()}</td>
        <td>${q.clicks.toLocaleString()}</td>
        <td><strong>${esc(q.ctr)}</strong></td>
        <td>${q.position}</td>
      </tr>
    `).join('');
    tableHtml = `<table><thead><tr><th>Query</th><th>Page</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Pos</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No low-CTR top-10 queries found in this range.</td></tr>'}</tbody></table>`;
  } else if (activeAnalyticsSubTab === 'STRIKING') {
    const rows = insights.strikingDistance.map((q) => `
      <tr>
        <td><strong>${esc(q.query)}</strong></td>
        <td style="word-break:break-all;">${esc(q.page)}</td>
        <td>${q.position}</td>
        <td>${q.impressions.toLocaleString()}</td>
        <td>${q.clicks.toLocaleString()}</td>
        <td>${esc(q.ctr)}</td>
      </tr>
    `).join('');
    tableHtml = `<table><thead><tr><th>Query (Pos 4.5–20)</th><th>Page</th><th>Pos</th><th>Impressions</th><th>Clicks</th><th>CTR</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No striking-distance queries found.</td></tr>'}</tbody></table>`;
  } else if (activeAnalyticsSubTab === 'DECAY') {
    const rows = insights.decayPages.map((d) => `
      <tr>
        <td style="word-break:break-all;">${esc(d.url)}</td>
        <td>${d.prevClicks} -> ${d.curClicks}</td>
        <td><strong>${d.clickDiff}</strong></td>
        <td>${d.prevImpr.toLocaleString()} -> ${d.curImpr.toLocaleString()}</td>
        <td>${d.imprDiff}</td>
        <td>${d.pos}</td>
      </tr>
    `).join('');
    tableHtml = `<table><thead><tr><th>Page</th><th>Clicks (Prev -> Cur)</th><th>Click Delta</th><th>Impressions</th><th>Impr Delta</th><th>Pos</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No significant traffic decay pages detected.</td></tr>'}</tbody></table>`;
  } else if (activeAnalyticsSubTab === 'CORRELATE') {
    const rows = insights.crawlTrafficIssues.map((c) => `
      <tr>
        <td style="word-break:break-all;">${esc(c.url)}</td>
        <td>${c.impressions.toLocaleString()}</td>
        <td>${c.clicks.toLocaleString()}</td>
        <td>${c.sessions.toLocaleString()}</td>
        <td>${c.position}</td>
        <td><strong>${esc(c.issues)}</strong></td>
      </tr>
    `).join('');
    tableHtml = `<table><thead><tr><th>High-Traffic URL</th><th>GSC Impr</th><th>GSC Clicks</th><th>GA4 Sessions</th><th>Pos</th><th>Technical / On-Page Issues to Fix</th></tr></thead><tbody>${rows || '<tr><td colspan="6">Run a site crawl (Cast Audit) to correlate GSC/GA4 traffic with technical SEO issues.</td></tr>'}</tbody></table>`;
  } else {
    const chHtml = insights.ga4Channels.map((c) => `
      <tr><td><strong>${esc(c.channel)}</strong></td><td>${c.sessions.toLocaleString()}</td><td>${c.users.toLocaleString()}</td><td>${c.engagedSessions.toLocaleString()}</td></tr>
    `).join('');
    const lpHtml = insights.ga4LandingPages.map((l) => `
      <tr><td style="word-break:break-all;">${esc(l.landingPage)}</td><td>${l.sessions.toLocaleString()}</td><td>${l.users.toLocaleString()}</td><td>${(l.engagementRate * 100).toFixed(1)}%</td><td>${l.pageviews.toLocaleString()}</td></tr>
    `).join('');
    tableHtml = `
      <div class="detail-grid" style="grid-template-columns:1fr 2fr;margin-top:0;">
        <div><div class="field-label">GA4 Channels</div><table><thead><tr><th>Channel</th><th>Sessions</th><th>Users</th><th>Engaged</th></tr></thead><tbody>${chHtml || '<tr><td colspan="4">No GA4 channels loaded</td></tr>'}</tbody></table></div>
        <div><div class="field-label">GA4 Top Landing Pages</div><div style="max-height:320px;overflow-y:auto;"><table><thead><tr><th>Landing Page</th><th>Sessions</th><th>Users</th><th>Eng. Rate</th><th>Views</th></tr></thead><tbody>${lpHtml || '<tr><td colspan="5">No GA4 landing pages loaded</td></tr>'}</tbody></table></div></div>
      </div>
    `;
  }

  containerEl.innerHTML = `
    ${kpiCards}
    <div class="chart-box">${buildSvgTrendChart(insights.dailySeries)}</div>
    <div class="tabs-bar">${tabBtns}</div>
    <div class="table-wrap" style="max-height:380px;overflow-y:auto;">${tableHtml}</div>
  `;
}

export function setAnalyticsSubTabState(id) {
  activeAnalyticsSubTab = id;
}

export function buildDemoAnalyticsPayload(report) {
  const baseUrl = (report && report.url) ? report.url.replace(/\/$/, '') : 'https://demo-arcane-shop.example';
  const gscDates = [];
  const gscPrevDates = [];
  const ga4Dates = [];
  const today = new Date();
  for (let i = 27; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i - 2);
    const date = d.toISOString().slice(0, 10);
    const clicks = 110 + ((27 - i) * 4) + (i % 5) * 12;
    const impressions = 3200 + ((27 - i) * 65) + (i % 4) * 180;
    const sessions = Math.round(clicks * 1.45);
    gscDates.push({ date, clicks, impressions });
    gscPrevDates.push({ date, clicks: Math.round(clicks * 0.86), impressions: Math.round(impressions * 0.9) });
    ga4Dates.push({ date, sessions, users: Math.round(sessions * 0.82) });
  }

  const page1 = (report && report.pages && report.pages[0]?.url) || `${baseUrl}/`;
  const page2 = (report && report.pages && report.pages[1]?.url) || `${baseUrl}/services`;

  const gscPages = [
    { url: page1, clicks: 2840, impressions: 64200, ctr: '4.42%', position: 4.8 },
    { url: page2, clicks: 710, impressions: 41800, ctr: '1.70%', position: 7.3 },
    { url: `${baseUrl}/blog/technical-seo-guide`, clicks: 390, impressions: 18500, ctr: '2.11%', position: 11.4 }
  ];
  const gscPrevPages = [
    { url: page1, clicks: 2610, impressions: 59000, ctr: '4.42%', position: 5.1 },
    { url: page2, clicks: 980, impressions: 46500, ctr: '2.11%', position: 6.1 },
    { url: `${baseUrl}/blog/technical-seo-guide`, clicks: 540, impressions: 22100, ctr: '2.44%', position: 9.8 }
  ];
  const gscQueries = [
    { page: page2, query: 'enterprise technical seo audit', clicks: 190, impressions: 14200, ctr: '1.34%', ctr_num: 1.34, position: 6.2 },
    { page: page1, query: 'browser seo crawler tool', clicks: 410, impressions: 24900, ctr: '1.65%', ctr_num: 1.65, position: 5.4 },
    { page: `${baseUrl}/blog/technical-seo-guide`, query: 'how to fix orphan pages seo', clicks: 120, impressions: 9400, ctr: '1.28%', ctr_num: 1.28, position: 11.8 },
    { page: page2, query: 'canonical tag audit checklist', clicks: 85, impressions: 5800, ctr: '1.47%', ctr_num: 1.47, position: 14.1 }
  ];
  const ga4Channels = [
    { channel: 'Organic Search', sessions: 4120, users: 3390, engagedSessions: 2980 },
    { channel: 'Direct', sessions: 1240, users: 980, engagedSessions: 760 },
    { channel: 'Referral', sessions: 430, users: 350, engagedSessions: 310 }
  ];
  const ga4LandingPages = [
    { landingPage: '/', sessions: 2950, users: 2410, engagementRate: 0.72, pageviews: 5120 },
    { landingPage: '/services', sessions: 1180, users: 970, engagementRate: 0.64, pageviews: 2140 },
    { landingPage: '/blog/technical-seo-guide', sessions: 640, users: 540, engagementRate: 0.78, pageviews: 980 }
  ];

  return { gscDates, gscPrevDates, gscPages, gscPrevPages, gscQueries, ga4Dates, ga4Channels, ga4LandingPages };
}
