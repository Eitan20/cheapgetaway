// Vercel serverless function — classifies a hotel search query with Jev
// (TypeSafe System One) so rates can use LiteAPI hotelName vs place/aiSearch.
// Server-only: uses process.env.TYPESAFE_API_KEY. Never expose the key to
// the browser. On missing key or upstream failure, returns a safe place
// fallback so search-results never 500s.

const TYPESAFE_URL = 'https://api.typesafe.ai/v1/systemone';
const MODEL = 'jev-latest';
const HOTEL_SUFFIX_RE = /\b(hotel|hotels|inn|resort|resorts|suites?|motel|lodge|hostel|apartment|apartments|bnb|b&b)\b/i;
const VIBE_HINT_RE = /\b(cheap|budget|luxury|boutique|romantic|family|pet|pets|pool|beach|spa|near|under|best|top|quiet|modern|historic|adults?|all[- ]inclusive|view|views|rooftop|breakfast|free|parking|wifi|walkable|cozy|aesthetic|vibe|staycation|weekend|getaway|deals?|with|for)\b/i;
const INTENT_TIMEOUT_MS = 1500;
const INTENT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const INTENT_CACHE_MAX = 1000;

const intentCache = new Map();
const inFlightIntent = new Map();

export function _resetSearchIntentCache() {
  intentCache.clear();
  inFlightIntent.clear();
}

// Light city → ISO-2 country map for LiteAPI hotelName searches (rates/data
// require countryCode / cityName / placeId / latlng / hotelIds — not bare city).
const CITY_TO_COUNTRY = {
  london: 'GB', manchester: 'GB', edinburgh: 'GB', birmingham: 'GB', liverpool: 'GB', glasgow: 'GB', bristol: 'GB',
  paris: 'FR', lyon: 'FR', marseille: 'FR', nice: 'FR',
  'new york': 'US', nyc: 'US', 'new york city': 'US', 'los angeles': 'US', la: 'US', 'las vegas': 'US', vegas: 'US',
  miami: 'US', 'miami beach': 'US', chicago: 'US', 'san francisco': 'US', boston: 'US', seattle: 'US',
  washington: 'US', 'washington dc': 'US', dc: 'US', orlando: 'US', dallas: 'US', houston: 'US', atlanta: 'US',
  denver: 'US', phoenix: 'US', 'san diego': 'US', austin: 'US', nashville: 'US', 'new orleans': 'US', honolulu: 'US',
  rome: 'IT', milan: 'IT', florence: 'IT', venice: 'IT', naples: 'IT',
  barcelona: 'ES', madrid: 'ES', seville: 'ES', valencia: 'ES', ibiza: 'ES',
  berlin: 'DE', munich: 'DE', hamburg: 'DE', frankfurt: 'DE',
  amsterdam: 'NL', rotterdam: 'NL',
  dubai: 'AE', 'abu dhabi': 'AE',
  tokyo: 'JP', osaka: 'JP', kyoto: 'JP',
  sydney: 'AU', melbourne: 'AU', brisbane: 'AU',
  toronto: 'CA', vancouver: 'CA', montreal: 'CA',
  singapore: 'SG', 'hong kong': 'HK', bangkok: 'TH', phuket: 'TH', bali: 'ID', istanbul: 'TR',
  vienna: 'AT', prague: 'CZ', lisbon: 'PT', dublin: 'IE', brussels: 'BE',
  zurich: 'CH', geneva: 'CH', copenhagen: 'DK', stockholm: 'SE', oslo: 'NO', helsinki: 'FI',
  athens: 'GR', santorini: 'GR', mykonos: 'GR', budapest: 'HU', warsaw: 'PL',
  mexico: 'MX', 'mexico city': 'MX', cancun: 'MX', tulum: 'MX',
  'rio de janeiro': 'BR', 'sao paulo': 'BR', 'buenos aires': 'AR',
  seoul: 'KR', taipei: 'TW', 'cape town': 'ZA', marrakech: 'MA', reykjavik: 'IS', doha: 'QA', auckland: 'NZ'
};

const KNOWN_REGION_TOKENS = new Set([
  'uk', 'united kingdom', 'england', 'scotland', 'wales', 'usa', 'us', 'united states', 'united states of america',
  'france', 'italy', 'spain', 'germany', 'netherlands', 'uae', 'united arab emirates', 'japan', 'australia',
  'canada', 'singapore', 'thailand', 'indonesia', 'turkey', 'austria', 'czechia', 'czech republic', 'portugal',
  'ireland', 'belgium', 'switzerland', 'denmark', 'sweden', 'norway', 'finland', 'greece', 'hungary', 'poland',
  'mexico', 'brazil', 'argentina', 'south korea', 'taiwan', 'south africa', 'morocco', 'iceland', 'qatar', 'new zealand',
  'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'de', 'fl', 'ga', 'hi', 'id', 'il', 'in', 'ia', 'ks', 'ky', 'la', 'me',
  'md', 'ma', 'mi', 'mn', 'ms', 'mo', 'mt', 'ne', 'nv', 'nh', 'nj', 'nm', 'ny', 'nc', 'nd', 'oh', 'ok', 'or', 'pa',
  'ri', 'sc', 'sd', 'tn', 'tx', 'ut', 'vt', 'va', 'wa', 'wv', 'wi', 'wy', 'dc',
  'nevada', 'california', 'florida', 'new york', 'texas', 'illinois', 'massachusetts', 'washington', 'arizona', 'hawaii', 'louisiana', 'tennessee', 'georgia', 'colorado'
]);

function firstParam(val) {
  if (Array.isArray(val)) return String(val[0] || '');
  return val == null ? '' : String(val);
}

function fastPathPlaceCheck(q) {
  if (!q || HOTEL_SUFFIX_RE.test(q) || VIBE_HINT_RE.test(q)) return null;
  const cleaned = String(q).trim().toLowerCase().replace(/\s+/g, ' ');
  if (CITY_TO_COUNTRY[cleaned]) {
    return { intent: 'place', confidence: 0.99, raw: { fastPath: 'known-city' } };
  }
  if (cleaned.includes(',')) {
    const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.length <= 3 && CITY_TO_COUNTRY[parts[0]]) {
      const restOk = parts.slice(1).every((p) => KNOWN_REGION_TOKENS.has(p));
      if (restOk) {
        return { intent: 'place', confidence: 0.99, raw: { fastPath: 'known-city-region' } };
      }
    }
  }
  return null;
}

function getCachedIntent(key, now = Date.now()) {
  const entry = intentCache.get(key);
  if (!entry) return null;
  if (now - entry.ts >= INTENT_CACHE_TTL_MS) {
    intentCache.delete(key);
    return null;
  }
  intentCache.delete(key);
  intentCache.set(key, entry);
  return entry.value;
}

function setCachedIntent(key, value, now = Date.now()) {
  if (intentCache.has(key)) intentCache.delete(key);
  intentCache.set(key, { ts: now, value });
  while (intentCache.size > INTENT_CACHE_MAX) {
    const oldest = intentCache.keys().next().value;
    intentCache.delete(oldest);
  }
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'POST' && method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let q = '';
  if (method === 'GET') {
    const query = req.query || {};
    q = (firstParam(query.q) || firstParam(query.query)).trim();
    if (!q && typeof req.url === 'string' && req.url.includes('?')) {
      try {
        const parsedUrl = new URL(req.url, 'http://localhost');
        q = (parsedUrl.searchParams.get('q') || parsedUrl.searchParams.get('query') || '').trim();
      } catch {
        // keep empty
      }
    }
  } else {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(placeFallback('invalid-json'));
      return;
    }
    q = typeof body.q === 'string' ? body.q.trim() : '';
  }

  if (!q) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(placeFallback('empty-q'));
    return;
  }

  const cdnCacheHeader = method === 'GET'
    ? 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800'
    : 'no-store';

  const fast = fastPathPlaceCheck(q);
  if (fast) {
    res.setHeader('Cache-Control', cdnCacheHeader);
    res.setHeader('x-cg-intent-cache', 'FASTPATH');
    res.status(200).json(fast);
    return;
  }

  const cacheKey = q.toLowerCase().replace(/\s+/g, ' ');
  const cached = getCachedIntent(cacheKey);
  if (cached) {
    res.setHeader('Cache-Control', cdnCacheHeader);
    res.setHeader('x-cg-intent-cache', 'HIT');
    res.status(200).json(cached);
    return;
  }

  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(placeFallback('typesafe-unconfigured'));
    return;
  }

  let isLeader = false;
  let flight = inFlightIntent.get(cacheKey);
  if (!flight) {
    isLeader = true;
    flight = classifyWithJev(q, apiKey)
      .then((value) => ({ ok: true, value }))
      .catch((err) => ({
        ok: false,
        reason: (err && err.name === 'AbortError') ? 'jev-timeout' : 'jev-failed'
      }));
    inFlightIntent.set(cacheKey, flight);
    flight.finally(() => {
      if (inFlightIntent.get(cacheKey) === flight) inFlightIntent.delete(cacheKey);
    });
  }

  const outcome = await flight;
  if (!outcome.ok) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('x-cg-intent-cache', 'MISS');
    res.status(200).json(placeFallback(outcome.reason));
    return;
  }

  if (isLeader) {
    setCachedIntent(cacheKey, outcome.value);
  }

  res.setHeader('Cache-Control', cdnCacheHeader);
  res.setHeader('x-cg-intent-cache', isLeader ? 'MISS' : 'HIT');
  res.status(200).json(outcome.value);
}

async function classifyWithJev(q, apiKey) {
  const payload = {
    model: MODEL,
    state: { query: q },
    questions: {
      intent: {
        type: 'choice',
        instructions:
          'Classify what a hotel-booking search box query most likely means. Prefer hotel_name when the user names a specific property (brand or independent), even if a city follows the name. Prefer place for cities, neighborhoods, airports, landmarks, or regions alone. Prefer ai_vibe for style, amenities, mood, or open-ended wish lists without a specific property name.',
        criteria: {
          hotel_name:
            'The query names a specific hotel or property (e.g. "L\'oscar London", "Hilton Paris Opera", "The Ritz").',
          place:
            'The query is a destination: city, neighborhood, airport, landmark, or region (e.g. "Paris", "Soho NYC", "JFK", "Tuscany").',
          ai_vibe:
            'The query describes vibe, style, amenities, or constraints without naming one property (e.g. "romantic boutique hotel", "pet friendly near beach", "under $150 with pool").'
        }
      }
    }
  };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), INTENT_TIMEOUT_MS);
  let data;
  try {
    const upstream = await fetch(TYPESAFE_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(payload),
      signal: ctl.signal
    });

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      throw new Error('typesafe ' + upstream.status + (detail ? ': ' + detail.slice(0, 200) : ''));
    }

    data = await upstream.json();
  } finally {
    clearTimeout(timer);
  }

  const answer = data && data.answers && data.answers.intent;
  const intent = (answer && answer.choice) || 'place';
  const confidence = typeof (answer && answer.confidence) === 'number' ? answer.confidence : 0;
  const probabilities = (answer && answer.probabilities) || undefined;

  const out = {
    intent: normalizeIntent(intent),
    confidence,
    raw: {
      choice: intent,
      probabilities
    }
  };

  if (out.intent === 'hotel_name') {
    const parts = splitHotelAndCity(q);
    out.hotelName = parts.hotelName;
    if (parts.cityHint) out.cityHint = parts.cityHint;
    const country = countryFromCity(parts.cityHint) || countryFromQuery(q);
    if (country) out.countryHint = country;
  }

  return out;
}

function normalizeIntent(intent) {
  if (intent === 'hotel_name' || intent === 'place' || intent === 'ai_vibe') return intent;
  return 'place';
}

function placeFallback(reason) {
  return {
    intent: 'place',
    confidence: 0,
    raw: { fallback: reason }
  };
}


function countryFromCity(city) {
  if (!city) return '';
  const key = String(city).trim().toLowerCase().replace(/\s+/g, ' ');
  if (CITY_TO_COUNTRY[key]) return CITY_TO_COUNTRY[key];
  // "London, UK" / "Paris, France" — use the city token before comma
  const beforeComma = key.split(',')[0].trim();
  if (beforeComma && CITY_TO_COUNTRY[beforeComma]) return CITY_TO_COUNTRY[beforeComma];
  return '';
}

function countryFromQuery(q) {
  const padded = ' ' + String(q || '').toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() + ' ';
  const keys = Object.keys(CITY_TO_COUNTRY).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (padded.includes(' ' + key + ' ')) return CITY_TO_COUNTRY[key];
  }
  if (/\bunited kingdom\b|\bengland\b|\buk\b/.test(padded)) return 'GB';
  if (/\bunited states\b|\busa\b/.test(padded)) return 'US';
  if (/\bfrance\b/.test(padded)) return 'FR';
  if (/\bitaly\b/.test(padded)) return 'IT';
  if (/\bspain\b/.test(padded)) return 'ES';
  if (/\bgermany\b/.test(padded)) return 'DE';
  return '';
}

// Light heuristic only — Jev does not return free-text slots. "L'oscar London"
// -> hotelName "L'oscar", cityHint "London". Single-token or hotel-suffix
// last words keep the full query as hotelName.
function splitHotelAndCity(q) {
  const trimmed = q.trim().replace(/\s+/g, ' ');
  const tokens = trimmed.split(' ');
  if (tokens.length < 2) return { hotelName: trimmed };

  const last = tokens[tokens.length - 1];
  if (HOTEL_SUFFIX_RE.test(last)) return { hotelName: trimmed };
  if (!/^[A-Za-z][A-Za-z'.-]*$/.test(last)) return { hotelName: trimmed };
  if (last.length < 3) return { hotelName: trimmed };

  const hotelName = tokens.slice(0, -1).join(' ').trim();
  if (!hotelName || hotelName.length < 2) return { hotelName: trimmed };
  return { hotelName, cityHint: last };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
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
