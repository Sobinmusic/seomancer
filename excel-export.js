const MAX_CELL_CHARS = 32000;
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } };
const HEADER_FONT = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF000000' } };
const BODY_FONT = { name: 'Calibri', size: 10, color: { argb: 'FF000000' } };
const LINK_FONT = { name: 'Calibri', size: 10, color: { argb: 'FF1155CC' }, underline: true };
const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  left: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  right: { style: 'thin', color: { argb: 'FFD9D9D9' } }
};

function safeStr(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return s.length > MAX_CELL_CHARS ? s.slice(0, MAX_CELL_CHARS - 20) + '\n...[truncated]' : s;
}

function asLink(url) {
  if (!url || typeof url !== 'string') return '';
  const clean = url.trim();
  if (/^https?:\/\//i.test(clean) && clean.length <= 2000) {
    return { text: clean, hyperlink: clean };
  }
  return safeStr(clean);
}

function addStyledSheet(wb, name, columns, rows, linkColIndices = new Set()) {
  const ws = wb.addWorksheet(name.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = columns.map((c) => ({
    header: c.header,
    width: c.width || 24
  }));

  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });

  for (let r = 0; r < rows.length; r++) {
    const rawRow = rows[r];
    const formatted = rawRow.map((val, cIdx) => {
      if (typeof val === 'number') return val;
      if (linkColIndices.has(cIdx)) return asLink(val);
      return safeStr(val);
    });
    const row = ws.addRow(formatted);
    row.eachCell({ includeEmpty: true }, (cell) => {
      const val = cell.value;
      const isLink = val && typeof val === 'object' && val.hyperlink;
      cell.font = isLink ? LINK_FONT : BODY_FONT;
      cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      cell.border = THIN_BORDER;
    });
  }

  if (rows.length > 0 && columns.length > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: rows.length + 1, column: columns.length }
    };
  }
  return ws;
}

function recommendTitle(p, brandHint) {
  if (p.status !== 200) return '';
  const existing = (p.title || '').trim();
  const len = existing.length;
  const px = p.title_px || 0;
  const needsFix = !existing || len < 30 || len > 60 || px > 580 || p.title_duplicate;
  if (!needsFix) return '';

  let base = (p.h1s && p.h1s[0]) ? p.h1s[0].trim() : existing;
  if (!base) {
    try {
      const path = new URL(p.url).pathname.replace(/^\/|\/$/g, '');
      base = path ? path.split('/').pop().replace(/[-_]+/g, ' ') : brandHint;
    } catch (_) {
      base = brandHint;
    }
  }
  base = base.replace(/\s+/g, ' ').trim();
  if (base.length > 60) {
    base = base.slice(0, 57).replace(/\s+\S*$/, '') + '...';
  } else if (base.length < 30 && brandHint && !base.toLowerCase().includes(brandHint.toLowerCase())) {
    const combined = `${base} | ${brandHint}`;
    base = combined.length <= 60 ? combined : base;
  }
  return base;
}

function titleComment(p) {
  if (p.status !== 200) return `Non-200 (HTTP ${p.status})`;
  const len = p.title_len ?? (p.title || '').length;
  const px = p.title_px || 0;
  const issues = [];
  if (!p.title) issues.push('Missing Meta Title');
  else {
    if (len < 30) issues.push(`Too Short (${len} chars)`);
    else if (len > 60) issues.push(`Too Long (${len} chars)`);
    if (px > 580) issues.push(`Exceeds ~580px (~${px}px)`);
  }
  if (p.title_duplicate) issues.push('Duplicate Title');
  return issues.length ? issues.join(' | ') : `OK (${len} chars, ~${px}px)`;
}

function recommendDesc(p) {
  if (p.status !== 200) return '';
  const existing = (p.meta_desc || '').trim();
  const len = existing.length;
  const px = p.meta_desc_px || 0;
  const needsFix = !existing || len < 70 || len > 160 || px > 920 || p.desc_duplicate;
  if (!needsFix) return '';

  let base = existing || (p.first_paragraph || '').trim() || ((p.h1s && p.h1s[0]) ? p.h1s[0].trim() : '');
  base = base.replace(/\s+/g, ' ').trim();
  if (!base) return '';
  if (base.length > 158) {
    base = base.slice(0, 155).replace(/\s+\S*$/, '') + '...';
  }
  return base;
}

function descComment(p) {
  if (p.status !== 200) return `Non-200 (HTTP ${p.status})`;
  const len = p.meta_desc_len ?? (p.meta_desc || '').length;
  const px = p.meta_desc_px || 0;
  const issues = [];
  if (!p.meta_desc) issues.push('Missing Meta Description');
  else {
    if (len < 70) issues.push(`Too Short (${len} chars)`);
    else if (len > 160) issues.push(`Too Long (${len} chars)`);
    if (px > 920) issues.push(`Exceeds ~920px (~${px}px)`);
  }
  if (p.desc_duplicate) issues.push('Duplicate Description');
  return issues.length ? issues.join(' | ') : `OK (${len} chars, ~${px}px)`;
}

export async function buildWorkbook(report, ExcelJS) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SEOmancer';
  wb.created = new Date();

  const pages = Array.isArray(report.pages) ? report.pages : [];
  const okPages = pages.filter((p) => p.status === 200);
  const hasGsc = Boolean(report.gsc_merged || pages.some((p) => p.gsc_impressions !== undefined));
  let brandHint = (report.site_name || '').trim();
  if (!brandHint) {
    try {
      brandHint = new URL(report.url).hostname.replace(/^www\./, '').split('.')[0];
      brandHint = brandHint.charAt(0).toUpperCase() + brandHint.slice(1);
    } catch (_) {}
  }

  // 1. Meta Title
  const titleCols = [
    { header: 'Page URL', width: 52 },
    { header: 'Meta Title (Existing)', width: 52 },
    { header: 'Meta Title (Recommended)', width: 52 },
    { header: 'Length (Chars)', width: 15 },
    { header: 'Pixel Width (~px)', width: 16 },
    { header: 'Comments', width: 38 }
  ];
  if (hasGsc) {
    titleCols.push(
      { header: 'GSC Clicks', width: 13 },
      { header: 'GSC Impressions', width: 16 },
      { header: 'GSC CTR', width: 12 },
      { header: 'GSC Position', width: 13 }
    );
  }
  addStyledSheet(
    wb,
    'Meta Title',
    titleCols,
    pages.map((p) => {
      const base = [p.url, p.title || '', recommendTitle(p, brandHint), p.title_len ?? (p.title || '').length, p.title_px || 0, titleComment(p)];
      if (hasGsc) base.push(p.gsc_clicks ?? '', p.gsc_impressions ?? '', p.gsc_ctr ?? '', p.gsc_position ?? '');
      return base;
    }),
    new Set([0])
  );

  // 2. Meta Description
  const descCols = [
    { header: 'Page URL', width: 52 },
    { header: 'Meta Description (Existing)', width: 62 },
    { header: 'Meta Description (Recommended)', width: 62 },
    { header: 'Length (Chars)', width: 15 },
    { header: 'Pixel Width (~px)', width: 16 },
    { header: 'Comments', width: 38 }
  ];
  if (hasGsc) {
    descCols.push(
      { header: 'GSC Clicks', width: 13 },
      { header: 'GSC Impressions', width: 16 },
      { header: 'GSC CTR', width: 12 },
      { header: 'GSC Position', width: 13 }
    );
  }
  addStyledSheet(
    wb,
    'Meta Description',
    descCols,
    pages.map((p) => {
      const base = [p.url, p.meta_desc || '', recommendDesc(p), p.meta_desc_len ?? (p.meta_desc || '').length, p.meta_desc_px || 0, descComment(p)];
      if (hasGsc) base.push(p.gsc_clicks ?? '', p.gsc_impressions ?? '', p.gsc_ctr ?? '', p.gsc_position ?? '');
      return base;
    }),
    new Set([0])
  );

  // 3. H Tags
  addStyledSheet(
    wb,
    'H Tags',
    [
      { header: 'Page URL', width: 50 },
      { header: 'H Tags', width: 72 },
      { header: 'Comments', width: 45 }
    ],
    pages.map((p) => {
      const issues = p.heading_issues || [];
      const hierarchy = (p.heading_hierarchy || []).join('\n');
      const comment = p.status !== 200
        ? `Non-200 (HTTP ${p.status})`
        : issues.length
          ? issues.join('; ')
          : `OK (${(p.heading_counts && p.heading_counts[0]) || 0} H1, clean hierarchy)`;
      return [p.url, hierarchy, comment];
    }),
    new Set([0])
  );

  // 4. FAQ
  const noFaqPages = okPages.filter((p) => !p.has_faq);
  addStyledSheet(
    wb,
    'FAQ',
    [
      { header: 'Pages without FAQ', width: 64 },
      { header: 'Page Title', width: 48 }
    ],
    noFaqPages.map((p) => [p.url, p.title || '']),
    new Set([0])
  );

  // 5. Slim content
  const slimPages = okPages
    .filter((p) => (p.word_count || 0) < 1000)
    .sort((a, b) => (a.word_count || 0) - (b.word_count || 0));
  addStyledSheet(
    wb,
    'Slim content',
    [
      { header: 'Page url', width: 60 },
      { header: 'No.of words to be added', width: 24 },
      { header: 'Existing Word Count', width: 20 },
      { header: 'Readability (Flesch)', width: 20 }
    ],
    slimPages.map((p) => {
      const wc = p.word_count || 0;
      const toAdd = Math.max(100, Math.ceil((1000 - wc) / 100) * 100);
      const readStr = p.readability_score ? `${p.readability_score} (${p.readability_grade})` : '';
      return [p.url, toAdd, wc, readStr];
    }),
    new Set([0])
  );

  // 6. Interlinks (Existing contextual links)
  const interlinkRows = [];
  for (const p of okPages) {
    for (const link of p.interlinks || []) {
      interlinkRows.push([p.url, link.anchor || '', link.target || '', link.position || '']);
      if (interlinkRows.length >= 6000) break;
    }
    if (interlinkRows.length >= 6000) break;
  }
  addStyledSheet(
    wb,
    'Interlinks',
    [
      { header: 'Source Page url', width: 48 },
      { header: 'Anchor Text', width: 28 },
      { header: 'Target  Page', width: 48 },
      { header: 'Position', width: 68 }
    ],
    interlinkRows,
    new Set([0, 2])
  );

  // 7. Interlink Opportunities (Unlinked mentions)
  addStyledSheet(
    wb,
    'Interlink Opportunities',
    [
      { header: 'Source Page url', width: 48 },
      { header: 'Unlinked Keyword Found', width: 32 },
      { header: 'Suggested Target Page', width: 48 },
      { header: 'Target H1 / Title', width: 36 },
      { header: 'Context Snippet', width: 68 }
    ],
    (report.interlink_opportunities || []).map((op) => [
      op.source_url,
      op.keyword,
      op.target_url,
      op.target_title,
      op.snippet
    ]),
    new Set([0, 2])
  );

  // 8. BrokenLinks
  const brokenRows = [];
  if (Array.isArray(report.broken_links) && report.broken_links.length) {
    for (const b of report.broken_links) {
      brokenRows.push([
        b.url,
        b.redirect_to || '',
        (b.found_on || []).join('\n') || '(Direct / Sitemap)',
        b.status === 0 ? 'HTTP 0 (Timeout/Blocked)' : `HTTP ${b.status}`,
        b.kind || ''
      ]);
    }
  } else {
    for (const p of pages) {
      if (p.status === 0 || p.status >= 400) {
        brokenRows.push([p.requested_url || p.url, report.url || '', '', `HTTP ${p.status}`, 'Internal']);
      }
    }
  }
  addStyledSheet(
    wb,
    'BrokenLinks',
    [
      { header: 'Broken Links', width: 54 },
      { header: 'Redirect To', width: 44 },
      { header: 'page', width: 54 },
      { header: 'Status', width: 22 },
      { header: 'Link Type', width: 14 }
    ],
    brokenRows,
    new Set([0, 1])
  );

  // 9. GSC-404-pages
  const error404Pages = pages.filter((p) => p.status === 404 || p.status === 410 || p.status === 0 || p.status >= 400);
  const brokenLookup = new Map((report.broken_links || []).map((b) => [b.url, b.found_on || []]));
  const gsc404Rows = error404Pages.map((p) => {
    const targetUrl = p.requested_url || p.url;
    const foundOn = (brokenLookup.get(targetUrl) || []).join('\n');
    return [targetUrl, report.url || '', `Crawled HTTP ${p.status}`, foundOn];
  });
  const seen404 = new Set(gsc404Rows.map((r) => r[0]));
  for (const gUrl of report.gsc_404_urls || []) {
    if (!seen404.has(gUrl)) {
      gsc404Rows.push([gUrl, report.url || '', 'GSC 404 Import', '']);
    }
  }
  addStyledSheet(
    wb,
    'GSC-404-pages',
    [
      { header: '404 Pages', width: 56 },
      { header: 'Redirect To', width: 46 },
      { header: 'Source / Status', width: 18 },
      { header: 'Linked From', width: 54 }
    ],
    gsc404Rows,
    new Set([0, 1])
  );

  // 10. Images on Page
  const sortedImgPages = [...okPages].sort((a, b) => (a.total_imgs || 0) - (b.total_imgs || 0));
  addStyledSheet(
    wb,
    'Images on Page',
    [
      { header: 'Page Url', width: 58 },
      { header: 'Total Images', width: 16 },
      { header: 'Missing Alt', width: 14 },
      { header: 'Empty Alt', width: 14 }
    ],
    sortedImgPages.map((p) => [p.url, p.total_imgs || 0, p.missing_alt_imgs || 0, p.empty_alt_imgs || 0]),
    new Set([0])
  );

  // 11. Image Alt tag
  const imgAltRows = [];
  for (const p of okPages) {
    for (const img of p.images || []) {
      imgAltRows.push([p.url, img.src, img.alt, img.status || 'OK']);
    }
  }
  const statusRank = { Missing: 0, Empty: 1, OK: 2 };
  imgAltRows.sort((a, b) => (statusRank[a[3]] ?? 3) - (statusRank[b[3]] ?? 3));
  addStyledSheet(
    wb,
    'Image Alt tag',
    [
      { header: 'Page Url', width: 48 },
      { header: 'Image Url', width: 56 },
      { header: 'Alt tag', width: 44 },
      { header: 'Status', width: 14 }
    ],
    imgAltRows.slice(0, 8000),
    new Set([0, 1])
  );

  // 12. Redirects & Chains
  const redirPages = pages.filter((p) => p.redirected || (p.redirect_hops || 0) > 0);
  addStyledSheet(
    wb,
    'Redirects & Chains',
    [
      { header: 'Requested URL', width: 52 },
      { header: 'Hops', width: 10 },
      { header: 'Final Status', width: 14 },
      { header: 'Final URL', width: 52 },
      { header: 'Redirect Chain', width: 68 }
    ],
    redirPages.map((p) => [
      p.requested_url || p.url,
      p.redirect_hops || (p.redirected ? 1 : 0),
      p.status,
      p.url,
      (p.redirect_chain || []).join(' -> ') || `${p.requested_url} -> ${p.url}`
    ]),
    new Set([0, 3])
  );

  // 13. Sitemap Audit (Orphans, Missing from Sitemap, Dirty Sitemap)
  addStyledSheet(
    wb,
    'Sitemap Audit',
    [
      { header: 'Page URL', width: 56 },
      { header: 'Issue Type', width: 32 },
      { header: 'HTTP Status', width: 14 },
      { header: 'Internal Inlinks', width: 16 },
      { header: 'In Sitemap?', width: 13 },
      { header: 'Details', width: 48 }
    ],
    (report.sitemap_audit || []).map((s) => [
      s.url,
      s.issue_type,
      s.status,
      s.inlinks ?? 0,
      s.in_sitemap ? 'Yes' : 'No',
      s.details
    ]),
    new Set([0])
  );

  // 14. Cannibalization & Near-Dup
  addStyledSheet(
    wb,
    'Cannibalization & Near-Dup',
    [
      { header: 'Issue Type', width: 24 },
      { header: 'Overlap / Similarity', width: 32 },
      { header: 'Page A', width: 46 },
      { header: 'Title A', width: 38 },
      { header: 'Page B', width: 46 },
      { header: 'Title B', width: 38 }
    ],
    (report.cannibalization || []).map((c) => [
      c.kind,
      c.topic_or_similarity,
      c.page_a,
      c.title_a,
      c.page_b,
      c.title_b
    ]),
    new Set([2, 4])
  );

  // 15. Hreflang
  const hlRows = (report.hreflang_issues || []).map((h) => [h.url, h.lang, h.target_url, h.issue]);
  if (hlRows.length === 0) {
    for (const p of okPages) {
      for (const hl of p.hreflangs || []) {
        hlRows.push([p.url, hl.lang, hl.href, 'OK']);
      }
    }
  }
  addStyledSheet(
    wb,
    'Hreflang',
    [
      { header: 'Page URL', width: 50 },
      { header: 'Hreflang', width: 14 },
      { header: 'Target URL', width: 50 },
      { header: 'Issue / Status', width: 42 }
    ],
    hlRows,
    new Set([0, 2])
  );

  // 16. Canonical Tag
  addStyledSheet(
    wb,
    'Canonical Tag',
    [
      { header: 'Page URL', width: 52 },
      { header: 'Canonical Tag (Existing)', width: 52 },
      { header: 'Canonical Status', width: 24 },
      { header: 'Redirected?', width: 14 },
      { header: 'Comments', width: 34 }
    ],
    pages.map((p) => {
      const cList = p.canonicals || [];
      const st = p.canonical_status || 'Missing';
      const comment = st === 'Self-Referencing'
        ? 'OK'
        : st === 'Missing'
          ? 'Add self-referencing <link rel="canonical">'
          : st === 'Multiple'
            ? 'Remove duplicate canonical tags'
            : st;
      return [p.url, cList.join(' | '), st, p.redirected ? 'Yes' : 'No', comment];
    }),
    new Set([0, 1])
  );

  // 17. Schema & Social
  addStyledSheet(
    wb,
    'Schema & Social',
    [
      { header: 'Page URL', width: 48 },
      { header: 'JSON-LD Blocks', width: 16 },
      { header: 'Schema Types (@type)', width: 28 },
      { header: 'Schema Syntax Errors', width: 40 },
      { header: 'Missing Schema Fields', width: 38 },
      { header: 'og:title', width: 32 },
      { header: 'og:description', width: 38 },
      { header: 'og:image', width: 38 },
      { header: 'twitter:card', width: 18 }
    ],
    pages.map((p) => [
      p.url,
      p.json_ld_count || 0,
      (p.schema_types || []).join(', ') || '(none)',
      (p.invalid_json_ld || []).join('\n'),
      (p.schema_warnings || []).join('\n'),
      p.og_title || '',
      p.og_description || '',
      p.og_image || '',
      p.twitter_card || ''
    ]),
    new Set([0, 7])
  );

  // 18. Technical & Speed
  addStyledSheet(
    wb,
    'Technical & Speed',
    [
      { header: 'Page URL', width: 48 },
      { header: 'HTTP Status', width: 12 },
      { header: 'Click Depth', width: 12 },
      { header: 'Internal Inlinks', width: 15 },
      { header: 'Indexable?', width: 14 },
      { header: 'Robots Blocked?', width: 15 },
      { header: 'Meta Robots', width: 20 },
      { header: 'X-Robots-Tag', width: 20 },
      { header: 'Viewport OK?', width: 13 },
      { header: 'HTML Lang', width: 12 },
      { header: 'SPA Shell?', width: 12 },
      { header: 'Mixed Content', width: 24 },
      { header: 'Readability', width: 18 },
      { header: 'TTFB (ms)', width: 12 },
      { header: 'HTML Size (KB)', width: 15 },
      { header: 'Render-Blocking', width: 16 }
    ],
    pages.map((p) => [
      p.url,
      p.status,
      p.click_depth === 99 ? 'Sitemap-only' : (p.click_depth ?? 0),
      p.inlinks_count ?? 0,
      p.indexable ? 'Indexable' : 'Non-Indexable',
      p.blocked_by_robots ? 'BLOCKED' : 'No',
      p.meta_robots || '(none)',
      p.x_robots_tag || '(none)',
      p.viewport_ok ? 'Yes' : 'No',
      p.html_lang || '(missing)',
      p.is_spa_shell ? 'Yes' : 'No',
      (p.mixed_content_urls || []).join('\n') || 'None',
      p.readability_score ? `${p.readability_score} (${p.readability_grade})` : '',
      p.ttfb_ms || 0,
      Number((p.size_kb || 0).toFixed(1)),
      p.render_blocking || 0
    ]),
    new Set([0])
  );

  // 19. GSC Queries (when GSC API data is loaded)
  if (Array.isArray(report.gsc_queries) && report.gsc_queries.length) {
    addStyledSheet(
      wb,
      'GSC Queries',
      [
        { header: 'Page URL', width: 52 },
        { header: 'Search Query', width: 38 },
        { header: 'Clicks', width: 12 },
        { header: 'Impressions', width: 14 },
        { header: 'CTR', width: 12 },
        { header: 'Position', width: 12 },
        { header: 'Opportunity Flag', width: 32 }
      ],
      report.gsc_queries.map((q) => {
        const flags = [];
        if (q.impressions >= 100 && q.ctr_num < 2.0) flags.push('Low CTR (<2%) + High Impr');
        if (q.position >= 5 && q.position <= 20) flags.push('Striking Distance (Pos 5-20)');
        return [q.page, q.query, q.clicks, q.impressions, q.ctr, q.position, flags.join(' | ') || 'OK'];
      }),
      new Set([0])
    );
  }

  // 20. GSC Index Inspection (when URL Inspection API is run)
  if (Array.isArray(report.gsc_inspections) && report.gsc_inspections.length) {
    addStyledSheet(
      wb,
      'GSC Index Inspection',
      [
        { header: 'Page URL', width: 52 },
        { header: 'Verdict', width: 14 },
        { header: 'Coverage State', width: 34 },
        { header: 'Indexing State', width: 26 },
        { header: 'Last Crawl Time', width: 24 },
        { header: 'Google Canonical', width: 46 },
        { header: 'User Canonical', width: 46 }
      ],
      report.gsc_inspections.map((ins) => [
        ins.url,
        ins.verdict,
        ins.coverageState,
        ins.indexingState,
        ins.lastCrawlTime,
        ins.googleCanonical,
        ins.userCanonical
      ]),
      new Set([0, 5, 6])
    );
  }

  // 21. GSC Traffic Decay (Period-over-Period)
  if (report.analytics_insights?.decayPages?.length) {
    addStyledSheet(
      wb,
      'GSC Traffic Decay',
      [
        { header: 'Page URL', width: 54 },
        { header: 'Prev Clicks', width: 14 },
        { header: 'Current Clicks', width: 14 },
        { header: 'Click Delta', width: 14 },
        { header: 'Prev Impressions', width: 16 },
        { header: 'Current Impressions', width: 18 },
        { header: 'Impr Delta', width: 14 },
        { header: 'Avg Position', width: 14 }
      ],
      report.analytics_insights.decayPages.map((d) => [
        d.url,
        d.prevClicks,
        d.curClicks,
        d.clickDiff,
        d.prevImpr,
        d.curImpr,
        d.imprDiff,
        d.pos
      ]),
      new Set([0])
    );
  }

  // 22. GA4 Landing Pages
  if (report.analytics_insights?.ga4LandingPages?.length) {
    addStyledSheet(
      wb,
      'GA4 Landing Pages',
      [
        { header: 'Landing Page', width: 54 },
        { header: 'Sessions', width: 14 },
        { header: 'Active Users', width: 14 },
        { header: 'Engagement Rate', width: 16 },
        { header: 'Views', width: 14 }
      ],
      report.analytics_insights.ga4LandingPages.map((l) => [
        l.landingPage,
        l.sessions,
        l.users,
        `${(l.engagementRate * 100).toFixed(1)}%`,
        l.pageviews
      ])
    );
  }

  // 23. Summary & Checks
  const summaryRows = [
    ['Website / Business', report.site_name || report.url || '', '', '', ''],
    ['Target URL', report.url || '', '', '', ''],
    ['Timestamp', report.timestamp || '', '', '', ''],
    ['Pages Crawled', report.pages_crawled ?? pages.length, '', '', ''],
    ['Mana Score (/100)', report.mana_score ?? 0, '', '', ''],
    ['Curses (FAIL)', report.curses_found ?? 0, '', '', ''],
    ['Warnings (WARN)', report.warnings_found ?? 0, '', '', ''],
    ['Passed (PASS)', report.passed_count ?? 0, '', '', ''],
    ['', '', '', '', ''],
    ['Check Status', 'Category', 'Check Name', 'Affected', 'Summary']
  ];
  for (const c of report.checks || []) {
    summaryRows.push([c.status, c.category, c.name, c.affected_count ?? 0, c.summary]);
  }
  addStyledSheet(
    wb,
    'Summary',
    [
      { header: 'Metric / Status', width: 22 },
      { header: 'Value / Category', width: 24 },
      { header: 'Check Name', width: 42 },
      { header: 'Affected', width: 12 },
      { header: 'Summary', width: 66 }
    ],
    summaryRows
  );

  return wb;
}
