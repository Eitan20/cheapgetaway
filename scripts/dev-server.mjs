// Minimal local dev server for testing the static site + real Vercel API
// handlers + zero-404 URL-wrap fallback routing. No dependencies.
//
//   node scripts/dev-server.mjs                 (PORT env overrides, default 8940)
//   CG_LIVE_PROXY=1 node scripts/dev-server.mjs (proxies LiteAPI via live site when LITEAPI_KEY is unset)
//
// - Static files are served from the repo root with clean-URL resolution
//   (`/checkout` -> checkout.html), mirroring Vercel's `cleanUrls`.
// - `/api/liteapi/...` dispatches to api/liteapi.js (or proxies live when
//   LITEAPI_KEY is unset and CG_LIVE_PROXY=1).
// - `/api/import-url` dispatches to api/import-url.js (with LITEAPI_BASE support).
// - Any non-asset route that does not match a static file falls back to
//   `import.html` with HTTP 200, mirroring the zero-404 URL-wrap fallback.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, normalize, extname, resolve } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8940);
const LIVE_PROXY = process.env.CG_LIVE_PROXY === '1';
const LIVE_LITEAPI_BASE = (process.env.LITEAPI_BASE || 'https://www.cheapgetaway.com/api/liteapi').replace(/\/+$/, '');

const HAS_REAL_LITEAPI_KEY = Boolean(process.env.LITEAPI_KEY);

// Allow api/import-url.js to resolve hotels through the live proxy when testing
// locally without a LITEAPI_KEY in env.
if (LIVE_PROXY && !HAS_REAL_LITEAPI_KEY) {
  if (!process.env.LITEAPI_BASE) process.env.LITEAPI_BASE = LIVE_LITEAPI_BASE;
  process.env.LITEAPI_KEY = 'proxy';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const { default: liteapiHandler } = await import(pathToFileURL(join(ROOT, 'api', 'liteapi.js')).href);
const { default: placesHandler } = await import(pathToFileURL(join(ROOT, 'api', 'places.js')).href);
const { default: importUrlHandler } = await import(pathToFileURL(join(ROOT, 'api', 'import-url.js')).href);
const { default: bookingEmailHandler } = await import(pathToFileURL(join(ROOT, 'api', 'booking-email.js')).href);
const { default: recommendedHandler } = await import(pathToFileURL(join(ROOT, 'api', 'recommended.js')).href);
const { default: searchIntentHandler } = await import(pathToFileURL(join(ROOT, 'api', 'search-intent.js')).href);
const { buildEdgeStayMeta, injectStayMetaHtml } = await import(pathToFileURL(join(ROOT, 'workers', 'cheapgetaway-expedia-import.mjs')).href);

let competitorPriceHandler = null;
async function getCompetitorPriceHandler() {
  if (competitorPriceHandler) return competitorPriceHandler;
  const mod = await import(pathToFileURL(join(ROOT, 'api', 'competitor-price.js')).href);
  competitorPriceHandler = mod.default;
  return competitorPriceHandler;
}

function makeRes(res) {
  const api = {
    status(code) { res.statusCode = code; return api; },
    setHeader(k, v) { res.setHeader(k, v); return api; },
    json(obj) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); return api; },
    send(body) { res.end(typeof body === 'string' ? body : Buffer.from(body || '')); return api; }
  };
  return api;
}

function readRawBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function proxyLiveLiteapi(req, res, rest, search) {
  const method = (req.method || 'GET').toUpperCase();
  const target = `${LIVE_LITEAPI_BASE}/${rest}${search || ''}`;
  const headers = { accept: 'application/json' };
  const init = { method, headers };
  if (method === 'POST' || method === 'PUT') {
    const raw = await readRawBody(req);
    if (raw.length) {
      init.body = raw;
      headers['content-type'] = req.headers['content-type'] || 'application/json';
    }
  }
  try {
    const upstream = await fetch(target, init);
    const body = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = upstream.status;
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json');
    res.end(body);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'live-proxy-failed', detail: String(err) }));
  }
}

function safeDecodePath(p) {
  try { return decodeURIComponent(p); } catch { return p; }
}

const server = createServer(async (req, res) => {
  const rawReqUrl = req.url || '/';
  const safeReqUrl = rawReqUrl.startsWith('//') ? '/' + rawReqUrl.replace(/^\/+/, '') : rawReqUrl;
  let url;
  try {
    url = new URL(safeReqUrl, `http://localhost:${PORT}`);
  } catch {
    const buf = await readFile(join(ROOT, 'import.html'));
    res.statusCode = 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(buf);
    return;
  }
  const pathname = safeDecodePath(url.pathname);

  // API proxy: emulate vercel.json rewrite /api/liteapi/:path* -> ?path=:path*
  if (pathname === '/api/liteapi' || pathname.startsWith('/api/liteapi/')) {
    const rest = pathname === '/api/liteapi' ? '' : pathname.slice('/api/liteapi/'.length);
    if (!HAS_REAL_LITEAPI_KEY && LIVE_PROXY) {
      await proxyLiveLiteapi(req, res, rest, url.search);
      return;
    }
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    query.path = rest;
    req.query = query;
    try { await liteapiHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/places -> Google Places autocomplete/text search (GOOGLE_MAPS_API_KEY).
  if (pathname === '/api/places') {
    const hasGoogleKey = Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY);
    if (!hasGoogleKey && LIVE_PROXY) {
      try {
        const upstream = await fetch(`https://www.cheapgetaway.com/api/places${url.search || ''}`, {
          headers: { accept: 'application/json' }
        });
        const body = Buffer.from(await upstream.arrayBuffer());
        res.statusCode = upstream.status;
        res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json');
        res.end(body);
      } catch (err) {
        res.statusCode = 502;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ data: [], error: 'live-proxy-failed', detail: String(err) }));
      }
      return;
    }
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    req.query = query;
    try { await placesHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ data: [], error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/import-url -> real exported handler in api/import-url.js
  if (pathname === '/api/import-url') {
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    req.query = query;
    try { await importUrlHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/booking-email -> real exported handler (Node req/res, no rewrite needed).
  if (pathname === '/api/booking-email') {
    try { await bookingEmailHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/recommended -> real exported handler (Node req/res, no rewrite needed).
  if (pathname === '/api/recommended') {
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    req.query = query;
    try { await recommendedHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/search-intent -> Jev classification (TYPESAFE_API_KEY).
  if (pathname === '/api/search-intent') {
    try { await searchIntentHandler(req, makeRes(res)); }
    catch (err) { res.statusCode = 500; res.end(JSON.stringify({ error: 'handler threw', detail: String(err) })); }
    return;
  }

  // /api/competitor-price -> FastCRW + Regex/Jev competitor price verification.
  if (pathname === '/api/competitor-price') {
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = v;
    req.query = query;
    try {
      const handler = await getCompetitorPriceHandler();
      await handler(req, makeRes(res));
    } catch (err) {
      const missing = err && (err.code === 'ERR_MODULE_NOT_FOUND' || err.code === 'ENOENT');
      res.statusCode = missing ? 503 : 500;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ error: missing ? 'competitor-price-unavailable' : 'handler threw', detail: String(err) }));
    }
    return;
  }

  // Unknown /api/* routes should return JSON 404 rather than HTML.
  if (pathname.startsWith('/api/')) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'api-route-not-found' }));
    return;
  }

  // Static files with clean-URL resolution (prevent serving /api, /scripts, /tests, /.git).
  let rel = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  if (rel === '/' || rel === '\\') rel = '/index.html';
  const blockedPrefix = /^\/(?:\.git|scripts|tests|workers|docs|api)(?:\/|$)/i.test(rel);
  if (!blockedPrefix) {
    const candidates = extname(rel) ? [rel] : [rel + '.html', join(rel, 'index.html')];
    for (const c of candidates) {
      const abs = resolve(ROOT, '.' + (c.startsWith('/') ? c : '/' + c));
      if (!abs.startsWith(resolve(ROOT))) continue;
      try {
        const buf = await readFile(abs);
        const ext = extname(c);
        res.statusCode = 200;
        res.setHeader('content-type', MIME[ext] || 'application/octet-stream');
        if (ext === '.html') {
          const edgeMeta = buildEdgeStayMeta(url);
          if (edgeMeta) {
            res.end(injectStayMetaHtml(buf.toString('utf8'), edgeMeta));
            return;
          }
        }
        res.end(buf);
        return;
      } catch { /* try next */ }
    }
  }

  // Missing local binary/script assets return 404 cleanly instead of HTML.
  const isMissingAsset =
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/_vercel/') ||
    /^\/[^/]+\.(?:png|jpe?g|webp|gif|svg|ico|css|js|mjs|woff2?|map|json|xml|txt)$/i.test(pathname);
  if (isMissingAsset) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end('Not found');
    return;
  }

  // Zero-404 URL-wrap fallback: serve import.html (HTTP 200) for all wrapped URLs
  // (e.g. /https://www.booking.com/..., /trip.com/...) and unknown page paths.
  try {
    const html = await readFile(join(ROOT, 'import.html'), 'utf8');
    const edgeMeta = buildEdgeStayMeta(url);
    res.statusCode = 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(edgeMeta ? injectStayMetaHtml(html, edgeMeta) : html);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end('Unable to load import.html');
  }
});

server.listen(PORT, () => {
  const mode = !HAS_REAL_LITEAPI_KEY && LIVE_PROXY ? ` (live LiteAPI proxy -> ${LIVE_LITEAPI_BASE})` : '';
  console.log(`dev-server on http://localhost:${PORT}${mode}`);
});
