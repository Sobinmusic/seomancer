# SEOmancer (Frontend-Only Edition)

A 100% client-side, zero-backend Technical SEO Auditor with a retro 1-bit (`#000000` / `#FFFFFF`) Macintosh & terminal aesthetic. Built to run directly in the browser and deploy statically on **Vercel** via **GitHub**.

## Features
- **Zero Backend**: All crawling, HTML/XML parsing (`DOMParser`), scoring, exports, and history run locally in your browser.
- **CORS Fetcher + Proxy Fallback**: Attempts direct `fetch()` first and falls back to public CORS proxies (or a custom proxy URL) when target sites block cross-origin requests.
- **Full SEO Audit**:
  - Title & Meta Description (presence, length, duplicates)
  - H1–H6 Hierarchy (missing H1, multiple H1s, skipped levels)
  - Image Alt Text & Payload Checks
  - Broken Internal & External Links
  - Canonical, Meta Robots, `robots.txt`, and `sitemap.xml` (including `<sitemapindex>`)
  - Open Graph & Twitter Card tags
  - JSON-LD / Schema syntax validation
  - Page Weight, Response Latency, Render-Blocking `<head>` Scripts/CSS
  - Mobile Viewport, HTTPS, Word Count & Keyword Density
- **Mana Score (0–100)** + 5-category breakdown (`Technical`, `On-Page`, `Content`, `Links`, `Performance`).
- **Exports**: Client-side **CSV**, **Markdown**, and **PDF** downloads.
- **History & Compare**: Saved in `localStorage` with a side-by-side Compare Two Audits view.
- **Bulk URL Queue** & **8-bit Web Audio Beeps** (with mute toggle).

## Deploy to Vercel via GitHub
1. Push the `seomancer-web` folder to a GitHub repository:
   ```bash
   cd seomancer-web
   git init
   git add .
   git commit -m "Initial SEOmancer static web app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. Go to [vercel.com/new](https://vercel.com/new), import your GitHub repository, leave **Framework Preset** as `Other` (no build command needed), and click **Deploy**.
