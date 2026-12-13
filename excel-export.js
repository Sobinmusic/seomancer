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
  const ws = wb.addWorksheet(name, {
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
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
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
  const needsFix = !existing || len < 30 || len > 60 || p.title_duplicate;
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
  const issues = [];
  if (!p.title) issues.push('Missing Meta Title');
  else if (len < 30) issues.push(`Too Short (${len} chars; aim for 30-60)`);
  else if (len > 60) issues.push(`Too Long (${len} chars; trim to <=60)`);
  if (p.title_duplicate) issues.push('Duplicate Title');
  return issues.length ? issues.join(' | ') : `OK (${len} chars)`;
}

function recommendDesc(p) {
  if (p.status !== 200) return '';
  const existing = (p.meta_desc || '').trim();
  const len = existing.length;
  const needsFix = !existing || len < 70 || len > 160 || p.desc_duplicate;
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
  const issues = [];
  if (!p.meta_desc) issues.push('Missing Meta Description');
  else if (len < 70) issues.push(`Too Short (${len} chars; aim for 70-160)`);
  else if (len > 160) issues.push(`Too Long (${len} chars; trim to <=160)`);
  if (p.desc_duplicate) issues.push('Duplicate Description');
  return issues.length ? issues.join(' | ') : `OK (${len} chars)`;
}

export async function buildWorkbook(report, ExcelJS) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SEOmancer';
  wb.created = new Date();

  const pages = Array.isArray(report.pages) ? report.pages : [];
  const okPages = pages.filter((p) => p.status === 200);
  let brandHint = '';
  try {
    brandHint = new URL(report.url).hostname.replace(/^www\./, '').split('.')[0];
    brandHint = brandHint.charAt(0).toUpperCase() + brandHint.slice(1);
  } catch (_) {}

  // 1. Meta Title (Reference Sheet 1)
  addStyledSheet(
    wb,
    'Meta Title',
    [
      { header: 'Page URL', width: 52 },
      { header: 'Meta Title (Existing)', width: 52 },
      { header: 'Meta Title (Recommended)', width: 52 },
      { header: 'Length (Chars)', width: 15 },
      { header: 'Comments', width: 36 }
    ],
    pages.map((p) => [
      p.url,
      p.title || '',
      recommendTitle(p, brandHint),
      p.title_len ?? (p.title || '').length,
      titleComment(p)
    ]),
    new Set([0])
  );

  // 2. Meta Description (Reference Sheet 2)
  addStyledSheet(
    wb,
    'Meta Description',
    [
      { header: 'Page URL', width: 52 },
      { header: 'Meta Description (Existing)', width: 62 },
      { header: 'Meta Description (Recommended)', width: 62 },
      { header: 'Length (Chars)', width: 15 },
      { header: 'Comments', width: 38 }
    ],
    pages.map((p) => [
      p.url,
      p.meta_desc || '',
      recommendDesc(p),
      p.meta_desc_len ?? (p.meta_desc || '').length,
      descComment(p)
    ]),
    new Set([0])
  );

  // 3. H Tags (Reference Sheet 3)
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

  // 4. FAQ (Reference Sheet 4)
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

  // 5. Slim content (Reference Sheet 5)
  const slimPages = okPages
    .filter((p) => (p.word_count || 0) < 1000)
    .sort((a, b) => (a.word_count || 0) - (b.word_count || 0));
  addStyledSheet(
    wb,
    'Slim content',
    [
      { header: 'Page url', width: 60 },
      { header: 'No.of words to be added', width: 24 },
      { header: 'Existing Word Count', width: 20 }
    ],
    slimPages.map((p) => {
      const wc = p.word_count || 0;
      const toAdd = Math.max(100, Math.ceil((1000 - wc) / 100) * 100);
      return [p.url, toAdd, wc];
    }),
    new Set([0])
  );

  // 6. Interlinks (Reference Sheet 6)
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

  // 7. BrokenLinks (Reference Sheet 7)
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
    for (const r of report.ext_results || []) {
      if (r.status === 0 || r.status >= 400) {
        brokenRows.push([r.url, '', '', `HTTP ${r.status}`, 'External']);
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

  // 8. GSC-404-pages (Reference Sheet 8)
  const error404Pages = pages.filter((p) => p.status === 404 || p.status === 410 || p.status === 0 || p.status >= 400);
  const brokenLookup = new Map((report.broken_links || []).map((b) => [b.url, b.found_on || []]));
  addStyledSheet(
    wb,
    'GSC-404-pages',
    [
      { header: '404 Pages', width: 56 },
      { header: 'Redirect To', width: 46 },
      { header: 'HTTP Status', width: 14 },
      { header: 'Linked From', width: 54 }
    ],
    error404Pages.map((p) => {
      const targetUrl = p.requested_url || p.url;
      const foundOn = (brokenLookup.get(targetUrl) || []).join('\n');
      return [targetUrl, report.url || '', p.status, foundOn];
    }),
    new Set([0, 1])
  );

  // 9. Images on Page (Reference Sheet 9)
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

  // 10. Image Alt tag (Reference Sheet 10 - one row per image)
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

  // 11. Canonical Tag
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

  // 12. Schema & Social
  addStyledSheet(
    wb,
    'Schema & Social',
    [
      { header: 'Page URL', width: 48 },
      { header: 'JSON-LD Blocks', width: 16 },
      { header: 'Schema Types (@type)', width: 30 },
      { header: 'Schema Errors', width: 44 },
      { header: 'og:title', width: 34 },
      { header: 'og:description', width: 40 },
      { header: 'og:image', width: 40 },
      { header: 'twitter:card', width: 20 }
    ],
    pages.map((p) => [
      p.url,
      p.json_ld_count || 0,
      (p.schema_types || []).join(', ') || '(none)',
      (p.invalid_json_ld || []).join('\n'),
      p.og_title || '',
      p.og_description || '',
      p.og_image || '',
      p.twitter_card || ''
    ]),
    new Set([0, 6])
  );

  // 13. Technical & Speed
  addStyledSheet(
    wb,
    'Technical & Speed',
    [
      { header: 'Page URL', width: 50 },
      { header: 'HTTP Status', width: 13 },
      { header: 'Indexable?', width: 14 },
      { header: 'Meta Robots', width: 22 },
      { header: 'Viewport Tag', width: 38 },
      { header: 'Viewport OK?', width: 14 },
      { header: 'HTML Lang', width: 13 },
      { header: 'TTFB (ms)', width: 13 },
      { header: 'HTML Size (KB)', width: 16 },
      { header: 'Render-Blocking', width: 16 }
    ],
    pages.map((p) => [
      p.url,
      p.status,
      p.indexable ? 'Indexable' : 'Non-Indexable',
      p.meta_robots || '(none)',
      p.viewport || '(missing)',
      p.viewport_ok ? 'Yes' : 'No',
      p.html_lang || '(missing)',
      p.ttfb_ms || 0,
      Number((p.size_kb || 0).toFixed(1)),
      p.render_blocking || 0
    ]),
    new Set([0])
  );

  // 14. Summary & Checks
  const summaryRows = [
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
      { header: 'Value / Category', width: 18 },
      { header: 'Check Name', width: 38 },
      { header: 'Affected', width: 12 },
      { header: 'Summary', width: 64 }
    ],
    summaryRows
  );

  return wb;
}
