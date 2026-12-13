use quick_xml::events::Event;
use quick_xml::Reader;
use scraper::{Html, Selector};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use url::Url;
use wasm_bindgen::prelude::*;

struct PageSelectors {
    html: Selector,
    title: Selector,
    meta: Selector,
    link_rel: Selector,
    headings: Selector,
    img: Selector,
    anchor: Selector,
    render_blocking: Selector,
    mixed_assets: Selector,
    json_ld: Selector,
    body: Selector,
    paragraph: Selector,
    faq_marker: Selector,
    spa_root: Selector,
}

fn selectors() -> &'static PageSelectors {
    static SELS: OnceLock<PageSelectors> = OnceLock::new();
    SELS.get_or_init(|| PageSelectors {
        html: Selector::parse("html").unwrap(),
        title: Selector::parse("title").unwrap(),
        meta: Selector::parse("meta").unwrap(),
        link_rel: Selector::parse("link[rel]").unwrap(),
        headings: Selector::parse("h1, h2, h3, h4, h5, h6").unwrap(),
        img: Selector::parse("img").unwrap(),
        anchor: Selector::parse("a[href]").unwrap(),
        render_blocking: Selector::parse("head link[rel='stylesheet'], head script[src]").unwrap(),
        mixed_assets: Selector::parse("img[src], script[src], link[rel='stylesheet'][href]").unwrap(),
        json_ld: Selector::parse("script[type='application/ld+json']").unwrap(),
        body: Selector::parse("body").unwrap(),
        paragraph: Selector::parse("p").unwrap(),
        faq_marker: Selector::parse("details > summary, [id*='faq' i], [class*='faq' i]").unwrap(),
        spa_root: Selector::parse("#root, #__next, #app, [ng-app]").unwrap(),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum CheckStatus {
    Pass,
    Warn,
    Fail,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum CheckCategory {
    Technical,
    #[serde(rename = "On-Page")]
    OnPage,
    Content,
    Links,
    Performance,
}

impl CheckCategory {
    fn as_str(&self) -> &'static str {
        match self {
            CheckCategory::Technical => "Technical",
            CheckCategory::OnPage => "On-Page",
            CheckCategory::Content => "Content",
            CheckCategory::Links => "Links",
            CheckCategory::Performance => "Performance",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeoCheck {
    pub id: String,
    pub name: String,
    pub category: CheckCategory,
    pub status: CheckStatus,
    pub summary: String,
    pub why_it_matters: String,
    pub recommended_fix: String,
    pub affected_count: usize,
    pub affected_urls: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryScore {
    pub category: CheckCategory,
    pub score: u8,
    pub pass_count: usize,
    pub warn_count: usize,
    pub fail_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeywordStat {
    pub word: String,
    pub count: usize,
    pub density_pct: f32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ImageAltInfo {
    pub src: String,
    pub alt: String,
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct InterlinkInfo {
    pub anchor: String,
    pub target: String,
    pub position: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct HreflangEntry {
    pub lang: String,
    pub href: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct HreflangIssue {
    pub url: String,
    pub lang: String,
    pub target_url: String,
    pub issue: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct BrokenLinkDetail {
    pub url: String,
    pub status: u16,
    pub kind: String,
    pub found_on: Vec<String>,
    pub redirect_to: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SitemapDiffItem {
    pub url: String,
    pub issue_type: String,
    pub status: u16,
    pub inlinks: usize,
    pub in_sitemap: bool,
    pub details: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct InterlinkOpportunity {
    pub source_url: String,
    pub keyword: String,
    pub target_url: String,
    pub target_title: String,
    pub snippet: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CannibalizationIssue {
    pub kind: String,
    pub topic_or_similarity: String,
    pub page_a: String,
    pub title_a: String,
    pub page_b: String,
    pub title_b: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct PageSummary {
    pub url: String,
    pub requested_url: String,
    pub redirected: bool,
    pub redirect_hops: usize,
    pub redirect_chain: Vec<String>,
    pub click_depth: i32,
    pub inlinks_count: usize,
    pub status: u16,
    pub title: String,
    pub title_len: usize,
    pub title_px: usize,
    pub title_duplicate: bool,
    pub meta_desc: String,
    pub meta_desc_len: usize,
    pub meta_desc_px: usize,
    pub desc_duplicate: bool,
    pub first_paragraph: String,
    pub canonicals: Vec<String>,
    pub canonical_status: String,
    pub meta_robots: String,
    pub x_robots_tag: String,
    pub blocked_by_robots: bool,
    pub indexable: bool,
    pub viewport: String,
    pub viewport_ok: bool,
    pub html_lang: String,
    pub https: bool,
    pub has_faq: bool,
    pub is_spa_shell: bool,
    pub mixed_content_urls: Vec<String>,
    pub hreflangs: Vec<HreflangEntry>,
    pub h1s: Vec<String>,
    pub heading_counts: [usize; 6],
    pub heading_hierarchy: Vec<String>,
    pub heading_issues: Vec<String>,
    pub total_imgs: usize,
    pub missing_alt_imgs: usize,
    pub empty_alt_imgs: usize,
    pub missing_alt_img_urls: Vec<String>,
    pub images: Vec<ImageAltInfo>,
    pub internal_links_count: usize,
    pub external_links_count: usize,
    pub hash_links: usize,
    pub js_links: usize,
    pub empty_anchors: usize,
    pub nofollow_internal: usize,
    pub interlinks: Vec<InterlinkInfo>,
    pub json_ld_count: usize,
    pub schema_types: Vec<String>,
    pub schema_warnings: Vec<String>,
    pub invalid_json_ld_count: usize,
    pub invalid_json_ld: Vec<String>,
    pub og_title: String,
    pub og_description: String,
    pub og_image: String,
    pub twitter_card: String,
    pub word_count: usize,
    pub readability_score: f32,
    pub readability_grade: String,
    pub duplicate_body: bool,
    pub body_hash: String,
    pub ttfb_ms: u32,
    pub size_kb: f32,
    pub render_blocking: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AuditReport {
    pub id: String,
    pub url: String,
    pub site_name: String,
    pub sitemap_url: Option<String>,
    pub timestamp: String,
    pub mana_score: u8,
    pub pages_crawled: usize,
    pub curses_found: usize,
    pub warnings_found: usize,
    pub passed_count: usize,
    pub duration_secs: f32,
    pub categories: Vec<CategoryScore>,
    pub checks: Vec<SeoCheck>,
    pub keywords: Vec<KeywordStat>,
    pub pages: Vec<PageSummary>,
    pub total_words: usize,
    pub ext_results: Vec<ResourceCheck>,
    pub img_results: Vec<ResourceCheck>,
    pub sm_results: Vec<ResourceCheck>,
    pub broken_links: Vec<BrokenLinkDetail>,
    pub sitemap_audit: Vec<SitemapDiffItem>,
    pub hreflang_issues: Vec<HreflangIssue>,
    pub interlink_opportunities: Vec<InterlinkOpportunity>,
    pub cannibalization: Vec<CannibalizationIssue>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CrawledPageData {
    pub url: String,
    pub final_url: String,
    pub status: u16,
    pub ttfb_ms: u32,
    pub size_kb: f32,
    pub x_robots_tag: String,
    pub redirect_hops: usize,
    pub redirect_chain: Vec<String>,
    pub click_depth: i32,
    pub title: String,
    pub title_px: usize,
    pub meta_desc: String,
    pub meta_desc_px: usize,
    pub first_paragraph: String,
    pub html_lang: String,
    pub site_name: String,
    pub has_faq: bool,
    pub is_spa_shell: bool,
    pub mixed_content_urls: Vec<String>,
    pub hreflangs: Vec<HreflangEntry>,
    pub h1s: Vec<String>,
    pub skipped_headings: bool,
    pub heading_counts: [usize; 6],
    pub heading_hierarchy: Vec<String>,
    pub heading_issues: Vec<String>,
    pub canonicals: Vec<String>,
    pub meta_robots: String,
    pub viewport: Option<String>,
    pub og_tags: HashMap<String, String>,
    pub twitter_card: Option<String>,
    pub json_ld_count: usize,
    pub schema_types: Vec<String>,
    pub schema_warnings: Vec<String>,
    pub invalid_json_ld: Vec<String>,
    pub total_imgs: usize,
    pub missing_alt_imgs: usize,
    pub empty_alt_imgs: usize,
    pub missing_alt_img_urls: Vec<String>,
    pub images: Vec<ImageAltInfo>,
    pub img_urls: Vec<String>,
    pub internal_links: Vec<String>,
    pub external_links: Vec<String>,
    pub interlinks: Vec<InterlinkInfo>,
    pub hash_links: usize,
    pub js_links: usize,
    pub empty_anchors: usize,
    pub nofollow_internal: usize,
    pub render_blocking: usize,
    pub word_count: usize,
    pub readability_score: f32,
    pub readability_grade: String,
    pub sentences: Vec<String>,
    pub body_text_lower: String,
    pub body_hash: String,
    pub body_simhash: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ResourceCheck {
    pub url: String,
    pub status: u16,
    pub content_length: Option<u64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct CompileInput {
    pub id: String,
    pub base_url: String,
    pub sitemap_url: Option<String>,
    pub timestamp: String,
    pub duration_secs: f32,
    pub robots_ok: bool,
    pub robots_has_sitemap: bool,
    pub robots_disallows: usize,
    pub robots_txt: String,
    pub sitemap_found: bool,
    pub sitemap_urls_count: usize,
    pub sitemap_urls: Vec<String>,
    pub pages: Vec<CrawledPageData>,
    pub ext_results: Vec<ResourceCheck>,
    pub img_results: Vec<ResourceCheck>,
    pub sm_results: Vec<ResourceCheck>,
}

#[wasm_bindgen]
pub fn parse_sitemap_wasm(xml: &str) -> String {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();
    let mut in_sitemap = false;
    let mut in_url = false;
    let mut in_loc = false;
    let mut urls = Vec::new();
    let mut sub_sitemaps = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.name().as_ref() {
                b"sitemap" => in_sitemap = true,
                b"url" => in_url = true,
                b"loc" => in_loc = true,
                _ => {}
            },
            Ok(Event::End(ref e)) => match e.name().as_ref() {
                b"sitemap" => in_sitemap = false,
                b"url" => in_url = false,
                b"loc" => in_loc = false,
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if in_loc {
                    if let Ok(txt) = e.unescape() {
                        let s = txt.trim().to_string();
                        if !s.is_empty() {
                            if in_sitemap {
                                sub_sitemaps.push(s);
                            } else if in_url {
                                urls.push(s);
                            }
                        }
                    }
                }
            }
            Ok(Event::CData(e)) => {
                if in_loc {
                    if let Ok(txt) = std::str::from_utf8(e.as_ref()) {
                        let s = txt.trim().to_string();
                        if !s.is_empty() {
                            if in_sitemap {
                                sub_sitemaps.push(s);
                            } else if in_url {
                                urls.push(s);
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    serde_json::json!({
        "urls": urls,
        "sub_sitemaps": sub_sitemaps
    })
    .to_string()
}

#[wasm_bindgen]
pub fn analyze_page_wasm(
    url: &str,
    final_url: &str,
    status: u16,
    ttfb_ms: u32,
    size_bytes: usize,
    html: &str,
    base_host: &str,
    x_robots_tag: &str,
    redirect_chain_json: &str,
    click_depth: i32,
) -> String {
    let redirect_chain: Vec<String> = serde_json::from_str(redirect_chain_json).unwrap_or_default();
    let redirect_hops = redirect_chain.len().saturating_sub(1);

    let mut page = CrawledPageData {
        url: url.to_string(),
        final_url: final_url.to_string(),
        status,
        ttfb_ms,
        size_kb: size_bytes as f32 / 1024.0,
        x_robots_tag: x_robots_tag.trim().to_string(),
        redirect_hops,
        redirect_chain,
        click_depth,
        body_hash: String::from("0"),
        ..Default::default()
    };

    if status == 200 && !html.is_empty() {
        let sels = selectors();
        let doc = Html::parse_document(html);
        let base = Url::parse(final_url).ok();

        if let Some(html_el) = doc.select(&sels.html).next() {
            if let Some(lang) = html_el.value().attr("lang") {
                page.html_lang = lang.trim().to_string();
            }
        }

        if let Some(el) = doc.select(&sels.title).next() {
            let raw = el.text().collect::<Vec<_>>().join(" ");
            page.title = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            page.title_px = estimate_pixel_width(&page.title, 19);
        }

        for el in doc.select(&sels.meta) {
            let name = el.value().attr("name").unwrap_or("").to_lowercase();
            let prop = el.value().attr("property").unwrap_or("").to_lowercase();
            let content = el.value().attr("content").unwrap_or("").trim().to_string();
            match name.as_str() {
                "description" => {
                    if page.meta_desc.is_empty() {
                        page.meta_desc = content.clone();
                        page.meta_desc_px = estimate_pixel_width(&page.meta_desc, 14);
                    }
                }
                "robots" | "googlebot" => {
                    if !content.is_empty() {
                        if !page.meta_robots.is_empty() {
                            page.meta_robots.push_str(", ");
                        }
                        page.meta_robots.push_str(&content);
                    }
                }
                "viewport" => {
                    page.viewport = Some(content.clone());
                }
                "twitter:card" => {
                    page.twitter_card = Some(content.clone());
                }
                _ => {}
            }
            if prop.starts_with("og:") && !content.is_empty() {
                if prop == "og:site_name" && page.site_name.is_empty() {
                    page.site_name = content.clone();
                }
                page.og_tags.insert(prop, content);
            }
        }

        for el in doc.select(&sels.link_rel) {
            let rel = el.value().attr("rel").unwrap_or("").to_lowercase();
            let rels: Vec<&str> = rel.split_whitespace().collect();
            if rels.contains(&"canonical") {
                if let Some(href) = el.value().attr("href") {
                    let trimmed = href.trim();
                    if !trimmed.is_empty() {
                        if let Some(b) = &base {
                            if let Ok(u) = b.join(trimmed) {
                                page.canonicals.push(u.to_string());
                            } else {
                                page.canonicals.push(trimmed.to_string());
                            }
                        } else {
                            page.canonicals.push(trimmed.to_string());
                        }
                    }
                }
            }
            if rels.contains(&"alternate") {
                if let (Some(hl), Some(href)) = (el.value().attr("hreflang"), el.value().attr("href")) {
                    let lang_clean = hl.trim().to_string();
                    let href_clean = href.trim();
                    if !lang_clean.is_empty() && !href_clean.is_empty() {
                        let resolved = base
                            .as_ref()
                            .and_then(|b| b.join(href_clean).ok())
                            .map(|u| u.to_string())
                            .unwrap_or_else(|| href_clean.to_string());
                        page.hreflangs.push(HreflangEntry {
                            lang: lang_clean,
                            href: resolved,
                        });
                    }
                }
            }
        }

        let mut prev_level = 0u8;
        let mut issue_seen: HashSet<String> = HashSet::new();
        for el in doc.select(&sels.headings) {
            let tag = el.value().name();
            if let Ok(lvl) = tag[1..].parse::<u8>() {
                let raw_txt = el.text().collect::<Vec<_>>().join(" ");
                let txt = raw_txt.split_whitespace().collect::<Vec<_>>().join(" ");
                if (1..=6).contains(&lvl) {
                    page.heading_counts[(lvl - 1) as usize] += 1;
                }
                let low_txt = txt.to_lowercase();
                if low_txt.contains("faq") || low_txt.contains("frequently asked") {
                    page.has_faq = true;
                }

                let entry = if txt.is_empty() {
                    format!("H{}: (empty)", lvl)
                } else {
                    format!("H{}: {}", lvl, txt)
                };
                page.heading_hierarchy.push(entry);

                if lvl == 1 && !txt.is_empty() {
                    page.h1s.push(txt);
                }
                if prev_level == 0 && lvl > 1 {
                    let msg = format!("Starts with H{} before H1", lvl);
                    if issue_seen.insert(msg.clone()) {
                        page.heading_issues.push(msg);
                    }
                } else if prev_level > 0 && lvl > prev_level + 1 {
                    page.skipped_headings = true;
                    let msg = format!("Skipped level (H{} -> H{})", prev_level, lvl);
                    if issue_seen.insert(msg.clone()) {
                        page.heading_issues.push(msg);
                    }
                }
                prev_level = lvl;
            }
        }
        if page.h1s.is_empty() {
            page.heading_issues.insert(0, "Missing H1".to_string());
        } else if page.h1s.len() > 1 {
            page.heading_issues
                .insert(0, format!("Multiple H1 ({})", page.h1s.len()));
        }

        if !page.has_faq && doc.select(&sels.faq_marker).next().is_some() {
            page.has_faq = true;
        }

        let mut seen_imgs: HashSet<String> = HashSet::new();
        for el in doc.select(&sels.img) {
            page.total_imgs += 1;
            let src = el
                .value()
                .attr("src")
                .or_else(|| el.value().attr("data-src"))
                .or_else(|| el.value().attr("data-lazy-src"))
                .unwrap_or("")
                .trim();
            let mut resolved_src = String::new();
            if !src.is_empty() && !src.starts_with("data:") {
                if let Some(b) = &base {
                    if let Ok(u) = b.join(src) {
                        resolved_src = u.to_string();
                        page.img_urls.push(resolved_src.clone());
                    }
                }
            }
            let (alt_val, alt_status) = match el.value().attr("alt") {
                None => {
                    page.missing_alt_imgs += 1;
                    if !resolved_src.is_empty() && page.missing_alt_img_urls.len() < 20 {
                        page.missing_alt_img_urls.push(resolved_src.clone());
                    }
                    ("(Missing alt attribute)".to_string(), "Missing")
                }
                Some(a) if a.trim().is_empty() => {
                    page.empty_alt_imgs += 1;
                    ("(Empty alt)".to_string(), "Empty")
                }
                Some(a) => {
                    let clean = a.split_whitespace().collect::<Vec<_>>().join(" ");
                    (clean, "OK")
                }
            };
            if !resolved_src.is_empty() && page.images.len() < 60 && seen_imgs.insert(resolved_src.clone()) {
                page.images.push(ImageAltInfo {
                    src: resolved_src,
                    alt: alt_val,
                    status: alt_status.to_string(),
                });
            }
        }

        // Mixed content check on HTTPS pages
        if final_url.starts_with("https://") {
            let mut mc_seen: HashSet<String> = HashSet::new();
            for el in doc.select(&sels.mixed_assets) {
                let raw_attr = el.value().attr("src").or_else(|| el.value().attr("href")).unwrap_or("").trim();
                if raw_attr.to_lowercase().starts_with("http://") && mc_seen.insert(raw_attr.to_string()) {
                    if page.mixed_content_urls.len() < 20 {
                        page.mixed_content_urls.push(raw_attr.to_string());
                    }
                }
            }
        }

        let mut seen_interlinks: HashSet<(String, String)> = HashSet::new();
        for el in doc.select(&sels.anchor) {
            let href = el.value().attr("href").unwrap_or("").trim();
            if href.is_empty() || href.starts_with('#') {
                page.hash_links += 1;
                continue;
            }
            if href.to_lowercase().starts_with("javascript:") {
                page.js_links += 1;
                continue;
            }
            let raw_text = el.text().collect::<Vec<_>>().join(" ");
            let text = raw_text.split_whitespace().collect::<Vec<_>>().join(" ");
            if text.is_empty() && el.inner_html().trim().is_empty() {
                page.empty_anchors += 1;
            }
            let rel = el.value().attr("rel").unwrap_or("").to_lowercase();
            let is_nofollow = rel.split_whitespace().any(|r| r == "nofollow");

            if let Some(b) = &base {
                if let Ok(mut u) = b.join(href) {
                    if u.scheme() != "http" && u.scheme() != "https" {
                        continue;
                    }
                    u.set_fragment(None);
                    let u_str = u.to_string();
                    if is_same_site(&u_str, base_host) {
                        if is_nofollow {
                            page.nofollow_internal += 1;
                        }
                        page.internal_links.push(u_str.clone());

                        if !text.is_empty()
                            && text.chars().count() >= 2
                            && page.interlinks.len() < 25
                            && !is_in_chrome(&el)
                            && !urls_canonical_equal(&u_str, final_url)
                            && seen_interlinks.insert((u_str.clone(), text.clone()))
                        {
                            let position = extract_context_snippet(&el, &text);
                            page.interlinks.push(InterlinkInfo {
                                anchor: text,
                                target: u_str,
                                position,
                            });
                        }
                    } else {
                        page.external_links.push(u_str);
                    }
                }
            }
        }

        for el in doc.select(&sels.render_blocking) {
            if el.value().name() == "link" {
                page.render_blocking += 1;
            } else if el.value().attr("async").is_none()
                && el.value().attr("defer").is_none()
                && el.value().attr("type") != Some("module")
            {
                page.render_blocking += 1;
            }
        }

        let mut schema_seen: HashSet<String> = HashSet::new();
        let mut warn_seen: HashSet<String> = HashSet::new();
        for el in doc.select(&sels.json_ld) {
            let raw = el.text().collect::<Vec<_>>().join("");
            if raw.trim().is_empty() {
                continue;
            }
            page.json_ld_count += 1;
            match serde_json::from_str::<serde_json::Value>(&raw) {
                Ok(val) => {
                    if page.site_name.is_empty() {
                        if let Some(name) = extract_org_name(&val) {
                            page.site_name = name;
                        }
                    }
                    extract_schema_types(&val, &mut page.schema_types, &mut schema_seen);
                    validate_schema_fields(&val, &mut page.schema_warnings, &mut warn_seen);
                }
                Err(e) => page.invalid_json_ld.push(format!("{}: {}", final_url, e)),
            }
        }
        if page
            .schema_types
            .iter()
            .any(|t| t.eq_ignore_ascii_case("FAQPage") || t.eq_ignore_ascii_case("Question"))
        {
            page.has_faq = true;
        }

        for p_el in doc.select(&sels.paragraph) {
            if is_in_chrome(&p_el) {
                continue;
            }
            let txt = p_el
                .text()
                .collect::<Vec<_>>()
                .join(" ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            let char_len = txt.chars().count();
            if char_len >= 50 && page.first_paragraph.is_empty() {
                page.first_paragraph = truncate(&txt, 220);
            }
            if char_len >= 30 && page.sentences.len() < 35 {
                page.sentences.push(truncate(&txt, 280));
            }
        }

        if let Some(body_el) = doc.select(&sels.body).next() {
            let mut words = Vec::new();
            let mut sentence_count = 0usize;
            let mut total_syllables = 0usize;
            for node in body_el.descendants() {
                if let Some(txt) = node.value().as_text() {
                    let parent_name = node
                        .parent()
                        .and_then(|p| p.value().as_element())
                        .map(|e| e.name())
                        .unwrap_or("");
                    if !matches!(parent_name, "script" | "style" | "noscript" | "svg") {
                        sentence_count += txt.matches(|c| c == '.' || c == '!' || c == '?').count();
                        for w in txt.split(|c: char| !c.is_alphanumeric()) {
                            let lw = w.to_lowercase();
                            if lw.len() >= 2 {
                                total_syllables += estimate_syllables(&lw);
                                words.push(lw);
                            }
                        }
                    }
                }
            }
            page.word_count = words.len();
            if page.word_count >= 30 {
                let sents = sentence_count.max(1) as f32;
                let w = page.word_count as f32;
                let syl = total_syllables as f32;
                let flesch = (206.835 - 1.015 * (w / sents) - 84.6 * (syl / w)).clamp(0.0, 100.0);
                page.readability_score = (flesch * 10.0).round() / 10.0;
                page.readability_grade = if flesch >= 70.0 {
                    "Easy".to_string()
                } else if flesch >= 50.0 {
                    "Standard".to_string()
                } else if flesch >= 30.0 {
                    "Difficult".to_string()
                } else {
                    "Very Complex".to_string()
                };
            }
            page.body_simhash = compute_simhash(&words);
            page.body_text_lower = words.join(" ");
            page.body_hash = format!("{:016x}", simple_hash(&page.body_text_lower));
        }

        if page.word_count < 100 && doc.select(&sels.spa_root).next().is_some() {
            page.is_spa_shell = true;
        }
    }

    serde_json::to_string(&page).unwrap_or_else(|_| "{}".to_string())
}

#[wasm_bindgen]
pub fn compile_report_wasm(input_json: &str) -> String {
    let inp: CompileInput = match serde_json::from_str(input_json) {
        Ok(v) => v,
        Err(e) => return format!("{{\"error\":\"{}\"}}", e),
    };

    let ok_pages: Vec<&CrawledPageData> = inp.pages.iter().filter(|p| p.status == 200).collect();
    let mut checks: Vec<SeoCheck> = Vec::new();

    // Parse robots.txt rules
    let robots_rules = parse_robots_rules(&inp.robots_txt);

    // Build link source map + inbound internal link count + normalized link graph
    let mut link_sources: HashMap<String, Vec<String>> = HashMap::new();
    let mut inlink_counts: HashMap<String, usize> = HashMap::new();
    let mut outlink_sets: HashMap<String, HashSet<String>> = HashMap::new();

    for p in &ok_pages {
        let src_norm = norm_url_key(&p.final_url);
        let mut seen_out: HashSet<String> = HashSet::new();
        for target in &p.internal_links {
            let t_norm = norm_url_key(target);
            if t_norm != src_norm && seen_out.insert(t_norm.clone()) {
                *inlink_counts.entry(t_norm).or_insert(0) += 1;
            }
            let entry = link_sources.entry(target.clone()).or_default();
            if entry.len() < 8 && !entry.contains(&p.final_url) {
                entry.push(p.final_url.clone());
            }
        }
        outlink_sets.insert(src_norm, seen_out);
        for target in &p.external_links {
            let entry = link_sources.entry(target.clone()).or_default();
            if entry.len() < 8 && !entry.contains(&p.final_url) {
                entry.push(p.final_url.clone());
            }
        }
    }

    // 1. HTTPS
    let non_https: Vec<String> = inp
        .pages
        .iter()
        .filter(|p| !p.final_url.starts_with("https://"))
        .map(|p| p.final_url.clone())
        .collect();
    checks.push(SeoCheck {
        id: "tech-https".into(),
        name: "HTTPS Encryption".into(),
        category: CheckCategory::Technical,
        status: if non_https.is_empty() { CheckStatus::Pass } else { CheckStatus::Fail },
        summary: if non_https.is_empty() {
            "All crawled pages are served over HTTPS.".into()
        } else {
            format!("{} page(s) served over insecure HTTP.", non_https.len())
        },
        why_it_matters: "HTTPS is a confirmed Google ranking signal and protects user data.".into(),
        recommended_fix: "Enforce HTTPS site-wide via 301 redirects and enable HSTS.".into(),
        affected_count: non_https.len(),
        affected_urls: non_https,
    });

    // 2. Mixed Content
    let mixed_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| !p.mixed_content_urls.is_empty())
        .map(|p| format!("{} ({} http:// assets)", p.final_url, p.mixed_content_urls.len()))
        .collect();
    checks.push(SeoCheck {
        id: "tech-mixed-content".into(),
        name: "Mixed Content (HTTP Assets on HTTPS)".into(),
        category: CheckCategory::Technical,
        status: if mixed_pages.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if mixed_pages.is_empty() {
            "No insecure http:// images, scripts, or stylesheets on HTTPS pages.".into()
        } else {
            format!("{} HTTPS page(s) embed insecure http:// assets.", mixed_pages.len())
        },
        why_it_matters: "Browsers block mixed active content and flag insecure pages.".into(),
        recommended_fix: "Update embedded http:// asset URLs to https://.".into(),
        affected_count: mixed_pages.len(),
        affected_urls: mixed_pages,
    });

    // 3. robots.txt & blocked pages
    let blocked_pages: Vec<String> = inp
        .pages
        .iter()
        .filter(|p| is_blocked_by_robots(&p.final_url, &robots_rules))
        .map(|p| p.final_url.clone())
        .collect();
    checks.push(SeoCheck {
        id: "tech-robots".into(),
        name: "robots.txt & Crawl Blocking".into(),
        category: CheckCategory::Technical,
        status: if !inp.robots_ok || !blocked_pages.is_empty() {
            if !inp.robots_ok { CheckStatus::Fail } else { CheckStatus::Warn }
        } else if !inp.robots_has_sitemap {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if !inp.robots_ok {
            "/robots.txt is missing or returned an invalid HTML response.".into()
        } else if !blocked_pages.is_empty() {
            format!("{} crawled/sitemap URL(s) match a robots.txt Disallow rule.", blocked_pages.len())
        } else if !inp.robots_has_sitemap {
            "/robots.txt exists but lacks a 'Sitemap:' directive.".into()
        } else {
            format!("Valid /robots.txt with Sitemap directive ({} rules); 0 crawled URLs blocked.", inp.robots_disallows)
        },
        why_it_matters: "Accidental Disallow rules can de-index key pages or block CSS/JS rendering.".into(),
        recommended_fix: "Review Disallow rules in robots.txt and include 'Sitemap: <url>'.".into(),
        affected_count: if !inp.robots_ok { 1 } else if !blocked_pages.is_empty() { blocked_pages.len() } else if !inp.robots_has_sitemap { 1 } else { 0 },
        affected_urls: blocked_pages,
    });

    // 4. sitemap.xml & Sitemap vs. Crawl Diff (Orphans + Dirty URLs)
    let bad_sm: Vec<String> = inp
        .sm_results
        .iter()
        .filter(|r| r.status == 0 || r.status >= 400)
        .map(|r| format!("{} (HTTP {})", r.url, r.status))
        .collect();
    checks.push(SeoCheck {
        id: "tech-sitemap".into(),
        name: "XML Sitemap Health".into(),
        category: CheckCategory::Technical,
        status: if !inp.sitemap_found || inp.sitemap_urls_count == 0 {
            CheckStatus::Fail
        } else if !bad_sm.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if !inp.sitemap_found {
            "No valid XML sitemap found.".into()
        } else if inp.sitemap_urls_count == 0 {
            "XML sitemap found but contains 0 URLs.".into()
        } else if !bad_sm.is_empty() {
            format!("Sitemap has {} URLs, but {} sampled URLs returned errors.", inp.sitemap_urls_count, bad_sm.len())
        } else {
            format!("Valid XML sitemap with {} URLs; sampled URLs return HTTP 200.", inp.sitemap_urls_count)
        },
        why_it_matters: "An accurate XML sitemap helps search engines discover and index canonical pages.".into(),
        recommended_fix: "Ensure sitemap.xml lists only live, indexable 200-status canonical URLs.".into(),
        affected_count: if !inp.sitemap_found || inp.sitemap_urls_count == 0 { 1 } else { bad_sm.len() },
        affected_urls: bad_sm,
    });

    let mut sitemap_set: HashSet<String> = HashSet::new();
    for u in &inp.sitemap_urls {
        sitemap_set.insert(norm_url_key(u));
    }
    let mut page_by_norm: HashMap<String, &CrawledPageData> = HashMap::new();
    for p in &inp.pages {
        page_by_norm.insert(norm_url_key(&p.url), p);
        page_by_norm.insert(norm_url_key(&p.final_url), p);
    }

    let mut sitemap_audit: Vec<SitemapDiffItem> = Vec::new();
    let mut sm_diff_urls: Vec<String> = Vec::new();

    if inp.sitemap_found && !sitemap_set.is_empty() {
        for sm_url in &inp.sitemap_urls {
            let k = norm_url_key(sm_url);
            if let Some(p) = page_by_norm.get(&k) {
                let inl = inlink_counts.get(&k).copied().unwrap_or(0);
                let is_noindex = p.meta_robots.to_lowercase().contains("noindex") || p.x_robots_tag.to_lowercase().contains("noindex");
                let is_canonicalized = p.canonicals.len() == 1 && !urls_canonical_equal(&p.canonicals[0], &p.final_url);
                if p.status != 200 || p.redirect_hops > 0 {
                    let msg = format!("Non-200 / Redirect in Sitemap (HTTP {})", p.status);
                    sm_diff_urls.push(format!("{} — {}", sm_url, msg));
                    sitemap_audit.push(SitemapDiffItem {
                        url: sm_url.clone(),
                        issue_type: "Dirty Sitemap (Non-200 / Redirect)".into(),
                        status: p.status,
                        inlinks: inl,
                        in_sitemap: true,
                        details: msg,
                    });
                } else if is_noindex {
                    sm_diff_urls.push(format!("{} — Noindex URL in Sitemap", sm_url));
                    sitemap_audit.push(SitemapDiffItem {
                        url: sm_url.clone(),
                        issue_type: "Dirty Sitemap (Noindex)".into(),
                        status: p.status,
                        inlinks: inl,
                        in_sitemap: true,
                        details: "Marked noindex via meta robots or X-Robots-Tag".into(),
                    });
                } else if is_canonicalized {
                    sm_diff_urls.push(format!("{} — Canonicalized to {}", sm_url, p.canonicals[0]));
                    sitemap_audit.push(SitemapDiffItem {
                        url: sm_url.clone(),
                        issue_type: "Dirty Sitemap (Canonicalized)".into(),
                        status: p.status,
                        inlinks: inl,
                        in_sitemap: true,
                        details: format!("Canonical points to {}", p.canonicals[0]),
                    });
                } else if inl == 0 && !urls_canonical_equal(&p.final_url, &inp.base_url) {
                    sm_diff_urls.push(format!("{} — Orphan Page (0 internal inlinks)", sm_url));
                    sitemap_audit.push(SitemapDiffItem {
                        url: sm_url.clone(),
                        issue_type: "Orphan Page (0 Inlinks)".into(),
                        status: p.status,
                        inlinks: 0,
                        in_sitemap: true,
                        details: "Present in sitemap but no crawled page links to it".into(),
                    });
                }
            }
        }
        for p in &ok_pages {
            let k = norm_url_key(&p.final_url);
            let is_noindex = p.meta_robots.to_lowercase().contains("noindex") || p.x_robots_tag.to_lowercase().contains("noindex");
            let self_canon = p.canonicals.is_empty() || (p.canonicals.len() == 1 && urls_canonical_equal(&p.canonicals[0], &p.final_url));
            if !is_noindex && self_canon && !sitemap_set.contains(&k) {
                let inl = inlink_counts.get(&k).copied().unwrap_or(0);
                sm_diff_urls.push(format!("{} — Indexable page missing from Sitemap", p.final_url));
                sitemap_audit.push(SitemapDiffItem {
                    url: p.final_url.clone(),
                    issue_type: "Missing from Sitemap".into(),
                    status: p.status,
                    inlinks: inl,
                    in_sitemap: false,
                    details: "Live indexable page not listed in XML sitemap".into(),
                });
            }
        }
    }
    checks.push(SeoCheck {
        id: "tech-sitemap-diff".into(),
        name: "Sitemap vs. Crawl Diff (Orphans & Dirty URLs)".into(),
        category: CheckCategory::Technical,
        status: if sitemap_audit.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if sitemap_audit.is_empty() {
            "Sitemap aligns cleanly with crawled indexable pages; 0 orphans detected.".into()
        } else {
            format!("{} sitemap discrepancy issue(s) (orphan pages, missing URLs, or dirty sitemap entries).", sitemap_audit.len())
        },
        why_it_matters: "Orphan pages lack internal PageRank, while noindex/redirecting URLs in sitemaps waste crawl budget.".into(),
        recommended_fix: "Link orphan pages internally, add missing indexable pages to sitemap.xml, and remove 3xx/4xx/noindex URLs.".into(),
        affected_count: sitemap_audit.len(),
        affected_urls: sm_diff_urls,
    });

    // 5. Redirect Chains & Loops
    let redirect_pages: Vec<String> = inp
        .pages
        .iter()
        .filter(|p| p.redirect_hops > 0)
        .map(|p| format!("{} ({} hops -> {})", p.url, p.redirect_hops, p.final_url))
        .collect();
    let has_chain = inp.pages.iter().any(|p| p.redirect_hops > 1);
    checks.push(SeoCheck {
        id: "tech-redirects".into(),
        name: "Redirect Chains & Internal Redirects".into(),
        category: CheckCategory::Technical,
        status: if has_chain {
            CheckStatus::Fail
        } else if !redirect_pages.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if redirect_pages.is_empty() {
            "No redirect chains or internal redirecting URLs encountered.".into()
        } else {
            format!("{} crawled URL(s) redirected (including multi-hop chains).", redirect_pages.len())
        },
        why_it_matters: "Redirect chains slow down crawling, waste link equity, and increase TTFB.".into(),
        recommended_fix: "Update internal links to point directly to final canonical URLs and flatten multi-hop redirects to 1 hop.".into(),
        affected_count: redirect_pages.len(),
        affected_urls: redirect_pages,
    });

    // 6. Canonical tags
    let missing_canon: Vec<String> = ok_pages.iter().filter(|p| p.canonicals.is_empty()).map(|p| p.final_url.clone()).collect();
    let multi_canon: Vec<String> = ok_pages.iter().filter(|p| p.canonicals.len() > 1).map(|p| p.final_url.clone()).collect();
    let non_self_canon: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.canonicals.len() == 1 && !urls_canonical_equal(&p.canonicals[0], &p.final_url))
        .map(|p| format!("{} -> {}", p.final_url, p.canonicals[0]))
        .collect();
    checks.push(SeoCheck {
        id: "tech-canonical".into(),
        name: "Canonical Tag Presence & Self-Reference".into(),
        category: CheckCategory::Technical,
        status: if !missing_canon.is_empty() || !multi_canon.is_empty() {
            if missing_canon.len() == ok_pages.len() && !ok_pages.is_empty() { CheckStatus::Fail } else { CheckStatus::Warn }
        } else if !non_self_canon.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if missing_canon.is_empty() && multi_canon.is_empty() && non_self_canon.is_empty() {
            format!("All {} crawled pages have a single self-referencing canonical tag.", ok_pages.len())
        } else {
            format!(
                "{} missing canonical, {} multiple canonicals, {} canonicalized to another URL.",
                missing_canon.len(),
                multi_canon.len(),
                non_self_canon.len()
            )
        },
        why_it_matters: "Canonical tags prevent duplicate-content signal splitting across URL variations.".into(),
        recommended_fix: "Add a single self-referencing <link rel=\"canonical\"> to every indexable page.".into(),
        affected_count: missing_canon.len() + multi_canon.len() + non_self_canon.len(),
        affected_urls: [missing_canon, multi_canon, non_self_canon].concat(),
    });

    // 7. Indexability (Meta Robots + X-Robots-Tag)
    let noindex_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.meta_robots.to_lowercase().contains("noindex") || p.x_robots_tag.to_lowercase().contains("noindex"))
        .map(|p| {
            if p.x_robots_tag.to_lowercase().contains("noindex") {
                format!("{} (X-Robots-Tag: {})", p.final_url, p.x_robots_tag)
            } else {
                p.final_url.clone()
            }
        })
        .collect();
    checks.push(SeoCheck {
        id: "tech-noindex".into(),
        name: "Indexability (Meta Robots & X-Robots-Tag)".into(),
        category: CheckCategory::Technical,
        status: if noindex_pages.is_empty() {
            CheckStatus::Pass
        } else if noindex_pages.len() == ok_pages.len() {
            CheckStatus::Fail
        } else {
            CheckStatus::Warn
        },
        summary: if noindex_pages.is_empty() {
            "No accidental noindex directives found in Meta Robots or X-Robots-Tag headers.".into()
        } else {
            format!("{} page(s) carry a 'noindex' directive.", noindex_pages.len())
        },
        why_it_matters: "Pages marked noindex in HTML or HTTP headers are excluded from Google search results.".into(),
        recommended_fix: "Remove 'noindex' from any page intended to receive organic search traffic.".into(),
        affected_count: noindex_pages.len(),
        affected_urls: noindex_pages,
    });

    // 8. Mobile Viewport
    let bad_vp: Vec<String> = ok_pages
        .iter()
        .filter(|p| !is_viewport_ok(p.viewport.as_deref()))
        .map(|p| p.final_url.clone())
        .collect();
    checks.push(SeoCheck {
        id: "tech-viewport".into(),
        name: "Mobile Viewport & Zoom".into(),
        category: CheckCategory::Technical,
        status: if bad_vp.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if bad_vp.is_empty() {
            "All pages have a valid, zoom-friendly mobile viewport tag.".into()
        } else {
            format!("{} page(s) missing viewport or disabling pinch-zoom.", bad_vp.len())
        },
        why_it_matters: "Mobile-first indexing requires responsive viewport configuration and accessible zoom.".into(),
        recommended_fix: "Use <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.".into(),
        affected_count: bad_vp.len(),
        affected_urls: bad_vp,
    });

    // 9. HTML Lang & Hreflang International Validation
    let missing_lang: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.html_lang.is_empty())
        .map(|p| p.final_url.clone())
        .collect();
    checks.push(SeoCheck {
        id: "tech-lang".into(),
        name: "HTML Language Attribute (lang)".into(),
        category: CheckCategory::Technical,
        status: if missing_lang.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if missing_lang.is_empty() {
            "All crawled pages declare a valid <html lang> attribute.".into()
        } else {
            format!("{} page(s) missing the <html lang=\"...\"> attribute.", missing_lang.len())
        },
        why_it_matters: "Declaring page language helps search engines serve regional results and aids screen readers.".into(),
        recommended_fix: "Add lang=\"en\" (or appropriate BCP-47 tag) to the root <html> element.".into(),
        affected_count: missing_lang.len(),
        affected_urls: missing_lang,
    });

    let hreflang_issues = validate_hreflangs(&ok_pages, &page_by_norm);
    let hl_urls: Vec<String> = hreflang_issues
        .iter()
        .map(|h| format!("{} [{} -> {}]: {}", h.url, h.lang, h.target_url, h.issue))
        .collect();
    let pages_with_hl = ok_pages.iter().filter(|p| !p.hreflangs.is_empty()).count();
    checks.push(SeoCheck {
        id: "tech-hreflang".into(),
        name: "Hreflang International Tags".into(),
        category: CheckCategory::Technical,
        status: if hreflang_issues.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if pages_with_hl == 0 {
            "No hreflang tags declared (single-region or non-localized site).".into()
        } else if hreflang_issues.is_empty() {
            format!("All {} page(s) with hreflang tags passed code & return-tag checks.", pages_with_hl)
        } else {
            format!("{} hreflang issue(s) across {} localized page(s).", hreflang_issues.len(), pages_with_hl)
        },
        why_it_matters: "Broken or non-reciprocal hreflang tags are ignored by Google, causing wrong-country SERP results.".into(),
        recommended_fix: "Use valid BCP-47 codes (e.g. en-gb, not en-uk), include self-referencing hreflang, and ensure return links match.".into(),
        affected_count: hreflang_issues.len(),
        affected_urls: hl_urls,
    });

    // 10. Schema / JSON-LD (Syntax + Completeness)
    let invalid_schemas: Vec<String> = ok_pages.iter().flat_map(|p| p.invalid_json_ld.clone()).collect();
    let schema_warn_urls: Vec<String> = ok_pages
        .iter()
        .filter(|p| !p.schema_warnings.is_empty())
        .map(|p| format!("{} ({})", p.final_url, p.schema_warnings.join("; ")))
        .collect();
    let pages_with_schema = ok_pages.iter().filter(|p| p.json_ld_count > 0).count();
    checks.push(SeoCheck {
        id: "tech-schema".into(),
        name: "Schema / JSON-LD Structured Data".into(),
        category: CheckCategory::Technical,
        status: if !invalid_schemas.is_empty() {
            CheckStatus::Fail
        } else if pages_with_schema == 0 || !schema_warn_urls.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if !invalid_schemas.is_empty() {
            format!("{} invalid JSON-LD block(s) failed syntax parsing.", invalid_schemas.len())
        } else if pages_with_schema == 0 {
            "No JSON-LD structured data detected on crawled pages.".into()
        } else if !schema_warn_urls.is_empty() {
            format!("JSON-LD present on {}/{} pages, but {} page(s) miss recommended schema properties.", pages_with_schema, ok_pages.len(), schema_warn_urls.len())
        } else {
            format!("Valid, complete JSON-LD structured data detected on {}/{} pages.", pages_with_schema, ok_pages.len())
        },
        why_it_matters: "Valid and complete JSON-LD unlocks rich snippets (FAQs, Breadcrumbs, Organization, Product) in SERPs.".into(),
        recommended_fix: "Fix JSON-LD syntax errors and include required properties (headline/author/image/offers/mainEntity).".into(),
        affected_count: if !invalid_schemas.is_empty() {
            invalid_schemas.len()
        } else if pages_with_schema == 0 {
            ok_pages.len()
        } else {
            schema_warn_urls.len()
        },
        affected_urls: [invalid_schemas, schema_warn_urls].concat(),
    });

    // 11. JS-Rendered SPA Shell Check
    let spa_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.is_spa_shell)
        .map(|p| format!("{} ({} raw words)", p.final_url, p.word_count))
        .collect();
    checks.push(SeoCheck {
        id: "tech-spa".into(),
        name: "Client-Side JS Rendering / Empty SPA Shell".into(),
        category: CheckCategory::Technical,
        status: if spa_pages.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if spa_pages.is_empty() {
            "Pages deliver server-rendered HTML content without empty JS shells.".into()
        } else {
            format!("{} page(s) appear to serve empty client-side JS shells (<100 raw HTML words).", spa_pages.len())
        },
        why_it_matters: "Client-side rendered pages delay indexing and risk incomplete rendering by search crawlers.".into(),
        recommended_fix: "Enable SSR/SSG (e.g. Next.js SSR, Astro, or pre-rendering) so bots see full HTML immediately.".into(),
        affected_count: spa_pages.len(),
        affected_urls: spa_pages,
    });

    // 12. Title tags (char + pixel width + duplicates)
    let mut title_map: HashMap<String, Vec<String>> = HashMap::new();
    let mut bad_titles = Vec::new();
    let mut missing_titles = Vec::new();
    for p in &ok_pages {
        if p.title.is_empty() {
            missing_titles.push(p.final_url.clone());
        } else {
            let len = p.title.chars().count();
            if !(30..=60).contains(&len) || p.title_px > 580 {
                bad_titles.push(format!("{} ({} chars, ~{}px)", p.final_url, len, p.title_px));
            }
            title_map.entry(p.title.to_lowercase()).or_default().push(p.final_url.clone());
        }
    }
    let dup_title_keys: HashSet<String> = title_map
        .iter()
        .filter(|(_, u)| u.len() > 1)
        .map(|(k, _)| k.clone())
        .collect();
    let dup_titles: Vec<String> = title_map
        .into_iter()
        .filter(|(_, u)| u.len() > 1)
        .flat_map(|(_, u)| u)
        .collect();
    checks.push(SeoCheck {
        id: "onpage-title".into(),
        name: "Title Tags (Presence, Length, Pixel Width & Uniqueness)".into(),
        category: CheckCategory::OnPage,
        status: if !missing_titles.is_empty() {
            CheckStatus::Fail
        } else if !bad_titles.is_empty() || !dup_titles.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: format!("{} missing, {} outside 30-60 chars or >580px, {} duplicate title(s).", missing_titles.len(), bad_titles.len(), dup_titles.len()),
        why_it_matters: "Google truncates titles around ~580px; unique descriptive titles drive SERP CTR.".into(),
        recommended_fix: "Write unique 30-60 character (<=580px) titles for every page.".into(),
        affected_count: missing_titles.len() + bad_titles.len() + dup_titles.len(),
        affected_urls: [missing_titles, bad_titles, dup_titles].concat(),
    });

    // 13. Meta Description
    let mut desc_map: HashMap<String, Vec<String>> = HashMap::new();
    let mut missing_desc = Vec::new();
    let mut bad_desc = Vec::new();
    for p in &ok_pages {
        if p.meta_desc.is_empty() {
            missing_desc.push(p.final_url.clone());
        } else {
            let len = p.meta_desc.chars().count();
            if !(70..=160).contains(&len) || p.meta_desc_px > 920 {
                bad_desc.push(format!("{} ({} chars, ~{}px)", p.final_url, len, p.meta_desc_px));
            }
            desc_map.entry(p.meta_desc.to_lowercase()).or_default().push(p.final_url.clone());
        }
    }
    let dup_desc_keys: HashSet<String> = desc_map
        .iter()
        .filter(|(_, u)| u.len() > 1)
        .map(|(k, _)| k.clone())
        .collect();
    let dup_desc: Vec<String> = desc_map
        .into_iter()
        .filter(|(_, u)| u.len() > 1)
        .flat_map(|(_, u)| u)
        .collect();
    checks.push(SeoCheck {
        id: "onpage-desc".into(),
        name: "Meta Descriptions".into(),
        category: CheckCategory::OnPage,
        status: if missing_desc.len() > ok_pages.len() / 2 && !ok_pages.is_empty() {
            CheckStatus::Fail
        } else if !missing_desc.is_empty() || !bad_desc.is_empty() || !dup_desc.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: format!("{} missing, {} outside 70-160 chars or >920px, {} duplicate(s).", missing_desc.len(), bad_desc.len(), dup_desc.len()),
        why_it_matters: "Compelling meta descriptions under ~920px avoid truncation and boost CTR.".into(),
        recommended_fix: "Add unique 70-160 character (<=920px) meta descriptions summarizing each page.".into(),
        affected_count: missing_desc.len() + bad_desc.len() + dup_desc.len(),
        affected_urls: [missing_desc, bad_desc, dup_desc].concat(),
    });

    // 14. H1-H6 Hierarchy
    let missing_h1: Vec<String> = ok_pages.iter().filter(|p| p.h1s.is_empty()).map(|p| p.final_url.clone()).collect();
    let multi_h1: Vec<String> = ok_pages.iter().filter(|p| p.h1s.len() > 1).map(|p| p.final_url.clone()).collect();
    let skipped_h: Vec<String> = ok_pages.iter().filter(|p| p.skipped_headings).map(|p| p.final_url.clone()).collect();
    checks.push(SeoCheck {
        id: "onpage-headings".into(),
        name: "H1-H6 Heading Hierarchy".into(),
        category: CheckCategory::OnPage,
        status: if !missing_h1.is_empty() {
            CheckStatus::Fail
        } else if !multi_h1.is_empty() || !skipped_h.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: format!("{} missing H1, {} multiple H1s, {} skipped heading levels.", missing_h1.len(), multi_h1.len(), skipped_h.len()),
        why_it_matters: "Logical H1 -> H2 -> H3 structure clarifies topic hierarchy for bots and accessibility.".into(),
        recommended_fix: "Include one non-empty H1 per page and avoid skipping heading levels.".into(),
        affected_count: missing_h1.len() + multi_h1.len() + skipped_h.len(),
        affected_urls: [missing_h1, multi_h1, skipped_h].concat(),
    });

    // 15. Image Alt Text
    let alt_issues: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.missing_alt_imgs > 0 || p.empty_alt_imgs > 0)
        .map(|p| format!("{} (missing: {}, empty: {})", p.final_url, p.missing_alt_imgs, p.empty_alt_imgs))
        .collect();
    let total_missing_alt: usize = ok_pages.iter().map(|p| p.missing_alt_imgs).sum();
    let total_empty_alt: usize = ok_pages.iter().map(|p| p.empty_alt_imgs).sum();
    checks.push(SeoCheck {
        id: "onpage-alt".into(),
        name: "Image Alt Attributes".into(),
        category: CheckCategory::OnPage,
        status: if total_missing_alt > 0 || total_empty_alt > 5 { CheckStatus::Warn } else { CheckStatus::Pass },
        summary: if total_missing_alt == 0 && total_empty_alt == 0 {
            "All images have descriptive alt attributes.".into()
        } else {
            format!("{} images missing alt attribute; {} with empty alt.", total_missing_alt, total_empty_alt)
        },
        why_it_matters: "Alt text powers Google Image Search rankings and WCAG accessibility.".into(),
        recommended_fix: "Add concise, descriptive alt text to all meaningful images.".into(),
        affected_count: total_missing_alt + total_empty_alt,
        affected_urls: alt_issues,
    });

    // 16. Open Graph & Twitter Cards
    let social_bad: Vec<String> = ok_pages
        .iter()
        .filter(|p| {
            !p.og_tags.contains_key("og:title")
                || !p.og_tags.contains_key("og:description")
                || !p.og_tags.contains_key("og:image")
                || p.twitter_card.is_none()
        })
        .map(|p| p.final_url.clone())
        .collect();
    checks.push(SeoCheck {
        id: "onpage-social".into(),
        name: "Open Graph & Twitter Card Tags".into(),
        category: CheckCategory::OnPage,
        status: if social_bad.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if social_bad.is_empty() {
            "Complete Open Graph and Twitter Card tags present on all pages.".into()
        } else {
            format!("{} page(s) have incomplete Open Graph or missing Twitter Card tags.", social_bad.len())
        },
        why_it_matters: "Social meta tags control how links preview on LinkedIn, X, WhatsApp, and Facebook.".into(),
        recommended_fix: "Add og:title, og:description, og:image, and twitter:card to every page.".into(),
        affected_count: social_bad.len(),
        affected_urls: social_bad,
    });

    // 17. Word Count / Thin Content
    let thin_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.word_count < 300)
        .map(|p| format!("{} ({} words)", p.final_url, p.word_count))
        .collect();
    let total_words: usize = ok_pages.iter().map(|p| p.word_count).sum();
    let avg_words = if ok_pages.is_empty() { 0 } else { total_words / ok_pages.len() };
    checks.push(SeoCheck {
        id: "content-thin".into(),
        name: "Word Count & Thin Content".into(),
        category: CheckCategory::Content,
        status: if !thin_pages.is_empty() { CheckStatus::Warn } else { CheckStatus::Pass },
        summary: format!("Average {} words/page across {} pages; {} page(s) under 300 words.", avg_words, ok_pages.len(), thin_pages.len()),
        why_it_matters: "Thin pages struggle to rank for competitive queries.".into(),
        recommended_fix: "Expand thin pages with substantive answers, FAQs, and examples.".into(),
        affected_count: thin_pages.len(),
        affected_urls: thin_pages,
    });

    // 18. Exact Duplicate Content + Cannibalization / Near-Duplicate Content
    let mut hash_map: HashMap<String, Vec<String>> = HashMap::new();
    for p in &ok_pages {
        if p.word_count >= 50 {
            hash_map.entry(p.body_hash.clone()).or_default().push(p.final_url.clone());
        }
    }
    let dup_body_hashes: HashSet<String> = hash_map
        .iter()
        .filter(|(_, u)| u.len() > 1)
        .map(|(h, _)| h.clone())
        .collect();
    let dup_body: Vec<String> = hash_map
        .into_iter()
        .filter(|(_, u)| u.len() > 1)
        .flat_map(|(_, u)| u)
        .collect();
    checks.push(SeoCheck {
        id: "content-dup".into(),
        name: "Duplicate Page Content".into(),
        category: CheckCategory::Content,
        status: if dup_body.is_empty() { CheckStatus::Pass } else { CheckStatus::Fail },
        summary: if dup_body.is_empty() {
            "No exact duplicate page bodies detected.".into()
        } else {
            format!("{} page(s) share identical body copy.", dup_body.len())
        },
        why_it_matters: "Duplicate content splits ranking signals and causes keyword cannibalization.".into(),
        recommended_fix: "Consolidate duplicate URLs with 301 redirects, canonicals, or unique copy.".into(),
        affected_count: dup_body.len(),
        affected_urls: dup_body,
    });

    let cannibalization = detect_cannibalization_and_near_dup(&ok_pages);
    let cann_urls: Vec<String> = cannibalization
        .iter()
        .map(|c| format!("[{}] {} <-> {} ({})", c.kind, c.page_a, c.page_b, c.topic_or_similarity))
        .collect();
    checks.push(SeoCheck {
        id: "content-cannibalization".into(),
        name: "Keyword Cannibalization & Near-Duplicates".into(),
        category: CheckCategory::Content,
        status: if cannibalization.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if cannibalization.is_empty() {
            "No near-duplicate content or high-overlap Title/H1 cannibalization pairs detected.".into()
        } else {
            format!("{} near-duplicate or keyword cannibalization pair(s) found.", cannibalization.len())
        },
        why_it_matters: "Multiple pages targeting the same topic split authority and confuse Google about which URL to rank.".into(),
        recommended_fix: "Merge overlapping pages with 301 redirects or differentiate their primary target keywords and H1/Title focus.".into(),
        affected_count: cannibalization.len(),
        affected_urls: cann_urls,
    });

    // 19. Broken Internal Links
    let mut broken_links_detail: Vec<BrokenLinkDetail> = Vec::new();
    let broken_internal: Vec<String> = inp
        .pages
        .iter()
        .filter(|p| p.status == 0 || p.status >= 400)
        .map(|p| {
            let sources = link_sources.get(&p.url).cloned().unwrap_or_default();
            broken_links_detail.push(BrokenLinkDetail {
                url: p.url.clone(),
                status: p.status,
                kind: "Internal".to_string(),
                found_on: sources,
                redirect_to: inp.base_url.clone(),
            });
            format!("{} (HTTP {})", p.url, p.status)
        })
        .collect();
    checks.push(SeoCheck {
        id: "links-internal".into(),
        name: "Broken Internal Links & 4xx/5xx Pages".into(),
        category: CheckCategory::Links,
        status: if broken_internal.is_empty() { CheckStatus::Pass } else { CheckStatus::Fail },
        summary: if broken_internal.is_empty() {
            "All crawled internal pages returned HTTP 200 OK.".into()
        } else {
            format!("{} internal URL(s) returned 4xx/5xx or connection errors.", broken_internal.len())
        },
        why_it_matters: "Broken internal links waste crawl budget, break UX, and leak PageRank.".into(),
        recommended_fix: "Update broken hrefs to live destinations or 301-redirect dead URLs.".into(),
        affected_count: broken_internal.len(),
        affected_urls: broken_internal,
    });

    // 20. Broken External Links (exclude HTTP 999 bot-blocked platforms like LinkedIn)
    let broken_ext: Vec<String> = inp
        .ext_results
        .iter()
        .filter(|r| (r.status == 0 || r.status >= 400) && r.status != 999)
        .map(|r| {
            let sources = link_sources.get(&r.url).cloned().unwrap_or_default();
            broken_links_detail.push(BrokenLinkDetail {
                url: r.url.clone(),
                status: r.status,
                kind: "External".to_string(),
                found_on: sources,
                redirect_to: String::new(),
            });
            format!("{} (HTTP {})", r.url, r.status)
        })
        .collect();
    checks.push(SeoCheck {
        id: "links-external".into(),
        name: "External Link Health".into(),
        category: CheckCategory::Links,
        status: if broken_ext.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if broken_ext.is_empty() {
            format!("All {} checked external links are reachable.", inp.ext_results.len())
        } else {
            format!("{} of {} checked external links returned errors.", broken_ext.len(), inp.ext_results.len())
        },
        why_it_matters: "Linking out to dead external resources degrades trust and UX.".into(),
        recommended_fix: "Replace dead external links with live authoritative sources or remove them.".into(),
        affected_count: broken_ext.len(),
        affected_urls: broken_ext,
    });

    // 21. Anchor Hygiene
    let bad_anchors: usize = ok_pages.iter().map(|p| p.hash_links + p.js_links + p.empty_anchors).sum();
    let anchor_urls: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.hash_links + p.js_links + p.empty_anchors > 0)
        .map(|p| format!("{} (#: {}, js: {}, empty: {})", p.final_url, p.hash_links, p.js_links, p.empty_anchors))
        .collect();
    checks.push(SeoCheck {
        id: "links-hygiene".into(),
        name: "Anchor Tag Hygiene (# / javascript: / empty)".into(),
        category: CheckCategory::Links,
        status: if bad_anchors == 0 { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if bad_anchors == 0 {
            "All anchor tags use valid crawlable URLs and descriptive labels.".into()
        } else {
            format!("Found {} non-crawlable or empty anchor links across {} pages.", bad_anchors, anchor_urls.len())
        },
        why_it_matters: "Search bots cannot follow javascript: or '#' links; empty anchors lack context.".into(),
        recommended_fix: "Use <button> for UI toggles and standard <a href=\"/path\"> for navigation.".into(),
        affected_count: bad_anchors,
        affected_urls: anchor_urls,
    });

    // 22. Deep Click Depth (>3 clicks from homepage)
    let deep_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.click_depth > 3)
        .map(|p| format!("{} (depth {})", p.final_url, p.click_depth))
        .collect();
    checks.push(SeoCheck {
        id: "links-depth".into(),
        name: "Crawl Depth (>3 Clicks from Homepage)".into(),
        category: CheckCategory::Links,
        status: if deep_pages.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if deep_pages.is_empty() {
            "All crawled pages are reachable within 3 clicks from the homepage.".into()
        } else {
            format!("{} page(s) require >3 clicks (or were only discovered via sitemap).", deep_pages.len())
        },
        why_it_matters: "Pages buried >3 clicks deep receive less PageRank and are crawled less frequently.".into(),
        recommended_fix: "Link important deep pages from category hubs, navigation, or related content blocks.".into(),
        affected_count: deep_pages.len(),
        affected_urls: deep_pages,
    });

    // 23. Page Weight & Latency
    let heavy_pages: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.size_kb > 500.0 || p.ttfb_ms > 1500)
        .map(|p| format!("{} ({:.0} KB, {} ms)", p.final_url, p.size_kb, p.ttfb_ms))
        .collect();
    checks.push(SeoCheck {
        id: "perf-ttfb-weight".into(),
        name: "HTML Page Weight & Response Latency".into(),
        category: CheckCategory::Performance,
        status: if heavy_pages.is_empty() { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if heavy_pages.is_empty() {
            "All crawled pages have lean HTML weight (<=500 KB) and fast response.".into()
        } else {
            format!("{} page(s) exceeded 500 KB HTML size or 1500 ms response.", heavy_pages.len())
        },
        why_it_matters: "High latency and bloated HTML delay First Contentful Paint and hurt Core Web Vitals.".into(),
        recommended_fix: "Enable edge/page caching, Brotli/Gzip compression, and trim DOM bloat.".into(),
        affected_count: heavy_pages.len(),
        affected_urls: heavy_pages,
    });

    // 24. Render-blocking CSS/JS
    let total_blocking: usize = ok_pages.iter().map(|p| p.render_blocking).sum();
    let blocking_urls: Vec<String> = ok_pages
        .iter()
        .filter(|p| p.render_blocking > 0)
        .map(|p| format!("{} ({} blocking tags)", p.final_url, p.render_blocking))
        .collect();
    checks.push(SeoCheck {
        id: "perf-blocking".into(),
        name: "Render-Blocking Scripts & Stylesheets".into(),
        category: CheckCategory::Performance,
        status: if total_blocking == 0 { CheckStatus::Pass } else { CheckStatus::Warn },
        summary: if total_blocking == 0 {
            "No render-blocking scripts or stylesheets detected in <head>.".into()
        } else {
            format!("{} render-blocking <head> resource(s) across {} pages.", total_blocking, blocking_urls.len())
        },
        why_it_matters: "Render-blocking resources stall browser painting and degrade LCP.".into(),
        recommended_fix: "Add 'defer' or 'async' to <script> tags and inline critical CSS.".into(),
        affected_count: total_blocking,
        affected_urls: blocking_urls,
    });

    // 25. Image Payloads & Broken Images
    let bad_imgs: Vec<String> = inp
        .img_results
        .iter()
        .filter(|r| r.status == 0 || r.status >= 400 || r.content_length.map(|b| b > 500 * 1024).unwrap_or(false))
        .map(|r| {
            if r.status == 0 || r.status >= 400 {
                format!("{} (Broken HTTP {})", r.url, r.status)
            } else {
                format!("{} ({:.0} KB)", r.url, r.content_length.unwrap_or(0) as f64 / 1024.0)
            }
        })
        .collect();
    let has_broken_img = inp.img_results.iter().any(|r| r.status == 0 || r.status >= 400);
    checks.push(SeoCheck {
        id: "perf-images".into(),
        name: "Image Payloads & Broken Assets".into(),
        category: CheckCategory::Performance,
        status: if has_broken_img {
            CheckStatus::Fail
        } else if !bad_imgs.is_empty() {
            CheckStatus::Warn
        } else {
            CheckStatus::Pass
        },
        summary: if bad_imgs.is_empty() {
            format!("All {} checked images loaded cleanly and are under 500 KB.", inp.img_results.len())
        } else {
            format!("{} of {} checked images are broken or oversized (>500 KB).", bad_imgs.len(), inp.img_results.len())
        },
        why_it_matters: "Broken images harm UX and oversized images slow down mobile LCP.".into(),
        recommended_fix: "Repair 404 image paths and compress large assets to WebP/AVIF.".into(),
        affected_count: bad_imgs.len(),
        affected_urls: bad_imgs,
    });

    // Interlink Opportunities
    let interlink_opportunities = find_interlink_opportunities(&ok_pages, &outlink_sets);

    // Category scores + Mana Score
    let cats = [
        CheckCategory::Technical,
        CheckCategory::OnPage,
        CheckCategory::Content,
        CheckCategory::Links,
        CheckCategory::Performance,
    ];
    let mut category_scores = Vec::new();
    let mut score_sum = 0u32;

    for cat in cats {
        let cat_checks: Vec<&SeoCheck> = checks.iter().filter(|c| c.category == cat).collect();
        let pass_count = cat_checks.iter().filter(|c| c.status == CheckStatus::Pass).count();
        let warn_count = cat_checks.iter().filter(|c| c.status == CheckStatus::Warn).count();
        let fail_count = cat_checks.iter().filter(|c| c.status == CheckStatus::Fail).count();
        let total = cat_checks.len().max(1);
        let raw_points = (pass_count as f32 * 100.0 + warn_count as f32 * 55.0) / total as f32;
        let score = raw_points.round().clamp(0.0, 100.0) as u8;
        score_sum += score as u32;
        category_scores.push(CategoryScore {
            category: cat,
            score,
            pass_count,
            warn_count,
            fail_count,
        });
    }

    let mana_score = (score_sum as f32 / category_scores.len() as f32).round() as u8;
    let curses_found = checks.iter().filter(|c| c.status == CheckStatus::Fail).count();
    let warnings_found = checks.iter().filter(|c| c.status == CheckStatus::Warn).count();
    let passed_count = checks.iter().filter(|c| c.status == CheckStatus::Pass).count();

    let keywords = compute_keywords(&ok_pages);
    let page_summaries: Vec<PageSummary> = inp
        .pages
        .iter()
        .map(|p| {
            let title_len = p.title.chars().count();
            let meta_desc_len = p.meta_desc.chars().count();
            let title_duplicate = !p.title.is_empty() && dup_title_keys.contains(&p.title.to_lowercase());
            let desc_duplicate = !p.meta_desc.is_empty() && dup_desc_keys.contains(&p.meta_desc.to_lowercase());
            let canonical_status = if p.status != 200 {
                "Non-200".to_string()
            } else if p.canonicals.is_empty() {
                "Missing".to_string()
            } else if p.canonicals.len() > 1 {
                "Multiple".to_string()
            } else if urls_canonical_equal(&p.canonicals[0], &p.final_url) {
                "Self-Referencing".to_string()
            } else {
                "Canonicalized (Other URL)".to_string()
            };
            let duplicate_body = p.word_count >= 50 && dup_body_hashes.contains(&p.body_hash);
            let blocked_by_robots = is_blocked_by_robots(&p.final_url, &robots_rules);
            let indexable = p.status == 200
                && !blocked_by_robots
                && !p.meta_robots.to_lowercase().contains("noindex")
                && !p.x_robots_tag.to_lowercase().contains("noindex");
            let viewport_ok = is_viewport_ok(p.viewport.as_deref());
            let inlinks_count = inlink_counts.get(&norm_url_key(&p.final_url)).copied().unwrap_or(0);

            PageSummary {
                url: p.final_url.clone(),
                requested_url: p.url.clone(),
                redirected: p.redirect_hops > 0 || !urls_canonical_equal(&p.url, &p.final_url),
                redirect_hops: p.redirect_hops,
                redirect_chain: p.redirect_chain.clone(),
                click_depth: p.click_depth,
                inlinks_count,
                status: p.status,
                title: p.title.clone(),
                title_len,
                title_px: p.title_px,
                title_duplicate,
                meta_desc: p.meta_desc.clone(),
                meta_desc_len,
                meta_desc_px: p.meta_desc_px,
                desc_duplicate,
                first_paragraph: p.first_paragraph.clone(),
                canonicals: p.canonicals.clone(),
                canonical_status,
                meta_robots: p.meta_robots.clone(),
                x_robots_tag: p.x_robots_tag.clone(),
                blocked_by_robots,
                indexable,
                viewport: p.viewport.clone().unwrap_or_default(),
                viewport_ok,
                html_lang: p.html_lang.clone(),
                https: p.final_url.starts_with("https://"),
                has_faq: p.has_faq,
                is_spa_shell: p.is_spa_shell,
                mixed_content_urls: p.mixed_content_urls.clone(),
                hreflangs: p.hreflangs.clone(),
                h1s: p.h1s.clone(),
                heading_counts: p.heading_counts,
                heading_hierarchy: p.heading_hierarchy.clone(),
                heading_issues: p.heading_issues.clone(),
                total_imgs: p.total_imgs,
                missing_alt_imgs: p.missing_alt_imgs,
                empty_alt_imgs: p.empty_alt_imgs,
                missing_alt_img_urls: p.missing_alt_img_urls.clone(),
                images: p.images.clone(),
                internal_links_count: p.internal_links.len(),
                external_links_count: p.external_links.len(),
                hash_links: p.hash_links,
                js_links: p.js_links,
                empty_anchors: p.empty_anchors,
                nofollow_internal: p.nofollow_internal,
                interlinks: p.interlinks.clone(),
                json_ld_count: p.json_ld_count,
                schema_types: p.schema_types.clone(),
                schema_warnings: p.schema_warnings.clone(),
                invalid_json_ld_count: p.invalid_json_ld.len(),
                invalid_json_ld: p.invalid_json_ld.clone(),
                og_title: p.og_tags.get("og:title").cloned().unwrap_or_default(),
                og_description: p.og_tags.get("og:description").cloned().unwrap_or_default(),
                og_image: p.og_tags.get("og:image").cloned().unwrap_or_default(),
                twitter_card: p.twitter_card.clone().unwrap_or_default(),
                word_count: p.word_count,
                readability_score: p.readability_score,
                readability_grade: p.readability_grade.clone(),
                duplicate_body,
                body_hash: p.body_hash.clone(),
                ttfb_ms: p.ttfb_ms,
                size_kb: (p.size_kb * 10.0).round() / 10.0,
                render_blocking: p.render_blocking,
            }
        })
        .collect();

    let detected_site_name = inp
        .pages
        .iter()
        .find(|p| urls_canonical_equal(&p.final_url, &inp.base_url) && !p.site_name.is_empty())
        .or_else(|| inp.pages.iter().find(|p| !p.site_name.is_empty()))
        .map(|p| p.site_name.clone())
        .unwrap_or_default();

    let report = AuditReport {
        id: inp.id,
        url: inp.base_url,
        site_name: detected_site_name,
        sitemap_url: inp.sitemap_url,
        timestamp: inp.timestamp,
        mana_score,
        pages_crawled: inp.pages.len(),
        curses_found,
        warnings_found,
        passed_count,
        duration_secs: (inp.duration_secs * 10.0).round() / 10.0,
        categories: category_scores,
        checks,
        keywords,
        pages: page_summaries,
        total_words,
        ext_results: inp.ext_results,
        img_results: inp.img_results,
        sm_results: inp.sm_results,
        broken_links: broken_links_detail,
        sitemap_audit,
        hreflang_issues,
        interlink_opportunities,
        cannibalization,
    };

    serde_json::to_string(&report).unwrap_or_else(|_| "{}".to_string())
}

#[wasm_bindgen]
pub fn export_csv_wasm(report_json: &str) -> String {
    let report: AuditReport = match serde_json::from_str(report_json) {
        Ok(r) => r,
        Err(_) => return String::new(),
    };
    let mut out = String::from("ID,Category,Check,Status,Affected Count,Summary,Why It Matters,Recommended Fix,Sample URLs\n");
    for c in &report.checks {
        let status = match c.status {
            CheckStatus::Pass => "PASS",
            CheckStatus::Warn => "WARN",
            CheckStatus::Fail => "FAIL",
        };
        let samples = c.affected_urls.iter().take(5).cloned().collect::<Vec<_>>().join(" | ");
        out.push_str(&format!(
            "{},{},{},{},{},{},{},{},{}\n",
            csv_esc(&c.id),
            csv_esc(c.category.as_str()),
            csv_esc(&c.name),
            status,
            c.affected_count,
            csv_esc(&c.summary),
            csv_esc(&c.why_it_matters),
            csv_esc(&c.recommended_fix),
            csv_esc(&samples),
        ));
    }
    out
}

#[wasm_bindgen]
pub fn export_markdown_wasm(report_json: &str) -> String {
    let report: AuditReport = match serde_json::from_str(report_json) {
        Ok(r) => r,
        Err(_) => return String::new(),
    };
    let mut md = String::from("# SEOmancer — Grimoire Audit Scroll\n\n```text\n");
    md.push_str("+------------------------------------------------------------------+\n");
    md.push_str(&format!("| TARGET   : {:<54}|\n", truncate(&report.url, 54)));
    md.push_str(&format!("| CAST AT  : {:<54}|\n", truncate(&report.timestamp, 54)));
    md.push_str(&format!(
        "| MANA     : {:>3}/100  | PAGES: {:>4} | CURSES: {:>3} | WARNS: {:>3}      |\n",
        report.mana_score, report.pages_crawled, report.curses_found, report.warnings_found
    ));
    md.push_str("+------------------------------------------------------------------+\n```\n\n");
    md.push_str("## Category Breakdown\n\n| Category | Score | [✓] PASS | [!] WARN | [X] FAIL |\n| :--- | :---: | :---: | :---: | :---: |\n");
    for cat in &report.categories {
        md.push_str(&format!(
            "| {} | {}/100 | {} | {} | {} |\n",
            cat.category.as_str(), cat.score, cat.pass_count, cat.warn_count, cat.fail_count
        ));
    }
    md.push_str("\n## Spell Book & Findings\n\n| Status | Category | Check | Affected | Summary | Recommended Spell (Fix) |\n| :---: | :--- | :--- | :---: | :--- | :--- |\n");
    for c in &report.checks {
        let icon = match c.status {
            CheckStatus::Pass => "[✓] PASS",
            CheckStatus::Warn => "[!] WARN",
            CheckStatus::Fail => "[X] FAIL",
        };
        md.push_str(&format!(
            "| {} | {} | **{}** | {} | {} | {} |\n",
            icon,
            c.category.as_str(),
            c.name.replace('|', "\\|"),
            c.affected_count,
            c.summary.replace('|', "\\|"),
            c.recommended_fix.replace('|', "\\|"),
        ));
    }
    md
}

#[wasm_bindgen]
pub fn export_pdf_wasm(report_json: &str) -> Vec<u8> {
    let report: AuditReport = match serde_json::from_str(report_json) {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };
    let mut lines = Vec::new();
    lines.push("==========================================================================".to_string());
    lines.push("  SEOMANCER WASM  //  1-BIT TECHNICAL SEO GRIMOIRE REPORT".to_string());
    lines.push("==========================================================================".to_string());
    lines.push(format!("TARGET   : {}", truncate(&report.url, 62)));
    lines.push(format!("CAST AT  : {}", report.timestamp));
    lines.push(format!(
        "MANA SCORE: {}/100  |  PAGES: {}  |  CURSES: {}  |  WARNS: {}",
        report.mana_score, report.pages_crawled, report.curses_found, report.warnings_found
    ));
    lines.push("--------------------------------------------------------------------------".to_string());
    for cat in &report.categories {
        let filled = ((cat.score as usize) * 16) / 100;
        let bar = format!("[{}{}]", "#".repeat(filled), ".".repeat(16 - filled));
        lines.push(format!("  {:<13} {:>3}/100 {}", cat.category.as_str(), cat.score, bar));
    }
    lines.push("--------------------------------------------------------------------------".to_string());
    for c in &report.checks {
        let tag = match c.status {
            CheckStatus::Pass => "[OK]",
            CheckStatus::Warn => "[!!]",
            CheckStatus::Fail => "[XX]",
        };
        lines.push(format!("{} {} ({}) - Affected: {}", tag, c.name, c.category.as_str(), c.affected_count));
        for w in wrap_text(&format!("  Info: {}", c.summary), 74) {
            lines.push(w);
        }
        if c.status != CheckStatus::Pass {
            for w in wrap_text(&format!("  Spell: {}", c.recommended_fix), 74) {
                lines.push(w);
            }
        }
        lines.push(String::new());
    }
    build_monospace_pdf(&lines)
}

// ================= HELPER ANALYZERS =================

fn estimate_pixel_width(s: &str, base_px: usize) -> usize {
    let mut total: f32 = 0.0;
    let scale = base_px as f32 / 16.0;
    for ch in s.chars() {
        let w = match ch {
            'i' | 'l' | 'I' | '!' | '|' | '.' | ',' | ':' | ';' | '\'' => 4.2,
            'j' | 'r' | 't' | 'f' | '(' | ')' | '[' | ']' | '-' | '/' => 5.6,
            'W' | 'M' | 'm' | 'w' | '@' | '%' => 12.8,
            c if c.is_ascii_uppercase() => 10.6,
            ' ' => 4.5,
            _ => 8.4,
        };
        total += w * scale;
    }
    total.round() as usize
}

fn estimate_syllables(word: &str) -> usize {
    let bytes = word.as_bytes();
    let mut count = 0usize;
    let mut prev_vowel = false;
    let is_v = |b: u8| matches!(b, b'a' | b'e' | b'i' | b'o' | b'u' | b'y');
    for &b in bytes {
        let v = is_v(b);
        if v && !prev_vowel {
            count += 1;
        }
        prev_vowel = v;
    }
    if word.ends_with('e') && count > 1 {
        count -= 1;
    }
    count.max(1)
}

fn compute_simhash(words: &[String]) -> u64 {
    if words.len() < 3 {
        return 0;
    }
    let mut bits = [0i32; 64];
    for win in words.windows(3) {
        let shingle = format!("{} {} {}", win[0], win[1], win[2]);
        let h = simple_hash(&shingle);
        for (i, b) in bits.iter_mut().enumerate() {
            if (h >> i) & 1 == 1 {
                *b += 1;
            } else {
                *b -= 1;
            }
        }
    }
    let mut out = 0u64;
    for (i, &b) in bits.iter().enumerate() {
        if b > 0 {
            out |= 1u64 << i;
        }
    }
    out
}

#[derive(Clone)]
struct RobotsRule {
    allow: bool,
    pattern: String,
}

fn parse_robots_rules(txt: &str) -> Vec<RobotsRule> {
    let mut rules = Vec::new();
    let mut active = false;
    for raw in txt.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let low = line.to_lowercase();
        if low.starts_with("user-agent:") {
            let ua = line["user-agent:".len()..].trim().to_lowercase();
            active = ua == "*" || ua == "googlebot";
        } else if active && low.starts_with("disallow:") {
            let pat = line["disallow:".len()..].trim().to_string();
            if !pat.is_empty() {
                rules.push(RobotsRule { allow: false, pattern: pat });
            }
        } else if active && low.starts_with("allow:") {
            let pat = line["allow:".len()..].trim().to_string();
            if !pat.is_empty() {
                rules.push(RobotsRule { allow: true, pattern: pat });
            }
        }
    }
    rules
}

fn is_blocked_by_robots(url_str: &str, rules: &[RobotsRule]) -> bool {
    if rules.is_empty() {
        return false;
    }
    let Ok(u) = Url::parse(url_str) else { return false; };
    let mut target = u.path().to_string();
    if let Some(q) = u.query() {
        target.push('?');
        target.push_str(q);
    }
    let mut best_len = 0usize;
    let mut best_allow = true;
    for r in rules {
        if robots_pattern_matches(&r.pattern, &target) {
            let plen = r.pattern.len();
            if plen > best_len || (plen == best_len && r.allow) {
                best_len = plen;
                best_allow = r.allow;
            }
        }
    }
    !best_allow
}

fn robots_pattern_matches(pattern: &str, path: &str) -> bool {
    let must_end = pattern.ends_with('$');
    let core = if must_end { &pattern[..pattern.len() - 1] } else { pattern };
    let parts: Vec<&str> = core.split('*').filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        return true;
    }
    let mut pos = 0usize;
    for (idx, part) in parts.iter().enumerate() {
        if idx == 0 && !core.starts_with('*') {
            if !path.starts_with(part) {
                return false;
            }
            pos = part.len();
        } else if let Some(found) = path[pos..].find(part) {
            pos += found + part.len();
        } else {
            return false;
        }
    }
    if must_end {
        path.ends_with(parts.last().unwrap())
    } else {
        true
    }
}

fn validate_hreflangs(ok_pages: &[&CrawledPageData], page_by_norm: &HashMap<String, &CrawledPageData>) -> Vec<HreflangIssue> {
    let mut issues = Vec::new();
    for p in ok_pages {
        if p.hreflangs.is_empty() {
            continue;
        }
        let self_norm = norm_url_key(&p.final_url);
        let mut has_self = false;
        for hl in &p.hreflangs {
            let l_low = hl.lang.to_lowercase();
            if l_low.contains('_') || l_low == "en-uk" {
                issues.push(HreflangIssue {
                    url: p.final_url.clone(),
                    lang: hl.lang.clone(),
                    target_url: hl.href.clone(),
                    issue: if l_low == "en-uk" {
                        "Invalid region 'en-uk' (use 'en-gb')".into()
                    } else {
                        "Use hyphen '-' instead of '_' in hreflang".into()
                    },
                });
            }
            let target_norm = norm_url_key(&hl.href);
            if target_norm == self_norm {
                has_self = true;
            } else if let Some(target_page) = page_by_norm.get(&target_norm) {
                let has_return = target_page.hreflangs.iter().any(|back| norm_url_key(&back.href) == self_norm);
                if !has_return {
                    issues.push(HreflangIssue {
                        url: p.final_url.clone(),
                        lang: hl.lang.clone(),
                        target_url: hl.href.clone(),
                        issue: "Missing reciprocal return hreflang tag on target page".into(),
                    });
                }
            }
        }
        if !has_self {
            issues.push(HreflangIssue {
                url: p.final_url.clone(),
                lang: "(self)".into(),
                target_url: p.final_url.clone(),
                issue: "Missing self-referencing hreflang tag".into(),
            });
        }
    }
    issues
}

fn validate_schema_fields(val: &serde_json::Value, out: &mut Vec<String>, seen: &mut HashSet<String>) {
    match val {
        serde_json::Value::Object(map) => {
            if let Some(t) = map.get("@type").and_then(|v| v.as_str()) {
                let req: &[&str] = match t {
                    "Organization" => &["name", "url", "logo"],
                    "LocalBusiness" => &["name", "address"],
                    "Article" | "BlogPosting" | "NewsArticle" => &["headline", "author", "datePublished"],
                    "FAQPage" => &["mainEntity"],
                    "Product" => &["name", "offers"],
                    "BreadcrumbList" => &["itemListElement"],
                    _ => &[],
                };
                let missing: Vec<&str> = req.iter().copied().filter(|k| !map.contains_key(*k)).collect();
                if !missing.is_empty() {
                    let msg = format!("{} missing: {}", t, missing.join(", "));
                    if seen.insert(msg.clone()) && out.len() < 10 {
                        out.push(msg);
                    }
                }
            }
            for (_, v) in map {
                validate_schema_fields(v, out, seen);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                validate_schema_fields(item, out, seen);
            }
        }
        _ => {}
    }
}

fn detect_cannibalization_and_near_dup(ok_pages: &[&CrawledPageData]) -> Vec<CannibalizationIssue> {
    let mut out = Vec::new();
    let stop: HashSet<&'static str> = ["the", "and", "for", "with", "in", "of", "to", "a", "an", "on", "at", "by", "your", "our", "is", "are"].into_iter().collect();
    let mut sigs: Vec<(HashSet<String>, &CrawledPageData)> = Vec::with_capacity(ok_pages.len());

    for p in ok_pages {
        let mut tokens = HashSet::new();
        let h1 = p.h1s.first().map(|s| s.as_str()).unwrap_or("");
        let combined = format!("{} {}", p.title, h1).to_lowercase();
        for w in combined.split(|c: char| !c.is_alphanumeric()) {
            if w.len() >= 3 && !stop.contains(w) {
                tokens.insert(w.to_string());
            }
        }
        sigs.push((tokens, p));
    }

    let limit = sigs.len().min(600);
    for i in 0..limit {
        for j in (i + 1)..limit {
            let (ref ta, pa) = sigs[i];
            let (ref tb, pb) = sigs[j];
            if urls_canonical_equal(&pa.final_url, &pb.final_url) {
                continue;
            }
            // Near-duplicate check via 64-bit SimHash
            if pa.word_count >= 80 && pb.word_count >= 80 && pa.body_hash != pb.body_hash && pa.body_simhash != 0 && pb.body_simhash != 0 {
                let dist = (pa.body_simhash ^ pb.body_simhash).count_ones();
                if dist <= 4 {
                    out.push(CannibalizationIssue {
                        kind: "Near-Duplicate Content".into(),
                        topic_or_similarity: format!("SimHash distance {}/64", dist),
                        page_a: pa.final_url.clone(),
                        title_a: pa.title.clone(),
                        page_b: pb.final_url.clone(),
                        title_b: pb.title.clone(),
                    });
                    if out.len() >= 250 {
                        return out;
                    }
                    continue;
                }
            }
            // Keyword cannibalization check via Title+H1 Jaccard overlap
            if ta.len() >= 3 && tb.len() >= 3 {
                let inter = ta.intersection(tb).count();
                if inter >= 3 {
                    let union = ta.len() + tb.len() - inter;
                    let jaccard = inter as f32 / union.max(1) as f32;
                    if jaccard >= 0.72 {
                        let shared: Vec<String> = ta.intersection(tb).take(5).cloned().collect();
                        out.push(CannibalizationIssue {
                            kind: "Keyword Cannibalization".into(),
                            topic_or_similarity: format!("{:.0}% overlap ({})", jaccard * 100.0, shared.join(", ")),
                            page_a: pa.final_url.clone(),
                            title_a: pa.title.clone(),
                            page_b: pb.final_url.clone(),
                            title_b: pb.title.clone(),
                        });
                        if out.len() >= 250 {
                            return out;
                        }
                    }
                }
            }
        }
    }
    out
}

fn find_interlink_opportunities(ok_pages: &[&CrawledPageData], outlink_sets: &HashMap<String, HashSet<String>>) -> Vec<InterlinkOpportunity> {
    let generic: HashSet<&'static str> = [
        "home", "about", "about us", "contact", "contact us", "blog", "services",
        "privacy policy", "terms of service", "terms", "faq", "faqs", "testimonials", "careers", "career",
    ]
    .into_iter()
    .collect();

    let mut targets: Vec<(String, String, String, String)> = Vec::new();
    for p in ok_pages {
        let is_noindex = p.meta_robots.to_lowercase().contains("noindex") || p.x_robots_tag.to_lowercase().contains("noindex");
        if is_noindex || urls_canonical_equal(&p.final_url, "") {
            continue;
        }
        let raw_phrase = p
            .h1s
            .first()
            .cloned()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| p.title.split(['|', '-', '–', ':']).next().unwrap_or("").trim().to_string());
        let clean = raw_phrase.split_whitespace().collect::<Vec<_>>().join(" ");
        let low = clean.to_lowercase();
        let word_cnt = clean.split_whitespace().count();
        if word_cnt >= 2 && clean.chars().count() >= 10 && clean.chars().count() <= 55 && !generic.contains(low.as_str()) {
            targets.push((norm_url_key(&p.final_url), p.final_url.clone(), clean, low));
        }
    }

    let mut opps = Vec::new();
    let mut seen_pair: HashSet<(String, String)> = HashSet::new();

    for src in ok_pages {
        if src.sentences.is_empty() {
            continue;
        }
        let src_key = norm_url_key(&src.final_url);
        let already_links = outlink_sets.get(&src_key);

        for (t_key, t_url, t_label, t_low) in &targets {
            if t_key == &src_key {
                continue;
            }
            if already_links.map(|s| s.contains(t_key)).unwrap_or(false) {
                continue;
            }
            if !src.body_text_lower.contains(t_low.as_str()) {
                continue;
            }
            if let Some(sent) = src.sentences.iter().find(|s| s.to_lowercase().contains(t_low.as_str())) {
                if seen_pair.insert((src_key.clone(), t_key.clone())) {
                    opps.push(InterlinkOpportunity {
                        source_url: src.final_url.clone(),
                        keyword: t_label.clone(),
                        target_url: t_url.clone(),
                        target_title: t_label.clone(),
                        snippet: sent.clone(),
                    });
                    if opps.len() >= 400 {
                        return opps;
                    }
                }
            }
        }
    }
    opps
}

fn norm_url_key(s: &str) -> String {
    if let Ok(mut u) = Url::parse(s.trim()) {
        u.set_fragment(None);
        let host = u.host_str().unwrap_or("").to_lowercase();
        let host_clean = host.strip_prefix("www.").unwrap_or(&host);
        let mut path = u.path().to_lowercase();
        if path.len() > 1 && path.ends_with('/') {
            path.pop();
        }
        if path.is_empty() {
            path = "/".to_string();
        }
        let query = u.query().map(|q| format!("?{}", q.to_lowercase())).unwrap_or_default();
        format!("{}://{}{}{}", u.scheme().to_lowercase(), host_clean, path, query)
    } else {
        s.trim().to_lowercase()
    }
}

fn is_viewport_ok(vp: Option<&str>) -> bool {
    let Some(raw) = vp else { return false; };
    let low = raw.trim().to_lowercase();
    if low.is_empty() {
        return false;
    }
    if low.contains("user-scalable=no") || low.contains("user-scalable=0") {
        return false;
    }
    if let Some(idx) = low.find("maximum-scale=") {
        let rest = &low[idx + "maximum-scale=".len()..];
        let num_str: String = rest
            .chars()
            .take_while(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        if let Ok(val) = num_str.parse::<f32>() {
            if val <= 1.0 {
                return false;
            }
        }
    }
    true
}

fn is_in_chrome(el: &scraper::ElementRef) -> bool {
    for anc in el.ancestors() {
        if let Some(elem) = anc.value().as_element() {
            if matches!(elem.name(), "nav" | "header" | "footer") {
                return true;
            }
        }
    }
    false
}

fn extract_context_snippet(el: &scraper::ElementRef, fallback: &str) -> String {
    for anc in el.ancestors() {
        if let Some(elem) = anc.value().as_element() {
            if matches!(elem.name(), "p" | "li" | "td" | "blockquote" | "dd" | "figcaption" | "div" | "section" | "article") {
                if let Some(anc_ref) = scraper::ElementRef::wrap(anc) {
                    let raw = anc_ref.text().collect::<Vec<_>>().join(" ");
                    let clean = raw.split_whitespace().collect::<Vec<_>>().join(" ");
                    if clean.chars().count() >= 15 {
                        return truncate(&clean, 320);
                    }
                }
            }
        }
    }
    fallback.to_string()
}

fn extract_org_name(val: &serde_json::Value) -> Option<String> {
    match val {
        serde_json::Value::Object(map) => {
            if let Some(t) = map.get("@type").and_then(|v| v.as_str()) {
                if matches!(t, "Organization" | "LocalBusiness" | "WebSite" | "Corporation") {
                    if let Some(name) = map.get("name").and_then(|v| v.as_str()) {
                        let clean = name.trim();
                        if !clean.is_empty() && clean.chars().count() <= 32 {
                            return Some(clean.to_string());
                        }
                    }
                }
            }
            for (_, v) in map {
                if let Some(found) = extract_org_name(v) {
                    return Some(found);
                }
            }
            None
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                if let Some(found) = extract_org_name(item) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn extract_schema_types(val: &serde_json::Value, out: &mut Vec<String>, seen: &mut HashSet<String>) {
    match val {
        serde_json::Value::Object(map) => {
            if let Some(t) = map.get("@type") {
                match t {
                    serde_json::Value::String(s) => {
                        let clean = s.trim().to_string();
                        if !clean.is_empty() && seen.insert(clean.clone()) {
                            out.push(clean);
                        }
                    }
                    serde_json::Value::Array(arr) => {
                        for item in arr {
                            if let serde_json::Value::String(s) = item {
                                let clean = s.trim().to_string();
                                if !clean.is_empty() && seen.insert(clean.clone()) {
                                    out.push(clean);
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            for (_, v) in map {
                extract_schema_types(v, out, seen);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                extract_schema_types(item, out, seen);
            }
        }
        _ => {}
    }
}

fn urls_canonical_equal(a: &str, b: &str) -> bool {
    let norm = |s: &str| -> String {
        if let Ok(mut u) = Url::parse(s.trim()) {
            u.set_fragment(None);
            let host = u.host_str().unwrap_or("").to_lowercase();
            let path = if u.path().is_empty() { "/".to_string() } else { u.path().to_string() };
            let query = u.query().map(|q| format!("?{}", q)).unwrap_or_default();
            format!("{}://{}{}{}", u.scheme().to_lowercase(), host, path, query)
        } else {
            s.trim().to_string()
        }
    };
    norm(a) == norm(b)
}

fn compute_keywords(pages: &[&CrawledPageData]) -> Vec<KeywordStat> {
    let stopwords: HashSet<&'static str> = [
        "the", "and", "for", "that", "this", "with", "you", "your", "are", "from", "have", "has",
        "was", "were", "will", "can", "all", "not", "but", "our", "more", "about", "into", "than",
        "its", "their", "they", "which", "when", "what", "who", "how", "why", "where", "also",
        "been", "being", "had", "did", "does", "get", "use", "using", "used", "one", "two", "new",
        "home", "page", "menu", "read", "view", "click", "contact", "privacy", "terms",
    ]
    .into_iter()
    .collect();

    let mut counts: HashMap<String, usize> = HashMap::new();
    let mut total_tokens = 0usize;
    for p in pages {
        for w in p.body_text_lower.split_whitespace() {
            total_tokens += 1;
            if w.len() >= 3 && !stopwords.contains(w) && !w.chars().all(|c| c.is_ascii_digit()) {
                *counts.entry(w.to_string()).or_insert(0) += 1;
            }
        }
    }
    let mut vec: Vec<(String, usize)> = counts.into_iter().collect();
    vec.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    vec.into_iter()
        .take(25)
        .map(|(word, count)| KeywordStat {
            word,
            count,
            density_pct: if total_tokens == 0 { 0.0 } else { (count as f32 * 100.0) / total_tokens as f32 },
        })
        .collect()
}

fn is_same_site(u: &str, base_host: &str) -> bool {
    Url::parse(u)
        .ok()
        .and_then(|parsed| {
            parsed.host_str().map(|h| {
                let low = h.to_lowercase();
                low.strip_prefix("www.").unwrap_or(&low) == base_host
            })
        })
        .unwrap_or(false)
}

fn simple_hash(s: &str) -> u64 {
    let mut h: u64 = 14695981039346656037;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

fn csv_esc(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\"").replace(['\r', '\n'], " "))
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut t: String = s.chars().take(max.saturating_sub(3)).collect();
        t.push_str("...");
        t
    }
}

fn wrap_text(s: &str, max_len: usize) -> Vec<String> {
    let mut res = Vec::new();
    let mut cur = String::new();
    for w in s.split_whitespace() {
        if cur.len() + w.len() + 1 > max_len && !cur.is_empty() {
            res.push(cur);
            cur = format!("    {}", w);
        } else {
            if !cur.is_empty() {
                cur.push(' ');
            }
            cur.push_str(w);
        }
    }
    if !cur.is_empty() {
        res.push(cur);
    }
    res
}

fn pdf_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        let c = if ch.is_ascii() { ch } else { '?' };
        match c {
            '\\' => out.push_str("\\\\"),
            '(' => out.push_str("\\("),
            ')' => out.push_str("\\)"),
            _ => out.push(c),
        }
    }
    out
}

fn build_monospace_pdf(lines: &[String]) -> Vec<u8> {
    let chunks: Vec<&[String]> = if lines.is_empty() { vec![&[]] } else { lines.chunks(56).collect() };
    let mut objects = Vec::new();
    let kids: Vec<String> = (0..chunks.len()).map(|i| format!("{} 0 R", 4 + i * 2)).collect();
    objects.push(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n".to_vec());
    objects.push(format!("2 0 obj\n<< /Type /Pages /Kids [{}] /Count {} >>\nendobj\n", kids.join(" "), chunks.len()).into_bytes());
    objects.push(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n".to_vec());

    for (idx, chunk) in chunks.iter().enumerate() {
        let page_id = 4 + idx * 2;
        let content_id = 5 + idx * 2;
        let mut stream = String::from("BT\n/F1 9 Tf\n36 760 Td\n12 TL\n");
        for line in *chunk {
            stream.push_str(&format!("({}) Tj T*\n", pdf_escape(line)));
        }
        stream.push_str("ET\n");
        let sb = stream.as_bytes();
        objects.push(format!("{} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>\nendobj\n", page_id, content_id).into_bytes());
        let mut co = format!("{} 0 obj\n<< /Length {} >>\nstream\n", content_id, sb.len()).into_bytes();
        co.extend_from_slice(sb);
        co.extend_from_slice(b"\nendstream\nendobj\n");
        objects.push(co);
    }

    let mut pdf = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::with_capacity(objects.len());
    for obj in &objects {
        offsets.push(pdf.len());
        pdf.extend_from_slice(obj);
    }
    let xref_start = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
    for off in offsets {
        pdf.extend_from_slice(format!("{:010} 00000 n \n", off).as_bytes());
    }
    pdf.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n", objects.len() + 1, xref_start).as_bytes());
    pdf
}
