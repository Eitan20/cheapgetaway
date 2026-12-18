// Vercel serverless function — server-priced homepage "recommended hotels".
//
// Same architecture as zzzello.com's homepage: server-side LiteAPI calls,
// cached at the edge, so every visitor gets an instantly-priced card grid
// instead of a client-side POST /hotels/rates on every page load.
//
// GET /api/recommended -> {
//   luxury: { checkin, checkout, nights, rates: { [hotelId]: { total, ssp, currency } } },
//   weekend: { checkin, checkout, nights, rates: { [hotelId]: { total, ssp, currency } } }
// }
//
// Two independent upstream calls (run in parallel):
//   - luxury: the `luxury` pool (curated high-end hotels, zzzello parity),
//     priced for a 1-night stay exactly 90 days out (UTC-safe).
//   - weekend: the `recommended` + `us` pools, priced for the next Fri->Sun
//     weekend (existing behavior).
// If one call fails, the response still includes the other block (the failed
// key is simply omitted); only a failure of BOTH is a 503.
//
// The upstream request body shape/key order MUST match what index.html's
// (former) client-side fetchHomeRates() sent and what search-results.html /
// hotel-detail.html send — LiteAPI's /hotels/rates response caching is keyed
// off the request body, and differently-shaped/ordered bodies (or different
// endpoints, e.g. aiSearch) can return different/stale rate sets for the same
// hotelIds+dates (see docs/plan.md Phase 7 notes). Never change this shape
// without re-verifying against the live API.
//
// This file is CommonJS (module.exports), not ESM — the repo has no
// package.json, so Vercel's Node runtime treats api/*.js as CommonJS (same
// as api/liteapi.js). The hotel registry lives at api/_homepage-hotels.json
// (not docs/) because .vercelignore excludes the whole docs/ directory from
// deployment; the underscore prefix keeps Vercel from treating the JSON as
// its own function, matching the api/_welcome-email.js convention. A static
// literal require() path is used so Vercel's file tracing bundles it.

const HOTEL_REGISTRY = require('./_homepage-hotels.json');

const LITEAPI_BASE = (process.env.LITEAPI_BASE || 'https://api.liteapi.travel/v3.0').replace(/\/+$/, '');
const CG_STRIKE = 1.02;

function _round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

// Same algorithm as index.html's nextWeekendDates() (UTC-safe: uses Date.UTC
// throughout so the server's local timezone can never shift the result).
function nextWeekendDates() {
  const now = new Date();
  const day = now.getUTCDay(); // 0 = Sun ... 5 = Fri ... 6 = Sat
  let add = (5 - day + 7) % 7;
  if (add === 0) add = 7; // today is Friday -> use next Friday, not today
  const checkinDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add));
  const checkoutDate = new Date(Date.UTC(checkinDate.getUTCFullYear(), checkinDate.getUTCMonth(), checkinDate.getUTCDate() + 2));
  const fmt = (x) => x.toISOString().split('T')[0];
  return { checkin: fmt(checkinDate), checkout: fmt(checkoutDate) };
}

// zzzello parity: luxury pool priced for a 1-night stay exactly 90 days out
// (UTC-safe, same Date.UTC pattern as above).
function luxuryDates() {
  const now = new Date();
  const checkinDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 90));
  const checkoutDate = new Date(Date.UTC(checkinDate.getUTCFullYear(), checkinDate.getUTCMonth(), checkinDate.getUTCDate() + 1));
  const fmt = (x) => x.toISOString().split('T')[0];
  return { checkin: fmt(checkinDate), checkout: fmt(checkoutDate) };
}

// Mirrors cg-rates.js cgBestRateDetailed() + cgRateBreakdown(): picks the cheapest
// positive rate plan and strips included same-currency taxes so homepage cards show
// pre-tax room rates (taxes & fees are shown only on checkout) while preserving
// apples-to-apples pre-tax SSP strikethroughs.
function cgBestRate(rateRow) {
  const roomTypes = (rateRow && rateRow.roomTypes) || [];
  let best = null;
  let bestRawAmt = Infinity;
  roomTypes.forEach((rt) => {
    ((rt && rt.rates) || []).forEach((r) => {
      const rr = r && r.retailRate;
      const totalObj = rr && rr.total && rr.total[0];
      const amt = totalObj ? Number(totalObj.amount) : NaN;
      if (!isNaN(amt) && isFinite(amt) && amt > 0 && amt < bestRawAmt) {
        bestRawAmt = amt;
        const sspObj = rr.suggestedSellingPrice && rr.suggestedSellingPrice[0];
        const sspAmt = sspObj ? Number(sspObj.amount) : NaN;
        const currency = (totalObj && totalObj.currency) || (sspObj && sspObj.currency) || 'USD';
        const curUpper = String(currency).toUpperCase();
        const sspCur = (sspObj && sspObj.currency) ? String(sspObj.currency).toUpperCase() : '';
        const total = _round2(amt);
        const ssp = (!isNaN(sspAmt) && isFinite(sspAmt) && sspAmt > 0 && (!sspCur || sspCur === curUpper))
          ? _round2(sspAmt)
          : null;

        let includedSum = 0;
        const taxes = Array.isArray(rr && rr.taxesAndFees) ? rr.taxesAndFees : [];
        taxes.forEach((t) => {
          if (!t || t.included !== true) return;
          const ta = Number(t.amount);
          if (!isFinite(ta) || ta <= 0) return;
          const tCur = t.currency ? String(t.currency).toUpperCase() : curUpper;
          if (tCur === curUpper) includedSum += ta;
        });
        const includedTaxes = _round2(includedSum);
        const hasIncludedTaxes = includedTaxes > 0 && includedTaxes < total;
        const beforeTax = hasIncludedTaxes ? _round2(total - includedTaxes) : total;
        const hasStrike = Boolean(ssp && ssp > total * CG_STRIKE);
        const sspBeforeTax = hasStrike
          ? (hasIncludedTaxes ? _round2(ssp * (beforeTax / total)) : ssp)
          : null;

        best = {
          total,
          beforeTax,
          ssp,
          sspBeforeTax,
          currency
        };
      }
    });
  });
  return best;
}

function cgNights(checkin, checkout) {
  try {
    const ci = new Date(checkin);
    const co = new Date(checkout);
    const ms = co - ci;
    if (!isFinite(ms)) return 1;
    const nights = Math.round(ms / 86400000);
    return nights > 0 ? nights : 1;
  } catch (e) {
    return 1;
  }
}

const FETCH_TIMEOUT_MS = 8500;
const WARM_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes fresh
const STALE_CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes stale-on-error fallback
const warmCache = new Map(); // dateKey -> { ts, payloadText }
const inFlight = new Map();

function loadWeekendHotelIds() {
  // index.html only renders US_POOL for Deals & Weekend sections (luxury uses LUX_POOL).
  // Querying only `us` cuts the upstream batch from 38 -> 21 hotels (~45% smaller/faster).
  const us = Array.isArray(HOTEL_REGISTRY.us) ? HOTEL_REGISTRY.us : [];
  return Array.from(new Set(us.map((h) => h.id).filter(Boolean)));
}

function loadLuxuryHotelIds() {
  const luxury = Array.isArray(HOTEL_REGISTRY.luxury) ? HOTEL_REGISTRY.luxury : [];
  return Array.from(new Set(luxury.map((h) => h.id).filter(Boolean)));
}

// Fetch + reduce one /hotels/rates block. Returns { checkin, checkout, nights, rates }
// on success, or null on any upstream failure (fetch error, timeout, non-2xx, bad JSON).
async function fetchRatesBlock(apiKey, hotelIds, checkin, checkout) {
  if (!hotelIds.length) return null;

  // Body shape/key order must match the client pages' /hotels/rates calls
  // exactly (see file header comment) — do not reorder or add keys.
  const body = JSON.stringify({
    hotelIds,
    checkin,
    checkout,
    occupancies: [{ adults: 2 }],
    currency: 'USD',
    guestNationality: 'US'
  });

  const base = (process.env.LITEAPI_BASE || LITEAPI_BASE).replace(/\/+$/, '');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  let data;
  try {
    const upstreamRes = await fetch(base + '/hotels/rates', {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
        'accept': 'application/json',
        'content-type': 'application/json'
      },
      body,
      signal: ctl.signal
    });

    if (!upstreamRes.ok) return null;
    data = await upstreamRes.json();
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }

  const rows = (data && data.data) || (Array.isArray(data) ? data : []) || [];
  const rates = {};
  rows.forEach((row) => {
    const hotelId = row && (row.hotelId || row.id);
    if (!hotelId) return;
    const best = cgBestRate(row);
    if (best) rates[hotelId] = best;
  });

  const nights = cgNights(checkin, checkout);
  return { checkin, checkout, nights, rates };
}

module.exports = async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = process.env.LITEAPI_KEY;
  if (!apiKey) {
    res.status(503).json({ error: 'liteapi-unconfigured' });
    return;
  }

  const weekend = nextWeekendDates();
  const luxury = luxuryDates();
  const cacheKey = luxury.checkin + '|' + weekend.checkin;
  const now = Date.now();

  const warm = warmCache.get(cacheKey);
  if (warm && (now - warm.ts) < WARM_CACHE_TTL_MS) {
    res.status(200);
    res.setHeader('content-type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=600, stale-while-revalidate=3600');
    res.setHeader('x-cg-recommended-cache', 'HIT');
    res.send(warm.payloadText);
    return;
  }

  let luxuryIds;
  let weekendIds;
  try {
    luxuryIds = loadLuxuryHotelIds();
    weekendIds = loadWeekendHotelIds();
  } catch (err) {
    res.status(503).json({ error: 'hotel-ids-unavailable', detail: String(err) });
    return;
  }

  if (!luxuryIds.length && !weekendIds.length) {
    res.status(503).json({ error: 'hotel-ids-empty' });
    return;
  }

  let isLeader = false;
  let flight = inFlight.get(cacheKey);
  if (!flight) {
    isLeader = true;
    flight = Promise.all([
      fetchRatesBlock(apiKey, luxuryIds, luxury.checkin, luxury.checkout),
      fetchRatesBlock(apiKey, weekendIds, weekend.checkin, weekend.checkout)
    ]).then(([luxuryBlock, weekendBlock]) => {
      if (!luxuryBlock && !weekendBlock) return null;
      const payload = {};
      if (luxuryBlock) payload.luxury = luxuryBlock;
      if (weekendBlock) payload.weekend = weekendBlock;
      return JSON.stringify(payload);
    });
    inFlight.set(cacheKey, flight);
    flight.finally(() => {
      if (inFlight.get(cacheKey) === flight) inFlight.delete(cacheKey);
    });
  }

  const payloadText = await flight;
  if (!payloadText) {
    if (warm && (Date.now() - warm.ts) < STALE_CACHE_TTL_MS) {
      res.status(200);
      res.setHeader('content-type', 'application/json');
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=600');
      res.setHeader('x-cg-recommended-cache', 'STALE');
      res.send(warm.payloadText);
      return;
    }
    res.status(503).json({ error: 'upstream-error' });
    return;
  }

  if (isLeader) {
    warmCache.set(cacheKey, { ts: Date.now(), payloadText });
    while (warmCache.size > 8) {
      const oldest = warmCache.keys().next().value;
      warmCache.delete(oldest);
    }
  }

  res.status(200);
  res.setHeader('content-type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=600, stale-while-revalidate=3600');
  res.setHeader('x-cg-recommended-cache', isLeader ? 'MISS' : 'HIT');
  res.send(payloadText);
};

module.exports._extractRecommendedRate = cgBestRate;
