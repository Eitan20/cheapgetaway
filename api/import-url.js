// Vercel serverless function — parse a wrapped hotel URL into
// CheapGetaway search params (hotel + dates + guests + competitor price).
// Code-first parser for 40+ major OTAs, metasearch engines, luxury collections,
// direct hotel chains, booking engines, and boutique sites; 3-tier LiteAPI
// resolver (/data/hotels + Google Places API → /data/hotels?placeId).
// Never fetches the competitor page directly (no SSRF).

import WORLD_CITIES, { getWorldCities } from './_cities.js';
import { needsScrapeFallback, tryCrwHotelFallback } from './_crw-fallback.js';
import { getGoogleMapsApiKey, searchGooglePlaces } from './_google-places.js';
import {
  SOURCE_LABELS,
  isNonHotelHost,
  sourceFromHost,
  cleanDomain,
  parseQueryParams,
  extractDates,
  extractAdults,
  parseCompetitorPrice,
  parseSiteSpecific,
  safeDecode,
  computeNights
} from './_ota-parsers.js';

const DEFAULT_LITEAPI_BASE = 'https://api.liteapi.travel/v3.0';

function getLiteApiBase(override) {
  return String(override || process.env.LITEAPI_BASE || DEFAULT_LITEAPI_BASE).replace(/\/+$/, '');
}

const CITY_TO_COUNTRY = {
  london: 'GB', manchester: 'GB', edinburgh: 'GB', birmingham: 'GB', liverpool: 'GB', glasgow: 'GB', bristol: 'GB',
  bath: 'GB', york: 'GB', oxford: 'GB', cambridge: 'GB', brighton: 'GB', cardiff: 'GB', belfast: 'GB',
  paris: 'FR', lyon: 'FR', marseille: 'FR', nice: 'FR', cannes: 'FR', bordeaux: 'FR', strasbourg: 'FR', toulouse: 'FR',
  'saint jean cap ferrat': 'FR', 'st tropez': 'FR', chamonix: 'FR', biarritz: 'FR',
  'new york': 'US', 'los angeles': 'US', 'las vegas': 'US', miami: 'US', chicago: 'US',
  'san francisco': 'US', boston: 'US', seattle: 'US', washington: 'US', 'washington dc': 'US', dc: 'US',
  orlando: 'US', dallas: 'US', houston: 'US', atlanta: 'US', denver: 'US', phoenix: 'US', 'san diego': 'US',
  austin: 'US', nashville: 'US', 'new orleans': 'US', honolulu: 'US', philadelphia: 'US', 'beverly hills': 'US',
  'santa monica': 'US', 'west hollywood': 'US', 'palm springs': 'US', 'key west': 'US', aspen: 'US',
  tampa: 'US', 'san antonio': 'US', 'rancho mirage': 'US', 'fort lauderdale': 'US', savannah: 'US',
  charleston: 'US', 'salt lake city': 'US', 'park city': 'US', portland: 'US', minneapolis: 'US',
  detroit: 'US', baltimore: 'US', pittsburgh: 'US', charlotte: 'US', indianapolis: 'US', cincinnati: 'US',
  'st louis': 'US', 'kansas city': 'US', memphis: 'US', louisville: 'US', tucson: 'US', sedona: 'US',
  'santa fe': 'US', albuquerque: 'US', anaheim: 'US', monterey: 'US', 'santa barbara': 'US',
  corvallis: 'US', galveston: 'US',
  rome: 'IT', roma: 'IT', milan: 'IT', milano: 'IT', florence: 'IT', firenze: 'IT', venice: 'IT', venezia: 'IT',
  naples: 'IT', napoli: 'IT', turin: 'IT', torino: 'IT', bologna: 'IT', verona: 'IT', sorrento: 'IT', amalfi: 'IT',
  capri: 'IT', palermo: 'IT', catania: 'IT', parma: 'IT', taormina: 'IT',
  barcelona: 'ES', madrid: 'ES', seville: 'ES', sevilla: 'ES', valencia: 'ES', ibiza: 'ES', palma: 'ES',
  malaga: 'ES', marbella: 'ES', granada: 'ES', bilbao: 'ES', 'san sebastian': 'ES',
  berlin: 'DE', munich: 'DE', munchen: 'DE', hamburg: 'DE', frankfurt: 'DE', cologne: 'DE', koln: 'DE',
  dusseldorf: 'DE', stuttgart: 'DE', dresden: 'DE', leipzig: 'DE', nuremberg: 'DE', regensburg: 'DE',
  amsterdam: 'NL', rotterdam: 'NL', 'the hague': 'NL', utrecht: 'NL',
  dubai: 'AE', 'abu dhabi': 'AE',
  tokyo: 'JP', osaka: 'JP', kyoto: 'JP', sapporo: 'JP', fukuoka: 'JP', nagoya: 'JP', hiroshima: 'JP',
  yokohama: 'JP', kobe: 'JP', nara: 'JP', kanazawa: 'JP', okinawa: 'JP', saitama: 'JP',
  sydney: 'AU', melbourne: 'AU', brisbane: 'AU', perth: 'AU', adelaide: 'AU', 'gold coast': 'AU', cairns: 'AU',
  'alice springs': 'AU',
  toronto: 'CA', vancouver: 'CA', montreal: 'CA', calgary: 'CA', ottawa: 'CA', 'quebec city': 'CA',
  whistler: 'CA', banff: 'CA', halifax: 'CA',
  singapore: 'SG', 'hong kong': 'HK', macau: 'MO',
  bangkok: 'TH', phuket: 'TH', 'chiang mai': 'TH', 'koh samui': 'TH', krabi: 'TH', pattaya: 'TH',
  istanbul: 'TR', antalya: 'TR', bodrum: 'TR', izmir: 'TR',
  vienna: 'AT', wien: 'AT', salzburg: 'AT', innsbruck: 'AT',
  prague: 'CZ', praha: 'CZ',
  lisbon: 'PT', lisboa: 'PT', porto: 'PT', estoril: 'PT', cascais: 'PT', faro: 'PT', funchal: 'PT',
  dublin: 'IE', galway: 'IE', cork: 'IE',
  brussels: 'BE', bruxelles: 'BE', bruges: 'BE', antwerp: 'BE', ghent: 'BE',
  zurich: 'CH', geneva: 'CH', geneve: 'CH', basel: 'CH', bern: 'CH', lucerne: 'CH', interlaken: 'CH', zermatt: 'CH',
  copenhagen: 'DK', stockholm: 'SE', gothenburg: 'SE', oslo: 'NO', bergen: 'NO', longyearbyen: 'NO', helsinki: 'FI',
  athens: 'GR', santorini: 'GR', mykonos: 'GR', thessaloniki: 'GR', rhodes: 'GR', crete: 'GR',
  budapest: 'HU', warsaw: 'PL', krakow: 'PL', gdansk: 'PL',
  sofia: 'BG', bucharest: 'RO', zagreb: 'HR', split: 'HR', dubrovnik: 'HR', ljubljana: 'SI', belgrade: 'RS',
  tallinn: 'EE', riga: 'LV', vilnius: 'LT',
  'mexico city': 'MX', cancun: 'MX', tulum: 'MX', 'playa del carmen': 'MX', 'cabo san lucas': 'MX',
  'los cabos': 'MX', 'puerto vallarta': 'MX', guadalajara: 'MX', monterrey: 'MX', oaxaca: 'MX', merida: 'MX',
  'lake buena vista': 'US', 'buena vista': 'US', 'punta sam': 'MX', 'riviera maya': 'MX',
  marrakech: 'MA', marrakesh: 'MA', casablanca: 'MA', fez: 'MA', tangier: 'MA',
  stamford: 'US', scottsdale: 'US', gatlinburg: 'US', 'miami beach': 'US', 'times square': 'US', 'disney springs': 'US',
  seoul: 'KR', busan: 'KR', jeju: 'KR', incheon: 'KR', gunsan: 'KR',
  taipei: 'TW', shanghai: 'CN', beijing: 'CN', shenzhen: 'CN', guangzhou: 'CN', chengdu: 'CN', hangzhou: 'CN', dali: 'CN',
  mumbai: 'IN', 'new delhi': 'IN', delhi: 'IN', goa: 'IN', jaipur: 'IN', udaipur: 'IN', agra: 'IN',
  bengaluru: 'IN', bangalore: 'IN', chennai: 'IN', hyderabad: 'IN', kolkata: 'IN',
  'buenos aires': 'AR', mendoza: 'AR', 'rio de janeiro': 'BR', 'sao paulo': 'BR',
  lima: 'PE', cusco: 'PE', bogota: 'CO', cartagena: 'CO', medellin: 'CO', santiago: 'CL',
  'cape town': 'ZA', johannesburg: 'ZA', durban: 'ZA',
  cairo: 'EG', 'sharm el sheikh': 'EG', hurghada: 'EG', luxor: 'EG',
  doha: 'QA', muscat: 'OM', riyadh: 'SA', jeddah: 'SA', yanbu: 'SA', amman: 'JO',
  'tel aviv': 'IL', jerusalem: 'IL', reykjavik: 'IS',
  'kuala lumpur': 'MY', penang: 'MY', 'kota kinabalu': 'MY', 'batu ferringhi': 'MY', langkawi: 'MY',
  bali: 'ID', ubud: 'ID', jakarta: 'ID', samarinda: 'ID', manila: 'PH', cebu: 'PH', boracay: 'PH',
  hanoi: 'VN', 'ho chi minh city': 'VN', saigon: 'VN', 'da nang': 'VN', 'hoi an': 'VN',
  'siem reap': 'KH', 'phnom penh': 'KH', 'port of spain': 'TT', hammamet: 'TN',
  auckland: 'NZ', queenstown: 'NZ'
};

const REGION_TO_COUNTRY = {};

function normKey(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const COUNTRY_NAME_TO_CODE = {
  'united kingdom': 'GB', uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
  'great britain': 'GB', britain: 'GB',
  'united states': 'US', 'united states of america': 'US', usa: 'US', us: 'US', america: 'US',
  france: 'FR', italy: 'IT', spain: 'ES', germany: 'DE', netherlands: 'NL',
  'the netherlands': 'NL', 'united arab emirates': 'AE', uae: 'AE',
  japan: 'JP', australia: 'AU', canada: 'CA', singapore: 'SG',
  'hong kong': 'HK', thailand: 'TH', turkey: 'TR', turkiye: 'TR', austria: 'AT',
  'czech republic': 'CZ', czechia: 'CZ', portugal: 'PT', ireland: 'IE',
  belgium: 'BE', switzerland: 'CH', denmark: 'DK', sweden: 'SE',
  norway: 'NO', finland: 'FI', greece: 'GR', hungary: 'HU', poland: 'PL',
  mexico: 'MX', 'south korea': 'KR', korea: 'KR', taiwan: 'TW', macau: 'MO', macao: 'MO',
  vietnam: 'VN', 'viet nam': 'VN', russia: 'RU', 'south africa': 'ZA',
  'new zealand': 'NZ', indonesia: 'ID', malaysia: 'MY', philippines: 'PH', india: 'IN',
  brazil: 'BR', argentina: 'AR', chile: 'CL', colombia: 'CO', peru: 'PE',
  morocco: 'MA', egypt: 'EG', israel: 'IL', iceland: 'IS', croatia: 'HR', qatar: 'QA'
};

const CODE_TO_COUNTRY_NAME = {
  GB: 'UK', US: 'USA', FR: 'France', IT: 'Italy', ES: 'Spain', DE: 'Germany', NL: 'Netherlands',
  AE: 'UAE', JP: 'Japan', AU: 'Australia', CA: 'Canada', SG: 'Singapore', HK: 'Hong Kong',
  TH: 'Thailand', TR: 'Turkey', AT: 'Austria', CZ: 'Czechia', PT: 'Portugal', IE: 'Ireland',
  BE: 'Belgium', CH: 'Switzerland', DK: 'Denmark', SE: 'Sweden', NO: 'Norway', FI: 'Finland',
  GR: 'Greece', HU: 'Hungary', PL: 'Poland', MX: 'Mexico', RS: 'Serbia', ID: 'Indonesia',
  IN: 'India', PH: 'Philippines', KR: 'South Korea', BR: 'Brazil', AR: 'Argentina', MA: 'Morocco',
  ZA: 'South Africa', NZ: 'New Zealand', MY: 'Malaysia', VN: 'Vietnam', TW: 'Taiwan', CN: 'China'
};

// US states / travel regions are O(1) static; defer the 676-iteration Intl.DisplayNames
// ISO-3166 region scan until first demand to minimize cold-start time.
(function initRegions() {
  const US_STATES = ['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'district of columbia'];
  for (const st of US_STATES) REGION_TO_COUNTRY[st] = 'US';
  for (const r of ['ontario', 'quebec', 'british columbia', 'alberta', 'nova scotia', 'manitoba']) REGION_TO_COUNTRY[r] = 'CA';
  Object.assign(REGION_TO_COUNTRY, {
    oahu: 'US', maui: 'US', 'big island': 'US', kauai: 'US', 'french riviera': 'FR', 'cote d azur': 'FR',
    'provence alpes cote d azur': 'FR', 'ile de france': 'FR', lazio: 'IT', tuscany: 'IT', lombardy: 'IT', veneto: 'IT',
    catalonia: 'ES', andalucia: 'ES', bavaria: 'DE', 'new south wales': 'AU', victoria: 'AU', queensland: 'AU',
    bali: 'ID', phuket: 'TH', 'metro manila': 'PH', luzon: 'PH', 'greater london': 'GB', 'england': 'GB', 'scotland': 'GB',
    kanto: 'JP', kansai: 'JP', 'kyoto prefecture': 'JP', 'tokyo prefecture': 'JP', 'quintana roo': 'MX', yucatan: 'MX'
  });
})();

let _countriesExtended = false;
let _countrySlugs = null;

function ensureCountriesExtended() {
  if (_countriesExtended) return;
  _countriesExtended = true;
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) {
      const code = a + b;
      let name = '';
      try { name = dn.of(code); } catch { name = ''; }
      if (!name || name === code || /unknown/i.test(name)) continue;
      const key = normKey(name);
      if (key && !COUNTRY_NAME_TO_CODE[key]) COUNTRY_NAME_TO_CODE[key] = code;
      if (!CODE_TO_COUNTRY_NAME[code]) CODE_TO_COUNTRY_NAME[code] = name;
    }
  } catch { /* Intl without region names */ }
}

function getCountrySlugs() {
  if (_countrySlugs) return _countrySlugs;
  ensureCountriesExtended();
  _countrySlugs = [...new Set([
    ...Object.keys(COUNTRY_NAME_TO_CODE).map((k) => k.replace(/\s+/g, '-')),
    'united-states-of-america'
  ])].sort((a, b) => b.length - a.length);
  return _countrySlugs;
}

function getCountryNameByCode(code) {
  if (!code) return '';
  if (CODE_TO_COUNTRY_NAME[code]) return CODE_TO_COUNTRY_NAME[code];
  ensureCountriesExtended();
  return CODE_TO_COUNTRY_NAME[code] || '';
}

const CITY_STATES = new Set(['singapore', 'hong-kong', 'monaco', 'luxembourg', 'macau', 'macao']);

export function unwrapImportUrl(raw) {
  let s = String(raw || '').trim().replace(/^[<"']+|[>"']+$/g, '').trim();
  if (!s) return '';

  // Decode percent-encoded scheme wraps: https%3A%2F%2Fwww.booking.com%2F...
  if (/^\/?https?%3a/i.test(s)) {
    s = safeDecode(s.replace(/^\/+/, ''));
  }

  // cheapgetaway.com/hotels.com/... or cheapgetaway.com/https://www.hotels.com/...
  // or cheapgetaway.com/import?url=https%3A%2F%2F...
  try {
    const u = new URL(s);
    if (/(^|\.)cheapgetaway\.com$/i.test(u.hostname)) {
      if (/^\/(?:import(?:\.html)?)?$/i.test(u.pathname)) {
        const inner = u.searchParams.get('url') || u.searchParams.get('u') || '';
        if (inner) return unwrapImportUrl(inner);
      }
      const rest = (u.pathname.replace(/^\/+/, '') + u.search).replace(/^\/+/, '');
      if (!rest) return '';
      s = /^https?%3a/i.test(rest) ? safeDecode(rest) : rest;
    }
  } catch {
    // not an absolute URL — treat as path or host/path
  }

  s = s.replace(/^\/+/, '');
  if (/^https?%3a/i.test(s)) {
    s = safeDecode(s);
  }
  // Fix collapsed or triple slashes: https:/example.com or https:///example.com
  if (/^https?:\/+(?=[^/])/i.test(s) && !/^https?:\/\/[^/]/i.test(s)) {
    s = s.replace(/^(https?):\/+/i, '$1://');
  }
  if (!/^https?:\/\//i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(s)) {
    s = 'https://' + s;
  }
  return s;
}

export function parseHotelUrl(raw) {
  const unwrapped = unwrapImportUrl(raw);
  if (!unwrapped) {
    return { ok: false, error: 'missing-url', matchType: 'not_found' };
  }

  let parsed;
  try {
    parsed = new URL(unwrapped);
  } catch {
    return { ok: false, error: 'invalid-url', matchType: 'not_found' };
  }

  const domain = cleanDomain(parsed.hostname);
  if (!domain || !domain.includes('.')) {
    return { ok: false, error: 'invalid-url', matchType: 'not_found', host: parsed.hostname, sourceDomain: domain };
  }

  // Fast-reject obvious non-hotel sites without wasting LiteAPI calls.
  if (isNonHotelHost(parsed.hostname, parsed.pathname, parsed.search)) {
    return {
      ok: false,
      error: 'non-hotel-site',
      matchType: 'non_hotel',
      host: parsed.hostname,
      source: 'non-hotel',
      sourceLabel: domain,
      sourceDomain: domain,
      checkin: '',
      checkout: '',
      nights: null,
      adults: 2,
      competitorPrice: null,
      competitorCurrency: 'USD',
      competitorPriceScope: '',
      expediaHotelId: '',
      hotelName: '',
      cityName: '',
      countryCode: ''
    };
  }

  const source = sourceFromHost(parsed.hostname);
  const qs = parseQueryParams(parsed);
  const dates = extractDates(parsed, qs, source);
  const adults = extractAdults(qs, parsed.pathname, source);
  const compPrice = parseCompetitorPrice(qs, source);

  const helpers = {
    parseLocationSlug,
    countryFromCity,
    countryFromName,
    isKnownCity,
    titleCase,
    normKey,
    segmentWords,
    parseDestination,
    emptyHotel,
    decodeGoogleEntity,
    splitBookingSlug,
    isWeakHotelStub,
    isCoreSegWord: (w) => SEG_WORDS.has(String(w || '').toLowerCase()),
    cityCc,
    hotelFromGenericPath
  };

  const info = parseSiteSpecific(parsed, qs, source, helpers) || emptyHotel();

  if (!info.cityName) {
    const dest = parseDestination(qs.get('destination') || qs.get('dest') || qs.get('city') || qs.get('ss') || '');
    info.cityName = dest.cityName;
    info.countryCode = info.countryCode || dest.countryCode;
  }
  applyBrandCity(info);
  info.countryCode = info.countryCode || countryFromCity(info.cityName);

  const CITY_ALIASES = {
    'new york city': 'New York', nyc: 'New York', 'washington dc': 'Washington',
    'washington d c': 'Washington', roma: 'Rome', wien: 'Vienna', lisboa: 'Lisbon',
    praha: 'Prague', 'hong kong': 'Hong Kong', 'lake buena vista': 'Lake Buena Vista',
    marrakesh: 'Marrakech', venezia: 'Venice', milano: 'Milan', firenze: 'Florence',
    napoli: 'Naples', torino: 'Turin', munchen: 'Munich', koln: 'Cologne',
    sevilla: 'Seville', geneve: 'Geneva', bruxelles: 'Brussels'
  };
  if (info.cityName && CITY_ALIASES[normKey(info.cityName)]) {
    info.cityName = CITY_ALIASES[normKey(info.cityName)];
  } else if (info.cityName && info.cityName === info.cityName.toLowerCase()) {
    info.cityName = titleCase(info.cityName);
  }

  if (!info.hotelName && !info.cityName) {
    return {
      ok: false,
      error: info.googleMid ? 'google-entity' : 'no-hotel-or-destination',
      matchType: 'not_found',
      host: parsed.hostname,
      googleMid: info.googleMid || '',
      source,
      sourceLabel: SOURCE_LABELS[source] || domain || 'the hotel site',
      sourceDomain: domain,
      checkin: dates.checkin,
      checkout: dates.checkout,
      nights: dates.nights,
      adults,
      competitorPrice: compPrice.price,
      competitorCurrency: compPrice.currency,
      competitorPriceScope: compPrice.scope,
      expediaHotelId: info.hotelId || '',
      // Kept for miss-only FastCRW fallback (never fetched directly from this Worker).
      scrapableUrl: parsed.href,
      hotelName: '',
      cityName: '',
      countryCode: info.countryCode || '',
      isVacationRental: Boolean(info.isVacationRental)
    };
  }

  const isDestination = Boolean(info.isDestination || (!info.hotelName && info.cityName));
  const strongCountrySources = source === 'booking' || source === 'hotels' || Boolean(info.urlCountryStrong);

  return {
    ok: true,
    matchType: isDestination ? 'destination' : 'name_only',
    source,
    sourceLabel: SOURCE_LABELS[source] || domain || 'the hotel site',
    sourceDomain: domain,
    hotelName: info.hotelName || '',
    cityName: info.cityName || '',
    countryCode: info.countryCode || '',
    checkin: dates.checkin,
    checkout: dates.checkout,
    nights: dates.nights,
    adults,
    competitorPrice: compPrice.price,
    competitorCurrency: compPrice.currency,
    competitorPriceScope: compPrice.scope,
    expediaHotelId: info.hotelId || '',
    urlCity: info.cityName || '',
    urlCountry: strongCountrySources ? (info.countryCode || '') : '',
    rawDomainLabel: info.rawDomainLabel || '',
    isVacationRental: Boolean(info.isVacationRental),
    scrapableUrl: parsed.href,
    queryHint: [info.hotelName, info.cityName].filter(Boolean).join(' ').trim()
  };
}

// Back-compat for anything that still imports the Expedia-only name.
export function parseExpediaUrl(raw) {
  return parseHotelUrl(raw);
}

const BOOKING_WEAK = new Set(['new', 'old', 'grand', 'the', 'hotel', 'city', 'park', 'central', 'royal', 'bb', 'b b', 'blue', 'best', 'imperial', 'de', 'le', 'la', 'el']);
const BOOKING_PREFIXES = ['hotel', 'hote', 'pension', 'residence', 'apartments', 'apartment', 'villa', 'hostel', 'the'];

// Bare chain brands that must never be left standalone after peeling a city.
const BRAND_ONLY_STUBS = new Set([
  'hilton', 'marriott', 'hyatt', 'sheraton', 'westin', 'courtyard', 'melia', 'novotel',
  'mercure', 'ibis', 'sofitel', 'pullman', 'fairmont', 'raffles', 'radisson', 'kempinski',
  'rosewood', 'belmond', 'aman', 'omni', 'loews', 'sonesta', 'citizenm',
  'crowne plaza', 'holiday inn', 'shangri la', 'mandarin oriental', 'four seasons',
  'ritz carlton', 'waldorf astoria', 'park hyatt', 'grand hyatt', 'hyatt regency',
  'best western', 'doubletree', 'hampton', 'embassy suites', 'conrad', 'st regis',
  'jw marriott', 'w', 'edition', 'le meridien', 'moxy', 'aloft', 'ac', 'nh', 'barcelo',
  'riu', 'iberostar', 'hard rock', 'peninsula', 'langham', 'fairfield', 'comfort',
  'quality', 'sleep', 'clarion', 'cambria', 'renaissance', 'kimpton', 'andaz', 'voco',
  'indigo', 'six senses', 'ace', 'hoxton', 'sonder'
]);

// Distinctive brand phrases whose home city is unambiguous from the name alone.
const BRAND_CITY = [
  [/\bnew yorker\b/i, 'New York', 'US'],
  [/\bmoevenpick\b.*\bamsterdam\b|\bmovenpick\b.*\bamsterdam\b|\bmövenpick\b.*\bamsterdam\b/i, 'Amsterdam', 'NL'],
  [/\bso\/?\s*paris\b/i, 'Paris', 'FR'],
  [/\bdubai edition\b|\bedition\b.*\bdubai\b/i, 'Dubai', 'AE'],
  [/\bmiami beach edition\b|\bedition\b.*\bmiami\b/i, 'Miami Beach', 'US'],
  [/\bbeverly hills hotel\b/i, 'Beverly Hills', 'US'],
  [/\bthe plaza\b.*\bnew york\b/i, 'New York', 'US'],
  [/\b1 hotel south beach\b|\bsouth beach\b.*\b1 hotel\b/i, 'Miami Beach', 'US'],
  [/\bfontainebleau\b/i, 'Miami Beach', 'US']
];
function applyBrandCity(info) {
  if (!info || !info.hotelName) return info;
  for (const [re, city, cc] of BRAND_CITY) {
    if (!re.test(info.hotelName) && !re.test(info.hotelName + ' ' + (info.cityName || ''))) continue;
    if (!info.cityName) info.cityName = city;
    if (!info.countryCode) info.countryCode = cc;
    break;
  }
  return info;
}

// Hyphenless Booking slugs ("hoteartemisamsterdam", "pensionaviano",
// "rathauspark", "hotelrexzurich"): peel a known trailing city and a known
// leading type word, keep the rest whole instead of splitting into fragments.
const CITY_ABBREV = { ams: 'amsterdam', nyc: 'new york', lon: 'london', paris: 'paris', bcn: 'barcelona', mil: 'milan', rom: 'rome', vie: 'vienna', dxb: 'dubai', bkk: 'bangkok' };
const SHORT_CONN = new Set(['de', 'di', 'del', 'da', 'du', 'la', 'le', 'el', 'von', 'van', 'of', 'at', 'by']);

function splitBookingSlug(raw, countryCode) {
  let s = String(raw || '').toLowerCase();
  const out = [];
  let city = '';
  for (let k = Math.min(s.length - 1, 20); k >= 4; k -= 1) {
    const tail = s.slice(-k);
    const cc = CITY_TO_COUNTRY[tail] || WORLD_CITIES[tail];
    if (cc && (!countryCode || cc === countryCode)) { city = tail; s = s.slice(0, -k); break; }
  }
  // Country-scoped city abbreviations ("cityhotelams" NL → amsterdam)
  if (!city) {
    for (const [abbr, full] of Object.entries(CITY_ABBREV)) {
      if (!s.endsWith(abbr) || s.length - abbr.length < 4) continue;
      const cc = CITY_TO_COUNTRY[full] || WORLD_CITIES[full];
      if (cc && (!countryCode || cc === countryCode)) { city = full; s = s.slice(0, -abbr.length); break; }
    }
  }
  for (const pre of BOOKING_PREFIXES) {
    // Never match typo prefix `hote` when string actually starts with `hotel` (hotelrex → hotel + rex, NOT hotel + lrex!).
    if (pre === 'hote' && s.startsWith('hotel')) continue;
    const minRem = pre === 'hotel' ? 3 : 4;
    if (s.startsWith(pre) && s.length - pre.length >= minRem) {
      out.push(pre === 'hote' ? 'hotel' : pre);
      s = s.slice(pre.length);
      break;
    }
  }
  if (s) {
    // Split when pieces are real words; allow short connectors (de/di/la).
    const seg = s.length > 8 ? segmentWords(s) : [s];
    const dict = segDict();
    const ok = seg.length > 1 && seg.every((w) => (w.length >= 4 && dict.has(w)) || SHORT_CONN.has(w))
      && seg.some((w) => w.length >= 4 && dict.has(w));
    if (ok) out.push(...seg);
    else out.push(s);
  }
  if (city) out.push(city);
  return out.join('-');
}

function hotelFromGenericPath(pathname) {
  const skip = new Set([
    'en', 'us', 'uk', 'gb', 'fr', 'de', 'es', 'it', 'nl', 'pt', 'jp', 'en-us', 'en-gb',
    'hotel', 'hotels', 'book', 'booking', 'rooms', 'room', 'reservations', 'reservation',
    'stay', 'offers', 'specials', 'availability', 'search', 'travel', 'shop', 'properties',
    'property', 'accommodation', 'index', 'home', 'welcome', 'www', 'html', 'pages', 'page',
    'overview', 'hoteldetail', 'dining', 'spa', 'gallery', 'contact', 'location', 'about',
    'suites', 'amenities', 'bed-and-breakfasts', 'hostels'
  ]);
  const segs = safeDecode(pathname || '')
    .split('/')
    .map((s) => s.replace(/\.(?:html?|php|aspx?|cfm|jsp)$/i, ''))
    .filter((s) => s && !skip.has(s.toLowerCase()) && !/^\d+$/.test(s) && s.length > 2);
  if (!segs.length) return emptyHotel();
  const best = segs.slice().sort((a, b) => b.length - a.length)[0];
  return { ...parseLocationSlug(best), hotelId: '' };
}

const NOT_A_CITY = new Set([
  'airport', 'beach', 'downtown', 'center', 'centre', 'central', 'park', 'resort', 'spa', 'hotel',
  'suites', 'inn', 'plaza', 'tower', 'station', 'harbour', 'harbor', 'marina', 'garden', 'gardens',
  'bay', 'village', 'city', 'square', 'opera', 'palace', 'vista', 'best', 'dome', 'mitte',
  'old town', 'dong jing', 'olympia', 'adult', 'adults', 'only', 'inclusive', 'opening', 'summer',
  'winter', 'spring', 'hills', 'ritz', 'university', 'fairfield', 'retreat', 'palacio', 'margherita',
  'stella', 'americana', 'medina', 'reforma', 'polanco', 'riverside', 'dorchester', 'fontaine', 'mansion',
  'del rio', 'sagrada familia', 'santa lucia', 'santa clara', 'santa rosa', 'santa catarina', 'catarina',
  'londra', 'heritage', 'belvedere', 'aurora', 'mirage', 'corona', 'regina', 'acropolis',
  'paragon', 'meridian', 'horizon', 'summit', 'oasis', 'sanctuary', 'haven', 'chateau',
  'palazzo', 'hacienda', 'pousada', 'riad', 'kasbah', 'port of'
]);

function cityCc(candidate) {
  return CITY_TO_COUNTRY[candidate] || WORLD_CITIES[candidate] || '';
}

// Trailing city peel: prefer the hard-coded travel cities. WORLD_CITIES has
// 55k entries including neighborhoods / false friends (olympia, brick, vista,
// best, la, university, fairfield, retreat) that steal the real city.
function peelCityCc(candidate, preferCc) {
  if (!candidate || candidate.length <= 2) return '';
  if (NOT_A_CITY.has(candidate)) return '';
  if (CITY_TO_COUNTRY[candidate]) {
    const cc = CITY_TO_COUNTRY[candidate];
    if (preferCc && cc !== preferCc) return '';
    return cc;
  }
  const cc = WORLD_CITIES[candidate];
  if (!cc) return '';
  if (preferCc) return cc === preferCc ? cc : '';
  // No path country: allow longer / multi-word WORLD_CITIES (Marrakech), never
  // 2–5 letter false friends (la/best/vista already blocked above / by length).
  if (candidate.includes(' ') || candidate.length >= 6) return cc;
  return '';
}

function isWeakHotelStub(name) {
  const stub = normKey(name);
  if (!stub) return true;
  if (stub.replace(/ /g, '').length <= 3) return true;
  if (BOOKING_WEAK.has(stub)) return true;
  if (BRAND_ONLY_STUBS.has(stub) || BRAND_ONLY_STUBS.has(stub.replace(/^the\s+/, ''))) return true;
  const toks = stub.split(' ').filter(Boolean);
  if (toks.length === 1 && (toks[0].length < 5 || BOOKING_WEAK.has(toks[0]) || NOT_A_CITY.has(toks[0]))) return true;
  if (toks.every((t) => BOOKING_WEAK.has(t) || NOT_A_CITY.has(t) || NAME_STOP.has(t))) return true;
  // "<Token> Hotel" with no other distinctive words is still too generic to free-search.
  if (toks.length === 2 && toks[1] === 'hotel' && toks[0].length <= 12) return true;
  return false;
}

// Marketing / stay-type noise Hotels.com and Booking tuck into slugs.
const SLUG_NOISE = /(?:^|-)(?:opening(?:-summer|-winter|-spring|-fall)?-\d{4}|adults?-only|all-inclusive|all-inclusives|by-diamond-resorts)(?=-|$)/g;

function parseLocationSlug(slug, preferCc) {
  if (!slug) return { hotelName: '', cityName: '', countryCode: '' };
  let rest = String(slug).trim().replace(/\.html?$/i, '').replace(/_+/g, '-').toLowerCase();
  rest = rest.replace(SLUG_NOISE, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  let countryCode = '';
  let cityStatePeeled = '';
  for (const suffix of getCountrySlugs()) {
    if (rest === suffix || rest.endsWith('-' + suffix)) {
      // Protect geographic names like `port-of-spain`, `isle-of-man`, `new-york-queens-jamaica`!
      if (rest.endsWith('-of-' + suffix)) continue;
      if (suffix === 'jamaica' && /(?:new-york|queens|jfk|brooklyn)/.test(rest)) continue;
      if (suffix === 'georgia' && /(?:atlanta|savannah|augusta|macon|marietta)/.test(rest)) continue;
      rest = rest.slice(0, Math.max(0, rest.length - suffix.length)).replace(/-+$/, '');
      countryCode = COUNTRY_NAME_TO_CODE[suffix.replace(/-/g, ' ')] || '';
      if (CITY_STATES.has(suffix)) cityStatePeeled = suffix.replace(/-/g, ' ');
      break;
    }
  }
  if (preferCc) countryCode = countryCode || preferCc;
  let parts = rest.split(/[-]+/).filter(Boolean);
  let cityName = cityStatePeeled;
  // Prefer longer trailing city phrases. Use peelCityCc so obscure WORLD_CITIES
  // hits cannot override a real city earlier in the slug (sydney vs olympia).
  if (!cityName) {
    for (let n = 4; n >= 1; n -= 1) {
      if (parts.length <= n) continue;
      const candidate = parts.slice(-n).join(' ');
      const cc = peelCityCc(candidate, preferCc || countryCode || '');
      if (!cc) continue;
      // If an earlier major city sits in the left side, don't steal the name's
      // trailing words as the city ("…sydney-the-olympia").
      const left = parts.slice(0, -n);
      let earlierMajor = false;
      for (let k = 3; k >= 1 && !earlierMajor; k -= 1) {
        for (let i = 0; i + k <= left.length; i += 1) {
          if (CITY_TO_COUNTRY[left.slice(i, i + k).join(' ')]) { earlierMajor = true; break; }
        }
      }
      if (earlierMajor && !CITY_TO_COUNTRY[candidate]) continue;
      const leftName = left.join(' ');
      if (isWeakHotelStub(leftName) && n === 1 && candidate.split(' ').length === 1) {
        if (normKey(leftName).replace(/ /g, '').length > 1) continue;
      }
      cityName = candidate;
      if (!countryCode) countryCode = cc;
      parts = left;
      while (parts.length >= n && parts.slice(-n).join(' ') === candidate) {
        parts = parts.slice(0, -n);
      }
      break;
    }
  }
  // Interior city scan (without stripping it from hotelName):
  // Pass 1: Scan CITY_TO_COUNTRY by rightmost end position first (so "Anantara New York Palace Budapest"
  // picks Budapest instead of New York, while still preferring "New York" over "York" at the same end).
  let hotelName = titleCase(parts.join(' '));
  const wantCc = preferCc || countryCode || '';
  if (!cityName) {
    for (let end = parts.length; end >= 1 && !cityName; end -= 1) {
      for (let n = Math.min(3, end); n >= 1; n -= 1) {
        const candidate = parts.slice(end - n, end).join(' ');
        if (NOT_A_CITY.has(candidate)) continue;
        const cc = CITY_TO_COUNTRY[candidate];
        if (!cc) continue;
        if (wantCc && cc !== wantCc) continue;
        cityName = candidate;
        if (!countryCode) countryCode = cc;
        break;
      }
    }
  }
  // Pass 2: Only scan WORLD_CITIES inside the slug when country is already explicitly known
  // (prevents random words like "americana"->BR, "palacio"->ES, "stella"->IT from inventing a wrong country).
  if (!cityName && wantCc) {
    for (let end = parts.length; end >= 1 && !cityName; end -= 1) {
      for (let n = Math.min(3, end); n >= 1; n -= 1) {
        const candidate = parts.slice(end - n, end).join(' ');
        const cc = peelCityCc(candidate, wantCc);
        if (!cc) continue;
        cityName = candidate;
        break;
      }
    }
  }
  // Weak / bare-brand stub after peel: put the city back into the searchable hotel name
  // ("Hilton" + "Singapore" → "Hilton Singapore", "Melia" + "Berlin" → "Melia Berlin").
  if (cityName && isWeakHotelStub(hotelName) && !normKey(hotelName).includes(normKey(cityName))) {
    const stub = normKey(hotelName);
    if (stub.length <= 1) {
      hotelName = /^[dlo]$/i.test(stub)
        ? titleCase(stub + normKey(cityName).replace(/ /g, ''))
        : titleCase(stub + ' ' + cityName);
    } else {
      hotelName = titleCase((stub + ' ' + cityName).trim());
    }
  }
  return { hotelName, cityName: titleCase(cityName), countryCode: countryCode || preferCc || '' };
}

function emptyHotel() {
  return { hotelName: '', cityName: '', countryCode: '', hotelId: '' };
}

function titleCase(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

function parseDestination(dest) {
  if (!dest) return { cityName: '', countryCode: '' };
  const parts = String(dest).split(',').map((s) => s.trim()).filter(Boolean);
  const cityName = parts[0] || '';
  let countryCode = countryFromCity(cityName);
  for (let i = parts.length - 1; i >= 0; i--) {
    const code = countryFromName(parts[i]);
    if (code) {
      countryCode = code;
      break;
    }
  }
  return { cityName, countryCode };
}

function countryFromCity(city) {
  if (!city) return '';
  const key = String(city).trim().toLowerCase().replace(/\s+/g, ' ');
  if (CITY_TO_COUNTRY[key]) return CITY_TO_COUNTRY[key];
  const beforeComma = key.split(',')[0].trim();
  if (beforeComma && CITY_TO_COUNTRY[beforeComma]) return CITY_TO_COUNTRY[beforeComma];
  const nk = normKey(beforeComma);
  return CITY_TO_COUNTRY[nk] || WORLD_CITIES[nk] || '';
}

export function isKnownCity(name) {
  const nk = normKey(name);
  return !!(nk && (CITY_TO_COUNTRY[nk] || WORLD_CITIES[nk]));
}

function countryFromName(name) {
  const key = normKey(name);
  if (!key) return '';
  if (COUNTRY_NAME_TO_CODE[key]) return COUNTRY_NAME_TO_CODE[key];
  if (REGION_TO_COUNTRY[key]) return REGION_TO_COUNTRY[key];
  ensureCountriesExtended();
  return COUNTRY_NAME_TO_CODE[key] || '';
}

function buildSearchPath(fields) {
  const q = fields.query || fields.hotelName || fields.cityName || '';
  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (fields.liteHotelId) {
    qs.set('hotelId', fields.liteHotelId);
    if (fields.hotelName) qs.set('hn', fields.hotelName);
    if (fields.cityName) qs.set('city', fields.cityName);
    if (fields.countryCode) qs.set('cc', fields.countryCode);
  }
  if (fields.adults) qs.set('adults', String(fields.adults));
  if (fields.checkin) qs.set('checkin', fields.checkin);
  if (fields.checkout) qs.set('checkout', fields.checkout);
  qs.set('src', fields.source || 'expedia');
  if (fields.competitorPrice != null) qs.set('srcPrice', String(fields.competitorPrice));
  if (fields.competitorCurrency) qs.set('srcCur', fields.competitorCurrency);
  return '/search-results?' + qs.toString();
}

function buildHotelDetailPath(fields) {
  if (!fields.liteHotelId) return '';
  const qs = new URLSearchParams();
  qs.set('hotelId', fields.liteHotelId);
  if (fields.checkin) qs.set('checkin', fields.checkin);
  if (fields.checkout) qs.set('checkout', fields.checkout);
  if (fields.adults) qs.set('adults', String(fields.adults));
  if (fields.source) qs.set('src', fields.source);
  if (fields.competitorPrice != null) qs.set('srcPrice', String(fields.competitorPrice));
  if (fields.competitorCurrency) qs.set('srcCur', fields.competitorCurrency);
  return '/hotel-detail?' + qs.toString();
}

function buildFallbackSearchPath(fields) {
  if (!fields.cityName) return '';
  const qs = new URLSearchParams();
  qs.set('q', fields.cityName);
  if (fields.adults) qs.set('adults', String(fields.adults));
  if (fields.checkin) qs.set('checkin', fields.checkin);
  if (fields.checkout) qs.set('checkout', fields.checkout);
  if (fields.source) qs.set('src', fields.source);
  return '/search-results?' + qs.toString();
}

function isOpaqueOrBoutique(parsed) {
  if (!parsed || !parsed.ok || parsed.matchType === 'destination') return false;
  if (parsed.source === 'boutique' || parsed.source === 'booking-engine') return true;
  if (isWeakHotelStub(parsed.hotelName)) return true;
  return false;
}

export default async function handler(req, res) {
  const setHdr = (k, v) => {
    if (typeof res.setHeader === 'function') res.setHeader(k, v);
  };
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body = {};
  if (method === 'POST') {
    try {
      body = await readJsonBody(req);
    } catch {
      setHdr('Cache-Control', 'no-store');
      res.status(200).json({ ok: false, error: 'invalid-json', matchType: 'not_found' });
      return;
    }
  }

  const handlerDeadline = Date.now() + 8500;
  const raw = (body && body.url) || (req.query && (req.query.url || req.query.u)) || '';
  let parsed = parseHotelUrl(raw);
  if (!parsed.ok && parsed.googleMid) {
    const wd = await wikidataFromMid(parsed.googleMid);
    if (wd) {
      parsed = {
        ...parsed,
        ok: true,
        matchType: 'name_only',
        hotelName: wd.hotelName,
        cityName: wd.cityName || parsed.cityName || '',
        countryCode: wd.countryCode || parsed.countryCode || countryFromCity(wd.cityName || parsed.cityName),
        error: undefined
      };
    }
  }

  const sessionId = String(
    (body && (body.sessionId || body.sid)) ||
    (req.headers && (req.headers['x-cg-session'] || req.headers['x-session-id'])) ||
    ''
  ).slice(0, 80);

  // Miss-only FastCRW fallback (Hostinger VPS). Never runs when URL parse
  // already extracted a hotel name (or on non-hotel / destination URLs).
  let crwMeta = null;
  if (needsScrapeFallback(parsed) && (handlerDeadline - Date.now()) >= 1200) {
    const pageUrl = parsed.scrapableUrl || unwrapImportUrl(raw);
    const scraped = await tryCrwHotelFallback(pageUrl, {
      sessionId,
      source: parsed.source || ''
    });
    if (scraped && scraped.hotelName) {
      crwMeta = scraped.meta || { provider: 'crw' };
      parsed = {
        ...parsed,
        ok: true,
        matchType: 'name_only',
        hotelName: scraped.hotelName,
        cityName: scraped.cityName || parsed.cityName || '',
        countryCode: parsed.countryCode || countryFromCity(scraped.cityName || ''),
        error: undefined
      };
    }
  }

  if (!parsed.ok) {
    setHdr('Cache-Control', 'no-store');
    res.status(200).json({
      ...parsed,
      matchType: parsed.matchType || (parsed.error === 'non-hotel-site' ? 'non_hotel' : 'not_found'),
      hotelDetailPath: '',
      fallbackSearchPath: ''
    });
    return;
  }

  // Destination search URLs (e.g. booking.com/searchresults.html?ss=Paris)
  // go straight to city search without falsely pinning one hotel.
  if (parsed.matchType === 'destination') {
    const query = parsed.cityName || '';
    const payload = {
      ok: true,
      matchType: 'destination',
      source: parsed.source,
      sourceLabel: parsed.sourceLabel,
      sourceDomain: parsed.sourceDomain || '',
      hotelName: '',
      cityName: parsed.cityName,
      countryCode: parsed.countryCode,
      checkin: parsed.checkin,
      checkout: parsed.checkout,
      nights: parsed.nights != null ? parsed.nights : computeNights(parsed.checkin, parsed.checkout),
      adults: parsed.adults,
      competitorPrice: parsed.competitorPrice,
      competitorCurrency: parsed.competitorCurrency,
      competitorPriceScope: parsed.competitorPriceScope || '',
      expediaHotelId: parsed.expediaHotelId || '',
      liteHotelId: '',
      hotelPhoto: '',
      hotelStars: null,
      hotelRating: null,
      query,
      searchResultsPath: '',
      hotelDetailPath: '',
      fallbackSearchPath: '',
      scrapeUsed: Boolean(crwMeta),
      scrapeMs: crwMeta && crwMeta.ms != null ? crwMeta.ms : undefined
    };
    payload.searchResultsPath = buildSearchPath(payload);
    setHdr('Cache-Control', method === 'GET' ? 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' : 'no-store');
    res.status(200).json(payload);
    return;
  }

  let resolved = await resolveLiteHotel(parsed, {
    deadline: Math.min(handlerDeadline, Date.now() + RESOLVE_BUDGET_MS)
  });

  // Secondary CRW fallback only when boutique/opaque URL failed LiteAPI match
  // AND enough wall-clock budget remains (fast-fails in <1ms if CRW_API_KEY is unset).
  if (!resolved && !crwMeta && isOpaqueOrBoutique(parsed) && (handlerDeadline - Date.now()) >= 2500) {
    const pageUrl = parsed.scrapableUrl || unwrapImportUrl(raw);
    const scraped = await tryCrwHotelFallback(pageUrl, {
      sessionId,
      source: parsed.source || ''
    });
    if (scraped && scraped.hotelName && normKey(scraped.hotelName) !== normKey(parsed.hotelName)) {
      crwMeta = scraped.meta || { provider: 'crw' };
      const enriched = {
        ...parsed,
        hotelName: scraped.hotelName,
        cityName: scraped.cityName || parsed.cityName || '',
        countryCode: parsed.countryCode || countryFromCity(scraped.cityName || '')
      };
      const secondTry = (handlerDeadline - Date.now()) >= 1200
        ? await resolveLiteHotel(enriched, { deadline: handlerDeadline })
        : null;
      if (secondTry) {
        parsed = enriched;
        resolved = secondTry;
      } else {
        parsed = enriched;
      }
    }
  }

  const hotelName = (resolved && resolved.name) || parsed.hotelName;
  const cityName = (resolved && resolved.city) || parsed.cityName;
  const countryCode = (resolved && resolved.country) || parsed.countryCode;
  let query = hotelName && cityName && !hotelName.toLowerCase().includes(cityName.toLowerCase())
    ? (hotelName + ' ' + cityName).trim()
    : (hotelName || cityName);
  // No LiteAPI pin + weak/generic name: append the country so free-text search
  // does not jump to the famous namesake city ("Kensington" FR, "Amsterdam" RS).
  if (!resolved && parsed.urlCountry && isWeakHotelStub(hotelName || parsed.hotelName)) {
    const pretty = getCountryNameByCode(parsed.urlCountry) || parsed.urlCountry;
    if (query && !new RegExp('\\b' + pretty.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(query)) {
      query = (query + ' ' + pretty).trim();
    }
  }

  const liteHotelId = (resolved && resolved.id) || '';
  const matchType = liteHotelId ? 'exact' : 'name_only';
  const nights = parsed.nights != null ? parsed.nights : computeNights(parsed.checkin, parsed.checkout);

  const payload = {
    ok: true,
    matchType,
    source: parsed.source,
    sourceLabel: parsed.sourceLabel,
    sourceDomain: parsed.sourceDomain || '',
    hotelName,
    cityName,
    countryCode,
    checkin: parsed.checkin,
    checkout: parsed.checkout,
    nights,
    adults: parsed.adults,
    competitorPrice: parsed.competitorPrice,
    competitorCurrency: parsed.competitorCurrency,
    competitorPriceScope: parsed.competitorPriceScope || '',
    expediaHotelId: parsed.expediaHotelId,
    liteHotelId,
    hotelPhoto: (resolved && resolved.photo) || '',
    hotelStars: (resolved && resolved.stars != null) ? resolved.stars : null,
    hotelRating: (resolved && resolved.rating != null) ? resolved.rating : null,
    hotelDescription: (resolved && resolved.description) || '',
    query,
    searchResultsPath: '',
    hotelDetailPath: '',
    fallbackSearchPath: '',
    scrapeUsed: Boolean(crwMeta),
    scrapeMs: crwMeta && crwMeta.ms != null ? crwMeta.ms : undefined
  };
  payload.searchResultsPath = buildSearchPath(payload);
  payload.hotelDetailPath = buildHotelDetailPath(payload);
  payload.fallbackSearchPath = matchType === 'name_only' ? buildFallbackSearchPath(payload) : '';
  setHdr(
    'Cache-Control',
    (method === 'GET' && matchType === 'exact')
      ? 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'
      : 'no-store'
  );
  res.status(200).json(payload);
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
        return;
      } catch (err) {
        reject(err);
        return;
      }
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

// ---------------------------------------------------------------------------
// Hyphenless slug & boutique domain segmentation —
// dictionary DP over hotel vocabulary + brand names + world city words.
const SEG_WORDS = new Set(`
the a an and of at by on in de la le les du des del di da el los las san santa st saint
hotel hotels hostel inn inns suites suite resort resorts spa lodge motel house residence residences apartments apartment
apartamentos aparthotel boutique grand royal palace park plaza tower towers bridge city central centre center
downtown airport beach bay harbour harbor marina river view garden gardens court square street road gate hill hills
north south east west new old castle manor hall villa villas place point station collection signature
luxury premier deluxe executive international continental imperial regency regent crown king kings queen queens
london paris rome york bay island lake mountain valley sea ocean shore club golf country west end
novotel ibis mercure sofitel pullman accor hilton doubletree hampton embassy conrad waldorf astoria marriott
courtyard residence sheraton westin renaissance ritz carlton four seasons hyatt andaz holiday express crowne
intercontinental radisson blu best western premier travelodge jurys thistle citizenm yotel
omni fairmont kempinski shangri mandarin oriental peninsula langham rosewood aman belmond melia nh barcelo
hard rock wyndham ramada days super quinta comfort quality clarion sleep moxy aloft element
w edition ace standard hoxton generator selina pod zoku canopy curio tapestry tribute autograph kimpton
staybridge candlewood vienna budget easy belgrave shoreditch soho mayfair kensington chelsea
covent westminster victoria paddington piccadilly bloomsbury camden greenwich canary wharf
savoy claridges dorchester connaught berkeley crillon meurice costes negresco carlyle mercer bowery crosby
beverly sunset chateau marmont shutters bellagio venetian wynn encore aria cosmopolitan caesars mgm mandalay luxor
sacher adlon hassler danieli gritti cipriani excelsior principe savoia majestic palais monceau lutetia bristol
tokyo kyoto osaka dubai singapore sydney melbourne barcelona madrid lisbon amsterdam prague zurich geneva
milan florence venice naples athens istanbul bangkok hong kong marrakech cancun cabo maui waikiki honolulu
miami vegas chicago boston seattle orlando nashville austin neworleans scottsdale aspen vail malibu montauk
midtown tribeca knightsbridge belgravia marylebone marais montmartre opera champs elysees vendome germain
seaport waterfront oceanfront lakefront boardwalk riverside lakeside bayside hillside seaside georgetown penang
`.split(/\s+/).filter(Boolean));

let SEG_DICT = null;
function segDict() {
  if (SEG_DICT) return SEG_DICT;
  SEG_DICT = new Set(SEG_WORDS);
  for (const k of Object.keys(getWorldCities())) for (const w of k.split(' ')) if (w.length >= 4) SEG_DICT.add(w);
  return SEG_DICT;
}

export function segmentWords(raw) {
  const s = String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return [];
  const dict = segDict();
  const n = s.length;
  const cost = new Array(n + 1).fill(Infinity);
  const back = new Array(n + 1).fill(0);
  cost[0] = 0;
  for (let i = 1; i <= n; i += 1) {
    for (let j = Math.max(0, i - 20); j < i; j += 1) {
      const w = s.slice(j, i);
      let c;
      if (dict.has(w)) {
        // Penalize 1-2 char connectors so they bridge known words (`marques-de-pombal`)
        // without shredding proper nouns (`marienlyst` ↛ `marie-nly-st`, `seelbach` ↛ `se-el-bach`).
        if (w.length <= 2) c = 5.5;
        else c = SEG_WORDS.has(w) ? 1 : 2.2;
      } else {
        c = w.length === 1 ? 7 : 2.5 + w.length * 1.1;
      }
      if (cost[j] + c < cost[i]) { cost[i] = cost[j] + c; back[i] = j; }
    }
  }
  const out = [];
  for (let i = n; i > 0; i = back[i]) out.unshift(s.slice(back[i], i));
  // merge consecutive unknown fragments back together
  const merged = [];
  for (const w of out) {
    if (merged.length && !dict.has(w) && !dict.has(merged[merged.length - 1])) merged[merged.length - 1] += w;
    else merged.push(w);
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Google Hotels entity ids: base64url protobuf. Some carry a Knowledge Graph
// MID (/m/… or /g/…); those resolve via Wikidata (P646 / P2671). CID-only ids
// are opaque without fetching Google, which we never do.
export function decodeGoogleEntity(id) {
  try {
    const b = Buffer.from(String(id).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
    const mid = b.match(/\/[mg]\/[0-9a-z_]{4,14}/i);
    return { mid: mid ? mid[0] : '' };
  } catch {
    return { mid: '' };
  }
}

async function wikidataFromMid(mid) {
  if (!/^\/[mg]\/[0-9a-z_]{4,14}$/i.test(mid)) return null;
  const prop = mid.startsWith('/m/') ? 'P646' : 'P2671';
  const sparql = `SELECT ?itemLabel ?cityLabel ?cc WHERE { ?item wdt:${prop} "${mid}" . OPTIONAL { ?item wdt:P131 ?city . } OPTIONAL { ?item wdt:P17 ?c . ?c wdt:P297 ?cc . } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 1`;
  let timer = null;
  try {
    const ctl = new AbortController();
    timer = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(sparql), {
      headers: { accept: 'application/sparql-results+json', 'user-agent': 'CheapGetaway-import/1.0 (https://www.cheapgetaway.com)' },
      signal: ctl.signal
    });
    if (!res.ok) return null;
    const j = await res.json();
    const row = j && j.results && j.results.bindings && j.results.bindings[0];
    if (!row || !row.itemLabel) return null;
    return { hotelName: row.itemLabel.value, cityName: row.cityLabel ? row.cityLabel.value : '', countryCode: row.cc ? row.cc.value : '' };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Hotel identity scoring + 3-tier LiteAPI resolution.
const NAME_STOP = new Set(['the', 'a', 'an', 'and', 'of', 'at', 'by', 'hotel', 'hotels', 'de', 'la', 'le', 'il', 'el', 'member', 'collection', 'luxury', 'ihg', 'marriott', 'hilton']);

// Stay-type / chain-wrapper qualifiers that LiteAPI often appends/prepends around an exact property name
// ("Mandarin Oriental Lutetia, Paris" for "Hôtel Lutetia"; "Cap Juluca, A Belmond Hotel, Anguilla";
// "Hyatt Vivid Cancun - Adults Only All Inclusive"; "LUX* Grand Baie Resort & Residences").
const WRAPPER_QUALIFIERS = new Set([
  'adults', 'adult', 'only', 'all', 'inclusive', 'autograph', 'curio', 'tapestry', 'tribute',
  'portfolio', 'design', 'leading', 'dorchester', 'fairmont', 'mandarin', 'oriental', 'mgallery',
  'vignette', 'unbound', 'bw', 'small', 'world', 'four', 'seasons', 'accor', 'signature',
  'belmond', 'affiliated', 'melia', 'residences', 'residence', 'resort', 'resorts', 'spa',
  'park', 'lodge', 'aqua', 'hrs', '24'
]);

function nameTokens(s) {
  return normKey(s).split(' ').filter((t) => t && !NAME_STOP.has(t));
}

export function identityScore(candidate, wanted, cityName) {
  const c = normKey(candidate);
  const w = normKey(wanted);
  if (!c || !w) return 0;
  const cz = c.replace(/ /g, '');
  const wz = w.replace(/ /g, '');
  if (cz === wz) return 1;
  const ct = new Set(nameTokens(candidate));
  const cityT = new Set(nameTokens(cityName || ''));
  // Drop a trailing full city phrase ("Hotel Sacher Wien Vienna"), NEVER if
  // what remains is a bare chain brand ("Four Seasons Hotel Nicolosi" ↛ "Four Seasons").
  let wt = nameTokens(wanted);
  const cityList = nameTokens(cityName || '');
  if (cityList.length && wt.length > cityList.length && wt.slice(-cityList.length).join(' ') === cityList.join(' ')
      && !cityList.every((t) => ct.has(t))) {
    const trimmed = wt.slice(0, -cityList.length);
    if (!BRAND_ONLY_STUBS.has(trimmed.join(' '))) wt = trimmed;
  }
  if (!wt.length) return cz.includes(wz) ? 0.8 : 0;
  let hit = 0;
  let distinctiveHit = false;
  for (const t of wt) {
    if (ct.has(t)) {
      hit += 1;
      if (t.length >= 4 && !GENERIC_TOKENS.has(t) && !cityT.has(t)) distinctiveHit = true;
    } else if ([...ct].some((x) => !cityT.has(x) && (x.length >= 4 && t.length >= 4) && (x.startsWith(t) || t.startsWith(x)))) {
      hit += 0.7;
      if (t.length >= 5 && !GENERIC_TOKENS.has(t) && !cityT.has(t)) distinctiveHit = true;
    }
  }
  const recall = hit / wt.length;
  if (recall < 0.5) return recall * 0.5;
  const wset = new Set(wt);
  let ctl = [...ct].filter((t) => !cityT.has(t) || wset.has(t));
  // If every wanted token matched (including a distinctive property token), ignore
  // chain/collection/stay-type wrappers and trailing country words on the candidate side so
  // "Mandarin Oriental Lutetia", "Cap Juluca, A Belmond Hotel, Anguilla", and
  // "Hyatt Vivid Cancun - Adults Only All Inclusive" score cleanly!
  if (recall >= 0.99 && distinctiveHit) {
    ensureCountriesExtended();
    const strippedCtl = ctl.filter((t) => wset.has(t) || (!WRAPPER_QUALIFIERS.has(t) && !COUNTRY_NAME_TO_CODE[t]));
    if (strippedCtl.length) ctl = strippedCtl;
  }
  const precision = ctl.length ? Math.min(1, hit / ctl.length) : 1;
  let score = recall * 0.55 + precision * 0.45;
  if (precision < 0.5) score *= 0.7;
  const near = Math.min(cz.length, wz.length) / Math.max(cz.length, wz.length) >= 0.6;
  if (near && (cz.includes(wz) || wz.includes(cz))) score = Math.max(score, 0.85);
  return score;
}

const GENERIC_TOKENS = new Set(['resort', 'resorts', 'suites', 'hotels', 'apartments', 'residence', 'residences', 'collection', 'downtown', 'airport', 'international', 'boutique', 'luxury', 'grand', 'plaza', 'palace', 'beach', 'tower', 'center', 'centre', 'central', 'express', 'garden', 'gardens', 'royal', 'house', 'hostel', 'signature', 'member', 'design', 'curio', 'autograph', 'tribute', 'holiday', 'hampton', 'marriott', 'hilton', 'sheraton', 'westin', 'courtyard', 'novotel', 'mercure', 'radisson', 'hyatt', 'regency', 'doubletree', 'embassy', 'crowne', 'premier', 'comfort', 'quality', 'ramada', 'wyndham', 'best', 'western', 'square', 'street', 'station', 'bridge', 'river', 'harbour', 'harbor', 'marina', 'village', 'island']);

const NO_APOSTROPHE_WORDS = new Set(`
lodge london lounge luxury lutetia lagoon lake lakes lakeside landmark lantern laurel legacy leisure lemon leopard
levant liberty lido light lighthouse lilac lily lima lime lincoln linden line lion lisbon little live liverpool living
loews loft lofts loma lombard long lookout loop lord loren loreto lorraine lotus louis louise louvre love lowell lower
loyal lucas lucerne lucia lucky lugano luisa luma lumina luna lunar lure luxe luxor lyon
dallas dana danube darling dauphin david dawn days dean deauville deccan deck deep deer delaware delft delhi delight
deluxe denali denim denmark denver depot derby desert design desire destin destination detroit devon dhaka dharma
diamond diana diego digital dinar diplomat direct discovery disney district diva divani dive divine dixie dobson dock
docklands doha dolce dolder dolomite dolomites dolphin domaine dome domina dominican dominion domus dona donegal
dorado dorchester doric dormy dorset dorsett dortmund double doubletree douglas douro dove dover down downtown dubai
dublin dubrovnik ducale duchess duke dukes dulles duluth duna duncan dundee dune dunes dunedin dupont durango durban
durham dusseldorf dutch duval
oak oaks oakland oakwood oasis oaxaca oberoi ocean oceana oceanfront oceanic oceanside octavia odessa odyssey okada
okinawa oklahoma okura olde olive oliver olivia olympia olympic olympus omaha oman omega omni ontario onyx opal opera
ophelia orange orangerie orchard orchid oregon orient oriental origin original orion orlando orleans ormond orpheus
osaka oslo ostend osteria ostia otani ottawa otter outrigger over overland overlook oviedo owen oxford oxnard oyster ozark
`.split(/\s+/).filter(Boolean));

function apostropheVariants(name) {
  const out = [];
  const tokens = String(name || '').split(' ');
  tokens.forEach((tok, i) => {
    // CamelCase elisions are always intentional (DInghilterra → d'Inghilterra, OHare → O'Hare).
    if (/^[DLO][A-Z][a-z]/.test(tok)) {
      const t2 = tokens.slice();
      t2[i] = tok[0] + "'" + tok.slice(1);
      out.push(t2.join(' '));
      return;
    }
    // Lowercase elisions (Loscar → L'oscar, Damsterdam → D'amsterdam), never common words (Lodge, Lutetia, London, Ocean).
    const low = tok.toLowerCase().replace(/[^a-z]/g, '');
    if (/^[DLOdlo][aeiouhAEIOUH][a-z]{2,}$/.test(tok) && !NO_APOSTROPHE_WORDS.has(low)) {
      const t2 = tokens.slice();
      t2[i] = tok[0] + "'" + tok.slice(1);
      out.push(t2.join(' '));
    }
  });
  return out;
}

const DIACRITIC_RESTORES = [
  [/\bmunchen\b/gi, 'München'],
  [/\bkoln\b/gi, 'Köln'],
  [/\bdusseldorf\b/gi, 'Düsseldorf'],
  [/\bzurich\b/gi, 'Zürich'],
  [/\bcancun\b/gi, 'Cancún'],
  [/\bgeneve\b/gi, 'Genève'],
  [/\bmalaga\b/gi, 'Málaga'],
  [/\bcordoba\b/gi, 'Córdoba'],
  [/\bbogota\b/gi, 'Bogotá'],
  [/\bsao paulo\b/gi, 'São Paulo'],
  [/\bbarcelo\b/gi, 'Barceló'],
  [/\bmelia\b/gi, 'Meliá']
];

export function nameQueryVariants(parsed) {
  const name = String(parsed.hotelName || '').replace(/\s+/g, ' ').trim();
  const out = [];
  const add = (n) => { const v = String(n || '').replace(/\s+/g, ' ').trim(); if (v.length >= 2 && !out.includes(v)) out.push(v); };
  add(name);
  // ASCII / accent-stripped version first when name contains accents (Hôtel Lutetia → Hotel Lutetia)
  const ascii = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (ascii !== name) add(ascii);
  // Common European/LatAm diacritic restorations (Munchen → München, Melia → Meliá, Barcelo → Barceló)
  for (const [re, rep] of DIACRITIC_RESTORES) {
    if (re.test(name)) add(name.replace(re, rep));
  }
  // LiteAPI hotelName is substring-matched: a bare distinctive token survives
  // apostrophe/brand/punctuation differences (DInghilterra → "Inghilterra", Hôtel Lutetia → "Lutetia").
  const cityTok = new Set(nameTokens(parsed.cityName || ''));
  const distinct = String(name).split(' ')
    .map((t) => (/^[DLO][A-Z][a-z]/.test(t) ? t.slice(1) : t).replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length >= 5 && !NAME_STOP.has(t.toLowerCase()) && !cityTok.has(normKey(t)) && !GENERIC_TOKENS.has(t.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  add(name.replace(/\b(hotel|h[oô]tel|the)\b/gi, ' '));
  if (distinct[0]) add(distinct[0]);
  for (const v of apostropheVariants(name)) { add(v); add(v.replace(/'/g, '\u2019')); }
  // Possessive-dropped names (Claridges -> Claridge's; Marriotts Grand Chateau -> Marriott's Grand Chateau)
  if (/^[A-Za-z]{5,}s$/i.test(name)) {
    add(name.slice(0, -1) + "'s");
  } else if (/^[A-Za-z]{5,}s\s+/i.test(name)) {
    add(name.replace(/^([A-Za-z]{5,})s(\s+)/i, "$1's$2"));
  }
  // Ampersand restoration for URL slugs that stripped `&` ("Resort Spa" -> "Resort & Spa", "Inn Suites" -> "Inn & Suites")
  if (/\b(resort|hotel|inn)\s+(spa|suites)\b/i.test(name)) {
    add(name.replace(/\b(resort|hotel|inn)\s+(spa|suites)\b/gi, '$1 & $2'));
    add(name.replace(/\s+(spa|suites)$/i, ''));
  }
  // Brand-y suffixes ("…, a Luxury Collection Hotel", "- Starhotels Collezione")
  add(name.replace(/\s*[,(-].*$/, ''));
  // Drop apostrophe-broken tokens entirely: "Hyatt Regency OHare" → "Hyatt Regency"
  const toks = name.split(' ');
  if (toks.length >= 3) add(toks.filter((t) => !/^[DLO][A-Z][a-z]/.test(t)).join(' '));
  if (parsed.cityName && !normKey(name).includes(normKey(parsed.cityName))) add(name + ' ' + parsed.cityName);
  // Leading article / "Hotel" prefix differences
  add(name.replace(/^(the|hotel|h[oô]tel)\s+/i, ''));
  if (toks.length >= 3) add(toks.slice(0, 3).join(' '));
  if (toks.length >= 2) add(toks.slice(0, 2).join(' '));
  // German/Nordic slug transliteration: moevenpick → Mövenpick / Movenpick
  if (/(oe|ue|ae)/i.test(name)) {
    add(name.replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/ae/g, 'ä'));
    add(name.replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ae/g, 'a'));
  }
  // Hyphenated brand spellings (LiteAPI substring filter is hyphen-sensitive)
  if (/\britz\s+carlton\b/i.test(name)) add(name.replace(/\britz\s+carlton\b/ig, 'Ritz-Carlton'));
  if (/\bshangri\s+la\b/i.test(name)) add(name.replace(/\bshangri\s+la\b/ig, 'Shangri-La'));
  // Inter Continental → InterContinental (LiteAPI / brand spelling)
  if (/inter\s*continental/i.test(name)) {
    add(name.replace(/inter\s*continental/ig, 'InterContinental'));
    add(name.replace(/inter\s*continental/ig, 'InterContinental').replace(/\s+by\s+ihg/ig, ''));
  }
  // Trailing inventory digit left on a token ("Yorker1")
  if (/\d$/.test(name)) add(name.replace(/\d+$/, '').trim());
  // SO/ Paris marketing cruft already stripped from slug; keep short brand form
  if (/^so\b/i.test(name)) add(name.replace(/^so\b/i, 'SO').replace(/\s+hotel.*$/i, ' Hotel').trim());
  // "… Edition" brand
  if (/\bedition\b/i.test(name)) {
    add(name.replace(/\bthe\s+downtown\s+/i, 'The ').replace(/\bcollection\b/i, 'EDITION'));
    const bits = name.replace(/\bedition\b/ig, '').replace(/\bdowntown\b/ig, '').replace(/\bthe\b/ig, ' ');
    if (parsed.cityName) add('The ' + parsed.cityName + ' EDITION');
    add(bits.replace(/\s+/g, ' ').trim() + ' EDITION');
  }
  // Marriott at place → City Marriott
  if (/\bmarriott\b/i.test(name) && parsed.cityName) add(parsed.cityName + ' Marriott Hotel');
  // AC Hotel by Marriott
  if (/^ac\b/i.test(name) || /\bac hotel\b/i.test(name)) {
    add(name.replace(/^ac\b/i, 'AC Hotel'));
    if (parsed.cityName) add('AC Hotel ' + parsed.cityName + (name.match(/ginza/i) ? ' Ginza' : ''));
  }
  // W Hotels: "W Bangkok" / "Wtoronto" → "W Hotel" + city
  if (/^w\b/i.test(name) || /^w[a-z]{3,}$/i.test(name.replace(/\s/g, ''))) {
    const city = parsed.cityName || name.replace(/^w\s*/i, '');
    add('W ' + city);
    add('W Hotel ' + city);
    add('W ' + city + ' Hotel');
  }
  return out;
}

const FALLBACK_COUNTRIES = ['US', 'GB', 'FR', 'IT', 'ES', 'DE', 'JP', 'MX', 'CA', 'AU', 'TH', 'AE'];
const RESOLVE_BUDGET_MS = 7500;
const LITE_CALL_MAX_TIMEOUT_MS = 3500;
const RESOLVE_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RESOLVE_CACHE_MAX = 600;
const LITE_DATA_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const LITE_DATA_CACHE_MAX = 800;

const resolveCache = new Map();
const inFlightResolve = new Map();
const liteDataCache = new Map();
const inFlightLiteData = new Map();

export function _resetImportCaches() {
  resolveCache.clear();
  inFlightResolve.clear();
  liteDataCache.clear();
  inFlightLiteData.clear();
}

function getLru(map, key, ttlMs, now = Date.now()) {
  const entry = map.get(key);
  if (!entry) return null;
  if (now - entry.ts >= ttlMs) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function setLru(map, key, value, maxEntries, now = Date.now()) {
  if (map.has(key)) map.delete(key);
  map.set(key, { ts: now, value });
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

async function liteApiGetUncached(url, apiKey, fetchImpl, deadline) {
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = deadline ? (deadline - Date.now()) : LITE_CALL_MAX_TIMEOUT_MS;
      if (deadline && remaining < 400) return { ok: false, rows: [] };
      const timeoutMs = deadline ? Math.max(400, Math.min(LITE_CALL_MAX_TIMEOUT_MS, remaining)) : LITE_CALL_MAX_TIMEOUT_MS;

      let timer = null;
      const ctl = new AbortController();
      let res = null;
      let json = null;
      try {
        timer = setTimeout(() => ctl.abort(), timeoutMs);
        res = await fetchImpl(url, {
          headers: { 'X-API-Key': apiKey, accept: 'application/json' },
          signal: ctl.signal
        });
        if (res && res.ok) {
          json = await res.json().catch(() => null);
        }
      } finally {
        if (timer) clearTimeout(timer);
      }

      if (!res) return { ok: false, rows: [] };
      const isRateOrServer = res.status === 429 || res.status >= 500;
      if (!isRateOrServer) {
        if (!res.ok) return { ok: false, rows: [] };
        // LiteAPI proxy may wrap rate-limit error 4290 cleanly in JSON.
        if (json && json.error && Number(json.error.code) === 4290) {
          if (attempt === 0 && (!deadline || (deadline - Date.now()) >= 1500)) {
            await new Promise((r) => setTimeout(r, 550));
            continue;
          }
          return { ok: false, rows: [] };
        }
        return { ok: true, rows: Array.isArray(json && json.data) ? json.data : [] };
      }
      if (attempt === 0) {
        const waitMs = res.status === 429 ? 550 : 300;
        if (!deadline || (deadline - Date.now()) >= waitMs + 900) {
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
      }
      return { ok: false, rows: [] };
    }
    return { ok: false, rows: [] };
  } catch {
    return { ok: false, rows: [] };
  }
}

async function liteApiGet(url, apiKey, fetchImpl, deadline, callCache) {
  if (callCache && callCache.has(url)) {
    return callCache.get(url);
  }
  const useGlobalCache = fetchImpl === globalThis.fetch;
  if (useGlobalCache) {
    const cached = getLru(liteDataCache, url, LITE_DATA_CACHE_TTL_MS);
    if (cached) return cached;

    let flight = inFlightLiteData.get(url);
    let isLeader = false;
    if (!flight) {
      isLeader = true;
      flight = liteApiGetUncached(url, apiKey, fetchImpl, deadline);
      inFlightLiteData.set(url, flight);
      flight.finally(() => {
        if (inFlightLiteData.get(url) === flight) inFlightLiteData.delete(url);
      });
    }
    const outcome = await flight;
    if (isLeader && outcome.ok) {
      setLru(liteDataCache, url, outcome.rows, LITE_DATA_CACHE_MAX);
    }
    if (callCache) callCache.set(url, outcome.rows);
    return outcome.rows;
  }

  const p = liteApiGetUncached(url, apiKey, fetchImpl, deadline).then((o) => o.rows);
  if (callCache) callCache.set(url, p);
  return p;
}

async function lookupLite(apiKey, hotelName, countryCode, cityName, baseUrl, fetchImpl, deadline, callCache) {
  const qs = new URLSearchParams();
  qs.set('hotelName', hotelName);
  if (countryCode) qs.set('countryCode', countryCode);
  if (cityName) qs.set('cityName', cityName);
  qs.set('limit', '10');
  return liteApiGet(baseUrl + '/data/hotels?' + qs.toString(), apiKey, fetchImpl, deadline, callCache);
}

async function lookupGooglePlaces(googleApiKey, textQuery, fetchImpl, deadline) {
  if (!googleApiKey || !textQuery || !String(textQuery).trim()) return [];
  if (deadline && (deadline - Date.now()) < 500) return [];
  const res = await searchGooglePlaces(String(textQuery).trim(), {
    apiKey: googleApiKey,
    language: 'en',
    pageSize: 5,
    fetchImpl,
    deadline
  });
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

async function lookupLiteByPlaceId(apiKey, placeId, baseUrl, fetchImpl, deadline, callCache) {
  if (!placeId) return [];
  const qs = new URLSearchParams();
  qs.set('placeId', placeId);
  qs.set('limit', '10');
  return liteApiGet(baseUrl + '/data/hotels?' + qs.toString(), apiKey, fetchImpl, deadline, callCache);
}

const LODGING_TYPES = new Set([
  'hotel', 'lodging', 'resort_hotel', 'motel', 'bed_and_breakfast',
  'extended_stay_hotel', 'guest_house', 'hostel', 'inn', 'campground',
  'cottage', 'private_guest_room', 'farmstay', 'cabin', 'rv_park'
]);

const NON_LODGING_TYPES = new Set([
  'shopping_mall', 'airport', 'train_station', 'subway_station', 'transit_station',
  'school', 'university', 'hospital', 'bank', 'supermarket', 'grocery_or_supermarket',
  'gas_station', 'car_dealer', 'gym', 'locality', 'political', 'administrative_area_level_1',
  'administrative_area_level_2', 'country', 'postal_code', 'geocode', 'premise', 'route',
  'street_address', 'neighborhood', 'sublocality', 'bar', 'night_club', 'restaurant', 'cafe'
]);

const US_STATE_ABBR = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS',
  'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY',
  'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC'
]);
const CA_PROV_ABBR = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'ON', 'PE', 'QC', 'SK', 'NT', 'NU', 'YT']);
const AU_STATE_ABBR = new Set(['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT']);

export function parsePlaceAddress(formattedAddress) {
  const parts = String(formattedAddress || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { cityName: '', countryCode: '' };
  let countryCode = '';
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const cleaned = parts[i].replace(/\b\d{4,}\b/g, '').trim();
    const cc = countryFromName(cleaned);
    if (cc) {
      countryCode = cc;
      break;
    }
  }
  let cityName = '';
  // Pattern: "..., New York, NY 10018, USA", "..., Jasper, AB T0E 1E0, Canada", "..., Sydney, NSW 2000, Australia"
  if (parts.length >= 3) {
    const penultCode = parts[parts.length - 2].replace(/[^A-Za-z ]/g, ' ').trim().split(/\s+/)[0]?.toUpperCase() || '';
    if (US_STATE_ABBR.has(penultCode) && (!countryCode || countryCode === 'US')) {
      cityName = parts[parts.length - 3].replace(/\b\d{4,}\b/g, '').trim();
      if (!countryCode) countryCode = 'US';
    } else if (CA_PROV_ABBR.has(penultCode) && countryCode === 'CA') {
      cityName = parts[parts.length - 3].replace(/\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b/gi, '').trim();
    } else if (AU_STATE_ABBR.has(penultCode) && countryCode === 'AU') {
      cityName = parts[parts.length - 3].replace(/\b\d{4}\b/g, '').trim();
    }
  }
  if (!cityName) {
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      const cleaned = parts[i].replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi, '').replace(/\b\d{4,}\b/g, '').trim();
      if (!cleaned) continue;
      if (isKnownCity(cleaned)) {
        cityName = cleaned;
        break;
      }
    }
  }
  if (!cityName && parts.length >= 2) {
    cityName = parts[parts.length - 2].replace(/\b\d{4,}\b/g, '').trim();
  }
  return { cityName, countryCode: countryCode || countryFromCity(cityName) };
}

function isLodgingPlace(place, parsed) {
  if (!place || !place.placeId || !place.displayName) return false;
  const types = Array.isArray(place.types) ? place.types.map((t) => String(t).toLowerCase()) : [];
  if (types.some((t) => LODGING_TYPES.has(t))) return true;
  if (types.some((t) => NON_LODGING_TYPES.has(t))) return false;
  return identityScore(place.displayName, parsed.hotelName, parsed.cityName) >= 0.85;
}

const BRAND_PAIR_WORDS = new Set(['four', 'seasons', 'holiday', 'crowne', 'plaza', 'embassy', 'best', 'western', 'days', 'mandarin', 'oriental', 'shangri', 'ritz', 'carlton', 'waldorf', 'astoria', 'park', 'grand', 'regency', 'six', 'senses', 'the']);

function hasMissingBrandLocation(wantedName, candName, candCity) {
  const wToks = nameTokens(wantedName);
  const wBrands = wToks.filter((t) => CHAIN_BRAND_TOKENS.has(t) || t === 'four' || t === 'seasons');
  if (!wBrands.length) return false;
  const nonBrand = wToks.filter((t) => t.length >= 4 && !CHAIN_BRAND_TOKENS.has(t) && !BRAND_PAIR_WORDS.has(t) && !GENERIC_TOKENS.has(t));
  if (!nonBrand.length) return false;
  const candPool = new Set([...nameTokens(candName), ...nameTokens(candCity || '')]);
  // If EVERY non-brand location/property token (e.g. "nicolosi", "bolingbrook") is completely absent
  // from both candidate name AND candidate city, the match is brand-only (e.g. Four Seasons Toronto for Nicolosi)!
  const anyHit = nonBrand.some((t) => candPool.has(t) || [...candPool].some((x) => x.length >= 4 && (x.startsWith(t) || t.startsWith(x))));
  return !anyHit;
}

function scorePlaceMatch(place, parsed, placeAddr, fromDomainQuery) {
  const dn = place.displayName || '';
  const city = parsed.cityName || placeAddr.cityName || '';
  let score = identityScore(dn, parsed.hotelName, city);
  if (parsed.rawDomainLabel) {
    const sDom = identityScore(dn, parsed.rawDomainLabel.replace(/-/g, ' '), city);
    if (sDom > score) score = sDom;
    // Compact hyphenless equality / strong containment (theritzlondon ↔ The Ritz London, claridges ↔ Claridge's)
    const cDn = normKey(dn).replace(/ /g, '');
    const cDom = normKey(parsed.rawDomainLabel).replace(/ /g, '');
    const cCity = normKey(placeAddr.cityName || '').replace(/ /g, '');
    if (cDn && cDom) {
      if (cDn === cDom || cDn + cCity === cDom || cDom === cDn.replace(/^the/, '') || cDn === cDom.replace(/^the/, '')) {
        score = Math.max(score, 0.96);
      } else if (fromDomainQuery && cDom.length >= 5 && (cDn.includes(cDom.slice(0, 5)) || cDom.includes(cDn.slice(0, 5)))) {
        score = Math.max(score, 0.85);
      }
    }
  }
  const cWanted = normKey(parsed.hotelName).replace(/ /g, '');
  const cDn = normKey(dn).replace(/ /g, '');
  if (cWanted && cDn) {
    if (cDn === cWanted) {
      // Exact full-string match (e.g. "The Connaught" beats "The Connaught Hotel")
      score = Math.max(score, 0.98) + 0.03;
    } else if (cDn === 'the' + cWanted || cWanted === 'the' + cDn) {
      score = Math.max(score, 0.96);
    }
  }
  if (parsed.cityName && placeAddr.cityName) {
    if (cityCompatible(placeAddr.cityName, parsed.cityName) || sameMetro(placeAddr.cityName, parsed.cityName)) {
      score += 0.04;
    } else if (parsed.urlCity) {
      // Different city AND different country on an explicit URL city is a hard mismatch
      score -= (parsed.countryCode && placeAddr.countryCode && parsed.countryCode !== placeAddr.countryCode) ? 0.50 : 0.35;
    } else {
      score -= 0.18;
    }
  } else if (!parsed.cityName && placeAddr.cityName && CITY_TO_COUNTRY[normKey(placeAddr.cityName)]) {
    // Disambiguate city-less luxury names ("The Connaught" London vs Wolverhampton)
    score += 0.02;
  }
  if (parsed.countryCode && placeAddr.countryCode && parsed.countryCode === placeAddr.countryCode) {
    score += 0.02;
  }
  // Brand + missing-location guard ("Four Seasons Hotel Nicolosi" ↛ "Four Seasons Hotel" in Toronto!)
  if (hasMissingBrandLocation(parsed.hotelName, dn, placeAddr.cityName || place.formattedAddress || '')) {
    score -= 0.40;
  }
  // Missing-chain-brand guard: don't let "Loews Romantic Retreats" match "Romantic Rural Retreats"
  // or "Mandarin Oriental Residences" match "Hilton West Palm Beach" in Google Places!
  const wToks = nameTokens(parsed.hotelName);
  const pTokSet = new Set(nameTokens(dn));
  const wBrands = wToks.filter((t) => CHAIN_BRAND_TOKENS.has(t));
  if (wBrands.length && !wBrands.some((b) => pTokSet.has(b))) {
    const pHasOtherBrand = [...pTokSet].some((t) => CHAIN_BRAND_TOKENS.has(t));
    if (pHasOtherBrand || !parsed.cityName) score -= 0.35;
  }
  return score;
}

const METROS = [
  ['las vegas', 'paradise', 'henderson', 'north las vegas', 'winchester', 'spring valley', 'enterprise'],
  ['orlando', 'lake buena vista', 'kissimmee', 'celebration', 'bay lake', 'winter garden', 'buena vista'],
  ['miami', 'miami beach', 'north miami beach', 'sunny isles beach', 'bal harbour', 'surfside', 'coral gables', 'doral', 'key biscayne'],
  ['new york', 'manhattan', 'brooklyn', 'queens', 'long island city', 'bronx', 'staten island'],
  ['london', 'city of london', 'westminster', 'camden', 'kensington', 'southwark', 'greater london'],
  ['paris', 'ile de france'],
  ['cancun', 'puerto morelos', 'playa del carmen', 'riviera maya', 'punta sam', 'zona hotelera'],
  ['mexico city', 'polanco', 'reforma', 'roma', 'condesa'],
  ['los angeles', 'hollywood', 'west hollywood', 'beverly hills', 'santa monica'],
  ['honolulu', 'waikiki'],
  ['tokyo', 'minato', 'shinjuku', 'chuo', 'chiyoda', 'shibuya'],
  ['chicago', 'rosemont', 'bolingbrook', 'schaumburg', 'oak brook', 'skokie', 'evanston', 'naperville', 'lombard'],
  ['dallas', 'irving', 'las colinas', 'plano', 'frisco', 'grapevine', 'arlington', 'addison'],
  ['baltimore', 'linthicum', 'linthicum heights', 'hanover', 'towson'],
  ['washington', 'arlington', 'alexandria', 'bethesda', 'silver spring', 'national harbor'],
  ['boston', 'cambridge', 'somerville', 'brookline', 'revere', 'quincy', 'waltham'],
  ['san francisco', 'south san francisco', 'burlingame', 'millbrae', 'oakland', 'sausalito'],
  ['phoenix', 'scottsdale', 'tempe', 'mesa', 'chandler', 'glendale', 'paradise valley'],
  ['atlanta', 'college park', 'east point', 'decatur', 'sandy springs', 'marietta', 'alpharetta'],
  ['houston', 'the woodlands', 'sugar land', 'katy', 'humble'],
  ['denver', 'aurora', 'englewood', 'lakewood', 'westminster', 'lone tree'],
  ['seattle', 'seatac', 'tukwila'],
  ['florence', 'fiesole', 'bagno a ripoli', 'scandicci'],
  ['amalfi', 'amalfi coast', 'ravello', 'positano', 'praiano', 'maiori', 'minori', 'sorrento'],
  ['phuket', 'panwa beach', 'kamala', 'patong', 'kata', 'karon', 'bang tao', 'mai khao', 'surin', 'rawai', 'cherngtalay', 'wichit'],
  ['krabi', 'ao nang', 'koh lanta', 'railay', 'klong muang', 'tubkaek'],
  ['koh samui', 'bophut', 'chaweng', 'lamai', 'choeng mon', 'maenam'],
  ['bali', 'legian', 'kuta', 'seminyak', 'ubud', 'nusa dua', 'jimbaran', 'sanur', 'canggu', 'uluwatu'],
  ['penang', 'batu ferringhi', 'george town', 'georgetown'],
  ['sharm el sheikh', 'nabq bay', 'naama bay', 'sharks bay', 'hadaba']
];
function sameMetro(a, b) {
  const x = normKey(a); const y = normKey(b);
  return METROS.some((g) => g.some((c) => x.includes(c)) && g.some((c) => y.includes(c)));
}

function cityCompatible(a, b) {
  const x = normKey(a);
  const y = normKey(b);
  if (!x || !y) return true;
  if (x.includes(y) || y.includes(x)) return true;
  const xt = x.split(' ');
  const yt = y.split(' ');
  const weak = new Set(['city', 'saint', 'sankt', 'san', 'santa', 'new', 'port', 'north', 'south', 'east', 'west', 'beach', 'park']);
  return xt.some((t) => t.length >= 4 && !weak.has(t) && yt.includes(t));
}

const CHAIN_BRAND_TOKENS = new Set([
  'delta', 'marriott', 'hilton', 'hyatt', 'sheraton', 'westin', 'courtyard', 'doubletree',
  'hampton', 'holiday', 'crowne', 'intercontinental', 'radisson', 'novotel', 'mercure', 'ibis',
  'sofitel', 'fairmont', 'ritz', 'waldorf', 'conrad', 'kempinski', 'accor', 'wyndham',
  'comfort', 'quality', 'ramada', 'omni', 'loews', 'kimpton', 'andaz', 'moxy', 'aloft',
  'scandic', 'nh', 'melia', 'barcelo', 'riu', 'iberostar', 'pullman', 'shangri', 'peninsula',
  'langham', 'rosewood', 'belmond', 'aman', 'sonesta', 'citizenm', 'yotel', 'hoxton',
  'fairfield', 'days', 'baymont', 'hawthorn', 'wingate', 'microtel', 'travelodge', 'econo',
  'rodeway', 'sleep', 'clarion', 'cambria', 'home2', 'homewood', 'springhill', 'towneplace',
  'candlewood', 'staybridge', 'indigo', 'voco', 'mgallery', 'swissotel', 'movenpick', 'mandarin'
]);

const PRIVATE_RENTAL_WANTED_RE = /\b(\d+\s*-?\s*bed|bedroom|flat|condo|studio|penthouse|loft|\d+br\b|bdr|apartment|apt|home|house|villa|next\s+to)\b/i;
const PRIVATE_RENTAL_CAND_RE = /\b(\d+\s*-?\s*bed(?:room)?s?\s+(?:flat|apt|apartment|condo|home|house|villa|suite)|\d+br\b|flat\s+in\b|apartment\s+(?:in|at|near|next\s+to)\b|condo\s+(?:in|at)\b|private\s+room\s+in\b|studio\s+(?:in|at|near)\b|next\s+to\b)/i;

export function pickBest(rows, parsed) {
  let best = null;
  const wantedNorm = normKey(parsed.hotelName);
  const wantedToks = nameTokens(parsed.hotelName);
  const wantedTokSet = new Set(wantedToks);
  const wantedBrands = wantedToks.filter((t) => CHAIN_BRAND_TOKENS.has(t));
  const wantedIsRental = PRIVATE_RENTAL_WANTED_RE.test(parsed.hotelName || '');
  for (const row of rows || []) {
    if (!row || !row.name) continue;
    // The URL's own country/city is a hard filter when we have it.
    const rowCc = (row.country && String(row.country).toUpperCase()) || countryFromCity(row.city) || '';
    if (parsed.urlCountry && rowCc && rowCc !== parsed.urlCountry) continue;
    // Single-token / weak wanted names must not accept a same-token hotel in
    // another city ("The Best" TR ↛ "Eindhovenseweg Best" NL; "Kensington" FR ↛ London).
    const cityInRowName = Boolean(parsed.urlCity && normKey(row.name).includes(normKey(parsed.urlCity)));
    if (parsed.urlCountry && isWeakHotelStub(parsed.hotelName) && row.city && parsed.urlCity
        && !cityInRowName && !cityCompatible(row.city, parsed.urlCity) && !sameMetro(row.city, parsed.urlCity)) continue;
    if (parsed.urlCountry && isWeakHotelStub(parsed.hotelName) && !parsed.urlCity && rowCc && rowCc !== parsed.urlCountry) continue;
    // Suburb/airport/resort municipalities ("Irving" for "The Ritz-Carlton Dallas", "Linthicum Heights"
    // for "Embassy Suites Baltimore", "Fiesole" for "Villa San Michele Florence", "Panwa Beach" for "Pullman Phuket")
    // are NOT cityOff when the hotel's own name explicitly contains the URL city!
    const cityOff = parsed.urlCity && row.city && !cityInRowName
      && !cityCompatible(row.city, parsed.urlCity) && !sameMetro(row.city, parsed.urlCity)
      && normKey(row.city).slice(0, 4) !== normKey(parsed.urlCity).slice(0, 4);
    let score = identityScore(row.name, parsed.hotelName, parsed.cityName);
    // "Hotel Renew" for "Hotel Renew Waikiki Beach": every candidate word is in
    // the wanted name, one of them distinctive, and the city agrees.
    if (score < 0.75 && row.city && parsed.cityName && (cityInRowName || cityCompatible(row.city, parsed.cityName) || sameMetro(row.city, parsed.cityName))) {
      const cw = nameTokens(row.name);
      const ww = new Set(nameTokens(parsed.hotelName));
      const weak = new Set(['south', 'north', 'east', 'west', 'city', 'new', 'old', 'park', 'inn', 'suites', 'resort', 'beach']);
      if (cw.length && cw.every((t) => ww.has(t)) && cw.some((t) => t.length >= 5 && !GENERIC_TOKENS.has(t) && !weak.has(t))) score = 0.75;
      // Long noisy slugs: candidate matches the leading wanted words
      const wl = nameTokens(parsed.hotelName);
      let lead = 0;
      while (lead < wl.length && cw.includes(wl[lead])) lead += 1;
      const leadDistinct = wl.slice(0, lead).some((t) => t.length >= 4 && !GENERIC_TOKENS.has(t) && !weak.has(t));
      if (score < 0.75 && lead >= 2 && leadDistinct && lead / cw.length >= 0.6) score = 0.75;
    }
    // Reject private flat/apartment listings when a hotel is requested
    // ("2-Bed Flat in Four Seasons hotel Sharm El Sheikh" ↛ "Four Seasons Hotel Sharm El Sheikh").
    if (!wantedIsRental && PRIVATE_RENTAL_CAND_RE.test(row.name)) {
      score -= 0.40;
    }
    // Brand + missing-location guard ("Four Seasons Hotel Nicolosi" ↛ "Four Seasons Hotel Toronto",
    // "Home2 Suites Bolingbrook Chicago" ↛ "Home2 Suites Chicago McCormick Place").
    if (score >= 0.50 && hasMissingBrandLocation(parsed.hotelName, row.name, row.city)) {
      score -= 0.35;
    }
    // Conflicting chain brand guard:
    //  1) Candidate introduces a different chain brand while missing a distinctive wanted token
    //     ("LUMA Hotel Times Square" ↛ "Delta Hotels New York Times Square")
    //  2) Wanted explicitly names a chain brand ("Days Inn Dayton North") that is MISSING from
    //     candidate while candidate has a DIFFERENT chain brand ("Fairfield Inn Dayton North").
    if (score >= 0.55 && wantedToks.length >= 2) {
      const candToks = nameTokens(row.name);
      const candSet = new Set(candToks);
      const missingDistinct = wantedToks.some((t) => t.length >= 4 && !GENERIC_TOKENS.has(t) && !candSet.has(t)
        && !candToks.some((x) => x.length >= 4 && (x.startsWith(t) || t.startsWith(x))));
      const missingWantedBrand = wantedBrands.length > 0 && !wantedBrands.some((b) => candSet.has(b));
      const extraChainBrand = candToks.some((t) => CHAIN_BRAND_TOKENS.has(t) && !wantedTokSet.has(t) && !wantedBrands.includes(t));
      if ((missingDistinct || missingWantedBrand) && extraChainBrand) {
        score -= 0.30;
      }
    }
    // Exact match on the original slug text ("Hilton Chicago") beats a looser
    // brand match once the city was split off the name.
    if (parsed.queryHint && normKey(row.name).replace(/ /g, '') === normKey(parsed.queryHint).replace(/ /g, '')) score += 0.05;
    if (parsed.cityName && row.city && normKey(row.city) === normKey(parsed.cityName)) score += 0.03;
    else if (parsed.cityName && row.city && !cityInRowName && !cityCompatible(row.city, parsed.cityName) && !sameMetro(row.city, parsed.cityName)) {
      const ct = normKey(row.name).split(' ');
      const tail = [ct.slice(-2).join(' '), ct[ct.length - 1]].find((x) => x && x.length >= 4 && isKnownCity(x));
      const named = wantedNorm.includes(normKey(parsed.cityName)) || (tail && !cityCompatible(tail, parsed.cityName))
        || (normKey(row.city).length >= 4 && normKey(row.name).includes(normKey(row.city)));
      score -= named ? 0.25 : (score >= 0.95 ? 0.1 : 0.2);
    }
    // A different city than the one in the URL path: only an exact name can survive, and barely not.
    if (cityOff) score = Math.min(score, 1) - 0.35;
    if (!best || score > best.score) best = { row, score };
  }
  return best;
}

function buildResolveCacheKey(parsed, baseUrl) {
  return [
    baseUrl,
    normKey(parsed.hotelName),
    normKey(parsed.cityName),
    String(parsed.countryCode || '').toUpperCase(),
    String(parsed.urlCountry || '').toUpperCase(),
    normKey(parsed.urlCity),
    normKey(parsed.rawDomainLabel),
    String(parsed.source || '')
  ].join('|');
}

async function runBatched(items, batchSize, worker, shouldStop) {
  for (let i = 0; i < items.length; i += batchSize) {
    if (shouldStop && shouldStop()) break;
    const slice = items.slice(i, i + batchSize);
    const results = await Promise.all(slice.map(worker));
    for (const r of results) {
      if (r) r();
    }
  }
}

export async function resolveLiteHotel(parsed, opts = {}) {
  const apiKey = opts.apiKey || process.env.LITEAPI_KEY;
  if (!apiKey || !parsed || !parsed.hotelName || parsed.matchType === 'destination') return null;

  const googleApiKey = getGoogleMapsApiKey(opts.googleApiKey);
  const baseUrl = getLiteApiBase(opts.baseUrl);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const useGlobalCache = fetchImpl === globalThis.fetch && !opts.bypassCache;
  const cacheKey = useGlobalCache ? buildResolveCacheKey(parsed, baseUrl) : '';

  if (useGlobalCache) {
    const cached = getLru(resolveCache, cacheKey, RESOLVE_CACHE_TTL_MS);
    if (cached) return cached;
    if (inFlightResolve.has(cacheKey)) {
      return await inFlightResolve.get(cacheKey);
    }
  }

  const runResolve = async () => {
    const deadline = Number(opts.deadline) > 0
      ? Number(opts.deadline)
      : (Date.now() + (Number(opts.budgetMs) > 0 ? Number(opts.budgetMs) : RESOLVE_BUDGET_MS));
    const hasBudget = (minMs = 700) => (deadline - Date.now()) >= minMs;
    const callCache = new Map();

    let target = parsed;
    const names = nameQueryVariants(target).slice(0, 10);
    let cc = target.countryCode;
    // No country: look for a known city phrase anywhere in the name
    // (priceline …/holiday-inn-new-york-city-times-square.ssp).
    if (!cc || !target.cityName) {
      const toks = normKey(target.hotelName).split(' ');
      outer: for (let n = 3; n >= 1; n -= 1) {
        for (let i = toks.length - n; i >= 0; i -= 1) {
          const phrase = toks.slice(i, i + n).join(' ');
          if (phrase.length >= 4 && !NOT_A_CITY.has(phrase) && CITY_TO_COUNTRY[phrase]) {
            const pc = CITY_TO_COUNTRY[phrase];
            if (cc && pc !== cc) continue;
            cc = pc;
            if (!target.cityName) target = { ...target, cityName: titleCase(phrase) };
            break outer;
          }
        }
      }
    }

    let best = null;
    const consider = (rows, matchTarget = target, viaPlace = false, fromSweep = false) => {
      const b = pickBest(rows, matchTarget);
      if (b && (!best || b.score > best.score)) {
        best = {
          ...b,
          viaPlace: viaPlace || Boolean(best && best.viaPlace && b.row === best.row),
          fromSweep
        };
      }
    };

    // --- TIER 1: Fast exact /data/hotels (max 4 high-signal calls) ---
    // Resolves ~85% of OTA URLs in 1 round-trip without triggering rate limits.
    const fastPlans = [];
    if (cc) {
      if (target.cityName) fastPlans.push([names[0], cc, target.cityName]);
      fastPlans.push([names[0], cc, '']);
      if (names[1] && names[1] !== names[0]) fastPlans.push([names[1], cc, '']);
      if (names[2] && names[2] !== names[0] && fastPlans.length < 4) fastPlans.push([names[2], cc, '']);
    }
    if (fastPlans.length && hasBudget(500)) {
      const results = await Promise.all(
        fastPlans.map(([n, c, city]) => lookupLite(apiKey, n, c, city, baseUrl, fetchImpl, deadline, callCache))
      );
      results.forEach((rows) => consider(rows, target, false, false));
    }

    // --- TIER 2: Google Places API bridge (places:searchText → /data/hotels?placeId=...) ---
    // Resolves boutique domains, accents, brand nicknames, and unknown countries using GOOGLE_MAPS_API_KEY.
    if (googleApiKey && (!best || best.score < 0.85 || !cc) && hasBudget(800)) {
      // Only append countryWord when URL had a strong explicit country (never bias Google Places
      // with a soft city-table guess like "Naples Italy" for "Best Western Naples Inn & Suites" in FL!).
      const countryWord = (target.urlCountry && getCountryNameByCode(target.urlCountry)) || '';
      const qParts = [target.hotelName];
      if (target.cityName && !normKey(target.hotelName).includes(normKey(target.cityName))) {
        qParts.push(target.cityName);
      }
      if (countryWord && !normKey(qParts.join(' ')).includes(normKey(countryWord))) {
        qParts.push(countryWord);
      }
      const primaryQuery = qParts.join(' ').trim();
      const placeJobs = [{ q: primaryQuery, fromDomain: false }];
      if (target.source === 'boutique' && target.sourceDomain && normKey(target.sourceDomain) !== normKey(primaryQuery)) {
        placeJobs.push({ q: target.sourceDomain, fromDomain: true });
      }

      const placeLists = await Promise.all(
        placeJobs.map((j) =>
          lookupGooglePlaces(googleApiKey, j.q, fetchImpl, deadline).then((list) => ({ list, fromDomain: j.fromDomain }))
        )
      );

      const scoredPlaces = [];
      const seenPlaceIds = new Set();
      const collectPlaces = (list, fromDomain) => {
        for (const place of list || []) {
          if (!place || !place.placeId || seenPlaceIds.has(place.placeId)) continue;
          if (!isLodgingPlace(place, target)) continue;
          const addr = parsePlaceAddress(place.formattedAddress);
          // Hard country guard against URL country
          if (target.urlCountry && addr.countryCode && addr.countryCode !== target.urlCountry) continue;
          const pScore = scorePlaceMatch(place, target, addr, fromDomain);
          const minPlaceScore = fromDomain ? 0.5 : 0.55;
          if (pScore < minPlaceScore) continue;
          seenPlaceIds.add(place.placeId);
          scoredPlaces.push({ place, addr, score: pScore });
        }
      };
      for (const r of placeLists) collectPlaces(r.list, r.fromDomain);

      if (!scoredPlaces.length && hasBudget(900) && !/\b(?:hotel|resort|inn|suites|hostel|motel|lodge|palace)\b/i.test(target.hotelName)) {
        const hotelList = await lookupGooglePlaces(googleApiKey, primaryQuery + ' hotel', fetchImpl, deadline);
        collectPlaces(hotelList, false);
      }
      if (!scoredPlaces.length && hasBudget(900) && target.source === 'boutique' && target.rawDomainLabel && normKey(target.rawDomainLabel) !== normKey(target.hotelName)) {
        const domHotelList = await lookupGooglePlaces(googleApiKey, target.rawDomainLabel + ' hotel', fetchImpl, deadline);
        collectPlaces(domHotelList, true);
      }

      scoredPlaces.sort((a, b) => b.score - a.score);

      // Parallelize top-2 placeId lookups (concurrency 2) to cut a full sequential round-trip.
      const topCandidates = scoredPlaces.slice(0, 2);
      if (topCandidates.length && (!best || best.score < 0.92) && hasBudget(600)) {
        const placeIdResults = await Promise.all(
          topCandidates.map((cand) =>
            lookupLiteByPlaceId(apiKey, cand.place.placeId, baseUrl, fetchImpl, deadline, callCache)
              .then((rows) => ({ cand, rows }))
          )
        );

        const nameFallbackJobs = [];
        for (const { cand, rows } of placeIdResults) {
          const { place, addr, score: pScore } = cand;
          const resolvedCity = target.cityName || addr.cityName || '';
          const resolvedCc = target.countryCode || addr.countryCode || '';
          const placeParsed = {
            ...target,
            hotelName: place.displayName,
            cityName: addr.cityName || target.cityName || '',
            countryCode: addr.countryCode || target.countryCode || '',
            urlCountry: target.urlCountry || '',
            urlCity: target.urlCity || '',
            queryHint: place.displayName
          };

          if (rows.length) {
            consider(rows, { ...target, cityName: resolvedCity, countryCode: resolvedCc }, true, false);
            if (pScore >= 0.65) {
              const pBest = pickBest(rows, placeParsed);
              if (pBest && pBest.score >= 0.72) {
                const bonus = pBest.row === rows[0] ? 0.04 : 0;
                const boosted = Math.min(1.05, pBest.score + bonus);
                if (!best || boosted > best.score) {
                  best = { row: pBest.row, score: boosted, viaPlace: true, fromSweep: false };
                }
              }
            }
          }

          if (pScore >= 0.65) {
            const canonicalCc = addr.countryCode || cc || '';
            if (canonicalCc) {
              nameFallbackJobs.push({ place, addr, canonicalCc, placeParsed });
            }
          }
        }

        // Fallback inside Tier 2: if placeId index missed, look up canonical Google displayName (parallel, max 2).
        if ((!best || best.score < 0.82) && nameFallbackJobs.length && hasBudget(700)) {
          const byNameResults = await Promise.all(
            nameFallbackJobs.map((job) =>
              lookupLite(apiKey, job.place.displayName, job.canonicalCc, job.addr.cityName || '', baseUrl, fetchImpl, deadline, callCache)
                .then((byNameRows) => ({ job, byNameRows }))
            )
          );
          for (const { job, byNameRows } of byNameResults) {
            if (byNameRows.length) {
              const pBest = pickBest(byNameRows, job.placeParsed);
              if (pBest && pBest.score >= 0.75 && (!best || pBest.score > best.score)) {
                best = { row: pBest.row, score: pBest.score, viaPlace: true, fromSweep: false };
              }
            }
          }
        }
      }
    }

    // --- TIER 2.5: Extended nameQueryVariants (batched concurrency 4, only if Tier 1 + 2 missed) ---
    if (cc && (!best || best.score < 0.82) && names.length > 3 && hasBudget(900)) {
      const extraNames = names.slice(3, 9);
      await runBatched(
        extraNames,
        4,
        async (n) => {
          const rows = await lookupLite(apiKey, n, cc, '', baseUrl, fetchImpl, deadline, callCache);
          return () => consider(rows, target, false, false);
        },
        () => Boolean((best && best.score >= 0.90) || !hasBudget(700))
      );
    }

    // --- TIER 3: Compact unknown-country sweep (concurrency capped at 4 with early exit >= 0.92) ---
    if ((!best || best.score < 0.85) && !cc && !target.urlCountry && hasBudget(900)) {
      await runBatched(
        FALLBACK_COUNTRIES,
        4,
        async (c) => {
          const rows = await lookupLite(apiKey, names[0], c, '', baseUrl, fetchImpl, deadline, callCache);
          return () => consider(rows, target, false, true);
        },
        () => Boolean((best && best.score >= 0.92) || !hasBudget(700))
      );
      // If a long 4+ word slug missed due to punctuation/hyphenation (e.g. "Ritz Carlton" vs "Ritz-Carlton"),
      // try the leading 3-word prefix or hyphenated brand variant across FALLBACK_COUNTRIES (batched 4).
      if (!best && names[0].split(' ').length >= 4 && hasBudget(900)) {
        const alt = names.find((n) => n !== names[0] && (n.includes('-') || n.split(' ').length === 3));
        if (alt) {
          await runBatched(
            FALLBACK_COUNTRIES,
            4,
            async (c) => {
              const rows = await lookupLite(apiKey, alt, c, '', baseUrl, fetchImpl, deadline, callCache);
              return () => consider(rows, target, false, true);
            },
            () => Boolean((best && best.score >= 0.92) || !hasBudget(700))
          );
        }
      }
    }

    // Blind unknown-country sweeps (Tier 3 without a city or Google Place) require a near-exact match
    // so generic 2-word names ("Des Bains") never match unrelated hotels in random countries.
    let acceptThreshold = (target.cityName || (best && best.viaPlace)) ? 0.7 : 0.85;
    if (best && best.fromSweep && !target.cityName && !best.viaPlace) {
      acceptThreshold = nameTokens(target.hotelName).length <= 2 ? 0.96 : 0.9;
    }
    if (!best || best.score < acceptThreshold) return null;
    const row = best.row;
    const rawDesc = String(row.hotelDescription || row.description || '')
      .replace(/<(?:\/p|p|\/div|div|br|li|h[1-6])[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/\s+/g, ' ')
      .trim();
    return {
      id: row.id || '',
      name: row.name,
      city: row.city || target.cityName,
      country: (row.country || target.countryCode || '').toUpperCase(),
      score: best.score,
      photo: row.main_photo || row.thumbnail || '',
      stars: row.stars != null && Number.isFinite(Number(row.stars)) ? Number(row.stars) : null,
      rating: row.rating != null && Number.isFinite(Number(row.rating)) ? Number(row.rating) : null,
      description: rawDesc.length > 320 ? rawDesc.slice(0, 320).trim() : rawDesc
    };
  };

  if (!useGlobalCache) {
    return await runResolve();
  }

  const flight = runResolve();
  inFlightResolve.set(cacheKey, flight);
  flight.finally(() => {
    if (inFlightResolve.get(cacheKey) === flight) inFlightResolve.delete(cacheKey);
  });
  const result = await flight;
  if (result && result.id) {
    setLru(resolveCache, cacheKey, result, RESOLVE_CACHE_MAX);
  }
  return result;
}
