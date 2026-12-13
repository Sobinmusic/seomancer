export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Target-Status, X-Final-Url, X-TTFB-Ms, X-Content-Length, X-Robots-Tag, X-Redirect-Chain, X-Redirect-Hops'
  );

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
    'User-Agent': 'Mozilla/5.0 (compatible; SEOmancer/1.2; +https://seomancer.vercel.app)',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.5'
  };

  try {
    if (wantHead) {
      let method = 'HEAD';
      let upstream = await fetch(parsed.toString(), {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers
      });
      if (upstream.status === 405 || upstream.status === 501) {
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
      res.setHeader('X-Target-Status', String(upstream.status));
      res.setHeader('X-Final-Url', upstream.url || parsed.toString());
      res.setHeader('X-TTFB-Ms', String(ttfb));
      res.setHeader('X-Robots-Tag', upstream.headers.get('x-robots-tag') || '');
      if (method === 'HEAD') {
        if (headerLen) res.setHeader('X-Content-Length', headerLen);
      } else {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('X-Content-Length', headerLen || String(buf.length));
      }
      return res.status(200).end();
    }

    // Trace redirect chain manually for GET requests (up to 6 hops)
    let currentUrl = parsed.toString();
    const chain = [];
    const visited = new Set([currentUrl]);
    let upstream = null;

    for (let hop = 0; hop < 6; hop++) {
      upstream = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers
      });
      chain.push(`${upstream.status} ${currentUrl}`);

      const isRedirect = upstream.status >= 300 && upstream.status < 400;
      const location = upstream.headers.get('location');
      if (!isRedirect || !location) break;

      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        break;
      }
      if (visited.has(nextUrl)) {
        chain.push(`LOOP ${nextUrl}`);
        break;
      }
      visited.add(nextUrl);
      currentUrl = nextUrl;
    }

    const ttfb = Date.now() - t0;
    const headerLen = upstream.headers.get('content-length');
    const contentType = upstream.headers.get('content-type') || 'text/plain; charset=utf-8';
    const buffer = Buffer.from(await upstream.arrayBuffer());

    res.setHeader('X-Target-Status', String(upstream.status));
    res.setHeader('X-Final-Url', currentUrl);
    res.setHeader('X-TTFB-Ms', String(ttfb));
    res.setHeader('X-Content-Length', headerLen || String(buffer.length));
    res.setHeader('X-Robots-Tag', upstream.headers.get('x-robots-tag') || '');
    res.setHeader('X-Redirect-Hops', String(Math.max(0, chain.length - 1)));
    if (chain.length > 1) {
      res.setHeader('X-Redirect-Chain', JSON.stringify(chain));
    }
    res.setHeader('Content-Type', contentType);

    return res.status(200).send(buffer);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Upstream fetch failed' });
  } finally {
    clearTimeout(timeout);
  }
}
