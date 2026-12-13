const MAX_CELL_CHARS = 32000;

function safeCell(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return s.length > MAX_CELL_CHARS ? s.slice(0, MAX_CELL_CHARS - 20) + '\n...[truncated]' : s;
}

function makeSheet(XLSX, headers, rows, colWidths = []) {
  const aoa = [headers, ...rows.map((r) => r.map((v) => (typeof v === 'number' ? v : safeCell(v))))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = headers.map((h, idx) => {
    if (colWidths[idx]) return { wch: colWidths[idx] };
    let maxLen = String(h).length;
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const cellStr = String(rows[i][idx] ?? '').split('\n')[0];
      if (cellStr.length > maxLen) maxLen = cellStr.length;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 64) };
  });
  if (rows.length > 0) {
    const lastCol = XLSX.utils.encode_col(headers.length - 1);
    ws['!autofilter'] = { ref: `A1:${lastCol}${rows.length + 1}` };
  }
  return ws;
}

function titleLengthStatus(p) {
  if (p.status !== 200) return 'N/A (Non-200)';
  const len = p.title_len ?? (p.title || '').length;
  if (!p.title) return 'Missing';
  if (len < 30) return 'Too Short (<30)';
  if (len > 60) return 'Too Long (>60)';
  return 'Optimal (30-60)';
}

function descLengthStatus(p) {
  if (p.status !== 200) return 'N/A (Non-200)';
  const len = p.meta_desc_len ?? (p.meta_desc || '').length;
  if (!p.meta_desc) return 'Missing';
  if (len < 70) return 'Too Short (<70)';
  if (len > 160) return 'Too Long (>160)';
  return 'Optimal (70-160)';
}

export function buildWorkbook(report, XLSX) {
  const wb = XLSX.utils.book_new();
  const pages = Array.isArray(report.pages) ? report.pages : [];
  const checks = Array.isArray(report.checks) ? report.checks : [];

  // 1. Summary Sheet
  const summaryRows = [
    ['Target URL', report.url || ''],
    ['Sitemap URL', report.sitemap_url || '(Auto-detected)'],
    ['Timestamp', report.timestamp || ''],
    ['Duration (s)', report.duration_secs ?? 0],
    ['Pages Crawled', report.pages_crawled ?? pages.length],
    ['Mana Score (/100)', report.mana_score ?? 0],
    ['Curses (FAIL)', report.curses_found ?? 0],
    ['Warnings (WARN)', report.warnings_found ?? 0],
    ['Passed (PASS)', report.passed_count ?? 0],
    ['Total Words', report.total_words ?? 0],
    ['', ''],
    ['CATEGORY', 'SCORE (/100)', 'PASS', 'WARN', 'FAIL']
  ];
  for (const c of report.categories || []) {
    summaryRows.push([c.category, c.score, c.pass_count, c.warn_count, c.fail_count]);
  }
  const wsSummary = XLSX.utils.aoa_to_sheet([['SEOMANCER // TECHNICAL SEO AUDIT SUMMARY', ''], ...summaryRows]);
  wsSummary['!cols'] = [{ wch: 28 }, { wch: 62 }, { wch: 10 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // 2. All Checks Sheet
  const checkRows = checks.map((c) => [
    c.id,
    c.status,
    c.category,
    c.name,
    c.affected_count ?? 0,
    c.summary,
    c.why_it_matters,
    c.recommended_fix,
    (c.affected_urls || []).slice(0, 100).join('\n')
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['Check ID', 'Status', 'Category', 'Check Name', 'Affected Count', 'Summary', 'Why It Matters', 'Recommended Fix', 'Affected URLs (up to 100)'],
      checkRows,
      [18, 10, 14, 34, 15, 45, 45, 45, 65]
    ),
    'All Checks'
  );

  // 3. Meta Title Sheet
  const titleRows = pages.map((p) => {
    const len = p.title_len ?? (p.title || '').length;
    const lenStatus = titleLengthStatus(p);
    const issues = [];
    if (p.status === 200) {
      if (!p.title) issues.push('Missing Title');
      else if (len < 30 || len > 60) issues.push(lenStatus);
      if (p.title_duplicate) issues.push('Duplicate Title');
    } else {
      issues.push(`HTTP ${p.status}`);
    }
    return [
      p.url,
      p.status,
      p.title || '',
      len,
      lenStatus,
      p.title_duplicate ? 'Yes' : 'No',
      issues.length ? issues.join(' | ') : 'OK'
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Meta Title', 'Length (Chars)', 'Length Status', 'Duplicate?', 'Issue Flag'],
      titleRows,
      [55, 12, 55, 15, 18, 12, 32]
    ),
    'Meta Title'
  );

  // 4. Meta Description Sheet
  const descRows = pages.map((p) => {
    const len = p.meta_desc_len ?? (p.meta_desc || '').length;
    const lenStatus = descLengthStatus(p);
    const issues = [];
    if (p.status === 200) {
      if (!p.meta_desc) issues.push('Missing Description');
      else if (len < 70 || len > 160) issues.push(lenStatus);
      if (p.desc_duplicate) issues.push('Duplicate Description');
    } else {
      issues.push(`HTTP ${p.status}`);
    }
    return [
      p.url,
      p.status,
      p.meta_desc || '',
      len,
      lenStatus,
      p.desc_duplicate ? 'Yes' : 'No',
      issues.length ? issues.join(' | ') : 'OK'
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Meta Description', 'Length (Chars)', 'Length Status', 'Duplicate?', 'Issue Flag'],
      descRows,
      [55, 12, 65, 15, 18, 12, 34]
    ),
    'Meta Description'
  );

  // 5. Canonical Tag Sheet
  const canonRows = pages.map((p) => {
    const cList = p.canonicals || [];
    const cStatus = p.canonical_status || (p.status !== 200 ? 'Non-200' : cList.length === 0 ? 'Missing' : cList.length > 1 ? 'Multiple' : 'Present');
    const issue = cStatus === 'Self-Referencing' ? 'OK' : cStatus;
    return [
      p.url,
      p.requested_url || p.url,
      p.redirected ? 'Yes' : 'No',
      p.status,
      cList.join(' | '),
      cList.length,
      cStatus,
      issue
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['Final URL', 'Requested URL', 'Redirected?', 'HTTP Status', 'Canonical Tag(s)', 'Canonical Count', 'Canonical Status', 'Issue Flag'],
      canonRows,
      [52, 52, 12, 12, 55, 16, 26, 26]
    ),
    'Canonical Tag'
  );

  // 6. H-Tag Hierarchy Sheet
  const htagRows = pages.map((p) => {
    const counts = p.heading_counts || [0, 0, 0, 0, 0, 0];
    const total = counts.reduce((a, b) => a + b, 0);
    const issues = p.heading_issues || [];
    const hierarchy = (p.heading_hierarchy || []).join('\n');
    const status = p.status !== 200 ? `HTTP ${p.status}` : issues.length ? 'Issues Found' : 'OK';
    return [
      p.url,
      p.status,
      (p.h1s || []).join(' | '),
      counts[0] || 0,
      counts[1] || 0,
      counts[2] || 0,
      counts[3] || 0,
      counts[4] || 0,
      counts[5] || 0,
      total,
      status,
      issues.join(' | ') || 'None',
      hierarchy
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'H1 Text(s)', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'Total', 'Hierarchy Status', 'Hierarchy Issues', 'Full H-Tag Hierarchy'],
      htagRows,
      [50, 12, 42, 6, 6, 6, 6, 6, 6, 8, 16, 38, 70]
    ),
    'H-Tag Hierarchy'
  );

  // 7. Indexability & Technical Sheet
  const techRows = pages.map((p) => {
    const vp = p.viewport || '';
    const vpLow = vp.toLowerCase();
    const zoomOk = Boolean(vp) && !vpLow.includes('user-scalable=no') && !vpLow.includes('maximum-scale=1');
    const issues = [];
    if (p.status !== 200) issues.push(`HTTP ${p.status}`);
    if (!p.https) issues.push('Non-HTTPS');
    if (!p.indexable && p.status === 200) issues.push('Noindex');
    if (!vp) issues.push('Missing Viewport');
    else if (!zoomOk) issues.push('Zoom Disabled');
    if (!p.html_lang) issues.push('Missing html[lang]');
    return [
      p.url,
      p.status,
      p.indexable ? 'Indexable' : 'Non-Indexable',
      p.meta_robots || '(none)',
      p.https ? 'Yes' : 'No',
      vp || '(missing)',
      zoomOk ? 'Yes' : 'No',
      p.html_lang || '(missing)',
      issues.join(' | ') || 'OK'
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Indexable?', 'Meta Robots', 'HTTPS?', 'Viewport Tag', 'Mobile Zoom OK?', 'HTML Lang', 'Issues'],
      techRows,
      [52, 12, 15, 22, 10, 42, 16, 14, 34]
    ),
    'Indexability & Tech'
  );

  // 8. Images & Alt Text Sheet
  const imgRows = pages.map((p) => {
    const missing = p.missing_alt_imgs || 0;
    const empty = p.empty_alt_imgs || 0;
    let status = 'OK';
    if (p.status !== 200) status = `HTTP ${p.status}`;
    else if (missing > 0 && empty > 0) status = 'Missing & Empty Alt';
    else if (missing > 0) status = 'Missing Alt';
    else if (empty > 0) status = 'Empty Alt';
    return [
      p.url,
      p.status,
      p.total_imgs || 0,
      missing,
      empty,
      status,
      (p.missing_alt_img_urls || []).join('\n')
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Total Images', 'Missing Alt', 'Empty Alt', 'Alt Status', 'Sample Images Missing Alt'],
      imgRows,
      [52, 12, 14, 14, 12, 22, 65]
    ),
    'Images & Alt'
  );

  // 9. Links & Anchors Sheet
  const linkRows = pages.map((p) => {
    const bad = (p.hash_links || 0) + (p.js_links || 0) + (p.empty_anchors || 0);
    const status = p.status !== 200 ? `HTTP ${p.status}` : bad > 0 ? `${bad} Hygiene Issue(s)` : 'OK';
    return [
      p.url,
      p.status,
      p.internal_links_count || 0,
      p.external_links_count || 0,
      p.nofollow_internal || 0,
      p.hash_links || 0,
      p.js_links || 0,
      p.empty_anchors || 0,
      status
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Internal Links', 'External Links', 'Nofollow Internal', 'Hash (#) Links', 'JS Links', 'Empty Anchors', 'Link Hygiene Status'],
      linkRows,
      [52, 12, 15, 15, 18, 15, 12, 15, 24]
    ),
    'Links & Anchors'
  );

  // 10. Schema & Social Sheet
  const schemaRows = pages.map((p) => {
    const issues = [];
    if (p.invalid_json_ld_count > 0) issues.push(`${p.invalid_json_ld_count} Invalid JSON-LD`);
    if (p.json_ld_count === 0 && p.status === 200) issues.push('No Schema');
    if (!p.og_title || !p.og_description || !p.og_image) issues.push('Incomplete OpenGraph');
    if (!p.twitter_card) issues.push('Missing twitter:card');
    return [
      p.url,
      p.status,
      p.json_ld_count || 0,
      (p.schema_types || []).join(', ') || '(none)',
      p.invalid_json_ld_count || 0,
      p.og_title || '',
      p.og_description || '',
      p.og_image || '',
      p.twitter_card || '',
      p.status !== 200 ? `HTTP ${p.status}` : issues.join(' | ') || 'OK'
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'JSON-LD Count', 'Schema Types', 'Invalid JSON-LD', 'og:title', 'og:description', 'og:image', 'twitter:card', 'Status'],
      schemaRows,
      [48, 12, 14, 28, 16, 34, 42, 42, 18, 34]
    ),
    'Schema & Social'
  );

  // 11. Content & Duplicates Sheet
  const contentRows = pages.map((p) => {
    const wc = p.word_count || 0;
    const cStatus = p.status !== 200 ? `HTTP ${p.status}` : wc < 300 ? 'Thin (<300 words)' : wc >= 1000 ? 'Long-Form (1000+)' : 'Standard (300-999)';
    return [
      p.url,
      p.status,
      wc,
      cStatus,
      p.duplicate_body ? 'Yes' : 'No',
      p.body_hash || ''
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'Word Count', 'Content Status', 'Duplicate Body?', 'Body Hash'],
      contentRows,
      [55, 12, 14, 22, 16, 20]
    ),
    'Content & Duplicates'
  );

  // 12. Performance Sheet
  const perfRows = pages.map((p) => {
    const issues = [];
    if (p.ttfb_ms > 1500) issues.push('Slow Latency (>1500ms)');
    if (p.size_kb > 500) issues.push('Heavy HTML (>500KB)');
    if (p.render_blocking > 0) issues.push(`${p.render_blocking} Render-Blocking`);
    return [
      p.url,
      p.status,
      p.ttfb_ms || 0,
      Number((p.size_kb || 0).toFixed(1)),
      p.render_blocking || 0,
      p.status !== 200 ? `HTTP ${p.status}` : issues.join(' | ') || 'OK'
    ];
  });
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['URL', 'HTTP Status', 'TTFB Latency (ms)', 'HTML Size (KB)', 'Render-Blocking Tags', 'Performance Status'],
      perfRows,
      [55, 12, 18, 16, 22, 34]
    ),
    'Performance'
  );

  // 13. Broken Links & Assets Sheet
  const brokenRows = [];
  for (const p of pages) {
    if (p.status === 0 || p.status >= 400) {
      brokenRows.push(['Internal Page', p.requested_url || p.url, p.status, Number((p.size_kb || 0).toFixed(1)), `Broken Internal HTTP ${p.status}`]);
    }
  }
  for (const r of report.ext_results || []) {
    const broken = r.status === 0 || r.status >= 400;
    brokenRows.push([
      'External Link',
      r.url,
      r.status,
      r.content_length ? Number((r.content_length / 1024).toFixed(1)) : '',
      broken ? `Broken External HTTP ${r.status}` : 'OK'
    ]);
  }
  for (const r of report.img_results || []) {
    const broken = r.status === 0 || r.status >= 400;
    const oversized = r.content_length && r.content_length > 500 * 1024;
    brokenRows.push([
      'Image Asset',
      r.url,
      r.status,
      r.content_length ? Number((r.content_length / 1024).toFixed(1)) : '',
      broken ? `Broken Image HTTP ${r.status}` : oversized ? 'Oversized (>500 KB)' : 'OK'
    ]);
  }
  for (const r of report.sm_results || []) {
    const broken = r.status === 0 || r.status >= 400;
    brokenRows.push([
      'Sitemap URL',
      r.url,
      r.status,
      r.content_length ? Number((r.content_length / 1024).toFixed(1)) : '',
      broken ? `Broken Sitemap URL HTTP ${r.status}` : 'OK'
    ]);
  }
  // Sort issues to the top
  brokenRows.sort((a, b) => (a[4] === 'OK' ? 1 : 0) - (b[4] === 'OK' ? 1 : 0));
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(
      XLSX,
      ['Resource Type', 'URL', 'HTTP Status', 'Size (KB)', 'Status / Issue'],
      brokenRows,
      [18, 65, 14, 12, 30]
    ),
    'Broken Links & Assets'
  );

  // 14. Keywords Sheet
  const kwRows = (report.keywords || []).map((k) => [k.word, k.count, Number((k.density_pct || 0).toFixed(2))]);
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(XLSX, ['Keyword', 'Occurrences', 'Density (%)'], kwRows, [28, 16, 16]),
    'Keywords'
  );

  return wb;
}
