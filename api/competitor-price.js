// Vercel serverless function — extracts & verifies a competitor hotel's exact
// current bookable room price using self-hosted FastCRW (`api/_crw-fallback.js`),
// multi-currency regex/structured candidate extraction, and TypeSafe Jev
// (`jev-latest` via `POST https://api.typesafe.ai/v1/systemone`).
// Never 500s; never logs or exposes API secrets; strictly conservative on taxes.

import { scrapeCompetitorPage, PRICE_SCRAPE_TIMEOUT_MS } from './_crw-fallback.js';
import {
  extractPriceCandidates,
  classifyPriceWithJev,
  scoreCandidatesDeterministic,
  normalizeCompetitorTotal,
  JEV_TIMEOUT_MS
} from './_price-extractor.js';

export const COMPETITOR_CACHE_TTL_MS = 10 * 60 * 1000;
export const COMPETITOR_CACHE_MAX = 300;
export const COMPETITOR_TOTAL_BUDGET_MS = 5200;

const resultCache = new Map(); // cacheKey -> { t, response }
const inFlightResults = new Map(); // cacheKey -> Promise<response>

function sweepResultCache(now) {
  for (const [k, v] of resultCache) {
    if (!v || now - v.t > COMPETITOR_CACHE_TTL_MS) {
      resultCache.delete(k);
    }
  }
}

function normalizeUrlInput(raw) {
  let s = String(raw || '').trim().replace(/^[<"']+|[>"']+$/g, '').trim();
  if (!s) return '';
  if (/^\/?https?%3a/i.test(s)) {
    try {
      s = decodeURIComponent(s.replace(/^\/+/, ''));
    } catch {
      // keep raw
    }
  }
  try {
    const u = new URL(s);
    if (/(^|\.)cheapgetaway\.com$/i.test(u.hostname)) {
      if (/^\/(?:import(?:\.html)?)?$/i.test(u.pathname)) {
        const inner = u.searchParams.get('url') || u.searchParams.get('u') || '';
        if (inner) return normalizeUrlInput(inner);
      }
      const rest = (u.pathname.replace(/^\/+/, '') + u.search).replace(/^\/+/, '');
      if (rest) return normalizeUrlInput(rest);
      return '';
    }
  } catch {
    // not yet an absolute URL
  }
  s = s.replace(/^\/+/, '');
  if (/^https?:\/+(?=[^/])/i.test(s) && !/^https?:\/\/[^/]/i.test(s)) {
    s = s.replace(/^(https?):\/+/i, '$1://');
  }
  if (!/^https?:\/\//i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(s)) {
    s = 'https://' + s;
  }
  return /^https?:\/\//i.test(s) ? s : '';
}

function computeStayNights(nights, checkin, checkout) {
  const n = Number(nights);
  if (Number.isFinite(n) && n >= 1 && n <= 90) return Math.round(n);
  if (typeof checkin === 'string' && typeof checkout === 'string') {
    const ci = Date.parse(checkin + 'T00:00:00Z');
    const co = Date.parse(checkout + 'T00:00:00Z');
    if (Number.isFinite(ci) && Number.isFinite(co) && co > ci) {
      const diff = Math.round((co - ci) / 86_400_000);
      if (diff >= 1 && diff <= 90) return diff;
    }
  }
  return 1;
}

function buildCacheKey(cleanUrl, checkin, checkout, nights, adults, urlPrice, urlCurrency, urlPriceScope) {
  const hashIdx = cleanUrl.indexOf('#');
  const baseUrl = hashIdx === -1 ? cleanUrl : cleanUrl.slice(0, hashIdx);
  return [
    baseUrl,
    String(checkin || ''),
    String(checkout || ''),
    String(nights),
    String(adults),
    urlPrice != null ? String(urlPrice) : '',
    String(urlCurrency || ''),
    String(urlPriceScope || '')
  ].join('|');
}

function emptyResponse(metaOverrides = {}) {
  return {
    ok: false,
    competitor: null,
    meta: {
      scrapeUsed: false,
      scrapeMs: 0,
      jevUsed: false,
      jevMs: 0,
      candidatesCount: 0,
      reason: 'no-price-found',
      ...metaOverrides
    }
  };
}

/**
 * Core resolver (exported for direct unit testing & simulations). Never throws.
 */
export async function resolveCompetitorPrice(input = {}, deps = {}) {
  const {
    env = process.env,
    fetchImpl = globalThis.fetch,
    scrapeImpl = scrapeCompetitorPage,
    jevImpl = classifyPriceWithJev,
    scrapeTimeoutMs = PRICE_SCRAPE_TIMEOUT_MS,
    jevTimeoutMs = JEV_TIMEOUT_MS,
    bypassCache = false,
    nowFn = Date.now
  } = deps;

  try {
    const cleanUrl = normalizeUrlInput(input.url);
    const hotelName = String(input.hotelName || '').trim();
    const source = String(input.source || '').trim();
    const sourceLabel = String(input.sourceLabel || source || '').trim();
    const checkin = String(input.checkin || '').trim();
    const checkout = String(input.checkout || '').trim();
    const nights = computeStayNights(input.nights, checkin, checkout);
    const adults = Math.max(1, Math.min(20, Math.round(Number(input.adults) || 2)));
    const rawUrlPrice = Number(input.urlPrice);
    const urlPrice = Number.isFinite(rawUrlPrice) && rawUrlPrice > 0 ? rawUrlPrice : null;
    const urlCurrency = String(input.urlCurrency || 'USD').trim().toUpperCase().slice(0, 3) || 'USD';
    const urlPriceScope = String(input.urlPriceScope || '').trim().toLowerCase();

    if (!cleanUrl && urlPrice == null) {
      return emptyResponse({ reason: 'missing-url-and-price' });
    }

    const now = nowFn();
    const cacheKey = buildCacheKey(cleanUrl, checkin, checkout, nights, adults, urlPrice, urlCurrency, urlPriceScope);

    if (!bypassCache && resultCache.has(cacheKey)) {
      const entry = resultCache.get(cacheKey);
      if (entry && now - entry.t <= COMPETITOR_CACHE_TTL_MS) {
        // LRU refresh
        resultCache.delete(cacheKey);
        resultCache.set(cacheKey, entry);
        return {
          ...entry.response,
          meta: {
            ...entry.response.meta,
            cached: true
          }
        };
      }
      resultCache.delete(cacheKey);
    }

    const canDedup = !bypassCache && scrapeImpl === scrapeCompetitorPage && jevImpl === classifyPriceWithJev;
    if (canDedup && inFlightResults.has(cacheKey)) {
      const shared = await inFlightResults.get(cacheKey);
      if (shared && shared.ok) {
        return {
          ...shared,
          meta: {
            ...shared.meta,
            cached: true
          }
        };
      }
      return shared;
    }

    const work = (async () => {
      // Step 1: Scrape live competitor page via FastCRW (when CRW_API_KEY is configured and URL is valid)
      let scrapeUsed = false;
      let scrapeMs = 0;
      let scraped = null;
      const hasCrwKey = Boolean(String(env.CRW_API_KEY || '').trim());

      if (cleanUrl && hasCrwKey) {
        scrapeUsed = true;
        const t0 = nowFn();
        scraped = await scrapeImpl(cleanUrl, {
          timeoutMs: scrapeTimeoutMs,
          env,
          fetchImpl,
          bypassCache,
          nowFn
        }).catch(() => null);
        scrapeMs = scraped && typeof scraped.ms === 'number' ? scraped.ms : Math.max(0, nowFn() - t0);
      }

      // Step 2: Extract structured & textual monetary candidates
      const extracted = extractPriceCandidates({
        url: cleanUrl,
        title: scraped ? scraped.title : '',
        markdown: scraped ? scraped.markdown : '',
        metadata: scraped ? scraped.metadata : null,
        source,
        nights,
        urlPrice,
        urlCurrency,
        urlPriceScope
      });

      const candidates = extracted.candidates || [];
      const taxCandidates = extracted.taxCandidates || [];
      const candidatesCount = candidates.length;

      if (!candidatesCount) {
        return emptyResponse({
          scrapeUsed,
          scrapeMs,
          candidatesCount: 0,
          reason: scrapeUsed && !scraped ? 'scrape-blocked-or-empty' : 'no-price-candidates'
        });
      }

      // Guard: if every candidate is struck-through, refuse immediately
      const hasNonStrike = candidates.some((c) => c && c.signals && !c.signals.isStrike);
      if (!hasNonStrike) {
        return emptyResponse({
          scrapeUsed,
          scrapeMs,
          candidatesCount,
          reason: 'only-strikethrough-prices'
        });
      }

      // Step 3: Classify with TypeSafe Jev (jev-latest) if TYPESAFE_API_KEY is set,
      // else use deterministic high-precision regex scorer.
      let jevUsed = false;
      let jevMs = 0;
      let chosen = null;
      let basis = '';
      let taxAmount = 0;
      let confidence = 0;
      let method = 'regex';

      const typesafeKey = String(env.TYPESAFE_API_KEY || '').trim();
      let jevRejected = false;
      let jevRejectReason = '';

      if (typesafeKey) {
        jevUsed = true;
        const budgetJevTimeout = Math.min(jevTimeoutMs, Math.max(900, COMPETITOR_TOTAL_BUDGET_MS - scrapeMs));
        const jevRes = await jevImpl({
          hotelName,
          sourceLabel,
          checkin,
          checkout,
          nights,
          adults,
          pageTitle: scraped ? scraped.title : '',
          candidates,
          taxCandidates,
          apiKey: typesafeKey,
          fetchImpl,
          timeoutMs: budgetJevTimeout
        }).catch(() => ({ accepted: false, upstreamError: true, reason: 'jev-exception', ms: 0 }));

        jevMs = typeof jevRes.ms === 'number' ? jevRes.ms : 0;

        if (jevRes && jevRes.accepted && jevRes.candidate) {
          chosen = jevRes.candidate;
          basis = jevRes.basis;
          taxAmount = jevRes.taxAmount || 0;
          confidence = jevRes.confidence || 0;
          method = 'jev';
        } else if (jevRes && !jevRes.upstreamError) {
          const urlCandidate = urlPrice != null ? candidates.find((c) => c && c.origin === 'url') : null;
          const multiCandidateWithExplicitUrl = Boolean(urlCandidate && candidates.length > 1);
          if (multiCandidateWithExplicitUrl) {
            // Explicit OTA URL price (e.g. Booking sr_pri_blocks or Expedia top_dp) must not be
            // discarded because a multi-room FastCRW scrape split Jev's choice softmax or had noisy page prices.
            chosen = urlCandidate;
            basis = urlPriceScope === 'per_night' ? 'per_night_excl_tax' : 'total_incl_tax';
            taxAmount = 0;
            confidence = 0.85;
            method = 'url_param';
          } else {
            // Jev evaluated the candidates and explicitly rejected (e.g., low noul, 'none', wrong hotel, unclear)
            // Respect Jev's anti-hallucination veto!
            jevRejected = true;
            jevRejectReason = jevRes.reason || 'jev-rejected';
          }
        }
        // If jevRes.upstreamError === true (HTTP 5xx / timeout / network), fall through to deterministic fallback below.
      }

      if (jevRejected) {
        return emptyResponse({
          scrapeUsed,
          scrapeMs,
          jevUsed,
          jevMs,
          candidatesCount,
          reason: jevRejectReason
        });
      }

      if (!chosen) {
        const det = scoreCandidatesDeterministic({
          candidates,
          taxCandidates,
          nights,
          urlCurrency
        });
        if (!det || !det.accepted || !det.candidate) {
          return emptyResponse({
            scrapeUsed,
            scrapeMs,
            jevUsed,
            jevMs,
            candidatesCount,
            reason: (det && det.reason) || 'deterministic-rejected'
          });
        }
        chosen = det.candidate;
        basis = det.basis;
        taxAmount = det.taxAmount || 0;
        confidence = det.confidence || 0.7;
        method = jevUsed
          ? 'regex_fallback'
          : (chosen.origin === 'url' ? 'url' : 'regex');
      }

      // Step 4: Normalize exact total & per-night (strictly conservative if taxes absent)
      const normalized = normalizeCompetitorTotal({
        amount: chosen.amount,
        currency: chosen.currency,
        basis,
        taxAmount,
        nights
      });

      if (!normalized) {
        return emptyResponse({
          scrapeUsed,
          scrapeMs,
          jevUsed,
          jevMs,
          candidatesCount,
          reason: 'normalization-failed'
        });
      }

      const response = {
        ok: true,
        competitor: {
          total: normalized.total,
          perNight: normalized.perNight,
          currency: normalized.currency,
          basis: normalized.basis,
          taxIncluded: normalized.taxIncluded,
          exact: normalized.exact,
          rawAmount: normalized.rawAmount,
          confidence: Math.round(confidence * 10000) / 10000,
          method
        },
        meta: {
          scrapeUsed,
          scrapeMs,
          jevUsed,
          jevMs,
          candidatesCount,
          reason: 'ok'
        }
      };

      // Store successful verification in 10-min LRU cache
      const doneAt = nowFn();
      sweepResultCache(doneAt);
      while (resultCache.size >= COMPETITOR_CACHE_MAX) {
        const oldest = resultCache.keys().next().value;
        if (oldest === undefined) break;
        resultCache.delete(oldest);
      }
      resultCache.set(cacheKey, { t: doneAt, response });

      return response;
    })();

    if (canDedup) {
      inFlightResults.set(cacheKey, work);
      work.finally(() => {
        if (inFlightResults.get(cacheKey) === work) inFlightResults.delete(cacheKey);
      });
    }

    return await work;
  } catch {
    return emptyResponse({ reason: 'internal-safe-fallback' });
  }
}

export function _resetCompetitorPriceCache() {
  resultCache.clear();
  inFlightResults.clear();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      resolve(req.body);
      return;
    }
    if (typeof req.body === 'string' && req.body) {
      try {
        resolve(JSON.parse(req.body));
      } catch (err) {
        reject(err);
      }
      return;
    }
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      if (!data) { resolve({}); return; }
      try {
        resolve(JSON.parse(data));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.status(200).json(emptyResponse({ reason: 'invalid-json' }));
    return;
  }

  const out = await resolveCompetitorPrice(body || {}, { env: process.env });
  res.status(200).json(out);
}
