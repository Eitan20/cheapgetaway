import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import worker, { isSiteNativePath } from '../workers/cheapgetaway-expedia-import.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

test('existing Cloudflare Worker redirects apex before discarding any hotel path/query', async () => {
  for (const path of [
    '/https://www.booking.com/hotel/us/the-plaza-new-york.html',
    '/https:/www.booking.com/hotel/us/the-plaza-new-york.html',
    '/https%3A%2F%2Fwww.trip.com%2Fhotels%2Fdetail',
    '/https://www.hotels.com/ho105375/hotel-valley-ho-scottsdale-united-states-of-america/',
    '/https://www.theritzlondon.com/',
    '/www.booking.com/hotel/gr/eteoro-suites.html',
    '/trip.com/hotels/london-hotel-detail-123',
    '/theritzlondon.com/rooms',
    '/http:/hotel.example/rooms/',
    '/search-results',
    '/api/import-url',
    '/travorium-landing',
    '/'
  ]) {
    const query = '?checkin=2027-01-10&checkout=2027-01-12&url=campaign';
    const response = await worker.fetch(new Request('https://cheapgetaway.com' + path + query));
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), 'https://www.cheapgetaway.com' + path + query);
  }
});

test('www Worker keeps the existing invisible import proxy without a redirect loop', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (request) => {
    calls.push(request);
    return new Response('import page', { headers: { 'content-type': 'text/html' } });
  });
  const response = await worker.fetch(new Request(
    'https://www.cheapgetaway.com/https://www.theritzlondon.com/?checkin=2027-01-10',
    { headers: { 'x-test': 'preserved' } }
  ));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'import page');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.cheapgetaway.com/import');
  assert.equal(calls[0].headers.get('x-test'), 'preserved');
});

test('isSiteNativePath matches every real repo page, static asset, API, and reserved prefix', () => {
  const rootEntries = readdirSync(repoRoot);
  const htmlRoutes = rootEntries
    .filter((f) => f.endsWith('.html'))
    .flatMap((f) => [`/${f}`, `/${f.slice(0, -5)}`]);
  const rootScripts = rootEntries
    .filter((f) => f.endsWith('.js'))
    .map((f) => `/${f}`);
  const assetPaths = readdirSync(new URL('../assets', import.meta.url))
    .map((f) => `/assets/${f}`);
  const apiRoutes = readdirSync(new URL('../api', import.meta.url))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .map((f) => `/api/${f.slice(0, -3)}`);

  const nativePaths = [
    '/',
    '/travorium-landing',
    '/favicon.ico',
    '/robots.txt',
    '/sitemap.xml',
    '/manifest.json',
    '/apple-touch-icon.png',
    '/styles.css',
    '/font.woff2',
    '/logo.svg',
    '/hero.webp',
    '/api',
    '/api/liteapi/data/hotels',
    '/api/liteapi/hotels/rates',
    '/assets',
    '/_vercel',
    '/_vercel/image',
    '/.well-known/acme-challenge/token123',
    ...htmlRoutes,
    ...rootScripts,
    ...assetPaths,
    ...apiRoutes
  ];

  for (const path of nativePaths) {
    assert.equal(isSiteNativePath(path), true, `expected native path to pass through: ${path}`);
  }
});

test('www Worker passes native pages, APIs, and static assets straight through to Vercel origin untouched', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (request) => {
    calls.push(request);
    return new Response('origin response', { status: 200 });
  });

  const passthroughRequests = [
    new Request('https://www.cheapgetaway.com/'),
    new Request('https://www.cheapgetaway.com/search-results?q=Paris&checkin=2027-01-10'),
    new Request('https://www.cheapgetaway.com/hotel-detail?hotelId=lp123'),
    new Request('https://www.cheapgetaway.com/import?url=https%3A%2F%2Fwww.booking.com%2Fhotel%2Fus%2Fplaza.html'),
    new Request('https://www.cheapgetaway.com/about'),
    new Request('https://www.cheapgetaway.com/travorium-landing'),
    new Request('https://www.cheapgetaway.com/assets/cg-logo.png'),
    new Request('https://www.cheapgetaway.com/cg-api.js'),
    new Request('https://www.cheapgetaway.com/cg-analytics.js?v=1'),
    new Request('https://www.cheapgetaway.com/favicon.ico'),
    new Request('https://www.cheapgetaway.com/_vercel/image?url=%2Fassets%2Fhero-stays.webp&w=960&q=70'),
    new Request('https://www.cheapgetaway.com/api/liteapi/data/hotels?cityName=London'),
    new Request('https://www.cheapgetaway.com/api/import-url', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-custom': '1' },
      body: JSON.stringify({ url: 'https://www.booking.com/hotel/us/the-plaza-new-york.html' })
    })
  ];

  for (const req of passthroughRequests) {
    const before = calls.length;
    const res = await worker.fetch(req);
    assert.equal(res.status, 200);
    assert.equal(calls.length, before + 1);
    assert.equal(calls.at(-1).url, req.url, `native request URL must be preserved: ${req.url}`);
    assert.equal(calls.at(-1).method, req.method);
  }
  assert.equal(calls.at(-1).headers.get('x-custom'), '1');
});

test('www Worker invisibly proxies wrapped URLs, arbitrary domains, and unknown paths to /import', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (request) => {
    calls.push(request);
    return new Response('import shell', { status: 200, headers: { 'content-type': 'text/html' } });
  });

  const wrappedAndUnknownPaths = [
    '/https://www.booking.com/hotel/us/the-plaza-new-york.html?checkin=2027-01-10',
    '/https:/www.hotels.com/ho105375/hotel-valley-ho/',
    '/https%3A%2F%2Fwww.trip.com%2Fhotels%2Fdetail',
    '/HTTPS://www.expedia.com/New-York-Hotels.h12345.Hotel-Information',
    '/trip.com/hotels/london-hotel-detail-123',
    '/www.marriott.com/en-us/hotels/nycmq/overview/',
    '/m.booking.com/hotel/gr/eteoro-suites.html',
    '/theritzlondon.com/rooms',
    '/www.claridges.co.uk/',
    '/www.claridges.co.uk',
    '/some-hotel.com/stay',
    '/www.hotel.com/images/room.png',
    '/api.hotels.com/room',
    '/assets.hotel.com/stay',
    '/about.com/hotels/nyc',
    '/help.booking.com/en',
    '/nonexistent-page',
    '/some-hotel-slug',
    '/deep/unknown/path'
  ];

  for (const path of wrappedAndUnknownPaths) {
    assert.equal(isSiteNativePath(new URL('https://www.cheapgetaway.com' + path).pathname), false, `expected non-native: ${path}`);
    const before = calls.length;
    const res = await worker.fetch(new Request('https://www.cheapgetaway.com' + path, {
      headers: { 'x-trace': path }
    }));
    assert.equal(res.status, 200);
    assert.equal(calls.length, before + 1);
    assert.equal(calls.at(-1).url, 'https://www.cheapgetaway.com/import', `expected proxy to /import for: ${path}`);
    assert.equal(calls.at(-1).headers.get('x-trace'), path);
  }
});
