// FastCRW (self-hosted) fallback for wrap-URL name misses.
// SPEED RULES: miss-only, short client timeout, no wait-in-queue,
// per-session cap. Fast-fail returns null so the caller keeps the
// URL-parser result. Never logs secrets.

export const CRW_TIMEOUT_MS = 1000; // client abort; Eric: ~1s or less
export const CRW_MAX_INFLIGHT = 2; // if already busy, skip (no queue wait)
export const CRW_SESSION_CAP = 3; // scrapes per search session
export const CRW_DEFAULT_BASE = 'https://crw.srv837509.hstgr.cloud';

let inflight = 0;
const sessionCounts = new Map(); // sessionId -> count
const SESSION_TTL_MS = 30 * 60 * 1000;
let lastSessionSweep = 0;

function sweepSessions(now) {
  if (now - lastSessionSweep < 60_000) return;
  lastSessionSweep = now;
  for (const [k, v] of sessionCounts) {
    if (!v || now - v.t > SESSION_TTL_MS) sessionCounts.delete(k);
  }
}

export function needsScrapeFallback(parsed) {
  if (!parsed) return false;
  // Destination searches and non-hotel domains never need scraping.
  if (parsed.matchType === 'destination' || parsed.matchType === 'non_hotel') return false;
  // Success with a usable hotel name → never scrape on initial parse.
  if (parsed.ok && String(parsed.hotelName || '').trim()) return false;
  // Nameless ID / google-entity / no-hotel: scrape may recover the name.
  if (!parsed.ok) {
    const err = parsed.error || '';
    if (err === 'no-hotel-or-destination' || err === 'google-entity') return true;
    // Keep other hard failures (invalid-url, missing-url, non-hotel-site) off the scraper.
    return false;
  }
  // ok:true but empty hotelName (city-only) — do not scrape; city search is enough.
  return false;
}

export function extractHotelFromCrw(title, markdown, source) {
  let t = String(title || '').trim();
  if (!t && markdown) {
    const h1 = String(markdown).match(/^#\s+(.+)$/m);
    if (h1) t = h1[1].trim();
  }
  if (!t) return null;
  // Bot / challenge / error pages
  if (/bot or not|just a moment|attention required|access denied|captcha|verify you are human|404 not found|page not found|forbidden/i.test(t)) {
    return null;
  }

  let name = t;
  // Booking.com: "Eteoro Suites, Imerovigli (updated prices 2027)"
  name = name.replace(/\s*\((?:updated\s+)?prices?\s*[^)]*\)\s*$/i, '');
  // Strip common OTA / chain suffixes separated by -, –, —, or |
  name = name.replace(/\s*[-–—|]\s*(?:Booking\.com|Hotels\.com|Expedia(?:\.[a-z.]+)?|Agoda(?:\.com)?|Trip\.com|Kayak|Priceline|Tripadvisor|Trivago|Skyscanner|Orbitz|Travelocity|CheapTickets|Hotwire|Hostelworld|Vio\.com|Marriott|Hilton|Hyatt|IHG|Accor|Official\s+(?:Site|Website)|Book\s+Direct|Book\s+Now|Best\s+Price\s+Guarantee).*$/i, '');
  name = name.replace(/:\s*(?:Hotel\s+)?Reviews.*$/i, '');
  name = name.replace(/\s+-\s+(?:Hotel\s+)?Reviews.*$/i, '');
  name = name.replace(/\s*[-–—|]\s*(?:Updated\s+20\d{2}\s+)?Prices?\s*&.*$/i, '');

  let cityName = '';
  // "Name, City" or "Name, City, Region"
  const comma = name.split(',').map((x) => x.trim()).filter(Boolean);
  if (comma.length >= 2 && comma[0].split(/\s+/).length >= 1) {
    // Prefer keeping full hotel name before first comma when second looks like a place.
    const maybeCity = comma[1].replace(/\s*\(.*$/, '').trim();
    if (maybeCity && maybeCity.length <= 40 && !/hotel|suite|resort|inn\b/i.test(maybeCity)) {
      cityName = maybeCity;
      name = comma[0];
    }
  }

  name = name.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 120) return null;
  return { hotelName: name, cityName };
}

function getCrwConfig(env = process.env) {
  const base = String(env.CRW_API_URL || CRW_DEFAULT_BASE).trim().replace(/\/+$/, '');
  const key = String(env.CRW_API_KEY || '').trim();
  return { base, key };
}

/**
 * Try a short CRW scrape. Returns { hotelName, cityName, meta } or null.
 * Never throws. Never waits on a full queue.
 */
export async function tryCrwHotelFallback(pageUrl, opts = {}) {
  const {
    sessionId = '',
    source = '',
    timeoutMs = CRW_TIMEOUT_MS,
    env = process.env,
    fetchImpl = globalThis.fetch
  } = opts;

  const target = String(pageUrl || '').trim();
  if (!/^https?:\/\//i.test(target)) return null;

  const { base, key } = getCrwConfig(env);
  if (!base || !key) return null;

  const now = Date.now();
  sweepSessions(now);

  if (sessionId) {
    const row = sessionCounts.get(sessionId) || { n: 0, t: now };
    if (row.n >= CRW_SESSION_CAP) {
      return null; // over per-session cap → fast-fail
    }
  }

  if (inflight >= CRW_MAX_INFLIGHT) {
    return null; // queue backed up → fast-fail (do not wait)
  }

  inflight += 1;
  if (sessionId) {
    const row = sessionCounts.get(sessionId) || { n: 0, t: now };
    row.n += 1;
    row.t = now;
    sessionCounts.set(sessionId, row);
  }

  const ctl = new AbortController();
  const parsedTimeout = Number(timeoutMs);
  const budget = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.max(10, parsedTimeout) : CRW_TIMEOUT_MS;
  const started = Date.now();
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reject(new Error('crw-timeout'));
    }, budget);
  });
  try {
    const fetchAndReadPromise = Promise.resolve(
      fetchImpl(`${base}/v1/scrape`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          url: target,
          formats: ['markdown'],
          // Bound server work to our client budget; CRW may still pick HTTP tier.
          deadlineMs: Math.max(50, budget - 50)
        }),
        signal: ctl.signal
      })
    ).then(async (res) => {
      if (!res) return { ok: false, json: {} };
      const json = await res.json().catch(() => ({}));
      return { ok: Boolean(res.ok), json };
    });
    // Prevent unhandled rejection if timeout settles before fetch aborts/rejects.
    fetchAndReadPromise.catch(() => {});
    const { ok, json } = await Promise.race([fetchAndReadPromise, timeoutPromise]);
    if (!ok || json.success === false) return null;
    const data = (json && json.data) || json || {};
    const meta = (data && data.metadata) || {};
    const title = (typeof meta.title === 'string' && meta.title) || (typeof data.title === 'string' && data.title) || '';
    const markdown = typeof data.markdown === 'string' ? data.markdown : '';
    const extracted = extractHotelFromCrw(title, markdown, source);
    if (!extracted) return null;
    return {
      ...extracted,
      meta: { ms: Date.now() - started, provider: 'crw' }
    };
  } catch {
    return null; // timeout / network → fast-fail
  } finally {
    if (timer) clearTimeout(timer);
    inflight = Math.max(0, inflight - 1);
  }
}

export const PRICE_SCRAPE_TIMEOUT_MS = 4800;
export const PRICE_SCRAPE_MAX_INFLIGHT = 4;
export const PRICE_SCRAPE_CACHE_TTL_MS = 10 * 60 * 1000;
export const PRICE_SCRAPE_CACHE_MAX = 300;

let priceInflight = 0;
const priceScrapeCache = new Map(); // cacheKey -> { t, value: { title, markdown, metadata } }
const priceScrapeInFlight = new Map(); // cacheKey -> Promise<result|null>

const BOT_WALL_TITLE_RE = /bot or not|just a moment|attention required|access denied|captcha|verify you are human|enable javascript|pardon our interruption|perimeterx|datadome|robot check|are you a robot|human verification|403 forbidden|404 not found|page not found|forbidden/i;
const BOT_WALL_HARD_BODY_RE = /bot or not|just a moment|attention required|access denied|verify you are human|please verify you are a human|enable javascript|pardon our interruption|perimeterx|datadome|robot check|are you a robot|press\s*(?:&|and)\s*hold|checking your browser|cloudflare ray id/i;
const BOT_WALL_CAPTCHA_RE = /\bcaptcha\b/i;

function normalizeScrapeCacheKey(pageUrl) {
  const s = String(pageUrl || '').trim();
  const hashIdx = s.indexOf('#');
  return hashIdx === -1 ? s : s.slice(0, hashIdx);
}

function sweepPriceCache(now) {
  for (const [k, v] of priceScrapeCache) {
    if (!v || now - v.t > PRICE_SCRAPE_CACHE_TTL_MS) {
      priceScrapeCache.delete(k);
    }
  }
}

export function isBotWallPage(title, markdown) {
  const t = String(title || '').trim();
  if (t && BOT_WALL_TITLE_RE.test(t)) return true;

  const md = String(markdown || '').trim();
  if (!md) return false;

  // Check prominent opening region (or entire body for short challenge pages).
  const head = md.slice(0, 1600);
  if (BOT_WALL_HARD_BODY_RE.test(head)) return true;
  if (md.length <= 2400 && BOT_WALL_HARD_BODY_RE.test(md)) return true;

  // Reject CAPTCHA interstitials while ignoring standard "protected by reCAPTCHA" footers on full pages.
  const strippedHead = head.replace(/(?:this\s+site\s+is\s+)?protected\s+by\s+recaptcha/gi, '');
  if (BOT_WALL_CAPTCHA_RE.test(strippedHead)) return true;
  if (md.length <= 1800) {
    const strippedAll = md.replace(/(?:this\s+site\s+is\s+)?protected\s+by\s+recaptcha/gi, '');
    if (BOT_WALL_CAPTCHA_RE.test(strippedAll)) return true;
  }

  return false;
}

/**
 * Scrape a competitor hotel page via self-hosted FastCRW for price extraction.
 * Uses separate concurrency & 10-min LRU cache from miss-only name fallback.
 * Returns { title, markdown, metadata, ms, cached } or null. Never throws.
 */
export async function scrapeCompetitorPage(pageUrl, opts = {}) {
  const {
    timeoutMs = PRICE_SCRAPE_TIMEOUT_MS,
    env = process.env,
    fetchImpl = globalThis.fetch,
    bypassCache = false,
    nowFn = Date.now
  } = opts;

  const target = String(pageUrl || '').trim();
  if (!/^https?:\/\//i.test(target)) return null;

  const now = nowFn();
  const cacheKey = normalizeScrapeCacheKey(target);

  if (!bypassCache && priceScrapeCache.has(cacheKey)) {
    const entry = priceScrapeCache.get(cacheKey);
    if (entry && now - entry.t <= PRICE_SCRAPE_CACHE_TTL_MS) {
      // LRU refresh
      priceScrapeCache.delete(cacheKey);
      priceScrapeCache.set(cacheKey, entry);
      return {
        title: entry.value.title,
        markdown: entry.value.markdown,
        metadata: entry.value.metadata,
        ms: 0,
        cached: true
      };
    }
    priceScrapeCache.delete(cacheKey);
  }

  if (!bypassCache && priceScrapeInFlight.has(cacheKey)) {
    const shared = await priceScrapeInFlight.get(cacheKey);
    return shared ? { ...shared, cached: true } : null;
  }

  const { base, key } = getCrwConfig(env);
  if (!base || !key) return null;

  if (priceInflight >= PRICE_SCRAPE_MAX_INFLIGHT) {
    return null; // queue full → fast-fail
  }

  const runScrape = async () => {
    priceInflight += 1;

    const ctl = new AbortController();
    const parsedTimeout = Number(timeoutMs);
    const budget = Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? Math.max(10, parsedTimeout)
      : PRICE_SCRAPE_TIMEOUT_MS;
    const started = nowFn();
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        ctl.abort();
        reject(new Error('crw-price-timeout'));
      }, budget);
    });

    try {
      const fetchAndReadPromise = Promise.resolve(
        fetchImpl(`${base}/v1/scrape`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            url: target,
            formats: ['markdown'],
            deadlineMs: Math.max(400, budget - 150)
          }),
          signal: ctl.signal
        })
      ).then(async (res) => {
        if (!res) return { ok: false, json: {} };
        const json = await res.json().catch(() => ({}));
        return { ok: Boolean(res.ok), json };
      });
      // Prevent unhandled rejection if timeout settles before fetch aborts/rejects.
      fetchAndReadPromise.catch(() => {});
      const { ok, json } = await Promise.race([fetchAndReadPromise, timeoutPromise]);
      if (!ok || json.success === false) return null;

      const data = (json && json.data) || json || {};
      const metadata = (data && data.metadata && typeof data.metadata === 'object') ? data.metadata : {};
      const title = (typeof metadata.title === 'string' && metadata.title) || (typeof data.title === 'string' && data.title) || '';
      const markdown = typeof data.markdown === 'string' ? data.markdown : '';

      if (isBotWallPage(title, markdown)) return null;
      if (!title.trim() && !markdown.trim() && Object.keys(metadata).length === 0) return null;

      const value = { title, markdown, metadata };
      const doneAt = nowFn();
      sweepPriceCache(doneAt);
      while (priceScrapeCache.size >= PRICE_SCRAPE_CACHE_MAX) {
        const oldest = priceScrapeCache.keys().next().value;
        if (oldest === undefined) break;
        priceScrapeCache.delete(oldest);
      }
      priceScrapeCache.set(cacheKey, { t: doneAt, value });

      return {
        title,
        markdown,
        metadata,
        ms: Math.max(0, doneAt - started),
        cached: false
      };
    } catch {
      return null; // timeout / network / parse error → fast-fail
    } finally {
      if (timer) clearTimeout(timer);
      priceInflight = Math.max(0, priceInflight - 1);
    }
  };

  const flight = runScrape();
  if (!bypassCache) {
    priceScrapeInFlight.set(cacheKey, flight);
    flight.finally(() => {
      if (priceScrapeInFlight.get(cacheKey) === flight) priceScrapeInFlight.delete(cacheKey);
    });
  }
  return await flight;
}

/** Test seam */
export function _resetPriceScrapeState() {
  priceInflight = 0;
  priceScrapeCache.clear();
  priceScrapeInFlight.clear();
}

/** Test seam */
export function _resetCrwFallbackState() {
  inflight = 0;
  sessionCounts.clear();
  lastSessionSweep = 0;
  _resetPriceScrapeState();
}
