import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import worker, { buildEdgeStayMeta, injectStayMetaHtml } from '../workers/cheapgetaway-expedia-import.mjs';
import { resolveLiteHotel } from '../api/import-url.js';

const metaCode = readFileSync(new URL('../cg-meta.js', import.meta.url), 'utf8');
const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');
const importHtml = readFileSync(new URL('../import.html', import.meta.url), 'utf8');
const hotelDetailHtml = readFileSync(new URL('../hotel-detail.html', import.meta.url), 'utf8');
const searchResultsHtml = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');
const checkoutHtml = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const bookingConfirmedHtml = readFileSync(new URL('../booking-confirmed.html', import.meta.url), 'utf8');

const BOOKING_EXAMPLE = 'https://www.booking.com/hotel/at/sacher-wien.html?checkin=2027-02-12&checkout=2027-02-15&group_adults=2&sb_price_type=total&type=total&sr_pri_blocks=999001_0_2_0_0__329900';
const HOTELS_EXAMPLE = 'https://www.hotels.com/ho3519039904/?chkin=2026-12-31&chkout=2027-01-01&x_pwa=1&rfrr=HSR&pwa_ts=1797534926867&referrerUrl=aHR0cHM6Ly93d3cuaG90ZWxzLmNvbS9Ib3RlbC1TZWFyY2g%3D&useRewards=false&rm1=a2&regionId=601906&destination=Punta+Cana%2C+La+Altagracia%2C+Dominican+Republic&destType=MARKET&latLong=18.556551%2C-68.369161&sort=RECOMMENDED&top_dp=898&top_cur=USD&userIntent=&selectedRoomType=325561550&selectedRatePlan=398428436&expediaPropertyId=109938747&sponsoredListing=true&searchId=9b3ca3d3-fa5f-4677-8c3b-a5f22e45f146&containsVideo=true';
const SACHER_LITE_DESC = '<p>The traditional Hotel Sacher is located in the heart of Vienna, opposite the State Opera and right next to the K\u00e4rntner Stra\u00dfe. The Karlsplatz transport hub is a 2-minute walk away.</p>';

function makeMockDocument(initialMetas = []) {
  const metas = initialMetas.map((m) => ({
    attrs: { ...m },
    removed: false,
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    remove() { this.removed = true; }
  }));
  const liveMetas = () => metas.filter((m) => !m.removed);
  const matchSelector = (selector) => {
    const m = selector.match(/^meta\[(name|property)="([^"]+)"\]$/);
    if (!m) return [];
    const [, attr, val] = m;
    return liveMetas().filter((el) => el.attrs[attr] === val);
  };
  return {
    title: '',
    head: {
      appendChild(el) { metas.push(el); }
    },
    createElement() {
      return {
        attrs: {},
        removed: false,
        getAttribute(k) { return this.attrs[k] ?? null; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        remove() { this.removed = true; }
      };
    },
    querySelector(sel) { return matchSelector(sel)[0] || null; },
    querySelectorAll(sel) { return matchSelector(sel); },
    _getMeta(attr, val) {
      const hit = liveMetas().find((el) => el.attrs[attr] === val);
      return hit ? hit.attrs.content : null;
    },
    _countMeta(attr, val) {
      return liveMetas().filter((el) => el.attrs[attr] === val).length;
    }
  };
}

function loadMetaVm(href = 'https://www.cheapgetaway.com/hotel-detail') {
  const ctx = {
    URL,
    URLSearchParams,
    Intl,
    Date,
    Number,
    Math,
    String,
    Object,
    Array,
    Boolean,
    isNaN,
    isFinite,
    decodeURIComponent,
    location: { href }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(metaCode, ctx);
  return ctx;
}

test('cg-meta.js parses Booking.com and Hotels.com example URLs into accurate stay hints', () => {
  const ctx = loadMetaVm();

  const b = ctx.cgParseWrappedStayHint(BOOKING_EXAMPLE);
  assert.equal(b.source, 'booking');
  assert.equal(b.sourceLabel, 'Booking.com');
  assert.equal(b.hotelName, 'Sacher');
  assert.equal(b.cityName, 'Vienna');
  assert.equal(b.checkin, '2027-02-12');
  assert.equal(b.checkout, '2027-02-15');
  assert.equal(b.nights, 3);
  assert.equal(b.adults, 2);
  assert.equal(b.competitorPrice, 3299);
  assert.equal(b.competitorPriceScope, 'total');

  const h = ctx.cgParseWrappedStayHint(HOTELS_EXAMPLE);
  assert.equal(h.source, 'hotels');
  assert.equal(h.sourceLabel, 'Hotels.com');
  assert.equal(h.cityName, 'Punta Cana');
  assert.equal(h.checkin, '2026-12-31');
  assert.equal(h.checkout, '2027-01-01');
  assert.equal(h.nights, 1);
  assert.equal(h.adults, 2);
  assert.equal(h.competitorPrice, 898);
  assert.equal(h.competitorCurrency, 'USD');
  assert.equal(h.competitorPriceScope, 'per_night');
});

test('cg-meta.js builds Booking.com-style hotel stay meta descriptions <= 160 chars across all stay modes', () => {
  const ctx = loadMetaVm();

  // 1. hotel-detail with Booking.com example hotel (Hotel Sacher Wien, Vienna) + live rate + LiteAPI description
  const hd = ctx.cgBuildStayMeta({
    page: 'hotel_detail',
    hotelName: 'Hotel Sacher Wien',
    city: 'Vienna',
    checkin: '2027-02-12',
    checkout: '2027-02-15',
    nights: 3,
    adults: 2,
    perNight: 890,
    currency: 'USD',
    stars: 5,
    rating: 9.5,
    reviewCount: 1555,
    hotelDescription: SACHER_LITE_DESC,
    photo: 'https://static.cupid.travel/hotels/26951784.jpg'
  });
  assert.equal(hd.title, 'Hotel Sacher Wien, Vienna (Feb 12\u201315, 2027) \u2014 cheapgetaway.com');
  assert.ok(hd.description.includes('Hotel Sacher Wien, Vienna'), hd.description);
  assert.ok(hd.description.includes('Feb 12\u201315, 2027'), hd.description);
  assert.ok(hd.description.includes('3 nights, 2 adults'), hd.description);
  assert.ok(hd.description.includes('$890/nt'), hd.description);
  assert.ok(hd.description.includes('The traditional Hotel Sacher'), hd.description);
  assert.ok(!/<[^>]+>/.test(hd.description), 'must strip HTML tags');
  assert.ok(hd.description.length <= 160, `description too long (${hd.description.length}): ${hd.description}`);
  assert.equal(hd.image, 'https://static.cupid.travel/hotels/26951784.jpg');

  // 2. City deduplication when hotel name already includes city
  const plaza = ctx.cgBuildStayMeta({
    page: 'hotel_detail',
    hotelName: 'The Plaza New York',
    city: 'New York',
    checkin: '2027-02-28',
    checkout: '2027-03-03',
    adults: 2
  });
  assert.equal(plaza.title, 'The Plaza New York (Feb 28\u2013Mar 3, 2027) \u2014 cheapgetaway.com');
  assert.ok(!plaza.description.includes('New York, New York'), plaza.description);

  // 3. import.html savings reveal (verified_competitor)
  const saveMeta = ctx.cgBuildStayMeta({
    page: 'import',
    mode: 'verified_competitor',
    hotelName: 'Hotel Sacher Wien',
    cityName: 'Vienna',
    checkin: '2027-02-12',
    checkout: '2027-02-15',
    nights: 3,
    adults: 2,
    total: 2659,
    perNight: 886.33,
    savedTotal: 640,
    pctOff: 19,
    currency: 'USD',
    source: 'booking',
    sourceLabel: 'Booking.com'
  });
  assert.equal(saveMeta.title, 'Save $640 on Hotel Sacher Wien, Vienna (Feb 12\u201315, 2027) \u2014 cheapgetaway.com');
  assert.ok(saveMeta.description.includes('Save $640 (19% off Booking.com)'), saveMeta.description);
  assert.ok(saveMeta.description.includes('$2,659 total'), saveMeta.description);
  assert.ok(saveMeta.description.length <= 160, saveMeta.description);

  // 4. Hotels.com Punta Cana cross-year destination stay
  const punta = ctx.cgBuildStayMeta({
    page: 'search_results',
    city: 'Punta Cana',
    checkin: '2026-12-31',
    checkout: '2027-01-01',
    nights: 1,
    adults: 2,
    resultCount: 24,
    perNight: 189,
    currency: 'USD',
    source: 'hotels',
    competitorPrice: 898
  });
  assert.equal(punta.title, 'Punta Cana Hotels (Dec 31, 2026\u2013Jan 1, 2027) \u2014 cheapgetaway.com');
  assert.ok(punta.description.includes('24 hotels in Punta Cana'), punta.description);
  assert.ok(punta.description.includes('Dec 31, 2026\u2013Jan 1, 2027 (1 night, 2 adults)'), punta.description);
  assert.ok(punta.description.includes('$189/nt'), punta.description);
  assert.ok(punta.description.length <= 160, punta.description);

  // 5. checkout & booking_confirmed
  const co = ctx.cgBuildStayMeta({
    page: 'checkout',
    hotelName: 'Hotel Sacher Wien',
    city: 'Vienna',
    roomName: 'Deluxe Double Room',
    checkin: '2027-02-12',
    checkout: '2027-02-15',
    nights: 3,
    adults: 2,
    total: 2659
  });
  assert.equal(co.title, 'Checkout: Hotel Sacher Wien (Feb 12\u201315, 2027) \u2014 cheapgetaway.com');
  assert.ok(co.description.includes('Deluxe Double Room'), co.description);
  assert.ok(co.description.includes('$2,659 total'), co.description);
  assert.ok(co.description.length <= 160, co.description);
});

test('cgApplyStayMeta updates document.title, deduplicates meta description, and syncs OG/Twitter tags', () => {
  const ctx = loadMetaVm('https://www.cheapgetaway.com/hotel-detail?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2');
  const doc = makeMockDocument([
    { name: 'description', content: 'Old generic description' },
    { name: 'description', content: 'Duplicate description' }
  ]);
  const applied = ctx.cgUpdateStayMeta({
    page: 'hotel_detail',
    hotelName: 'Hotel Sacher Wien',
    city: 'Vienna',
    checkin: '2027-02-12',
    checkout: '2027-02-15',
    adults: 2,
    hotelDescription: SACHER_LITE_DESC,
    photo: 'https://static.cupid.travel/hotels/26951784.jpg'
  }, doc);

  assert.equal(doc.title, applied.title);
  assert.equal(doc._countMeta('name', 'description'), 1);
  assert.equal(doc._getMeta('name', 'description'), applied.description);
  assert.equal(doc._getMeta('property', 'og:title'), applied.title);
  assert.equal(doc._getMeta('property', 'og:description'), applied.description);
  assert.equal(doc._getMeta('property', 'og:image'), 'https://static.cupid.travel/hotels/26951784.jpg');
  assert.equal(doc._getMeta('name', 'twitter:title'), applied.title);
  assert.equal(doc._getMeta('name', 'twitter:description'), applied.description);
  assert.equal(doc._getMeta('name', 'twitter:image'), 'https://static.cupid.travel/hotels/26951784.jpg');
});

test('hotel-detail.html dynamically updates meta description on hotel load and date change', async () => {
  const scriptMatch = hotelDetailHtml.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  const doc = makeMockDocument([
    { name: 'description', content: 'Initial static description' }
  ]);
  let checkinInput = '2027-04-10';
  let checkoutInput = '2027-04-14';
  doc.getElementById = (id) => {
    if (id === 'cg-checkin') return { value: checkinInput };
    if (id === 'cg-checkout') return { value: checkoutInput };
    return null;
  };

  const ctx = {
    location: {
      href: 'https://www.cheapgetaway.com/hotel-detail?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2',
      search: '?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2'
    },
    document: doc,
    addEventListener() {},
    removeEventListener() {},
    URL,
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
    encodeURIComponent,
    decodeURIComponent,
    React: { createElement: (...args) => args },
    cgApiFetch: async (path, init) => {
      if (path.startsWith('/data/hotel?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              id: 'lp1f59a',
              name: 'Hotel Sacher Wien',
              city: 'Vienna',
              country: 'AT',
              starRating: 5,
              rating: 9.5,
              reviewCount: 1555,
              hotelDescription: SACHER_LITE_DESC,
              hotelImages: [{ urlHd: 'https://static.cupid.travel/hotels/26951784.jpg' }]
            }
          })
        };
      }
      if (path === '/hotels/rates') {
        const body = JSON.parse(init.body);
        const totalAmt = body.checkin === '2027-04-10' ? 4400 : 2670;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [{
              hotelId: 'lp1f59a',
              roomTypes: [{
                rates: [{
                  name: 'Deluxe Room',
                  retailRate: { total: [{ amount: totalAmt, currency: 'USD' }] }
                }]
              }]
            }]
          })
        };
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
  ctx.globalThis = ctx;
  vm.runInNewContext(ratesCode, ctx);
  vm.runInNewContext(metaCode, ctx);
  const Comp = vm.runInNewContext(scriptMatch[1] + '\nComponent;', ctx);
  const inst = new Comp();

  await inst.componentDidMount();
  assert.equal(doc.title, 'Hotel Sacher Wien, Vienna (Feb 12\u201315, 2027) \u2014 cheapgetaway.com');
  const desc1 = doc._getMeta('name', 'description');
  assert.ok(desc1.includes('Hotel Sacher Wien, Vienna'), desc1);
  assert.ok(desc1.includes('Feb 12\u201315, 2027 (3 nights, 2 adults)'), desc1);
  assert.ok(desc1.includes('$890/nt'), desc1);
  assert.ok(desc1.includes('The traditional Hotel Sacher'), desc1);

  // Change dates -> meta description & title must update to the new stay!
  inst.changeSearch();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(doc.title, 'Hotel Sacher Wien, Vienna (Apr 10\u201314, 2027) \u2014 cheapgetaway.com');
  const desc2 = doc._getMeta('name', 'description');
  assert.ok(desc2.includes('Apr 10\u201314, 2027 (4 nights, 2 adults)'), desc2);
  assert.ok(desc2.includes('$1,100/nt'), desc2);
  assert.notEqual(desc2, desc1);
});

test('stay HTML pages place title & meta description in real <head> (not <helmet>) and load cg-meta.js', () => {
  for (const [name, html, scriptRe] of [
    ['import.html', importHtml, /src="\/cg-meta\.js\?v=1"/],
    ['hotel-detail.html', hotelDetailHtml, /src="\.\/cg-meta\.js\?v=1"/],
    ['search-results.html', searchResultsHtml, /src="\.\/cg-meta\.js\?v=1"/],
    ['checkout.html', checkoutHtml, /src="\.\/cg-meta\.js\?v=1"/],
    ['booking-confirmed.html', bookingConfirmedHtml, /src="\.\/cg-meta\.js\?v=1"/]
  ]) {
    const headMatch = html.match(/<head>([\s\S]*?)<\/head>/i);
    assert.ok(headMatch, `${name} must have <head>`);
    assert.match(headMatch[1], /<title>[^<]+<\/title>/, `${name} must place <title> in <head>`);
    assert.match(headMatch[1], /<meta name="description" content="[^"]+">/, `${name} must place <meta name="description"> in <head>`);
    assert.match(headMatch[1], /<meta property="og:description" content="[^"]+">/, `${name} must include og:description in <head>`);
    assert.match(headMatch[1], scriptRe, `${name} must load cg-meta.js`);

    const helmetMatch = html.match(/<helmet>([\s\S]*?)<\/helmet>/i);
    if (helmetMatch) {
      assert.ok(!/<title>/i.test(helmetMatch[1]), `${name} must not keep <title> inside <helmet> (support.js would overwrite dynamic title)`);
      assert.ok(!/name="description"/i.test(helmetMatch[1]), `${name} must not keep meta description inside <helmet> (would duplicate tag)`);
    }
  }
});

test('api/import-url.js resolveLiteHotel returns clean hotel description text from LiteAPI', async () => {
  const resolved = await resolveLiteHotel(
    { hotelName: 'Sacher', cityName: 'Vienna', countryCode: 'AT', urlCity: 'Vienna', urlCountry: 'AT', queryHint: 'Sacher Vienna' },
    {
      apiKey: 'test-key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{
            id: 'lp1f59a',
            name: 'Hotel Sacher Wien',
            city: 'Vienna',
            country: 'at',
            stars: 5,
            rating: 9.5,
            main_photo: 'https://static.cupid.travel/hotels/26951784.jpg',
            hotelDescription: SACHER_LITE_DESC
          }]
        })
      })
    }
  );
  assert.ok(resolved);
  assert.equal(resolved.id, 'lp1f59a');
  assert.equal(resolved.name, 'Hotel Sacher Wien');
  assert.ok(resolved.description.startsWith('The traditional Hotel Sacher is located in the heart of Vienna'));
  assert.ok(!/<[^>]+>/.test(resolved.description));
});

test('Cloudflare Worker injects stay-specific meta tags into HTML for Booking.com and Hotels.com wrapped URLs', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response(importHtml, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' }
    });
  });

  // Booking.com example wrap
  const resBooking = await worker.fetch(new Request('https://www.cheapgetaway.com/' + BOOKING_EXAMPLE));
  assert.equal(resBooking.status, 200);
  const htmlBooking = await resBooking.text();
  assert.match(htmlBooking, /<title>Sacher, Vienna \(Feb 12\u201315, 2027\) \u2014 cheapgetaway\.com<\/title>/);
  const bookingDescMatch = htmlBooking.match(/<meta name="description" content="([^"]+)">/);
  assert.ok(bookingDescMatch, 'must keep meta description tag');
  assert.ok(bookingDescMatch[1].includes('Sacher, Vienna'), bookingDescMatch[1]);
  assert.ok(bookingDescMatch[1].includes('Feb 12\u201315, 2027 (3 nights, 2 adults)'), bookingDescMatch[1]);
  assert.ok(bookingDescMatch[1].includes('Booking.com ($3,299)'), bookingDescMatch[1]);
  assert.ok(bookingDescMatch[1].length <= 160, bookingDescMatch[1]);
  assert.match(htmlBooking, /<meta property="og:description" content="[^"]*Feb 12\u201315, 2027[^"]*">/);

  // Hotels.com example wrap
  const resHotels = await worker.fetch(new Request('https://www.cheapgetaway.com/' + HOTELS_EXAMPLE));
  assert.equal(resHotels.status, 200);
  const htmlHotels = await resHotels.text();
  assert.match(htmlHotels, /<title>Punta Cana Hotels \(Dec 31, 2026\u2013Jan 1, 2027\) \u2014 cheapgetaway\.com<\/title>/);
  const hotelsDescMatch = htmlHotels.match(/<meta name="description" content="([^"]+)">/);
  assert.ok(hotelsDescMatch);
  assert.ok(hotelsDescMatch[1].includes('Punta Cana'), hotelsDescMatch[1]);
  assert.ok(hotelsDescMatch[1].includes('Dec 31, 2026\u2013Jan 1, 2027 (1 night, 2 adults)'), hotelsDescMatch[1]);
  assert.ok(hotelsDescMatch[1].includes('Hotels.com ($898/nt)'), hotelsDescMatch[1]);
  assert.ok(hotelsDescMatch[1].length <= 160, hotelsDescMatch[1]);

  // Direct helper checks for /search-results and /hotel-detail
  const srMeta = buildEdgeStayMeta('https://www.cheapgetaway.com/search-results?q=Hotel+Sacher+Wien+Vienna&hotelId=lp1f59a&hn=Hotel+Sacher+Wien&city=Vienna&adults=2&checkin=2027-02-12&checkout=2027-02-15&src=booking&srcPrice=3299&srcCur=USD');
  assert.equal(srMeta.title, 'Hotel Sacher Wien, Vienna (Feb 12\u201315, 2027) \u2014 cheapgetaway.com');
  assert.ok(srMeta.description.includes('Booking.com ($3,299)'), srMeta.description);

  const injectedDetail = injectStayMetaHtml(hotelDetailHtml, buildEdgeStayMeta('https://www.cheapgetaway.com/hotel-detail?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2'));
  assert.match(injectedDetail, /<meta name="description" content="[^"]*Feb 12\u201315, 2027 \(3 nights, 2 adults\)[^"]*">/);
});

test('search-results syncPageMeta isolates pinned hotel rate from neighbors and only counts priced hotels', () => {
  const scriptMatch = searchResultsHtml.match(/<script[^>]*data-dc-script[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'search-results.html must contain DCLogic script');

  const doc = makeMockDocument([
    { name: 'description', content: 'baseline' },
    { property: 'og:title', content: 'baseline' },
    { property: 'og:description', content: 'baseline' },
    { property: 'og:image', content: 'baseline' }
  ]);
  const ctx = {
    location: {
      href: 'https://www.cheapgetaway.com/search-results?q=Hotel+Sacher+Wien+Vienna&hotelId=lp1f59a&hn=Hotel+Sacher+Wien&city=Vienna&adults=2&checkin=2027-02-12&checkout=2027-02-15&src=booking&srcPrice=3299&srcCur=USD',
      search: '?q=Hotel+Sacher+Wien+Vienna&hotelId=lp1f59a&hn=Hotel+Sacher+Wien&city=Vienna&adults=2&checkin=2027-02-12&checkout=2027-02-15&src=booking&srcPrice=3299&srcCur=USD'
    },
    document: doc,
    URL, URLSearchParams, Intl, Date, Number, Math, String, Object, Array, Boolean, JSON, Infinity, NaN, isNaN, isFinite,
    encodeURIComponent, decodeURIComponent,
    DCLogic: class { setState(p) { this.state = { ...this.state, ...(typeof p === 'function' ? p(this.state) : p) }; } }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(ratesCode, ctx);
  vm.runInNewContext(metaCode, ctx);
  const Comp = vm.runInNewContext(scriptMatch[1] + '\nComponent;', ctx);
  const inst = new Comp();

  // Case A: Pinned Hotel Sacher Wien has no live rate; neighbor hostel is $79.70/nt.
  // Must NOT claim Hotel Sacher Wien is "from $79.70/nt".
  inst.syncPageMeta(
    {
      q: 'Hotel Sacher Wien Vienna', hotelId: 'lp1f59a', hn: 'Hotel Sacher Wien',
      city: 'Vienna', cc: 'AT', src: 'booking', srcPrice: 3299, srcCur: 'USD',
      checkin: '2027-02-12', checkout: '2027-02-15', adults: 2, aiQ: ''
    },
    [
      {
        hotelId: 'lp1f59a',
        hotelData: { name: 'Hotel Sacher Wien', city: 'Vienna', hotelDescription: SACHER_LITE_DESC, main_photo: 'https://static.cupid.travel/hotels/26951784.jpg' },
        roomTypes: []
      },
      {
        hotelId: 'lp-hostel',
        hotelData: { name: 'Vienna Budget Hostel', city: 'Vienna' },
        roomTypes: [{ rates: [{ retailRate: { total: [{ amount: 239.1, currency: 'USD' }] } }] }]
      }
    ],
    { intent: 'hotel_name', hotelName: 'Hotel Sacher Wien', cityHint: 'Vienna' }
  );
  const pinnedDesc = doc._getMeta('name', 'description');
  assert.ok(pinnedDesc.includes('Hotel Sacher Wien, Vienna'), pinnedDesc);
  assert.ok(pinnedDesc.includes('Feb 12\u201315, 2027 (3 nights, 2 adults)'), pinnedDesc);
  assert.ok(!pinnedDesc.includes('$79.70'), `Must not attribute neighbor hostel rate to pinned hotel: ${pinnedDesc}`);
  assert.ok(pinnedDesc.includes('The traditional Hotel Sacher'), pinnedDesc);

  // Case B: Destination search with 2 unpriced rows (0 available) must NOT say "Compare 2 hotels".
  inst.syncPageMeta(
    {
      q: 'Punta Cana', hotelId: '', hn: '', city: '', cc: '',
      src: 'hotels', srcPrice: 898, srcCur: 'USD',
      checkin: '2026-12-31', checkout: '2027-01-01', adults: 2, aiQ: ''
    },
    [
      { hotelId: 'lp1', hotelData: { name: 'Resort A', city: 'Punta Cana' }, roomTypes: [] },
      { hotelId: 'lp2', hotelData: { name: 'Resort B', city: 'Punta Cana' }, roomTypes: [] }
    ],
    { intent: 'place', hotelName: '', cityHint: 'Punta Cana' }
  );
  const destDesc = doc._getMeta('name', 'description');
  assert.ok(!destDesc.includes('Compare 2 hotels'), `Must not count unpriced rows: ${destDesc}`);
  assert.ok(destDesc.includes('Compare live member hotel rates in Punta Cana'), destDesc);
  assert.ok(destDesc.includes('Dec 31, 2026\u2013Jan 1, 2027 (1 night, 2 adults)'), destDesc);

  // Case C: Checkout omits generic "Room" placeholder, keeps specific room names.
  const { cgBuildStayMeta } = loadMetaVm();
  const genericCo = cgBuildStayMeta({
    page: 'checkout', hotelName: 'Hotel Sacher Wien', city: 'Vienna',
    roomName: 'Room', checkin: '2027-02-12', checkout: '2027-02-15', adults: 2, total: 2400
  });
  assert.ok(!genericCo.description.includes('\u2014 Room,'), genericCo.description);
  assert.ok(genericCo.description.includes('Feb 12\u201315, 2027 (3 nights, 2 adults), $2,400 total'), genericCo.description);

  const specificCo = cgBuildStayMeta({
    page: 'checkout', hotelName: 'Hotel Sacher Wien', city: 'Vienna',
    roomName: 'Deluxe Double Room', checkin: '2027-02-12', checkout: '2027-02-15', adults: 2, total: 2400
  });
  assert.ok(specificCo.description.includes('Deluxe Double Room'), specificCo.description);
});

