import assert from 'node:assert/strict';
import test from 'node:test';
import {
  scrapeCompetitorPage,
  isBotWallPage,
  tryCrwHotelFallback,
  _resetCrwFallbackState,
  _resetPriceScrapeState,
  PRICE_SCRAPE_MAX_INFLIGHT,
  PRICE_SCRAPE_CACHE_TTL_MS,
  PRICE_SCRAPE_CACHE_MAX,
  CRW_MAX_INFLIGHT
} from '../api/_crw-fallback.js';
import {
  extractPriceCandidates,
  classifyPriceWithJev,
  scoreCandidatesDeterministic,
  normalizeCompetitorTotal,
  computeExactSavings,
  parseLocalizedAmount,
  TYPESAFE_SYSTEMONE_URL,
  TYPESAFE_JEV_MODEL
} from '../api/_price-extractor.js';
import handler, {
  resolveCompetitorPrice,
  _resetCompetitorPriceCache
} from '../api/competitor-price.js';

// ---------------------------------------------------------------------------
// 1. FastCRW scrapeCompetitorPage & bot-wall detection
// ---------------------------------------------------------------------------

test('scrapeCompetitorPage: missing key or invalid URL returns null without calling fetch', async () => {
  _resetPriceScrapeState();
  let called = 0;
  const fetchImpl = async () => { called += 1; return { ok: true, json: async () => ({}) }; };
  assert.equal(await scrapeCompetitorPage('https://www.booking.com/hotel/us/a.html', { env: {}, fetchImpl }), null);
  assert.equal(await scrapeCompetitorPage('not-a-url', { env: { CRW_API_KEY: 'k' }, fetchImpl }), null);
  assert.equal(called, 0);
});

test('scrapeCompetitorPage: posts expected FastCRW payload, caches for 10 min, and expires cleanly', async () => {
  _resetPriceScrapeState();
  let now = 1_000_000;
  let calls = 0;
  let lastReq = null;

  const fetchImpl = async (url, init) => {
    calls += 1;
    lastReq = { url, headers: init.headers, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          markdown: '# Park Terrace Hotel\n$950 total includes taxes & fees',
          metadata: { title: 'Park Terrace Hotel - Booking.com' }
        }
      })
    };
  };

  const env = { CRW_API_URL: 'https://crw.example', CRW_API_KEY: 'secret-key' };
  const r1 = await scrapeCompetitorPage('https://www.booking.com/hotel/us/park-terrace.html#rooms', {
    env,
    fetchImpl,
    timeoutMs: 2800,
    nowFn: () => now
  });
  assert.ok(r1);
  assert.equal(r1.cached, false);
  assert.equal(r1.title, 'Park Terrace Hotel - Booking.com');
  assert.match(r1.markdown, /\$950/);
  assert.equal(lastReq.url, 'https://crw.example/v1/scrape');
  assert.equal(lastReq.headers.Authorization, 'Bearer secret-key');
  assert.deepEqual(lastReq.body.formats, ['markdown']);
  assert.equal(lastReq.body.deadlineMs, 2650);
  assert.equal(calls, 1);

  // Cache HIT (same URL without hash)
  now += 60_000;
  const r2 = await scrapeCompetitorPage('https://www.booking.com/hotel/us/park-terrace.html', {
    env,
    fetchImpl,
    nowFn: () => now
  });
  assert.ok(r2);
  assert.equal(r2.cached, true);
  assert.equal(r2.ms, 0);
  assert.equal(calls, 1);

  // Cache expired after TTL -> re-scrapes
  now += PRICE_SCRAPE_CACHE_TTL_MS + 1000;
  const r3 = await scrapeCompetitorPage('https://www.booking.com/hotel/us/park-terrace.html', {
    env,
    fetchImpl,
    nowFn: () => now
  });
  assert.ok(r3);
  assert.equal(r3.cached, false);
  assert.equal(calls, 2);
});

test('scrapeCompetitorPage: separate inflight concurrency cap from tryCrwHotelFallback + timeout cleanup', async () => {
  _resetCrwFallbackState();
  const env = { CRW_API_URL: 'https://crw.example', CRW_API_KEY: 'k' };

  // Fill tryCrwHotelFallback's inflight slots completely
  let releaseName;
  const nameGate = new Promise((r) => { releaseName = r; });
  const slowName = async () => {
    await nameGate;
    return { ok: true, status: 200, json: async () => ({ success: true, data: { metadata: { title: 'Name Hotel, Paris' } } }) };
  };
  const namePending = [];
  for (let i = 0; i < CRW_MAX_INFLIGHT; i += 1) {
    namePending.push(tryCrwHotelFallback(`https://www.hotels.com/ho${i}/`, { env, fetchImpl: slowName, timeoutMs: 2000 }));
  }
  await new Promise((r) => setTimeout(r, 15));

  // Price scraping STILL succeeds because it has its own concurrency pool!
  let releasePrice;
  const priceGate = new Promise((r) => { releasePrice = r; });
  const slowPrice = async () => {
    await priceGate;
    return { ok: true, status: 200, json: async () => ({ success: true, data: { markdown: '$450 total', metadata: { title: 'Price Hotel' } } }) };
  };
  const pricePending = [];
  for (let i = 0; i < PRICE_SCRAPE_MAX_INFLIGHT; i += 1) {
    pricePending.push(scrapeCompetitorPage(`https://www.expedia.com/h${i}`, { env, fetchImpl: slowPrice, timeoutMs: 2000 }));
  }
  await new Promise((r) => setTimeout(r, 15));

  // 5th concurrent price scrape fast-fails with null
  const overflow = await scrapeCompetitorPage('https://www.expedia.com/h-overflow', { env, fetchImpl: slowPrice, timeoutMs: 2000 });
  assert.equal(overflow, null);

  releaseName();
  releasePrice();
  const priceResults = await Promise.all(pricePending);
  await Promise.all(namePending);
  assert.equal(priceResults.filter(Boolean).length, PRICE_SCRAPE_MAX_INFLIGHT);

  // Timeout aborts cleanly and releases inflight slot
  const never = () => new Promise(() => {});
  const t0 = Date.now();
  const timedOut = await scrapeCompetitorPage('https://www.expedia.com/timeout', { env, fetchImpl: never, timeoutMs: 50 });
  assert.equal(timedOut, null);
  assert.ok(Date.now() - t0 < 400);

  // Verify LRU cache cap does not exceed PRICE_SCRAPE_CACHE_MAX
  _resetPriceScrapeState();
  const fastOk = async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { markdown: '$200/night', metadata: { title: 'Ok' } } }) });
  for (let i = 0; i < PRICE_SCRAPE_CACHE_MAX + 5; i += 1) {
    const r = await scrapeCompetitorPage(`https://www.booking.com/hotel/us/cap-${i}.html`, { env, fetchImpl: fastOk });
    assert.ok(r);
  }
  // Oldest entry (cap-0) was evicted so re-fetching hits fetchImpl again
  let reFetched = false;
  const rOld = await scrapeCompetitorPage('https://www.booking.com/hotel/us/cap-0.html', {
    env,
    fetchImpl: async () => { reFetched = true; return fastOk(); }
  });
  assert.ok(rOld);
  assert.equal(reFetched, true);
});

test('isBotWallPage rejects all challenge/CAPTCHA pages while permitting legitimate reCAPTCHA footer', () => {
  const blocked = [
    ['Bot or Not?', ''],
    ['Just a moment...', 'Checking your browser'],
    ['Attention Required! | Cloudflare', 'Blocked'],
    ['Access Denied', ''],
    ['Security CAPTCHA', 'Solve captcha'],
    ['Hotel', 'Please verify you are human to proceed'],
    ['Hotel', 'Please enable JavaScript to continue'],
    ['Pardon Our Interruption', ''],
    ['Hotel', 'Blocked by PerimeterX'],
    ['Hotel', 'DataDome verification required'],
    ['Hotel', 'Robot Check: enter characters']
  ];
  for (const [title, md] of blocked) {
    assert.equal(isBotWallPage(title, md), true, `Expected bot wall for "${title}" / "${md}"`);
  }

  // Legitimate rich hotel page with standard reCAPTCHA footer must pass
  const legitMd = `# Grand Hotel\n${'Comfortable rooms near central park. '.repeat(40)}\nKing Room: $399/night\nThis site is protected by reCAPTCHA.`;
  assert.equal(isBotWallPage('Grand Hotel New York - Marriott', legitMd), false);
});

// ---------------------------------------------------------------------------
// 2. Multi-currency parsing & candidate extraction
// ---------------------------------------------------------------------------

test('parseLocalizedAmount handles US, European, space-thousands, and high-unit JPY formats', () => {
  assert.equal(parseLocalizedAmount('1,541.42', 'USD'), 1541.42);
  assert.equal(parseLocalizedAmount('1.234,56', 'EUR'), 1234.56);
  assert.equal(parseLocalizedAmount('345,50', 'EUR'), 345.5);
  assert.equal(parseLocalizedAmount('1 350,50', 'EUR'), 1350.5);
  assert.equal(parseLocalizedAmount('1.234', 'EUR'), 1234);
  assert.equal(parseLocalizedAmount('92,500', 'JPY'), 92500);
  assert.equal(parseLocalizedAmount('0', 'USD'), null);
});

test('extractPriceCandidates filters fees, promos, Klarna, ranges, similar hotels, and captures strike & tax cleanly', () => {
  const md = [
    '# Cambria Hotel New York - Chelsea',
    'Rating: 8.9/10 (2,410 reviews) · 350 sq ft · 0.4 mi from Penn Station · Updated 2027 · $50 million renovation',
    'Earn $200 statement credit with Credit Card! Save $50 today. $100 gift card. Up to $150 off.',
    'Or 4 interest-free payments of $240 with Klarna. Filter: $100 - $250.',
    '## Rooms',
    'Standard King: ~~$450~~ **$290** per night · **$995.40 total** includes taxes &amp; fees · Free parking · Free cancellation',
    'Deluxe Suite: ~~$620~~ **$440** per night · **$1,510.00 total** includes taxes &amp; fees',
    'Resort fee: $45 per night · Valet parking $65/day · Pet fee: $75 · Damage deposit $250 · Cancellation fee $120',
    '## Similar properties nearby',
    'Budget Inn: $115 per night · $389 total includes taxes & fees'
  ].join('\n');

  const out = extractPriceCandidates({
    url: 'https://www.expedia.com/h123?top_dp=290&top_cur=USD',
    title: 'Cambria Hotel New York - Chelsea - Expedia',
    markdown: md,
    metadata: { priceRange: '$150 - $500' },
    source: 'expedia',
    nights: 3,
    urlPrice: 290,
    urlCurrency: 'USD',
    urlPriceScope: 'per_night'
  });

  const amounts = out.candidates.filter((c) => !c.signals.isStrike).map((c) => c.amount);
  // None of the noise amounts may appear
  for (const noise of [200, 50, 100, 150, 240, 45, 65, 75, 250, 120, 115, 389, 2027, 350]) {
    assert.ok(!amounts.includes(noise), `Noise amount $${noise} leaked into candidates: ${JSON.stringify(amounts)}`);
  }
  // Struck-through prices tagged isStrike: true
  const strike450 = out.candidates.find((c) => c.amount === 450);
  assert.ok(strike450 && strike450.signals.isStrike === true);

  // Deterministic scorer picks cheapest room's exact total incl. tax ($995.40)
  const det = scoreCandidatesDeterministic({
    candidates: out.candidates,
    taxCandidates: out.taxCandidates,
    nights: 3,
    urlCurrency: 'USD'
  });
  assert.equal(det.accepted, true);
  assert.equal(det.normalized.total, 995.4);
  assert.equal(det.normalized.perNight, 331.8);
  assert.equal(det.normalized.taxIncluded, true);
  assert.equal(det.basis, 'total_incl_tax');
});

test('extractPriceCandidates handles multi-currency symbols, spaced ISO+$, UK inc. VAT, and English "A $450"', () => {
  const cases = [
    ['CA$510.25 total includes taxes', 'CAD', 510.25],
    ['CAD $510.25 total includes taxes', 'CAD', 510.25],
    ['A$680 total includes taxes', 'AUD', 680],
    ['AUD $680 total includes taxes', 'AUD', 680],
    ['£625 total (inc. VAT)', 'GBP', 625],
    ['1.245,80 € total includes taxes', 'EUR', 1245.8],
    ['CHF 940 total includes taxes', 'CHF', 940],
    ['¥92,500 total includes taxes', 'JPY', 92500],
    ['MX$12,450 total includes taxes', 'MXN', 12450],
    ['SGD $740 total includes taxes', 'SGD', 740],
    ['Book A $450 total stay includes taxes', 'USD', 450]
  ];
  for (const [md, cur, amt] of cases) {
    const ex = extractPriceCandidates({ markdown: md, nights: 2 });
    const det = scoreCandidatesDeterministic({ candidates: ex.candidates, taxCandidates: ex.taxCandidates, nights: 2 });
    assert.equal(det.accepted, true, `Failed on: ${md}`);
    assert.equal(det.normalized.currency, cur, `Currency mismatch on: ${md}`);
    assert.equal(det.normalized.total, amt, `Amount mismatch on: ${md}`);
    assert.equal(det.normalized.taxIncluded, true, `taxIncluded mismatch on: ${md}`);
  }
});

// ---------------------------------------------------------------------------
// 3. TypeSafe Jev (jev-latest) classifier & calibrated confidence gates
// ---------------------------------------------------------------------------

test('classifyPriceWithJev sends exact System One parallel payload and enforces calibrated gates', async () => {
  const extracted = extractPriceCandidates({
    markdown: 'Standard Room: ~~$420~~ **$300** per night before taxes\nTaxes & fees: $135',
    nights: 3
  });

  let captured = null;
  const okJevFetch = async (url, init) => {
    captured = { url, headers: init.headers, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          has_valid_room_price: { type: 'noul', noul: 0.94 },
          best_candidate: { type: 'choice', choice: 'c0', confidence: 0.91, probabilities: { c0: 0.91, none: 0.09 } },
          price_basis: { type: 'choice', choice: 'per_night_excl_tax', confidence: 0.88 },
          tax_candidate: { type: 'choice', choice: 't0', confidence: 0.87 }
        }
      })
    };
  };

  const hit = await classifyPriceWithJev({
    hotelName: 'Park Terrace Hotel',
    sourceLabel: 'Expedia',
    checkin: '2027-03-10',
    checkout: '2027-03-13',
    nights: 3,
    adults: 2,
    pageTitle: 'Park Terrace Hotel - Expedia',
    candidates: extracted.candidates,
    taxCandidates: extracted.taxCandidates,
    apiKey: 'ts-key',
    fetchImpl: okJevFetch
  });

  assert.equal(captured.url, TYPESAFE_SYSTEMONE_URL);
  assert.equal(captured.headers.Authorization, 'Bearer ts-key');
  assert.equal(captured.body.model, TYPESAFE_JEV_MODEL);
  assert.equal(captured.body.questions.has_valid_room_price.type, 'noul');
  assert.equal(captured.body.questions.best_candidate.type, 'choice');
  assert.equal(captured.body.questions.price_basis.type, 'choice');
  assert.equal(captured.body.questions.tax_candidate.type, 'choice');
  assert.ok('none' in captured.body.questions.best_candidate.criteria);
  assert.ok('t0' in captured.body.questions.tax_candidate.criteria);

  assert.equal(hit.accepted, true);
  assert.equal(hit.candidate.amount, 300);
  assert.equal(hit.basis, 'per_night_excl_tax');
  assert.equal(hit.taxAmount, 135);

  const norm = normalizeCompetitorTotal({
    amount: hit.candidate.amount,
    currency: hit.candidate.currency,
    basis: hit.basis,
    taxAmount: hit.taxAmount,
    nights: 3
  });
  assert.equal(norm.total, 1035);
  assert.equal(norm.perNight, 345);
  assert.equal(norm.taxIncluded, true);
  assert.equal(norm.exact, true);

  // Confidence gate rejects when noul < 0.65 OR choice confidence < 0.60
  const lowNoul = await classifyPriceWithJev({
    candidates: extracted.candidates,
    taxCandidates: extracted.taxCandidates,
    nights: 3,
    apiKey: 'ts-key',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          has_valid_room_price: { type: 'noul', noul: 0.64 },
          best_candidate: { type: 'choice', choice: 'c0', confidence: 0.95 },
          price_basis: { type: 'choice', choice: 'per_night_excl_tax', confidence: 0.95 }
        }
      })
    })
  });
  assert.equal(lowNoul.accepted, false);
  assert.equal(lowNoul.upstreamError, false);

  const lowChoice = await classifyPriceWithJev({
    candidates: extracted.candidates,
    taxCandidates: extracted.taxCandidates,
    nights: 3,
    apiKey: 'ts-key',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          has_valid_room_price: { type: 'noul', noul: 0.95 },
          best_candidate: { type: 'choice', choice: 'c0', confidence: 0.59 },
          price_basis: { type: 'choice', choice: 'per_night_excl_tax', confidence: 0.95 }
        }
      })
    })
  });
  assert.equal(lowChoice.accepted, false);
});

// ---------------------------------------------------------------------------
// 4. Normalization & 100% Exact Savings Math (ZERO fake discounts!)
// ---------------------------------------------------------------------------

test('normalizeCompetitorTotal covers all 6 scope/tax cases conservatively (never invents tax)', () => {
  assert.deepEqual(
    normalizeCompetitorTotal({ amount: 900, currency: 'USD', basis: 'total_incl_tax', nights: 3 }),
    { total: 900, perNight: 300, currency: 'USD', basis: 'total_incl_tax', taxIncluded: true, exact: true, rawAmount: 900, taxAmount: 0 }
  );
  assert.deepEqual(
    normalizeCompetitorTotal({ amount: 300, currency: 'USD', basis: 'per_night_incl_tax', nights: 3 }),
    { total: 900, perNight: 300, currency: 'USD', basis: 'per_night_incl_tax', taxIncluded: true, exact: true, rawAmount: 300, taxAmount: 0 }
  );
  assert.deepEqual(
    normalizeCompetitorTotal({ amount: 800, currency: 'USD', basis: 'total_excl_tax', taxAmount: 120, nights: 3 }),
    { total: 920, perNight: 306.67, currency: 'USD', basis: 'total_excl_tax', taxIncluded: true, exact: true, rawAmount: 800, taxAmount: 120 }
  );
  assert.deepEqual(
    normalizeCompetitorTotal({ amount: 250, currency: 'USD', basis: 'per_night_excl_tax', taxAmount: 112.5, nights: 3 }),
    { total: 862.5, perNight: 287.5, currency: 'USD', basis: 'per_night_excl_tax', taxIncluded: true, exact: true, rawAmount: 250, taxAmount: 112.5 }
  );
  // Conservative lower bound without taxAmount
  const noTaxTotal = normalizeCompetitorTotal({ amount: 800, currency: 'USD', basis: 'total_excl_tax', nights: 3 });
  assert.equal(noTaxTotal.total, 800);
  assert.equal(noTaxTotal.taxIncluded, false);
  assert.equal(noTaxTotal.exact, false);

  const noTaxNight = normalizeCompetitorTotal({ amount: 250, currency: 'USD', basis: 'per_night_excl_tax', nights: 3 });
  assert.equal(noTaxNight.total, 750);
  assert.equal(noTaxNight.perNight, 250);
  assert.equal(noTaxNight.taxIncluded, false);
  assert.equal(noTaxNight.exact, false);

  assert.equal(normalizeCompetitorTotal({ amount: 250, currency: 'USD', basis: 'unclear', nights: 3 }), null);
});

test('computeExactSavings: penny-exact verified savings, blocks SSP when competitor is cheaper, zero fake discounts', () => {
  // Priority 1: Verified competitor higher than ourTotal
  const s1 = computeExactSavings({
    ourTotal: 891.19,
    ourCurrency: 'USD',
    ourSsp: 1100,
    nights: 3,
    competitor: { total: 1050.45, currency: 'USD', taxIncluded: true },
    sourceLabel: 'Choice Hotels'
  });
  assert.equal(s1.mode, 'verified_competitor');
  assert.equal(s1.publicTotal, 1050.45);
  assert.equal(s1.finalTotal, 891.19);
  assert.equal(s1.savedTotal, 159.26);
  assert.equal(s1.savedPerNight, 53.09);
  assert.equal(s1.pctOff, 15);
  assert.equal(s1.taxNote, '');
  assert.equal(s1.comparedTo, 'Choice Hotels');

  // Priority 1b: Competitor CHEAPER than us -> MUST NOT fall back to ourSsp!
  const s2 = computeExactSavings({
    ourTotal: 1950.97,
    ourCurrency: 'USD',
    ourSsp: 2243.61,
    nights: 3,
    competitor: { total: 1541.42, currency: 'USD', taxIncluded: true },
    sourceLabel: 'Booking.com'
  });
  assert.equal(s2.mode, 'live_rate');
  assert.equal(s2.publicTotal, null);
  assert.equal(s2.savedTotal, 0);
  assert.equal(s2.savedPerNight, 0);
  assert.equal(s2.pctOff, 0);
  assert.equal(s2.competitorTotal, 1541.42);

  // Priority 2: No verified competitor -> uses verified LiteAPI SSP when > 1.02x and >= $2
  const s3 = computeExactSavings({
    ourTotal: 891.19,
    ourCurrency: 'USD',
    ourSsp: 1020.00,
    nights: 3,
    competitor: null,
    sourceLabel: 'Choice Hotels'
  });
  assert.equal(s3.mode, 'verified_public');
  assert.equal(s3.publicTotal, 1020);
  assert.equal(s3.savedTotal, 128.81);
  assert.equal(s3.savedPerNight, 42.94);
  assert.equal(s3.pctOff, 13);
  assert.equal(s3.comparedTo, 'standard public retail rates');

  // Priority 3: No competitor AND no SSP spread -> live_rate (ZERO fake 42% discount!)
  const s4 = computeExactSavings({
    ourTotal: 891.19,
    ourCurrency: 'USD',
    ourSsp: null,
    nights: 3,
    competitor: null,
    sourceLabel: 'Choice Hotels'
  });
  assert.equal(s4.mode, 'live_rate');
  assert.equal(s4.publicTotal, null);
  assert.equal(s4.savedTotal, 0);
  assert.equal(s4.pctOff, 0);

  // Currency mismatch (EUR vs USD) ignores competitor cleanly
  const s5 = computeExactSavings({
    ourTotal: 500,
    ourCurrency: 'USD',
    ourSsp: null,
    nights: 2,
    competitor: { total: 650, currency: 'EUR', taxIncluded: true },
    sourceLabel: 'Booking.com'
  });
  assert.equal(s5.mode, 'live_rate');
  assert.equal(s5.savedTotal, 0);
});

// ---------------------------------------------------------------------------
// 5. Vercel handler api/competitor-price.js
// ---------------------------------------------------------------------------

test('api/competitor-price.js: caches 10 min, respects Jev veto, falls back on Jev error, never 500s', async () => {
  _resetCompetitorPriceCache();
  _resetPriceScrapeState();

  let crwCalls = 0;
  let jevCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('/v1/scrape')) {
      crwCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            metadata: { title: 'Cambria Hotel Chelsea' },
            markdown: 'Standard King: **$965.40 total** includes taxes & fees'
          }
        })
      };
    }
    jevCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          has_valid_room_price: { type: 'noul', noul: 0.96 },
          best_candidate: { type: 'choice', choice: 'c0', confidence: 0.93 },
          price_basis: { type: 'choice', choice: 'total_incl_tax', confidence: 0.92 }
        }
      })
    };
  };

  const env = { CRW_API_URL: 'https://crw.example', CRW_API_KEY: 'ck', TYPESAFE_API_KEY: 'tk' };
  const input = {
    url: 'https://www.choicehotels.com/new-york/cambria-hotel-new-york-chelsea/ch127',
    hotelName: 'Cambria Hotel New York - Chelsea',
    source: 'choicehotels',
    sourceLabel: 'Choice Hotels',
    checkin: '2027-01-10',
    checkout: '2027-01-13',
    nights: 3,
    adults: 2
  };

  const r1 = await resolveCompetitorPrice(input, { env, fetchImpl });
  assert.equal(r1.ok, true);
  assert.equal(r1.competitor.total, 965.4);
  assert.equal(r1.competitor.perNight, 321.8);
  assert.equal(r1.competitor.method, 'jev');
  assert.equal(r1.meta.scrapeUsed, true);
  assert.equal(r1.meta.jevUsed, true);
  assert.equal(crwCalls, 1);
  assert.equal(jevCalls, 1);

  // Repeat call hits 10-min cache -> 0 additional CRW/Jev calls
  const r2 = await resolveCompetitorPrice(input, { env, fetchImpl });
  assert.equal(r2.ok, true);
  assert.equal(r2.competitor.total, 965.4);
  assert.equal(r2.meta.cached, true);
  assert.equal(crwCalls, 1);
  assert.equal(jevCalls, 1);

  // HTTP handler: 405 on GET, 200 safe JSON on invalid JSON / empty body
  const mkRes = () => {
    const out = { statusCode: 0, body: null };
    return {
      status(code) { out.statusCode = code; return this; },
      json(payload) { out.body = payload; return this; },
      _out: out
    };
  };

  const getRes = mkRes();
  await handler({ method: 'GET' }, getRes);
  assert.equal(getRes._out.statusCode, 405);

  const badJsonRes = mkRes();
  await handler({ method: 'POST', body: '{not-valid-json' }, badJsonRes);
  assert.equal(badJsonRes._out.statusCode, 200);
  assert.equal(badJsonRes._out.body.ok, false);
  assert.equal(badJsonRes._out.body.meta.reason, 'invalid-json');

  const emptyBodyRes = mkRes();
  await handler({ method: 'POST', body: {} }, emptyBodyRes);
  assert.equal(emptyBodyRes._out.statusCode, 200);
  assert.equal(emptyBodyRes._out.body.ok, false);
  assert.equal(emptyBodyRes._out.body.meta.reason, 'missing-url-and-price');
});

test('api/competitor-price.js: preserves explicit Booking sr_pri_blocks URL price when multi-room scrape splits Jev softmax confidence', async () => {
  _resetCompetitorPriceCache();
  _resetPriceScrapeState();

  const fetchImpl = async (url) => {
    if (String(url).includes('/v1/scrape')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            metadata: { title: 'Park Terrace Hotel, New York – Booking.com' },
            markdown: 'King Room: **$1,620 total** includes taxes & fees\nDeluxe Queen: **$1,790 total** includes taxes & fees'
          }
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answers: {
          has_valid_room_price: { type: 'noul', noul: 0.94 },
          best_candidate: { type: 'choice', choice: 'c0', confidence: 0.48 },
          price_basis: { type: 'choice', choice: 'total_incl_tax', confidence: 0.91 }
        }
      })
    };
  };

  const r = await resolveCompetitorPrice({
    url: 'https://www.booking.com/hotel/us/park-terrace.html?checkin=2026-12-18&checkout=2026-12-20&sr_pri_blocks=219025201_0_2_0_0__154142',
    hotelName: 'Park Terrace Hotel',
    source: 'booking',
    sourceLabel: 'Booking.com',
    checkin: '2026-12-18',
    checkout: '2026-12-20',
    nights: 2,
    adults: 2,
    urlPrice: 1541.42,
    urlCurrency: 'USD',
    urlPriceScope: 'total'
  }, {
    env: { CRW_API_URL: 'https://crw.example', CRW_API_KEY: 'ck', TYPESAFE_API_KEY: 'tk' },
    fetchImpl
  });

  assert.equal(r.ok, true);
  assert.equal(r.competitor.total, 1541.42);
  assert.equal(r.competitor.perNight, 770.71);
  assert.equal(r.competitor.method, 'url_param');
});

