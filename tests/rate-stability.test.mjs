// node --test tests/rate-stability.test.mjs
// Verifies 3-layer LiteAPI rate stabilization:
//   1. api/liteapi.js (default timeout: 8, 10-min LRU cache, in-flight dedup,
//      roomMapping fallback, 429/5xx retry, zero error/booking caching)
//   2. cg-rates.js (shared sessionStorage snapshot contract, TTL, QuotaExceeded,
//      cgFetchStableHotelRates fallback, cgBestRateDetailed tax/SSP math)
//   3. hotel-detail.html & search-results.html integration & zero-missing-dates hydration
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import liteapiHandler, {
  _resetRatesCache,
  _getRatesCacheSize,
  _canonicalRatesKey
} from '../api/liteapi.js';

const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');
const hotelDetailHtml = readFileSync(new URL('../hotel-detail.html', import.meta.url), 'utf8');
const searchResultsHtml = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: '',
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { headers[String(k).toLowerCase()] = v; return this; },
    json(obj) {
      headers['content-type'] = 'application/json';
      this.body = JSON.stringify(obj);
      return this;
    },
    send(text) { this.body = String(text ?? ''); return this; }
  };
}

function makeRatesPayload(hotelId = 'lp73e9e', amount = 891.19, ssp = 1005.26, mappedRoomId = undefined) {
  const rate = {
    name: '2 Queen Beds, Nonsmoking',
    boardName: 'Room Only',
    maxOccupancy: 4,
    retailRate: {
      total: [{ amount, currency: 'USD' }],
      suggestedSellingPrice: [{ amount: ssp, currency: 'USD' }],
      taxesAndFees: [
        { included: true, description: 'TaxAmount', amount: 11.25, currency: 'USD' },
        { included: true, description: 'TaxPercent', amount: 110.86, currency: 'USD' }
      ]
    },
    cancellationPolicies: {
      refundableTag: 'RFN',
      cancelPolicyInfos: [{ cancelTime: '2027-01-08 02:00:00' }]
    }
  };
  if (mappedRoomId !== undefined) rate.mappedRoomId = mappedRoomId;
  return {
    data: [
      {
        hotelId,
        roomTypes: [{ roomTypeId: 'rt1', rates: [rate] }]
      }
    ]
  };
}

function makeMockStorage({ failQuotaOnce = false, alwaysThrow = false } = {}) {
  const store = new Map();
  let threwOnce = false;
  return {
    _store: store,
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) {
      if (alwaysThrow) throw new Error('SecurityError');
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      if (alwaysThrow) throw new Error('SecurityError');
      if (failQuotaOnce && !threwOnce) {
        threwOnce = true;
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(k, String(v));
    },
    removeItem(k) {
      if (alwaysThrow) throw new Error('SecurityError');
      store.delete(k);
    }
  };
}

function makeRatesVm({ sessionStorage = makeMockStorage(), cgApiFetch = null, nowFn = null } = {}) {
  const RealDate = Date;
  class MockDate extends RealDate {
    static now() { return nowFn ? nowFn() : RealDate.now(); }
  }
  const ctx = {
    Date: nowFn ? MockDate : Date,
    Math,
    Number,
    String,
    Object,
    Array,
    Boolean,
    JSON,
    Infinity,
    NaN,
    isNaN,
    isFinite,
    encodeURIComponent,
    sessionStorage,
    cgApiFetch
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  return ctx;
}

// =========================================================================
// PART A: api/liteapi.js server-side rate stabilization
// =========================================================================

test('api/liteapi.js: injects default timeout: 8, strips skipCache, and returns cache HIT on canonical repeat', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return {
      status: 200,
      text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19))
    };
  };

  try {
    // 1. First request omits timeout -> default timeout: 8 injected, MISS
    const res1 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp2', 'lp73e9e'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US'
      }
    }, res1);

    assert.equal(res1.statusCode, 200);
    assert.equal(res1.headers['x-cg-rates-cache'], 'MISS');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.timeout, 8);
    assert.equal(_getRatesCacheSize(), 1);

    // 2. Canonical repeat (reordered hotelIds, lowercase currency, explicit timeout: 10) -> HIT
    const res2 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        currency: 'usd',
        checkout: '2027-01-13',
        checkin: '2027-01-10',
        guestNationality: 'us',
        occupancies: [{ adults: 2 }],
        hotelIds: ['lp73e9e', 'lp2'],
        timeout: 10
      }
    }, res2);

    assert.equal(res2.statusCode, 200);
    assert.equal(res2.headers['x-cg-rates-cache'], 'HIT');
    assert.equal(calls.length, 1, 'cache HIT must not hit upstream');
    assert.equal(res2.body, res1.body);

    // 3. Explicit skipCache: true bypasses cache and strips skipCache before forwarding
    const res3 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp73e9e', 'lp2'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US',
        skipCache: true
      }
    }, res3);

    assert.equal(res3.statusCode, 200);
    assert.equal(res3.headers['x-cg-rates-cache'], 'MISS');
    assert.equal(calls.length, 2);
    assert.equal('skipCache' in calls[1].body, false, 'skipCache must be stripped');
    assert.equal(calls[1].body.timeout, 8);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('api/liteapi.js: deduplicates concurrent in-flight identical POST /hotels/rates requests', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  let upstreamCalls = 0;
  globalThis.fetch = async () => {
    upstreamCalls++;
    await new Promise((r) => setTimeout(r, 30));
    return {
      status: 200,
      text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19))
    };
  };

  try {
    const reqBody = {
      hotelIds: ['lp73e9e'],
      checkin: '2027-01-10',
      checkout: '2027-01-13',
      occupancies: [{ adults: 2 }],
      currency: 'USD',
      guestNationality: 'US'
    };
    const r1 = makeMockRes();
    const r2 = makeMockRes();
    const r3 = makeMockRes();

    await Promise.all([
      liteapiHandler({ method: 'POST', query: { path: 'hotels/rates' }, body: { ...reqBody } }, r1),
      liteapiHandler({ method: 'POST', query: { path: 'hotels/rates' }, body: { ...reqBody } }, r2),
      liteapiHandler({ method: 'POST', query: { path: 'hotels/rates' }, body: { ...reqBody } }, r3)
    ]);

    assert.equal(upstreamCalls, 1, 'concurrent identical requests must share one in-flight promise');
    assert.equal(r1.statusCode, 200);
    assert.equal(r2.statusCode, 200);
    assert.equal(r3.statusCode, 200);
    assert.equal(r1.body, r2.body);
    assert.equal(r2.body, r3.body);
    assert.equal(r1.headers['x-cg-rates-cache'], 'MISS');
    assert.equal(r2.headers['x-cg-rates-cache'], 'HIT');
    assert.equal(r3.headers['x-cg-rates-cache'], 'HIT');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('api/liteapi.js: automatic roomMapping fallback on 2001 retries without roomMapping & timeout: 10 and caches FALLBACK', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.roomMapping === true) {
      return {
        status: 200,
        text: async () => JSON.stringify({ error: { code: 2001, message: 'no availability found' } })
      };
    }
    return {
      status: 200,
      text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19))
    };
  };

  try {
    const res1 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp73e9e'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US',
        roomMapping: true
      }
    }, res1);

    assert.equal(res1.statusCode, 200);
    assert.equal(res1.headers['x-cg-rates-cache'], 'FALLBACK');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].roomMapping, true);
    assert.equal(calls[0].timeout, 8);
    assert.equal('roomMapping' in calls[1], false, 'fallback must strip roomMapping');
    assert.equal(calls[1].timeout, 10, 'fallback must use timeout: 10');

    const parsed = JSON.parse(res1.body);
    assert.equal(parsed.data[0].hotelId, 'lp73e9e');
    assert.equal(parsed.data[0].roomTypes[0].rates[0].retailRate.total[0].amount, 891.19);

    // Repeat with roomMapping: true now returns instant HIT without re-failing upstream
    const res2 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp73e9e'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US',
        roomMapping: true
      }
    }, res2);

    assert.equal(res2.statusCode, 200);
    assert.equal(res2.headers['x-cg-rates-cache'], 'HIT');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('api/liteapi.js: retries once on 429 and 502 with timeout: 10 and succeeds', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  for (const errStatus of [429, 502]) {
    _resetRatesCache();
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (calls.length === 1) {
        return { status: errStatus, text: async () => JSON.stringify({ error: { message: 'transient' } }) };
      }
      return { status: 200, text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19)) };
    };

    const res = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp73e9e'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US'
      }
    }, res);

    assert.equal(res.statusCode, 200, `expected recovery from ${errStatus}`);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].timeout, 8);
    assert.equal(calls[1].timeout, 10);
    assert.equal(_getRatesCacheSize(), 1);
  }

  globalThis.fetch = prevFetch;
  if (prevKey === undefined) delete process.env.LITEAPI_KEY;
  else process.env.LITEAPI_KEY = prevKey;
  _resetRatesCache();
});

test('api/liteapi.js: NEVER caches 2001 errors, empty data, or 5xx responses', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  const responses = [
    { status: 200, payload: { error: { code: 2001, message: 'no availability found' } } },
    { status: 200, payload: { data: [] } },
    { status: 200, payload: { data: [{ hotelId: 'lp73e9e', roomTypes: [] }] } },
    { status: 500, payload: { error: { message: 'server error' } } }
  ];

  try {
    for (const tc of responses) {
      _resetRatesCache();
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return { status: tc.status, text: async () => JSON.stringify(tc.payload) };
      };

      const req = {
        method: 'POST',
        query: { path: 'hotels/rates' },
        body: {
          hotelIds: ['lp73e9e'],
          checkin: '2027-01-10',
          checkout: '2027-01-13',
          occupancies: [{ adults: 2 }],
          currency: 'USD',
          guestNationality: 'US',
          timeout: 10
        }
      };

      const res1 = makeMockRes();
      await liteapiHandler(req, res1);
      assert.equal(_getRatesCacheSize(), 0, 'error/empty response must never be cached');
      const callsAfterFirst = calls;

      const res2 = makeMockRes();
      await liteapiHandler(req, res2);
      assert.ok(calls > callsAfterFirst, 'second request after error/empty must hit upstream again');
      assert.equal(_getRatesCacheSize(), 0);
    }
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('api/liteapi.js: NEVER caches rates/prebook, rates/book, or bookings and keeps book.liteapi.travel + __env intact', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'sand_test_key';

  const seenUrls = [];
  const seenBodies = [];
  globalThis.fetch = async (url, init) => {
    seenUrls.push(url);
    seenBodies.push(init.body ? JSON.parse(init.body) : null);
    return {
      status: 200,
      text: async () => JSON.stringify({ data: [{ hotelId: 'lp73e9e', roomTypes: [{ rates: [] }], prebookId: 'pb_' + seenUrls.length }] })
    };
  };

  try {
    // __env check (no upstream call)
    const envRes = makeMockRes();
    await liteapiHandler({ method: 'GET', query: { path: '__env' } }, envRes);
    assert.equal(envRes.statusCode, 200);
    assert.deepEqual(JSON.parse(envRes.body), { env: 'sandbox' });
    assert.equal(seenUrls.length, 0);

    // Repeat POST rates/prebook twice -> both hit book.liteapi.travel, no timeout injection, no cache header
    for (let i = 0; i < 2; i++) {
      const res = makeMockRes();
      await liteapiHandler({
        method: 'POST',
        query: { path: 'rates/prebook' },
        body: { offerId: 'offer-1', usePaymentSdk: true }
      }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['x-cg-rates-cache'], undefined);
    }
    assert.equal(seenUrls.length, 2);
    assert.equal(seenUrls[0], 'https://book.liteapi.travel/v3.0/rates/prebook');
    assert.equal('timeout' in seenBodies[0], false);

    // Repeat POST rates/book twice -> both hit book.liteapi.travel, uncached
    for (let i = 0; i < 2; i++) {
      const res = makeMockRes();
      await liteapiHandler({
        method: 'POST',
        query: { path: 'rates/book' },
        body: { prebookId: 'pb_1', holder: { firstName: 'A', lastName: 'B' } }
      }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['x-cg-rates-cache'], undefined);
    }
    assert.equal(seenUrls.length, 4);
    assert.equal(seenUrls[2], 'https://book.liteapi.travel/v3.0/rates/book');
    assert.equal(_getRatesCacheSize(), 0);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('api/liteapi.js: canonical key distinguishes roomMapping & includeHotelData but ignores timeout & order', () => {
  const k1 = _canonicalRatesKey({ hotelIds: ['b', 'a'], checkin: '2027-01-10', checkout: '2027-01-13', currency: 'usd', timeout: 8 });
  const k2 = _canonicalRatesKey({ hotelIds: ['a', 'b'], checkin: '2027-01-10', checkout: '2027-01-13', currency: 'USD', timeout: 10, skipCache: true });
  const k3 = _canonicalRatesKey({ hotelIds: ['a', 'b'], checkin: '2027-01-10', checkout: '2027-01-13', currency: 'USD', roomMapping: true });
  const k4 = _canonicalRatesKey({ hotelIds: ['a', 'b'], checkin: '2027-01-10', checkout: '2027-01-13', currency: 'USD', includeHotelData: true });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);
});

// =========================================================================
// PART B: cg-rates.js client-side snapshot lock & cgBestRateDetailed
// =========================================================================

test('cg-rates.js: snapshot contract key, TTL expiry, empty-rate rejection, and QuotaExceeded handling', () => {
  let now = 1_700_000_000_000;
  const storage = makeMockStorage();
  const ctx = makeRatesVm({ sessionStorage: storage, nowFn: () => now });

  assert.equal(
    ctx.cgRateCacheKey('lp73e9e', '2027-01-10', '2027-01-13', 2, 'usd'),
    'cg_rate_snap:v1:lp73e9e:2027-01-10:2027-01-13:2:USD'
  );

  // Reject empty / error / zero-rate payloads
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, null), false);
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, { error: { code: 2001 } }), false);
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, { data: [] }), false);
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, { data: [{ hotelId: 'lp73e9e', roomTypes: [] }] }), false);
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, makeRatesPayload('lp73e9e', 0)), false);
  assert.equal(storage.length, 0);

  // Save valid snapshot & load immediately
  const validRaw = makeRatesPayload('lp73e9e', 891.19, 1005.26);
  assert.equal(ctx.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, validRaw, 'USD'), true);
  assert.equal(storage.length, 1);

  const loadedFresh = ctx.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, 'USD');
  assert.ok(loadedFresh);
  assert.equal(loadedFresh.data[0].roomTypes[0].rates[0].retailRate.total[0].amount, 891.19);

  // Still fresh at 9m 59s
  now += 599_000;
  assert.ok(ctx.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, 'USD'));

  // Expired at 10m 01s -> returns null and clears stale key
  now += 2_000;
  assert.equal(ctx.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, 'USD'), null);
  assert.equal(storage.length, 0);

  // QuotaExceededError recovery & private-browsing safety
  const quotaStorage = makeMockStorage({ failQuotaOnce: true });
  quotaStorage._store.set('cg_rate_snap:v1:old:2026-01-01:2026-01-02:2:USD', JSON.stringify({ ts: 1, ttlMs: 600000, raw: validRaw }));
  const ctxQuota = makeRatesVm({ sessionStorage: quotaStorage });
  assert.equal(ctxQuota.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, validRaw), true);
  assert.ok(ctxQuota.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2));
  assert.equal(quotaStorage._store.has('cg_rate_snap:v1:old:2026-01-01:2026-01-02:2:USD'), false, 'old snapshot evicted on quota error');

  const blockedStorage = makeMockStorage({ alwaysThrow: true });
  const ctxBlocked = makeRatesVm({ sessionStorage: blockedStorage });
  assert.equal(ctxBlocked.cgSaveRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, validRaw), false);
  assert.equal(ctxBlocked.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2), null);
});

test('api/liteapi.js: retries short-timeout (<10s) 2001 on hotelIds with timeout: 10 and caps cache at 400 LRU entries', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';

  try {
    // 1. Short-timeout 2001 retry (no roomMapping)
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (calls.length === 1) {
        return { status: 200, text: async () => JSON.stringify({ error: { code: 2001, message: 'no availability found' } }) };
      }
      return { status: 200, text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19)) };
    };

    const res = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp73e9e'],
        checkin: '2027-01-10',
        checkout: '2027-01-13',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US'
      }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].timeout, 8);
    assert.equal(calls[1].timeout, 10);
    assert.equal(JSON.parse(res.body).data[0].hotelId, 'lp73e9e');

    // 2. LRU cap at 400 entries
    _resetRatesCache();
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      return { status: 200, text: async () => JSON.stringify(makeRatesPayload(body.hotelIds[0], 500)) };
    };
    for (let i = 0; i < 405; i++) {
      const r = makeMockRes();
      await liteapiHandler({
        method: 'POST',
        query: { path: 'hotels/rates' },
        body: { hotelIds: ['lp' + i], checkin: '2027-01-10', checkout: '2027-01-13', occupancies: [{ adults: 2 }], currency: 'USD' }
      }, r);
    }
    assert.equal(_getRatesCacheSize(), 400, 'cache must evict oldest entries at 400 max');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

test('cg-rates.js: cgFetchStableHotelRates uses snapshot first, retries without roomMapping on 2001, and caches result', async () => {
  const storage = makeMockStorage();
  const apiCalls = [];
  const ctx = makeRatesVm({
    sessionStorage: storage,
    cgApiFetch: async (path, init) => {
      const body = JSON.parse(init.body);
      apiCalls.push({ path, body });
      if (body.roomMapping) {
        return { ok: true, json: async () => ({ error: { code: 2001, message: 'no availability found' } }) };
      }
      return { ok: true, json: async () => makeRatesPayload('lp73e9e', 891.19, 1005.26) };
    }
  });

  // First call: tries roomMapping: true (gets 2001) -> retries without roomMapping (timeout: 10) -> saves snapshot
  const r1 = await ctx.cgFetchStableHotelRates('lp73e9e', '2027-01-10', '2027-01-13', 2, { roomMapping: true });
  assert.equal(apiCalls.length, 2);
  assert.equal(apiCalls[0].body.roomMapping, true);
  assert.equal(apiCalls[0].body.timeout, 10);
  assert.equal('roomMapping' in apiCalls[1].body, false);
  assert.equal(apiCalls[1].body.timeout, 10);
  assert.equal(r1.data[0].roomTypes[0].rates[0].retailRate.total[0].amount, 891.19);

  // Second call: instant 0-network snapshot hit!
  const r2 = await ctx.cgFetchStableHotelRates('lp73e9e', '2027-01-10', '2027-01-13', 2, { roomMapping: true });
  assert.equal(apiCalls.length, 2, 'second call must hit sessionStorage snapshot with 0 network calls');
  assert.equal(r2.data[0].roomTypes[0].rates[0].retailRate.total[0].amount, 891.19);

  // bypassCache: true forces a fresh network fetch
  await ctx.cgFetchStableHotelRates('lp73e9e', '2027-01-10', '2027-01-13', 2, { roomMapping: true, bypassCache: true });
  assert.equal(apiCalls.length, 4);
  assert.equal(apiCalls[2].body.skipCache, true);
});

test('cg-rates.js: cgBestRateDetailed computes exact taxes, beforeTax, and SSP from cheapest winning rate plan', () => {
  const ctx = makeRatesVm();
  const row = {
    hotelId: 'lp73e9e',
    roomTypes: [
      {
        rates: [
          {
            name: 'Deluxe Suite',
            retailRate: {
              total: [{ amount: 1250.00, currency: 'USD' }],
              suggestedSellingPrice: [{ amount: 1800.00, currency: 'USD' }],
              taxesAndFees: [{ included: true, amount: 180.00, currency: 'USD' }]
            }
          },
          {
            name: '2 Queen Beds, Nonsmoking',
            retailRate: {
              total: [{ amount: 891.19, currency: 'USD' }],
              suggestedSellingPrice: [{ amount: 1005.26, currency: 'USD' }],
              taxesAndFees: [
                { included: true, description: 'TaxAmount', amount: 11.25, currency: 'USD' },
                { included: true, description: 'TaxPercent', amount: 110.86, currency: 'USD' },
                { included: false, description: 'ResortFee', amount: 45.00, currency: 'USD' }
              ]
            }
          }
        ]
      }
    ]
  };

  const d = ctx.cgBestRateDetailed(row);
  assert.ok(d);
  assert.equal(d.total, 891.19);
  assert.equal(d.ssp, 1005.26);
  assert.equal(d.includedTaxes, 122.11);
  assert.equal(d.excludedTaxes, 45.00);
  assert.equal(d.beforeTax, 769.08);
  assert.equal(d.currency, 'USD');
  assert.equal(d.rate.name, '2 Queen Beds, Nonsmoking');

  // Backward-compatible helpers unchanged
  assert.equal(ctx.cgNights('2027-01-10', '2027-01-13'), 3);
  assert.equal(ctx.CG_STRIKE, 1.02);
  assert.equal(ctx.cgMoney(ctx.cgPerNight(891.19, 3), 'USD'), 'US$297');
});

// =========================================================================
// PART C: hotel-detail.html & search-results.html integration checks
// =========================================================================

test('hotel-detail.html hydrates immediately from import.html sessionStorage snapshot with 0 /hotels/rates calls and renders unmapped rooms', async () => {
  assert.ok(hotelDetailHtml.includes('cg-rates.js?v=118'), 'hotel-detail.html must cache-bust cg-rates.js');
  assert.ok(searchResultsHtml.includes('cg-rates.js?v=118'), 'search-results.html must cache-bust cg-rates.js');

  const scriptMatch = hotelDetailHtml.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'hotel-detail.html must contain x-dc script');

  const storage = makeMockStorage();
  const key = 'cg_rate_snap:v1:lp73e9e:2027-01-10:2027-01-13:2:USD';
  // Exact snapshot format written by import.html (unmapped Cambria rate without mappedRoomId)
  storage.setItem(key, JSON.stringify({
    ts: Date.now(),
    ttlMs: 600000,
    hotelId: 'lp73e9e',
    checkin: '2027-01-10',
    checkout: '2027-01-13',
    adults: 2,
    currency: 'USD',
    raw: makeRatesPayload('lp73e9e', 891.19, 1005.26)
  }));

  const apiCalls = [];
  const ctx = {
    location: { search: '?hotelId=lp73e9e&checkin=2027-01-10&checkout=2027-01-13&adults=2' },
    URLSearchParams,
    Intl,
    Date,
    Number,
    Math,
    String,
    Object,
    Array,
    Boolean,
    JSON,
    Infinity,
    NaN,
    isNaN,
    isFinite,
    Set,
    encodeURIComponent,
    sessionStorage: storage,
    addEventListener: () => {},
    removeEventListener: () => {},
    document: {
      getElementById: (id) => {
        if (id === 'cg-checkin') return { value: '2027-02-01' };
        if (id === 'cg-checkout') return { value: '2027-02-04' };
        return null;
      }
    },
    React: { createElement: (type, props, ...children) => ({ type, props, children }) },
    cgApiFetch: async (path, init) => {
      apiCalls.push({ path, body: init && init.body ? JSON.parse(init.body) : null });
      if (path.startsWith('/data/hotel?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              name: 'Cambria Hotel New York - Chelsea',
              city: 'New York',
              country: 'US',
              stars: 4,
              rating: 8.6,
              hotelImages: [{ url: 'https://static.cupid.travel/hotel.jpg' }],
              rooms: [
                {
                  id: 3647558,
                  roomName: 'Two Queen Beds - Non-Smoking',
                  roomSizeSquare: 23,
                  maxOccupancy: 4,
                  photos: [{ url: 'https://static.cupid.travel/room-2q.jpg' }],
                  amenities: ['Free WiFi']
                }
              ]
            }
          })
        };
      }
      if (path.startsWith('/data/reviews') || path.startsWith('/data/hotel/highlights')) {
        return { ok: true, status: 200, json: async () => ({ data: [] }) };
      }
      if (path === '/hotels/rates') {
        const b = JSON.parse(init.body);
        if (b.roomMapping) {
          return { ok: true, status: 200, json: async () => ({ error: { code: 2001, message: 'no availability found' } }) };
        }
        return { ok: true, status: 200, json: async () => makeRatesPayload('lp73e9e', 990.00, 1150.00) };
      }
      throw new Error('Unexpected API call: ' + path);
    },
    DCLogic: class {
      setState(patch) {
        const next = typeof patch === 'function' ? patch(this.state) : patch;
        this.state = { ...this.state, ...next };
      }
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(scriptMatch[1] + '\nComponent;', ctx);
  const inst = new Comp();
  await inst.componentDidMount();

  assert.equal(apiCalls.some((c) => c.path.includes('/hotels/rates')), false, 'hotel-detail must hydrate from snapshot without re-fetching /hotels/rates');
  assert.equal(inst.state.demo, false);
  assert.equal(inst.state.rates.length, 1);

  const vals = inst.renderVals();
  assert.equal(vals.hasRates, true);
  assert.equal(vals.noRates, false);
  // 891.19 total - 122.11 included taxes = 769.08 / 3 nights = 256.36 -> US$256/night; taxes shown separately
  assert.equal(vals.fromPrice, 'US$256');
  assert.equal(vals.fromTaxNote, '+ US$122 taxes & fees');
  assert.equal(vals.roomGroups.length, 1);
  assert.equal(vals.roomGroups[0].title, '1 x 2 Queen Beds, Nonsmoking');
  assert.equal(vals.roomGroups[0].size, '23 sqm', 'fuzzy room match should still hydrate room size when mappedRoomId is absent');
  assert.equal(vals.roomGroups[0].rateRows[0].price, 'US$256');
  assert.equal(vals.roomGroups[0].rateRows[0].taxLine, '+ US$122 taxes & fees');
  assert.equal(vals.roomGroups[0].rateRows[0].stayLine, '3 nights, 1 room · US$891 total');
  assert.match(vals.roomGroups[0].rateRows[0].href, /&price=891&/);

  // changeSearch() uses cgFetchStableHotelRates (roomMapping fallback + saves new snapshot)
  inst.changeSearch();
  await new Promise((r) => setTimeout(r, 20));
  const vals2 = inst.renderVals();
  assert.equal(vals2.hasRates, true);
  // 990.00 total - 122.11 included taxes = 867.89 / 3 nights = 289.30 -> US$289/night
  assert.equal(vals2.fromPrice, 'US$289');
  assert.equal(vals2.fromTaxNote, '+ US$122 taxes & fees');
  assert.ok(ctx.cgLoadRateSnapshot('lp73e9e', '2027-02-01', '2027-02-04', 2, 'USD'), 'changeSearch must save new date snapshot');
});

test('search-results.html passes timeout: 8 and preserves/saves pinned P.hotelId sessionStorage snapshot', async () => {
  const scriptMatch = searchResultsHtml.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'search-results.html must contain x-dc script');

  const storage = makeMockStorage();
  const rateRequests = [];
  const ctx = {
    location: { search: '?hotelId=lp73e9e&hn=Cambria+Chelsea&city=New+York&cc=US&checkin=2027-01-10&checkout=2027-01-13&adults=2&src=choice' },
    URLSearchParams,
    Intl,
    Date,
    Number,
    Math,
    String,
    Object,
    Array,
    Boolean,
    JSON,
    Infinity,
    NaN,
    isNaN,
    isFinite,
    Set,
    encodeURIComponent,
    sessionStorage: storage,
    cgApiFetch: async (path, init) => {
      if (path === '/hotels/rates') {
        const body = JSON.parse(init.body);
        rateRequests.push(body);
        if (body.cityName) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              data: [{
                hotelId: 'lpNeighbor',
                hotelData: { name: 'Neighbor Inn', city_name: 'New York' },
                roomTypes: [{ rates: [{ retailRate: { total: [{ amount: 960, currency: 'USD' }] } }] }]
              }]
            })
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(makeRatesPayload('lp73e9e', 891.19, 1005.26)),
          json: async () => ({
            data: [
              ...makeRatesPayload('lp73e9e', 891.19, 1005.26).data,
              {
                hotelId: 'lpNeighbor',
                roomTypes: [{ rates: [{ retailRate: { total: [{ amount: 960, currency: 'USD' }] } }] }]
              }
            ]
          })
        };
      }
      if (path.startsWith('/data/hotel?')) {
        return { ok: true, status: 200, json: async () => ({ data: { name: 'Cambria Hotel New York - Chelsea', city: 'New York' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    },
    DCLogic: class {
      setState(patch) {
        const next = typeof patch === 'function' ? patch(this.state) : patch;
        this.state = { ...this.state, ...next };
      }
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(scriptMatch[1] + '\nComponent;', ctx);
  const inst = new Comp();
  inst._P = inst.params();
  await inst.refetch();

  // Verify timeout was sent on every /hotels/rates call (10 for pinned single hotel, 8 for neighbor + re-price)
  assert.ok(rateRequests.length >= 2);
  assert.equal(rateRequests[0].timeout, 10);
  for (let i = 1; i < rateRequests.length; i++) {
    assert.equal(rateRequests[i].timeout, 8);
  }
  // Verify pinned hotel rate was saved to sessionStorage for handoff to hotel-detail.html
  const saved = ctx.cgLoadRateSnapshot('lp73e9e', '2027-01-10', '2027-01-13', 2, 'USD');
  assert.ok(saved, 'search-results must save pinned hotel live rate snapshot');
  assert.equal(saved.data[0].roomTypes[0].rates[0].retailRate.total[0].amount, 891.19);
});

test('api/liteapi.js: strips includeHotelData on single-hotel 2001 fallback (Venetian/Hyatt quirk) and caches both keys', async () => {
  _resetRatesCache();
  const prevKey = process.env.LITEAPI_KEY;
  const prevFetch = globalThis.fetch;
  process.env.LITEAPI_KEY = 'live_test_key';
  try {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.includeHotelData) {
        return { status: 200, text: async () => JSON.stringify({ error: { code: 2001, message: 'no availability found' } }) };
      }
      return { status: 200, text: async () => JSON.stringify(makeRatesPayload('lp2408a', 742.50, 820.00)) };
    };

    const res1 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp2408a'],
        checkin: '2027-02-12',
        checkout: '2027-02-15',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US',
        includeHotelData: true,
        roomMapping: true,
        timeout: 10
      }
    }, res1);

    assert.equal(res1.statusCode, 200);
    assert.equal(res1.headers['x-cg-rates-cache'], 'FALLBACK');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].includeHotelData, true);
    assert.equal(calls[1].includeHotelData, undefined);
    assert.equal(calls[1].roomMapping, undefined);
    assert.equal(JSON.parse(res1.body).data[0].hotelId, 'lp2408a');

    // Subsequent call without includeHotelData/roomMapping hits warm cache immediately
    const res2 = makeMockRes();
    await liteapiHandler({
      method: 'POST',
      query: { path: 'hotels/rates' },
      body: {
        hotelIds: ['lp2408a'],
        checkin: '2027-02-12',
        checkout: '2027-02-15',
        occupancies: [{ adults: 2 }],
        currency: 'USD',
        guestNationality: 'US',
        timeout: 10
      }
    }, res2);
    assert.equal(res2.headers['x-cg-rates-cache'], 'HIT');
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LITEAPI_KEY;
    else process.env.LITEAPI_KEY = prevKey;
    _resetRatesCache();
  }
});

