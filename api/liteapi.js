// Vercel serverless function — proxies liteAPI calls so the API key stays server-side.
// Forwards /api/liteapi/<path>?<query> -> https://api.liteapi.travel/v3.0/<path>?<query>
// Injects X-API-Key from process.env.LITEAPI_KEY. There is no fallback key —
// if the env var is unset, the proxy responds with a clean 503 instead of
// forwarding requests upstream with a dead/leaked key.
//
// This is a flat file (not a [...path].js catch-all) because Vercel's static
// build (framework: null) does not reliably route nested catch-all paths
// (e.g. /api/liteapi/data/hotel) to the function — those 404 before the
// handler ever runs. A rewrite in vercel.json sends
// /api/liteapi/:path* -> /api/liteapi?path=:path* so this single flat
// function always gets invoked, with the original nested path available via
// req.query.path.

import placesHandler from './places.js';

const LITEAPI_BASE = 'https://api.liteapi.travel/v3.0';
// Booking-flow endpoints live on a different host. prebook/book/bookings must
// be routed here; everything else (data/*, hotels/*) stays on LITEAPI_BASE.
const LITEAPI_BOOK_BASE = 'https://book.liteapi.travel/v3.0';
const ALLOWED_METHODS = ['GET', 'POST', 'PUT'];

const RATES_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RATES_CACHE_MAX_ENTRIES = 400;
const READ_CACHE_MAX_ENTRIES = 500;
const DEFAULT_RATES_TIMEOUT_SEC = 8;
const RETRY_RATES_TIMEOUT_SEC = 10;
const RETRY_BACKOFF_MS = 250;
const TOTAL_RATES_BUDGET_MS = 8500; // safe under Vercel Hobby 10s default
const MIN_RETRY_BUDGET_MS = 1800;
const BOOKING_FETCH_TIMEOUT_MS = 25000; // generous so real payments/bookings never abort mid-commit
const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;

// In-memory LRU rate cache & in-flight deduplication strictly for POST hotels/rates.
// NEVER used for prebook, book, bookings, or any other endpoint.
const ratesCache = new Map();
const inFlightRates = new Map();

// Separate warm-lambda LRU cache & in-flight deduplication strictly for
// read-only static/semi-static data endpoints (NEVER booking/payment paths).
const readCache = new Map();
const inFlightRead = new Map();

export function _resetRatesCache() {
  ratesCache.clear();
  inFlightRates.clear();
  readCache.clear();
  inFlightRead.clear();
}

export function _getRatesCacheSize() {
  return ratesCache.size;
}

// Paths (relative to /v3.0/) that must be sent to the booking host.
function isBookingPath(path) {
  return /^(rates\/prebook|rates\/book|bookings)/.test(path);
}

function canonicalizeValue(val) {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      const v = canonicalizeValue(val[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return val;
}

export function _canonicalRatesKey(body, queryString = '') {
  const src = body && typeof body === 'object' ? body : {};
  const norm = {};

  if (Array.isArray(src.hotelIds)) {
    norm.hotelIds = src.hotelIds.map((id) => String(id).trim()).filter(Boolean).sort();
  }
  if (src.checkin != null) norm.checkin = String(src.checkin).trim();
  if (src.checkout != null) norm.checkout = String(src.checkout).trim();
  if (Array.isArray(src.occupancies)) {
    norm.occupancies = src.occupancies.map((occ) => {
      if (!occ || typeof occ !== 'object') return canonicalizeValue(occ);
      const o = {};
      for (const k of Object.keys(occ).sort()) {
        if (k === 'adults') {
          o.adults = Number(occ.adults) || 0;
        } else if (k === 'children' && Array.isArray(occ.children)) {
          if (occ.children.length) o.children = [...occ.children].map(Number).sort((a, b) => a - b);
        } else {
          const v = canonicalizeValue(occ[k]);
          if (v !== undefined) o[k] = v;
        }
      }
      return o;
    });
  }
  if (typeof src.currency === 'string' && src.currency.trim()) {
    norm.currency = src.currency.trim().toUpperCase();
  }
  if (typeof src.guestNationality === 'string' && src.guestNationality.trim()) {
    norm.guestNationality = src.guestNationality.trim().toUpperCase();
  }
  norm.roomMapping = Boolean(src.roomMapping);
  norm.includeHotelData = Boolean(src.includeHotelData);
  if (typeof src.aiSearch === 'string' && src.aiSearch.trim()) {
    norm.aiSearch = src.aiSearch.trim();
  }
  if (src.placeId != null && String(src.placeId).trim()) {
    norm.placeId = String(src.placeId).trim();
  }
  if (typeof src.cityName === 'string' && src.cityName.trim()) {
    norm.cityName = src.cityName.trim();
  }
  if (typeof src.countryCode === 'string' && src.countryCode.trim()) {
    norm.countryCode = src.countryCode.trim().toUpperCase();
  }
  if (typeof src.hotelName === 'string' && src.hotelName.trim()) {
    norm.hotelName = src.hotelName.trim();
  }
  if (src.boardType != null && String(src.boardType).trim()) {
    norm.boardType = String(src.boardType).trim();
  }
  if (Array.isArray(src.facilities) && src.facilities.length) {
    norm.facilities = src.facilities.map(String).sort();
  }
  if (Array.isArray(src.hotelTypeIds) && src.hotelTypeIds.length) {
    norm.hotelTypeIds = src.hotelTypeIds.map(String).sort();
  }
  if (src.limit != null) norm.limit = Number(src.limit);
  if (src.maxRatesPerHotel != null) norm.maxRatesPerHotel = Number(src.maxRatesPerHotel);

  // Preserve any other filter fields except timeout & skipCache so unrelated
  // requests never collide in cache.
  const handled = new Set([
    'hotelIds', 'checkin', 'checkout', 'occupancies', 'currency', 'guestNationality',
    'roomMapping', 'includeHotelData', 'aiSearch', 'placeId', 'cityName', 'countryCode',
    'hotelName', 'boardType', 'facilities', 'hotelTypeIds', 'limit', 'maxRatesPerHotel',
    'timeout', 'skipCache'
  ]);
  for (const k of Object.keys(src).sort()) {
    if (handled.has(k)) continue;
    const v = canonicalizeValue(src[k]);
    if (v !== undefined) norm[k] = v;
  }

  if (queryString) norm._qs = queryString;
  return JSON.stringify(norm);
}

function getCachedRates(key, now = Date.now()) {
  const entry = ratesCache.get(key);
  if (!entry) return null;
  if (now - entry.ts >= RATES_CACHE_TTL_MS) {
    ratesCache.delete(key);
    return null;
  }
  // Refresh LRU order
  ratesCache.delete(key);
  ratesCache.set(key, entry);
  return entry;
}

function setCachedRates(key, status, text, now = Date.now()) {
  if (ratesCache.has(key)) ratesCache.delete(key);
  ratesCache.set(key, { ts: now, status, text });
  while (ratesCache.size > RATES_CACHE_MAX_ENTRIES) {
    const oldestKey = ratesCache.keys().next().value;
    ratesCache.delete(oldestKey);
  }
}

function hasValidRates(status, json) {
  return (
    status === 200 &&
    json !== null &&
    typeof json === 'object' &&
    Array.isArray(json.data) &&
    json.data.length > 0 &&
    json.data.some((h) => h && Array.isArray(h.roomTypes) && h.roomTypes.length > 0)
  );
}

function is2001Error(json) {
  return Boolean(json && json.error && Number(json.error.code) === 2001);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getReadCachePolicy(method, upstreamPath) {
  if (isBookingPath(upstreamPath)) return null;
  if (method === 'GET') {
    if (upstreamPath === 'data/facilities' || upstreamPath === 'data/hotelTypes') {
      return {
        ttlMs: 6 * 60 * 60 * 1000,
        cacheControl: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
        timeoutMs: 6000
      };
    }
    if (upstreamPath === 'data/hotel' || upstreamPath === 'data/reviews') {
      return {
        ttlMs: 30 * 60 * 1000,
        cacheControl: 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
        timeoutMs: 7000
      };
    }
    if (upstreamPath === 'data/hotels') {
      return {
        ttlMs: 15 * 60 * 1000,
        cacheControl: 'public, max-age=60, s-maxage=1800, stale-while-revalidate=86400',
        timeoutMs: 6500
      };
    }
    if (upstreamPath === 'data/hotel/ask') {
      return {
        ttlMs: 30 * 60 * 1000,
        cacheControl: 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
        timeoutMs: 7500
      };
    }
  }
  if (method === 'POST' && upstreamPath === 'data/hotel/highlights') {
    return {
      ttlMs: 30 * 60 * 1000,
      cacheControl: 'private, max-age=300',
      timeoutMs: 7000
    };
  }
  return null;
}

function getCachedRead(key, now = Date.now()) {
  const entry = readCache.get(key);
  if (!entry) return null;
  if (now - entry.ts >= entry.ttlMs) {
    readCache.delete(key);
    return null;
  }
  readCache.delete(key);
  readCache.set(key, entry);
  return entry;
}

function setCachedRead(key, status, text, ttlMs, now = Date.now()) {
  if (readCache.has(key)) readCache.delete(key);
  readCache.set(key, { ts: now, ttlMs, status, text });
  while (readCache.size > READ_CACHE_MAX_ENTRIES) {
    const oldestKey = readCache.keys().next().value;
    readCache.delete(oldestKey);
  }
}

function isCacheableReadPayload(status, text) {
  if (status !== 200 || !text) return false;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return false;
    if (parsed.error) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchTextWithTimeout(url, init, timeoutMs) {
  const ctl = new AbortController();
  const budget = Math.max(500, Number(timeoutMs) || DEFAULT_UPSTREAM_TIMEOUT_MS);
  const timer = setTimeout(() => ctl.abort(), budget);
  try {
    const upstreamRes = await fetch(url, { ...init, signal: ctl.signal });
    const text = await upstreamRes.text();
    return { status: upstreamRes.status, text, networkError: null, timedOut: false };
  } catch (err) {
    const timedOut = Boolean(ctl.signal.aborted || (err && err.name === 'AbortError'));
    return { status: 502, text: '', networkError: err, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

async function tryFetchRatesOnce(upstreamUrl, upstreamHeaders, payloadObj, timeoutMs) {
  const res = await fetchTextWithTimeout(
    upstreamUrl,
    {
      method: 'POST',
      headers: { ...upstreamHeaders, 'content-type': 'application/json' },
      body: JSON.stringify(payloadObj)
    },
    timeoutMs
  );
  let json = null;
  if (res.text) {
    try { json = JSON.parse(res.text); } catch { json = null; }
  }
  return { status: res.status, text: res.text, json, networkError: res.networkError, timedOut: res.timedOut };
}

async function executeRatesWithStabilization(upstreamUrl, upstreamHeaders, outgoingBody) {
  const deadline = Date.now() + TOTAL_RATES_BUDGET_MS;
  const hasHotelIds = Array.isArray(outgoingBody.hotelIds) && outgoingBody.hotelIds.length > 0;
  let fallbackTried = false;

  const firstBudget = Math.max(1500, deadline - Date.now());
  let attempt = await tryFetchRatesOnce(upstreamUrl, upstreamHeaders, outgoingBody, firstBudget);

  if (hasValidRates(attempt.status, attempt.json)) {
    return { status: attempt.status, text: attempt.text, cacheable: true, cacheHeader: 'MISS', fallbackBody: null, fallbackTried };
  }

  if (hasHotelIds) {
    const isTransient = Boolean(attempt.networkError) || attempt.status === 429 || (attempt.status >= 500 && attempt.status <= 599);

    if (isTransient && !attempt.timedOut && (deadline - Date.now()) >= RETRY_BACKOFF_MS + MIN_RETRY_BUDGET_MS) {
      await sleep(RETRY_BACKOFF_MS);
      const retryBudget = deadline - Date.now();
      if (retryBudget >= MIN_RETRY_BUDGET_MS) {
        const retryBody = {
          ...outgoingBody,
          timeout: Math.max(RETRY_RATES_TIMEOUT_SEC, Number(outgoingBody.timeout) || 0)
        };
        const retried = await tryFetchRatesOnce(upstreamUrl, upstreamHeaders, retryBody, retryBudget);
        if (hasValidRates(retried.status, retried.json)) {
          return { status: retried.status, text: retried.text, cacheable: true, cacheHeader: 'MISS', fallbackBody: null, fallbackTried };
        }
        if (!retried.networkError || attempt.networkError) {
          attempt = retried;
        }
      }
    }

    const got2001 = is2001Error(attempt.json);
    const gotEmptyOk = attempt.status === 200 && !hasValidRates(attempt.status, attempt.json);
    const remaining = deadline - Date.now();

    if ((outgoingBody.roomMapping === true || outgoingBody.includeHotelData === true) && (got2001 || gotEmptyOk) && remaining >= MIN_RETRY_BUDGET_MS) {
      fallbackTried = true;
      const fallbackBody = {
        ...outgoingBody,
        timeout: Math.max(RETRY_RATES_TIMEOUT_SEC, Number(outgoingBody.timeout) || 0)
      };
      delete fallbackBody.roomMapping;
      delete fallbackBody.includeHotelData;
      const fb = await tryFetchRatesOnce(upstreamUrl, upstreamHeaders, fallbackBody, remaining);
      if (hasValidRates(fb.status, fb.json)) {
        return { status: fb.status, text: fb.text, cacheable: true, cacheHeader: 'FALLBACK', fallbackBody, fallbackTried };
      }
      if (!fb.networkError) {
        attempt = fb;
      }
    } else if (!outgoingBody.roomMapping && !outgoingBody.includeHotelData && (got2001 || gotEmptyOk) && Number(outgoingBody.timeout) < RETRY_RATES_TIMEOUT_SEC && remaining >= MIN_RETRY_BUDGET_MS) {
      const retryBody = { ...outgoingBody, timeout: RETRY_RATES_TIMEOUT_SEC };
      const retried = await tryFetchRatesOnce(upstreamUrl, upstreamHeaders, retryBody, remaining);
      if (hasValidRates(retried.status, retried.json)) {
        return { status: retried.status, text: retried.text, cacheable: true, cacheHeader: 'MISS', fallbackBody: null, fallbackTried };
      }
      if (!retried.networkError) {
        attempt = retried;
      }
    }
  }

  if (attempt.networkError) {
    return {
      status: 502,
      text: JSON.stringify({ error: 'Upstream fetch failed', detail: String(attempt.networkError) }),
      cacheable: false,
      cacheHeader: 'MISS',
      fallbackBody: null,
      fallbackTried
    };
  }

  return { status: attempt.status, text: attempt.text, cacheable: false, cacheHeader: 'MISS', fallbackBody: null, fallbackTried };
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();

  if (!ALLOWED_METHODS.includes(method)) {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawPath = req.query.path;
  // Vercel's rewrite destination "?path=:path*" may deliver the forwarded
  // segments as a string (possibly with internal slashes or commas) or as
  // an array depending on how the path was captured. Normalize both.
  let pathSegments;
  if (Array.isArray(rawPath)) {
    pathSegments = rawPath;
  } else if (rawPath) {
    pathSegments = String(rawPath).split(',');
  } else {
    pathSegments = [];
  }
  // Segments may themselves contain slashes (e.g. a single element
  // "data/hotel"); split those too so we always re-encode per-segment.
  const upstreamPath = pathSegments
    .flatMap((seg) => String(seg).split('/'))
    .filter((seg) => seg.length)
    .map(encodeURIComponent)
    .join('/');

  // Build the upstream query string from req.query, dropping the injected
  // "path" param but preserving every other original query param.
  const upstreamParams = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key === 'path') continue;
    if (Array.isArray(value)) {
      for (const v of value) upstreamParams.append(key, v);
    } else if (value !== undefined) {
      upstreamParams.append(key, value);
    }
  }
  const queryString = upstreamParams.toString() ? '?' + upstreamParams.toString() : '';

  // LiteAPI's /data/places wrapper has been removed in favor of our own Google
  // Places API (/api/places using GOOGLE_MAPS_API_KEY). Never forward any
  // data/places request to api.liteapi.travel. Serve GET data/places directly
  // through placesHandler so cached clients stay seamless; reject other
  // data/places/* subpaths with 410 Gone.
  if (upstreamPath === 'data/places' || upstreamPath.startsWith('data/places/')) {
    if (method === 'GET' && upstreamPath === 'data/places') {
      await placesHandler(req, res);
      return;
    }
    res.status(410);
    res.setHeader('content-type', 'application/json');
    res.send(JSON.stringify({
      error: 'liteapi-places-removed',
      message: 'LiteAPI /data/places has been removed. Use /api/places instead.'
    }));
    return;
  }

  const apiKey = process.env.LITEAPI_KEY;

  // Meta path: report which key environment is active WITHOUT ever calling
  // upstream or leaking the key itself. Used by the client to pick the
  // Payment SDK publicKey ('live' vs 'sandbox').
  if (upstreamPath === '__env') {
    res.status(200);
    res.setHeader('content-type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    res.send(JSON.stringify({ env: apiKey ? (apiKey.startsWith('sand_') ? 'sandbox' : 'live') : 'unconfigured' }));
    return;
  }

  if (!apiKey) {
    res.status(503);
    res.setHeader('content-type', 'application/json');
    res.send(JSON.stringify({ error: 'liteapi-unconfigured' }));
    return;
  }

  const bookingPath = isBookingPath(upstreamPath);
  const base = bookingPath ? LITEAPI_BOOK_BASE : LITEAPI_BASE;
  const upstreamUrl = base + '/' + upstreamPath + queryString;

  const upstreamHeaders = {
    'X-API-Key': apiKey,
    'accept': 'application/json'
  };

  let bodyText = '';
  if (method === 'POST' || method === 'PUT') {
    if (typeof req.body === 'string') {
      bodyText = req.body;
    } else if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
      bodyText = JSON.stringify(req.body);
    } else if (typeof req.on === 'function') {
      bodyText = await readRawBody(req);
    }
  }

  // Stabilize POST /hotels/rates ONLY (never prebook/book/bookings or other endpoints).
  if (method === 'POST' && upstreamPath === 'hotels/rates' && bodyText) {
    let parsedBody = null;
    try {
      const candidate = JSON.parse(bodyText);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedBody = candidate;
      }
    } catch {
      parsedBody = null;
    }

    if (parsedBody) {
      const skipCache = parsedBody.skipCache === true;
      const outgoingBody = { ...parsedBody };
      delete outgoingBody.skipCache;
      if (outgoingBody.timeout == null) {
        outgoingBody.timeout = DEFAULT_RATES_TIMEOUT_SEC;
      }

      const cacheKey = _canonicalRatesKey(outgoingBody, queryString);

      if (!skipCache) {
        const cached = getCachedRates(cacheKey);
        if (cached) {
          res.status(cached.status);
          res.setHeader('content-type', 'application/json');
          res.setHeader('Cache-Control', 'private, no-cache');
          res.setHeader('x-cg-rates-cache', 'HIT');
          res.send(cached.text);
          return;
        }
      }

      let isLeader = false;
      let flight = !skipCache ? inFlightRates.get(cacheKey) : null;
      if (!flight) {
        isLeader = true;
        flight = executeRatesWithStabilization(upstreamUrl, upstreamHeaders, outgoingBody);
        if (!skipCache) {
          inFlightRates.set(cacheKey, flight);
          flight.finally(() => {
            if (inFlightRates.get(cacheKey) === flight) {
              inFlightRates.delete(cacheKey);
            }
          });
        }
      }

      const result = await flight;
      if (isLeader && !skipCache && result.cacheable) {
        setCachedRates(cacheKey, result.status, result.text);
        if (result.fallbackBody) {
          const fbKey = _canonicalRatesKey(result.fallbackBody, queryString);
          if (fbKey !== cacheKey && !getCachedRates(fbKey)) {
            setCachedRates(fbKey, result.status, result.text);
          }
        }
      }

      const headerVal = (!isLeader && result.cacheable) ? 'HIT' : result.cacheHeader;
      res.status(result.status);
      res.setHeader('content-type', 'application/json');
      res.setHeader('Cache-Control', 'private, no-cache');
      res.setHeader('x-cg-rates-cache', headerVal);
      if (result.fallbackTried) {
        res.setHeader('x-cg-rates-fallback-tried', '1');
      }
      res.send(result.text);
      return;
    }
  }

  const init = {
    method,
    headers: upstreamHeaders
  };

  if ((method === 'POST' || method === 'PUT') && bodyText) {
    init.body = bodyText;
    upstreamHeaders['content-type'] = 'application/json';
  }

  // Read-only static/semi-static endpoints: warm-lambda LRU + in-flight dedup + CDN Cache-Control.
  const readPolicy = getReadCachePolicy(method, upstreamPath);
  if (readPolicy) {
    const readKey = method + '|' + upstreamPath + queryString + (bodyText ? '|' + bodyText : '');
    const cached = getCachedRead(readKey);
    if (cached) {
      res.status(cached.status);
      res.setHeader('content-type', 'application/json');
      res.setHeader('Cache-Control', readPolicy.cacheControl);
      res.setHeader('x-cg-data-cache', 'HIT');
      res.send(cached.text);
      return;
    }

    let isLeader = false;
    let flight = inFlightRead.get(readKey);
    if (!flight) {
      isLeader = true;
      flight = fetchTextWithTimeout(upstreamUrl, init, readPolicy.timeoutMs);
      inFlightRead.set(readKey, flight);
      flight.finally(() => {
        if (inFlightRead.get(readKey) === flight) inFlightRead.delete(readKey);
      });
    }

    const result = await flight;
    if (result.networkError) {
      res.status(502).json({ error: 'Upstream fetch failed', detail: String(result.networkError) });
      return;
    }

    const cacheable = isCacheableReadPayload(result.status, result.text);
    if (isLeader && cacheable) {
      setCachedRead(readKey, result.status, result.text, readPolicy.ttlMs);
    }

    res.status(result.status);
    res.setHeader('content-type', 'application/json');
    res.setHeader('Cache-Control', cacheable ? readPolicy.cacheControl : 'no-store');
    res.setHeader('x-cg-data-cache', (!isLeader && cacheable) ? 'HIT' : 'MISS');
    res.send(result.text);
    return;
  }

  // Uncached pass-through (incl. booking/payment endpoints on book.liteapi.travel).
  const timeoutMs = bookingPath ? BOOKING_FETCH_TIMEOUT_MS : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const result = await fetchTextWithTimeout(upstreamUrl, init, timeoutMs);
  if (result.networkError) {
    res.status(502).json({ error: 'Upstream fetch failed', detail: String(result.networkError) });
    return;
  }

  res.status(result.status);
  res.setHeader('content-type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.send(result.text);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
