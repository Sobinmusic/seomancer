export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'X-Target-Status, X-Final-Url, X-TTFB-Ms');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const targetUrl = req.query.url;
  if (!targetUrl || typeof targetUrl !== 'string') {
    return res.status(400).json({ error: 'Missing url query parameter' });
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'Only http/https URLs are allowed' });
    }
  } catch {
    return res.status(400).json({ error: 'Invalid URL' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  const t0 = Date.now();

  try {
    const upstream = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SEOmancer/1.0; +https://seomancer.vercel.app)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5'
      }
    });

    const ttfb = Date.now() - t0;
    const buffer = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get('content-type') || 'text/plain; charset=utf-8';

    res.setHeader('X-Target-Status', String(upstream.status));
    res.setHeader('X-Final-Url', upstream.url || parsed.toString());
    res.setHeader('X-TTFB-Ms', String(ttfb));
    res.setHeader('Content-Type', contentType);

    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Upstream fetch failed' });
  } finally {
    clearTimeout(timeout);
  }
}
