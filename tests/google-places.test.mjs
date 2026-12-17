// node --test tests/google-places.test.mjs
// Verifies replacement of LiteAPI's /v3.0/data/places with our own Google Places API:
//   1. api/_google-places.js (Places API New autocomplete + text search, legacy fallback,
//      LRU cache + dedup, transient retry, secret redaction, GOOGLE_MAPS_API_KEY env var)
//   2. api/places.js (GET /api/places contract, validation, 503 when unconfigured, caching headers)
//   3. api/liteapi.js (never forwards data/places to api.liteapi.travel)
//   4. index.html (calls /api/places and has zero references to LiteAPI /data/places)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  autocompleteGooglePlaces,
  searchGooglePlaces,
  _resetPlacesCache,
  _getPlacesCacheSize
} from '../api/_google-places.js';
import placesHandler from '../api/places.js';
import liteapiHandler from '../api/liteapi.js';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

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

function withEnv(vars, fn) {
  const prev = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of Object.keys(vars)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  };
  return Promise.resolve().then(fn).finally(restore);
}

test('autocompleteGooglePlaces calls Places API (New), normalizes predictions, caches & deduplicates', async () => {
  _resetPlacesCache();
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;
  let seenHeaders = null;
  let seenBody = null;

  globalThis.fetch = async (url, init) => {
    fetchCount += 1;
    assert.equal(url, 'https://places.googleapis.com/v1/places:autocomplete');
    assert.equal(init.method, 'POST');
    seenHeaders = init.headers;
    seenBody = JSON.parse(init.body);
    await new Promise((r) => setTimeout(r, 15));
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        suggestions: [
          {
            placePrediction: {
              placeId: 'ChIJD7fiBh9u5kcRYJSMaMOCCwQ',
              text: { text: 'Paris, France' },
              structuredFormat: {
                mainText: { text: 'Paris' },
                secondaryText: { text: 'France' }
              },
              types: ['locality', 'political']
            }
          },
          {
            placePrediction: {
              placeId: 'ChIJMVd4MymgVA0R99lhx5Y__Ws',
              text: { text: 'France' },
              structuredFormat: {
                mainText: { text: 'France' }
              },
              types: ['country']
            }
          },
          {
            placePrediction: {
              placeId: 'ChIJ_ashburn_bakery',
              text: { text: 'Paris Baguette, Ashburn, VA, USA' },
              structuredFormat: {
                mainText: { text: 'Paris Baguette' },
                secondaryText: { text: 'Ashburn, VA, USA' }
              },
              types: ['bakery', 'cafe', 'food_store']
            }
          }
        ]
      })
    };
  };

  try {
    await withEnv({ GOOGLE_MAPS_API_KEY: 'test-gmaps-key' }, async () => {
      // Concurrent identical calls deduplicate into 1 upstream request
      const [a, b] = await Promise.all([
        autocompleteGooglePlaces('Paris', { language: 'en' }),
        autocompleteGooglePlaces('paris', { language: 'en' })
      ]);
      assert.equal(fetchCount, 1);
      assert.equal(seenHeaders['X-Goog-Api-Key'], 'test-gmaps-key');
      assert.ok(seenHeaders['X-Goog-FieldMask'].includes('suggestions.placePrediction.placeId'));
      assert.equal(seenBody.input, 'Paris');
      assert.equal(seenBody.languageCode, 'en');
      assert.deepEqual(seenBody.locationBias, {
        rectangle: {
          low: { latitude: -85, longitude: -180 },
          high: { latitude: 85, longitude: 180 }
        }
      });
      assert.equal(a.ok, true);
      // Bakery noise is filtered out because travel destinations exist
      assert.equal(a.data.length, 2);
      assert.deepEqual(a.data[0], {
        placeId: 'ChIJD7fiBh9u5kcRYJSMaMOCCwQ',
        displayName: 'Paris',
        formattedAddress: 'France',
        types: ['locality', 'political']
      });
      // No duplicate subtitle when secondaryText is absent and full text equals mainText
      assert.equal(a.data[1].displayName, 'France');
      assert.equal(a.data[1].formattedAddress, '');
      assert.equal(b.cache, 'HIT');

      // Subsequent call hits LRU cache
      const c = await autocompleteGooglePlaces('  PARIS  ', { language: 'en' });
      assert.equal(fetchCount, 1);
      assert.equal(c.cache, 'HIT');
      assert.equal(_getPlacesCacheSize(), 1);
    });
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('searchGooglePlaces calls Places API (New) searchText and falls back to Legacy only on SERVICE_DISABLED', async () => {
  _resetPlacesCache();
  const seenUrls = [];
  const legacyFallbackFetch = async (url) => {
    seenUrls.push(url);
    if (url.includes('places.googleapis.com/v1/places:searchText')) {
      return {
        ok: false,
        status: 403,
        text: async () => JSON.stringify({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: 'Places API (New) has not been used in project 123 before or it is disabled.',
            details: [{ reason: 'SERVICE_DISABLED' }]
          }
        })
      };
    }
    if (url.includes('maps.googleapis.com/maps/api/place/textsearch/json')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          status: 'OK',
          results: [
            {
              place_id: 'ChIJ_leg_1',
              name: "Claridge's",
              formatted_address: 'Brook Street, London, UK',
              types: ['lodging']
            }
          ]
        })
      };
    }
    throw new Error('Unexpected URL: ' + url);
  };

  const res = await searchGooglePlaces("Claridge's London", {
    apiKey: 'secret-key-xyz',
    fetchImpl: legacyFallbackFetch
  });
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'google-places-legacy');
  assert.equal(seenUrls.length, 2);
  assert.deepEqual(res.data, [{
    placeId: 'ChIJ_leg_1',
    displayName: "Claridge's",
    formattedAddress: 'Brook Street, London, UK',
    types: ['lodging']
  }]);

  // Referrer restriction must NOT silently swallow error or leak API key
  const refErrFetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'Requests from referer <empty> are blocked for key secret-key-xyz',
        details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }]
      }
    })
  });
  const blocked = await autocompleteGooglePlaces('London', {
    apiKey: 'secret-key-xyz',
    fetchImpl: refErrFetch
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 403);
  assert.ok(!blocked.detail.includes('secret-key-xyz'), 'API key must be redacted from error details');
  assert.ok(blocked.detail.includes('[REDACTED]'));
});

test('api/places.js validates method/query/key and returns normalized Google Places data', async () => {
  _resetPlacesCache();
  // 405 on POST
  const res405 = makeMockRes();
  await placesHandler({ method: 'POST', query: { textQuery: 'London' } }, res405);
  assert.equal(res405.statusCode, 405);

  // 400 on missing query
  const res400 = makeMockRes();
  await placesHandler({ method: 'GET', query: {} }, res400);
  assert.equal(res400.statusCode, 400);

  // 503 when GOOGLE_MAPS_API_KEY and GOOGLE_PLACES_API_KEY are unset
  await withEnv({ GOOGLE_MAPS_API_KEY: undefined, GOOGLE_PLACES_API_KEY: undefined }, async () => {
    const res503 = makeMockRes();
    await placesHandler({ method: 'GET', query: { textQuery: 'London' } }, res503);
    assert.equal(res503.statusCode, 503);
    assert.equal(JSON.parse(res503.body).error, 'google-places-unconfigured');
  });

  // 200 with GOOGLE_MAPS_API_KEY
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(url, 'https://places.googleapis.com/v1/places:autocomplete');
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        suggestions: [{
          placePrediction: {
            placeId: 'ChIJdd4hrwug2EcRmSrV3Vo6llI',
            text: { text: 'London, UK' },
            structuredFormat: {
              mainText: { text: 'London' },
              secondaryText: { text: 'UK' }
            },
            types: ['locality']
          }
        }]
      })
    };
  };
  try {
    await withEnv({ GOOGLE_MAPS_API_KEY: 'live-gmaps-key' }, async () => {
      const res200 = makeMockRes();
      await placesHandler({ method: 'GET', query: { textQuery: 'London', language: 'en' } }, res200);
      assert.equal(res200.statusCode, 200);
      assert.match(res200.headers['cache-control'], /s-maxage=300/);
      const body = JSON.parse(res200.body);
      assert.equal(body.data.length, 1);
      assert.equal(body.data[0].placeId, 'ChIJdd4hrwug2EcRmSrV3Vo6llI');
      assert.equal(body.data[0].displayName, 'London');
      assert.equal(body.data[0].formattedAddress, 'UK');
    });
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('api/liteapi.js NEVER forwards data/places to api.liteapi.travel and index.html uses /api/places', async () => {
  _resetPlacesCache();
  const prevFetch = globalThis.fetch;
  const seenUrls = [];
  globalThis.fetch = async (url) => {
    seenUrls.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        suggestions: [{
          placePrediction: {
            placeId: 'ChIJ0X31pIK3voARo3mz1ebVzDo',
            structuredFormat: {
              mainText: { text: 'Las Vegas' },
              secondaryText: { text: 'NV, USA' }
            },
            types: ['locality']
          }
        }]
      })
    };
  };

  try {
    await withEnv({ GOOGLE_MAPS_API_KEY: 'live-gmaps-key', LITEAPI_KEY: 'lite-key' }, async () => {
      // Stale client hitting /api/liteapi/data/places is served via Google Places, never LiteAPI
      const resGet = makeMockRes();
      await liteapiHandler({
        method: 'GET',
        query: { path: 'data/places', textQuery: 'Las Vegas', language: 'en' }
      }, resGet);
      assert.equal(resGet.statusCode, 200);
      assert.equal(JSON.parse(resGet.body).data[0].placeId, 'ChIJ0X31pIK3voARo3mz1ebVzDo');
      assert.ok(seenUrls.every((u) => !u.includes('liteapi.travel')));
      assert.ok(seenUrls.some((u) => u.includes('places.googleapis.com')));

      // Subpath /api/liteapi/data/places/<id> returns 410 Gone and never touches LiteAPI
      const countBefore = seenUrls.length;
      const resSub = makeMockRes();
      await liteapiHandler({
        method: 'GET',
        query: { path: 'data/places/ChIJ123' }
      }, resSub);
      assert.equal(resSub.statusCode, 410);
      assert.equal(seenUrls.length, countBefore);
    });
  } finally {
    globalThis.fetch = prevFetch;
  }

  // Static guard: index.html must call /api/places and never LiteAPI /data/places
  assert.ok(indexHtml.includes('/api/places?textQuery='), 'index.html should call /api/places');
  assert.ok(!indexHtml.includes('/data/places'), 'index.html must not reference LiteAPI /data/places');
});
