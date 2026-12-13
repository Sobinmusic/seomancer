export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'X-Target-Status, X-Final-Url, X-TTFB-Ms, X-Content-Length');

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

  const wantHead = String(req.query.method || 'GET').toUpperCase() === 'HEAD';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  const t0 = Date.now();

  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; SEOmancer/1.1; +https://seomancer.vercel.app)',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.5'
  };

  try {
    let method = wantHead ? 'HEAD' : 'GET';
    let upstream = await fetch(parsed.toString(), {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers
    });

    if (wantHead && (upstream.status === 405 || upstream.status === 501)) {
      method = 'GET';
      upstream = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers
      });
    }

    const ttfb = Date.now() - t0;
    const headerLen = upstream.headers.get('content-length');
    const contentType = upstream.headers.get('content-type') || 'text/plain; charset=utf-8';

    res.setHeader('X-Target-Status', String(upstream.status));
    res.setHeader('X-Final-Url', upstream.url || parsed.toString());
    res.setHeader('X-TTFB-Ms', String(ttfb));
    res.setHeader('Content-Type', contentType);

    if (method === 'HEAD') {
      if (headerLen) res.setHeader('X-Content-Length', headerLen);
      return res.status(200).end();
    }

    // For GET requests, if client asked for HEAD originally (fallback from 405), avoid sending huge binary payloads
    if (wantHead) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('X-Content-Length', headerLen || String(buf.length));
      return res.status(200).end();
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('X-Content-Length', headerLen || String(buffer.length));
    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Upstream fetch failed' });
  } finally {
    clearTimeout(timeout);
  }
}
