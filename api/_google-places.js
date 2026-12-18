// Shared server-side Google Places API client (Places API (New) primary,
// with automatic fallback to Places API (Legacy) if a Google Cloud project
// only has Legacy Places enabled).
//
// Reads process.env.GOOGLE_MAPS_API_KEY (primary) with fallback to
// process.env.GOOGLE_PLACES_API_KEY. Never exposes the key to the browser.
//
// Normalized output matches the { placeId, displayName, formattedAddress, types }
// shape consumed by index.html autocomplete and api/import-url.js Tier 2, and
// returns standard Google Place IDs (ChIJ...) accepted by LiteAPI's
// /data/hotels?placeId=... and POST /hotels/rates { placeId }.

const PLACES_NEW_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_NEW_TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const PLACES_LEGACY_AUTOCOMPLETE_URL = 'https://maps.googleapis.com/maps/api/place/autocomplete/json';
const PLACES_LEGACY_TEXT_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/textsearch/json';

const AUTOCOMPLETE_FIELD_MASK = [
  'suggestions.placePrediction.placeId',
  'suggestions.placePrediction.text.text',
  'suggestions.placePrediction.structuredFormat.mainText.text',
  'suggestions.placePrediction.structuredFormat.secondaryText.text',
  'suggestions.placePrediction.types'
].join(',');

// Text Search Pro fields only (no Enterprise/Atmosphere fields).
const TEXT_SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.types'
].join(',');

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_MAX_ENTRIES = 500;
const AUTOCOMPLETE_TIMEOUT_MS = 2800;
const TEXT_SEARCH_TIMEOUT_MS = 3500;
const RETRY_BACKOFF_MS = 300;
const LEGACY_PREFER_TTL_MS = 15 * 60 * 1000;

const placesCache = new Map();
const inFlight = new Map();
let preferLegacyUntil = 0;

export function _resetPlacesCache() {
  placesCache.clear();
  inFlight.clear();
  preferLegacyUntil = 0;
}

export function _getPlacesCacheSize() {
  return placesCache.size;
}

export function getGoogleMapsApiKey(override) {
  const raw = override !== undefined
    ? override
    : (process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY || '');
  return String(raw || '').trim();
}

function redactKey(str, apiKey) {
  let out = String(str || '');
  if (apiKey) out = out.split(apiKey).join('[REDACTED]');
  out = out.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
  return out;
}

function normalizeLanguage(lang) {
  const cleaned = String(lang || 'en').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.slice(0, 16) || 'en';
}

function clampPageSize(n, fallback = 5) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(20, Math.round(num)));
}

function getCached(key, now = Date.now()) {
  const entry = placesCache.get(key);
  if (!entry) return null;
  if (now - entry.ts >= CACHE_TTL_MS) {
    placesCache.delete(key);
    return null;
  }
  placesCache.delete(key);
  placesCache.set(key, entry);
  return entry.result;
}

function setCached(key, result, now = Date.now()) {
  if (placesCache.has(key)) placesCache.delete(key);
  placesCache.set(key, { ts: now, result });
  while (placesCache.size > CACHE_MAX_ENTRIES) {
    const oldest = placesCache.keys().next().value;
    placesCache.delete(oldest);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, init, fetchImpl, apiKey, timeoutMs, deadline) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remaining = deadline ? (deadline - Date.now()) : timeoutMs;
    if (deadline && remaining < 400) {
      break;
    }
    const perAttemptMs = deadline ? Math.max(400, Math.min(timeoutMs, remaining)) : timeoutMs;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), perAttemptMs);
    let resp = null;
    try {
      const res = await fetchImpl(url, { ...init, signal: ctl.signal });
      if (!res) {
        lastError = { ok: false, status: 502, error: 'Empty upstream response', json: null };
      } else {
        const text = typeof res.text === 'function'
          ? await res.text()
          : JSON.stringify(await res.json());
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        resp = { ok: Boolean(res.ok), status: res.status || (res.ok ? 200 : 500), json, error: null };
      }
    } catch (err) {
      lastError = { ok: false, status: 502, json: null, error: redactKey(String(err), apiKey) };
    } finally {
      clearTimeout(timer);
    }

    if (resp) {
      const isTransient = resp.status === 429 || (resp.status >= 500 && resp.status <= 599);
      if (isTransient && attempt === 0 && (!deadline || (deadline - Date.now()) >= RETRY_BACKOFF_MS + 600)) {
        await sleep(RETRY_BACKOFF_MS);
        continue;
      }
      return resp;
    }

    if (attempt === 0 && (!deadline || (deadline - Date.now()) >= RETRY_BACKOFF_MS + 600)) {
      await sleep(RETRY_BACKOFF_MS);
      continue;
    }
  }
  return lastError || { ok: false, status: 502, json: null, error: 'Upstream request failed' };
}

function shouldFallbackToLegacy(status, json) {
  if (status !== 403) return false;
  const err = json && json.error;
  const msg = String((err && err.message) || '');
  const details = Array.isArray(err && err.details) ? err.details : [];
  const reasons = details.map((d) => String((d && d.reason) || ''));
  if (reasons.includes('API_KEY_HTTP_REFERRER_BLOCKED') || /referer|referrer/i.test(msg)) {
    return false;
  }
  if (reasons.includes('SERVICE_DISABLED') || reasons.includes('API_KEY_SERVICE_BLOCKED')) {
    return true;
  }
  return /places api \(new\)|has not been used|is disabled/i.test(msg);
}

function normalizeAutocompleteNew(json) {
  const suggestions = Array.isArray(json && json.suggestions) ? json.suggestions : [];
  const out = [];
  for (const s of suggestions) {
    const pp = s && s.placePrediction;
    if (!pp || !pp.placeId) continue;
    const sf = pp.structuredFormat || {};
    const fullText = (pp.text && pp.text.text) || '';
    const mainText = (sf.mainText && sf.mainText.text) || '';
    const secondaryText = (sf.secondaryText && sf.secondaryText.text) || '';
    const displayName = mainText || fullText;
    if (!displayName) continue;
    const formattedAddress = secondaryText || (fullText && fullText !== displayName ? fullText : '');
    out.push({
      placeId: String(pp.placeId),
      displayName,
      formattedAddress,
      types: Array.isArray(pp.types) ? pp.types.map(String) : []
    });
  }
  return out;
}

function normalizeAutocompleteLegacy(json) {
  const preds = Array.isArray(json && json.predictions) ? json.predictions : [];
  const out = [];
  for (const p of preds) {
    if (!p || !p.place_id) continue;
    const sf = p.structured_formatting || {};
    const fullText = String(p.description || '');
    const displayName = String(sf.main_text || fullText);
    if (!displayName) continue;
    const secondary = String(sf.secondary_text || '');
    const formattedAddress = secondary || (fullText && fullText !== displayName ? fullText : '');
    out.push({
      placeId: String(p.place_id),
      displayName,
      formattedAddress,
      types: Array.isArray(p.types) ? p.types.map(String) : []
    });
  }
  return out;
}

function normalizeTextSearchNew(json) {
  const places = Array.isArray(json && json.places) ? json.places : [];
  const out = [];
  for (const p of places) {
    if (!p || !p.id) continue;
    const displayName = p.displayName && typeof p.displayName === 'object'
      ? String(p.displayName.text || '')
      : String(p.displayName || '');
    if (!displayName) continue;
    out.push({
      placeId: String(p.id),
      displayName,
      formattedAddress: String(p.formattedAddress || ''),
      types: Array.isArray(p.types) ? p.types.map(String) : []
    });
  }
  return out;
}

function normalizeTextSearchLegacy(json, pageSize) {
  const results = Array.isArray(json && json.results) ? json.results : [];
  const out = [];
  for (const p of results.slice(0, pageSize)) {
    if (!p || !p.place_id || !p.name) continue;
    out.push({
      placeId: String(p.place_id),
      displayName: String(p.name),
      formattedAddress: String(p.formatted_address || ''),
      types: Array.isArray(p.types) ? p.types.map(String) : []
    });
  }
  return out;
}

function extractNewApiError(resp, apiKey) {
  const err = resp.json && resp.json.error;
  const msg = (err && err.message) || resp.error || `HTTP ${resp.status}`;
  return {
    ok: false,
    data: [],
    status: resp.status || 502,
    error: 'google-places-error',
    detail: redactKey(msg, apiKey),
    provider: 'google-places-new'
  };
}

// Global viewport disables Google's default server-IP biasing (Vercel runs in
// iad1 Ashburn, VA, which otherwise surfaces Ashburn roads/bakeries for queries
// like "London" or "Paris").
const GLOBAL_LOCATION_BIAS = {
  rectangle: {
    low: { latitude: -85.0, longitude: -180.0 },
    high: { latitude: 85.0, longitude: 180.0 }
  }
};

const TRAVEL_KEEP_TYPES = new Set([
  'locality', 'sublocality', 'sublocality_level_1', 'neighborhood',
  'administrative_area_level_1', 'administrative_area_level_2', 'country',
  'archipelago', 'natural_feature', 'colloquial_area', 'postal_town',
  'airport', 'international_airport', 'train_station', 'transit_station',
  'hotel', 'lodging', 'resort_hotel', 'motel', 'bed_and_breakfast',
  'extended_stay_hotel', 'guest_house', 'hostel', 'inn', 'campground',
  'cottage', 'cabin', 'farmstay', 'private_guest_room', 'rv_park',
  'tourist_attraction', 'landmark', 'amusement_park', 'national_park',
  'beach', 'ski_resort', 'marina', 'casino'
]);

const NON_TRAVEL_NOISE_TYPES = new Set([
  'route', 'street_address', 'intersection', 'premise', 'subpremise',
  'bakery', 'cafe', 'coffee_shop', 'restaurant', 'fast_food_restaurant',
  'pizza_restaurant', 'bar', 'night_club', 'food_store', 'supermarket',
  'grocery_store', 'convenience_store', 'store', 'shopping_mall',
  'finance', 'bank', 'atm', 'accounting', 'insurance_agency', 'consultant',
  'gas_station', 'car_dealer', 'car_repair', 'gym', 'hospital', 'doctor',
  'dentist', 'pharmacy', 'school', 'real_estate_agency', 'lawyer'
]);

function filterAutocompleteTravelNoise(items) {
  if (!Array.isArray(items) || items.length <= 1) return items || [];
  const kept = items.filter((item) => {
    const types = Array.isArray(item.types) ? item.types : [];
    if (!types.length) return true;
    if (types.some((t) => TRAVEL_KEEP_TYPES.has(t))) return true;
    return !types.some((t) => NON_TRAVEL_NOISE_TYPES.has(t));
  });
  // Only drop noise when at least one travel-relevant prediction remains
  // (keeps full street-address lookups working if the user typed an address).
  return kept.length ? kept : items;
}

function isPreferLegacyActive(fetchImpl) {
  return fetchImpl === globalThis.fetch && preferLegacyUntil > Date.now();
}

function markPreferLegacy(fetchImpl) {
  if (fetchImpl === globalThis.fetch) {
    preferLegacyUntil = Date.now() + LEGACY_PREFER_TTL_MS;
  }
}

async function runLegacyAutocomplete(q, lang, apiKey, fetchImpl, sessionToken, deadline) {
  const qs = new URLSearchParams({ input: q, language: lang, key: apiKey });
  if (sessionToken) qs.set('sessiontoken', sessionToken);
  const leg = await fetchJsonWithRetry(
    `${PLACES_LEGACY_AUTOCOMPLETE_URL}?${qs.toString()}`,
    { method: 'GET', headers: { accept: 'application/json' } },
    fetchImpl,
    apiKey,
    AUTOCOMPLETE_TIMEOUT_MS,
    deadline
  );
  const legStatus = leg.json && leg.json.status;
  if (leg.ok && (legStatus === 'OK' || legStatus === 'ZERO_RESULTS')) {
    return {
      ok: true,
      data: filterAutocompleteTravelNoise(normalizeAutocompleteLegacy(leg.json)),
      status: 200,
      provider: 'google-places-legacy'
    };
  }
  const legMsg = (leg.json && (leg.json.error_message || leg.json.status)) || leg.error || `HTTP ${leg.status}`;
  return {
    ok: false,
    data: [],
    status: leg.status >= 400 ? leg.status : 502,
    error: 'google-places-error',
    detail: redactKey(legMsg, apiKey),
    provider: 'google-places-legacy'
  };
}

async function runAutocompleteUncached(q, lang, apiKey, fetchImpl, sessionToken, deadline) {
  if (isPreferLegacyActive(fetchImpl)) {
    return runLegacyAutocomplete(q, lang, apiKey, fetchImpl, sessionToken, deadline);
  }

  const body = {
    input: q,
    languageCode: lang,
    locationBias: GLOBAL_LOCATION_BIAS
  };
  if (sessionToken) body.sessionToken = sessionToken;

  const resp = await fetchJsonWithRetry(
    PLACES_NEW_AUTOCOMPLETE_URL,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': AUTOCOMPLETE_FIELD_MASK
      },
      body: JSON.stringify(body)
    },
    fetchImpl,
    apiKey,
    AUTOCOMPLETE_TIMEOUT_MS,
    deadline
  );

  if (resp.ok && resp.json && typeof resp.json === 'object') {
    return {
      ok: true,
      data: filterAutocompleteTravelNoise(normalizeAutocompleteNew(resp.json)),
      status: 200,
      provider: 'google-places-new'
    };
  }

  if (shouldFallbackToLegacy(resp.status, resp.json)) {
    const legRes = await runLegacyAutocomplete(q, lang, apiKey, fetchImpl, sessionToken, deadline);
    if (legRes.ok) markPreferLegacy(fetchImpl);
    return legRes;
  }

  return extractNewApiError(resp, apiKey);
}

async function runLegacyTextSearch(q, lang, pageSize, apiKey, fetchImpl, deadline) {
  const qs = new URLSearchParams({ query: q, language: lang, key: apiKey });
  const leg = await fetchJsonWithRetry(
    `${PLACES_LEGACY_TEXT_SEARCH_URL}?${qs.toString()}`,
    { method: 'GET', headers: { accept: 'application/json' } },
    fetchImpl,
    apiKey,
    TEXT_SEARCH_TIMEOUT_MS,
    deadline
  );
  const legStatus = leg.json && leg.json.status;
  if (leg.ok && (legStatus === 'OK' || legStatus === 'ZERO_RESULTS')) {
    return {
      ok: true,
      data: normalizeTextSearchLegacy(leg.json, pageSize),
      status: 200,
      provider: 'google-places-legacy'
    };
  }
  const legMsg = (leg.json && (leg.json.error_message || leg.json.status)) || leg.error || `HTTP ${leg.status}`;
  return {
    ok: false,
    data: [],
    status: leg.status >= 400 ? leg.status : 502,
    error: 'google-places-error',
    detail: redactKey(legMsg, apiKey),
    provider: 'google-places-legacy'
  };
}

async function runTextSearchUncached(q, lang, pageSize, apiKey, fetchImpl, deadline) {
  if (isPreferLegacyActive(fetchImpl)) {
    return runLegacyTextSearch(q, lang, pageSize, apiKey, fetchImpl, deadline);
  }

  const body = { textQuery: q, languageCode: lang, pageSize };

  const resp = await fetchJsonWithRetry(
    PLACES_NEW_TEXT_SEARCH_URL,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': TEXT_SEARCH_FIELD_MASK
      },
      body: JSON.stringify(body)
    },
    fetchImpl,
    apiKey,
    TEXT_SEARCH_TIMEOUT_MS,
    deadline
  );

  if (resp.ok && resp.json && typeof resp.json === 'object') {
    return {
      ok: true,
      data: normalizeTextSearchNew(resp.json),
      status: 200,
      provider: 'google-places-new'
    };
  }

  if (shouldFallbackToLegacy(resp.status, resp.json)) {
    const legRes = await runLegacyTextSearch(q, lang, pageSize, apiKey, fetchImpl, deadline);
    if (legRes.ok) markPreferLegacy(fetchImpl);
    return legRes;
  }

  return extractNewApiError(resp, apiKey);
}

async function executeCached(cacheKey, skipCache, runner) {
  if (!skipCache) {
    const hit = getCached(cacheKey);
    if (hit) return { ...hit, cache: 'HIT' };
  }

  let flight = !skipCache ? inFlight.get(cacheKey) : null;
  let isLeader = false;
  if (!flight) {
    isLeader = true;
    flight = runner();
    if (!skipCache) {
      inFlight.set(cacheKey, flight);
      flight.finally(() => {
        if (inFlight.get(cacheKey) === flight) inFlight.delete(cacheKey);
      });
    }
  }

  const result = await flight;
  if (isLeader && !skipCache && result && result.ok) {
    setCached(cacheKey, result);
  }
  return { ...result, cache: !isLeader && result && result.ok ? 'HIT' : 'MISS' };
}

export async function autocompleteGooglePlaces(textQuery, opts = {}) {
  const q = String(textQuery || '').trim();
  if (!q) return { ok: true, data: [], status: 200, cache: 'BYPASS', provider: 'google-places-new' };

  const apiKey = getGoogleMapsApiKey(opts.apiKey);
  if (!apiKey) {
    return { ok: false, data: [], status: 503, error: 'google-places-unconfigured', cache: 'BYPASS' };
  }

  const lang = normalizeLanguage(opts.language);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const sessionToken = opts.sessionToken ? String(opts.sessionToken).trim().slice(0, 64) : '';
  const skipCache = opts.skipCache !== undefined ? Boolean(opts.skipCache) : Boolean(sessionToken || opts.fetchImpl);
  const deadline = Number(opts.deadline) > 0 ? Number(opts.deadline) : (Date.now() + 6500);
  const cacheKey = `ac|${lang.toLowerCase()}|${q.toLowerCase()}`;

  return executeCached(cacheKey, skipCache, () =>
    runAutocompleteUncached(q, lang, apiKey, fetchImpl, sessionToken, deadline)
  );
}

export async function searchGooglePlaces(textQuery, opts = {}) {
  const q = String(textQuery || '').trim();
  if (!q) return { ok: true, data: [], status: 200, cache: 'BYPASS', provider: 'google-places-new' };

  const apiKey = getGoogleMapsApiKey(opts.apiKey);
  if (!apiKey) {
    return { ok: false, data: [], status: 503, error: 'google-places-unconfigured', cache: 'BYPASS' };
  }

  const lang = normalizeLanguage(opts.language);
  const pageSize = clampPageSize(opts.pageSize, 5);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const skipCache = opts.skipCache !== undefined ? Boolean(opts.skipCache) : Boolean(opts.fetchImpl);
  const deadline = Number(opts.deadline) > 0 ? Number(opts.deadline) : (Date.now() + 7000);
  const cacheKey = `ts|${lang.toLowerCase()}|${pageSize}|${q.toLowerCase()}`;

  return executeCached(cacheKey, skipCache, () =>
    runTextSearchUncached(q, lang, pageSize, apiKey, fetchImpl, deadline)
  );
}
