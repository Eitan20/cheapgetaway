// node --test tests/taxes-fees-display.test.mjs
// Verifies taxes and fees are shown ONLY on checkout.html (itemized room subtotal,
// prepaid taxes & fees, online total, and pay-at-property fees), while search-results.html
// and hotel-detail.html display clean pre-tax nightly room rates without tax/fee lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import recommendedHandler from '../api/recommended.js';

const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');
const metaCode = readFileSync(new URL('../cg-meta.js', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const searchHtml = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');
const detailHtml = readFileSync(new URL('../hotel-detail.html', import.meta.url), 'utf8');
const checkoutHtml = readFileSync(new URL('../checkout.html', import.meta.url), 'utf8');
const importHtml = readFileSync(new URL('../import.html', import.meta.url), 'utf8');

function makeRatesCtx() {
  const ctx = {
    Date, Number, Math, String, Object, Array, Boolean, JSON,
    Infinity, NaN, isNaN, isFinite, encodeURIComponent
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  return ctx;
}

function makeMockStorage() {
  const store = new Map();
  return {
    _store: store,
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] ?? null; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
}

function makePageComp(html, search = '', extraCtx = {}) {
  const m = html.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'page must contain x-dc script');
  const ctx = {
    location: { search, origin: 'https://www.cheapgetaway.com', href: '' },
    URLSearchParams, Intl, Date, Number, Math, String, Object, Array, Boolean, JSON,
    Infinity, NaN, isNaN, isFinite, Set, encodeURIComponent,
    sessionStorage: makeMockStorage(),
    localStorage: makeMockStorage(),
    document: {
      addEventListener: () => {},
      removeEventListener: () => {},
      getElementById: () => null
    },
    React: { createElement: (type, props, ...children) => ({ type, props, children }) },
    DCLogic: class {
      setState(patch) {
        const next = typeof patch === 'function' ? patch(this.state) : patch;
        this.state = { ...this.state, ...next };
      }
    },
    ...extraCtx
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(m[1] + '\nComponent;', ctx);
  return { inst: new Comp(), ctx };
}

test('cgRateBreakdown & cgFormatCheckoutBreakdown: included taxes only (Cambria NYC)', () => {
  const ctx = makeRatesCtx();
  const rate = {
    name: '2 Queen Beds',
    retailRate: {
      total: [{ amount: 891.19, currency: 'USD' }],
      suggestedSellingPrice: [{ amount: 1005.26, currency: 'USD' }],
      taxesAndFees: [
        { included: true, description: 'TaxAmount', amount: 11.25, currency: 'USD' },
        { included: true, description: 'TaxPercent', amount: 110.86, currency: 'USD' }
      ]
    }
  };
  const bd = ctx.cgRateBreakdown(rate, 3);
  assert.equal(bd.total, 891.19);
  assert.equal(bd.includedTaxes, 122.11);
  assert.equal(bd.excludedTaxes, 0);
  assert.equal(bd.beforeTax, 769.08);
  assert.equal(ctx.cgMoney(bd.displayPerNight, bd.currency), 'US$256');
  assert.equal(ctx.cgMoneyExact(bd.beforeTax, bd.currency), 'US$769.08');
  assert.equal(bd.hasStrike, true);
  assert.equal(bd.offPct, 11);
  assert.equal(ctx.cgMoney(bd.sspDisplayPerNight, bd.currency), 'US$289');

  const cb = ctx.cgFormatCheckoutBreakdown(bd, 3);
  assert.equal(cb.hasBreakdown, true);
  assert.equal(cb.roomLabel, 'Room (3 nights)');
  assert.equal(cb.roomAmount, 'US$769.08');
  assert.equal(cb.taxesLabel, 'Taxes & fees');
  assert.equal(cb.taxesAmount, 'US$122.11');
  assert.equal(cb.totalLabel, 'Total');
  assert.equal(cb.totalSubLabel, 'incl. taxes & fees');
  assert.equal(cb.totalAmount, 'US$891.19');
  assert.equal(cb.hasPropFees, false);
});

test('cgRateBreakdown & cgFormatCheckoutBreakdown: included taxes + pay-at-property Resort fee (Las Vegas)', () => {
  const ctx = makeRatesCtx();
  const rate = {
    name: 'Resort Studio Suite',
    retailRate: {
      total: [{ amount: 265.61, currency: 'USD' }],
      suggestedSellingPrice: [{ amount: 1383.56, currency: 'USD' }],
      taxesAndFees: [
        { included: true, description: 'TAX', amount: 31.34, currency: 'USD' },
        { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
      ]
    }
  };
  const bd = ctx.cgRateBreakdown(rate, 3);
  assert.equal(bd.beforeTax, 234.27);
  assert.equal(bd.includedTaxes, 31.34);
  assert.equal(bd.excludedTaxes, 149.85);
  assert.equal(ctx.cgMoney(bd.displayPerNight, bd.currency), 'US$78');

  const cb = ctx.cgFormatCheckoutBreakdown(bd, 3);
  assert.equal(cb.hasBreakdown, true);
  assert.equal(cb.roomLabel, 'Room (3 nights)');
  assert.equal(cb.roomAmount, 'US$234.27');
  assert.equal(cb.taxesLabel, 'Taxes & fees');
  assert.equal(cb.taxesAmount, 'US$31.34');
  assert.equal(cb.totalLabel, 'Total due now');
  assert.equal(cb.totalSubLabel, 'incl. prepaid taxes');
  assert.equal(cb.totalAmount, 'US$265.61');
  assert.equal(cb.hasPropFees, true);
  assert.equal(cb.propFeeLabel, 'Resort fee');
  assert.equal(cb.propFeeAmount, 'US$149.85');
  assert.equal(cb.propFeeNote, 'Due at property · paid directly to the hotel at check-in');
  assert.equal(cb.hasGrandTotal, true);
  assert.equal(cb.grandTotalLabel, 'Est. total stay cost');
  assert.equal(cb.grandTotalAmount, 'US$415.46');
});

test('cgRateBreakdown & cgFormatCheckoutBreakdown: pay-at-property only, foreign currency, null fallback, and SSP guard', () => {
  const ctx = makeRatesCtx();

  // 1. Pay-at-property City Tax only (no included breakdown)
  const bdCity = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 466.75, currency: 'USD' }],
      taxesAndFees: [{ included: false, description: 'City Tax', amount: 32.13, currency: 'USD' }]
    }
  }, 3);
  const cbCity = ctx.cgFormatCheckoutBreakdown(bdCity, 3);
  assert.equal(cbCity.roomAmount, 'US$466.75');
  assert.equal(cbCity.taxesLabel, 'Prepaid taxes & fees');
  assert.equal(cbCity.taxesAmount, 'Included');
  assert.equal(cbCity.totalLabel, 'Total due now');
  assert.equal(cbCity.totalAmount, 'US$466.75');
  assert.equal(cbCity.hasPropFees, true);
  assert.equal(cbCity.propFeeLabel, 'City tax');
  assert.equal(cbCity.propFeeAmount, 'US$32.13');
  assert.equal(cbCity.hasGrandTotal, true);
  assert.equal(cbCity.grandTotalAmount, 'US$498.88');

  // 2. Foreign-currency excluded fee (USD rate + EUR City Tax) — never adds mixed currencies
  const bdEur = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 291.47, currency: 'USD' }],
      taxesAndFees: [
        { included: true, description: 'VAT', amount: 26.49, currency: 'USD' },
        { included: false, description: 'City Tax', amount: 18, currency: 'EUR' }
      ]
    }
  }, 3);
  const cbEur = ctx.cgFormatCheckoutBreakdown(bdEur, 3);
  assert.equal(cbEur.roomAmount, 'US$264.98');
  assert.equal(cbEur.taxesAmount, 'US$26.49');
  assert.equal(cbEur.totalAmount, 'US$291.47');
  assert.equal(cbEur.hasPropFees, true);
  assert.equal(cbEur.propFeeLabel, 'City tax');
  assert.equal(cbEur.propFeeAmount, 'EUR 18.00');
  assert.equal(cbEur.hasGrandTotal, false);

  // 3. Null / empty taxesAndFees -> honest fallback (never fabricates taxes)
  const bdNull = ctx.cgRateBreakdown({
    retailRate: { total: [{ amount: 500, currency: 'USD' }], taxesAndFees: null }
  }, 2);
  const cbNull = ctx.cgFormatCheckoutBreakdown(bdNull, 2);
  assert.equal(cbNull.roomLabel, 'Room (2 nights)');
  assert.equal(cbNull.roomAmount, 'US$500.00');
  assert.equal(cbNull.taxesLabel, 'Taxes & fees');
  assert.equal(cbNull.taxesAmount, 'Included');
  assert.equal(cbNull.totalLabel, 'Total');
  assert.equal(cbNull.totalAmount, 'US$500.00');
  assert.equal(cbNull.hasPropFees, false);

  // 4. Malformed supplier feed where includedTaxes >= total never produces $0 headline
  const bdBad = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 200, currency: 'USD' }],
      taxesAndFees: [{ included: true, description: 'Broken', amount: 250, currency: 'USD' }]
    }
  }, 2);
  assert.equal(bdBad.beforeTax, 200);
  assert.equal(bdBad.includedTaxes, 0);
  assert.equal(ctx.cgMoney(bdBad.displayPerNight, 'USD'), 'US$100');

  // 5. Apples-to-apples SSP check prevents fake tax-gap discount (real lp1b9f6 case)
  const bdNoFakeOff = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 906.37, currency: 'USD' }],
      suggestedSellingPrice: [{ amount: 920.87, currency: 'USD' }],
      taxesAndFees: [{ included: true, description: 'VAT', amount: 159.97, currency: 'USD' }]
    }
  }, 3);
  assert.equal(bdNoFakeOff.hasStrike, false, 'must not invent strike by comparing pre-tax vs tax-inclusive SSP');
  assert.equal(bdNoFakeOff.offPct, 0);
  assert.equal(ctx.cgMoney(bdNoFakeOff.displayPerNight, 'USD'), 'US$249');
});

test('search-results.html & hotel-detail.html show clean pre-tax rates with NO taxes/fees lines and preserve checkout total', () => {
  const sampleRow = {
    hotelId: 'lp1a278',
    hotelData: { name: 'Horseshoe Las Vegas', address: '3645 S Las Vegas Blvd', city_name: 'Las Vegas', rating: 8.6, stars: 4, review_count: 2418 },
    roomTypes: [{
      offerId: 'offer-lv-1',
      rates: [{
        name: 'Resort Studio Suite King',
        boardName: 'Room Only',
        maxOccupancy: 2,
        retailRate: {
          total: [{ amount: 265.61, currency: 'USD' }],
          suggestedSellingPrice: [{ amount: 380.00, currency: 'USD' }],
          taxesAndFees: [
            { included: true, description: 'TAX', amount: 31.34, currency: 'USD' },
            { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
          ]
        },
        cancellationPolicies: { refundableTag: 'RFN' }
      }]
    }]
  };

  // Search results page
  const { inst: sr } = makePageComp(searchHtml, '?q=Las+Vegas&checkin=2027-02-10&checkout=2027-02-13&adults=2');
  sr._P = sr.params();
  sr.state.loading = false;
  sr.state.results = [sampleRow];
  const srVals = sr.renderVals();
  assert.equal(srVals.cards.length, 1);
  const card = srVals.cards[0];
  assert.equal(card.price, 'US$78');
  assert.equal(card.stayNote, '3 nights, 1 room');
  assert.equal('taxLine' in card, false, 'search-results card must not expose taxLine');
  assert.equal('propFeeLine' in card, false, 'search-results card must not expose propFeeLine');
  assert.ok(!card.stayNote.toLowerCase().includes('tax'));

  // Hotel detail page
  const { inst: hd } = makePageComp(detailHtml, '?hotelId=lp1a278&checkin=2027-02-10&checkout=2027-02-13&adults=2');
  hd._P = hd.params();
  hd._hotelId = 'lp1a278';
  hd.state.loading = false;
  hd.state.hotel = { name: 'Horseshoe Las Vegas', city: 'Las Vegas', country: 'US', stars: 4, rating: 8.6, hotelImages: [{ url: 'assets/weekend-family.webp' }], rooms: [] };
  hd.state.rates = sampleRow.roomTypes[0].rates;
  const hdVals = hd.renderVals();

  // Exact search <-> hotel-detail nightly price parity without tax lines
  assert.equal(hdVals.fromPrice, card.price);
  assert.equal('fromTaxNote' in hdVals, false, 'hotel-detail header must not expose fromTaxNote');
  const row = hdVals.roomGroups[0].rateRows[0];
  assert.equal(row.price, card.price);
  assert.equal(row.stayLine, '3 nights, 1 room');
  assert.equal('taxLine' in row, false, 'hotel-detail row must not expose taxLine');
  assert.equal('propFeeLine' in row, false, 'hotel-detail row must not expose propFeeLine');
  // Checkout href MUST preserve full prepaid total (266), not pre-tax (234)
  assert.match(row.href, /&price=266&/);
});

test('checkout.html hydrates breakdown from snapshot, matches exact room/board/refund rate on live findOffer, and persists through prebook/return', async () => {
  const ratesResponse = {
    data: [{
      hotelId: 'lp1a278',
      roomTypes: [
        {
          offerId: 'offer-nonref-ro',
          rates: [{
            name: 'Resort Studio Suite King',
            boardName: 'Room Only',
            retailRate: {
              total: [{ amount: 265.61, currency: 'USD' }],
              taxesAndFees: [
                { included: true, description: 'TAX', amount: 31.34, currency: 'USD' },
                { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
              ]
            },
            cancellationPolicies: { refundableTag: 'NRFN' }
          }]
        },
        {
          offerId: 'offer-ref-bf',
          rates: [{
            name: 'Resort Studio Suite King',
            boardName: 'Bed and Breakfast',
            retailRate: {
              total: [{ amount: 342.80, currency: 'USD' }],
              taxesAndFees: [
                { included: true, description: 'TAX', amount: 40.20, currency: 'USD' },
                { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
              ]
            },
            cancellationPolicies: { refundableTag: 'RFN' }
          }]
        }
      ]
    }]
  };

  const sessionStorage = makeMockStorage();
  const localStorage = makeMockStorage();
  const apiCalls = [];
  const fields = { 'cg-co-first': 'Alex', 'cg-co-last': 'Morgan', 'cg-co-email': 'alex@example.com' };

  const query = '?hotelId=lp1a278&checkin=2027-02-10&checkout=2027-02-13&adults=2' +
    '&room=' + encodeURIComponent('Resort Studio Suite King') +
    '&board=' + encodeURIComponent('Bed and Breakfast') +
    '&price=343&refund=1';

  const { inst: co, ctx } = makePageComp(checkoutHtml, query, {
    sessionStorage,
    localStorage,
    document: {
      addEventListener: () => {},
      removeEventListener: () => {},
      getElementById: (id) => (id in fields ? { value: fields[id] } : null)
    },
    cgApiFetch: async (path, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      apiCalls.push({ path, body });
      if (path.startsWith('/data/hotel?')) {
        return { ok: true, status: 200, json: async () => ({ data: { name: 'Horseshoe Las Vegas', address: '3645 S Las Vegas Blvd', city: 'Las Vegas', stars: 4 } }) };
      }
      if (path === '/hotels/rates') {
        return { ok: true, status: 200, json: async () => ratesResponse };
      }
      if (path === '/rates/prebook') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              prebookId: 'pb_test_1',
              transactionId: 'tx_test_1',
              secretKey: 'sec_test_1',
              currency: 'USD',
              price: 342.80,
              roomTypes: [ratesResponse.data[0].roomTypes[1]]
            }
          })
        };
      }
      throw new Error('Unexpected path: ' + path);
    }
  });

  // Seed sessionStorage snapshot (written by hotel-detail.html)
  ctx.cgSaveRateSnapshot('lp1a278', '2027-02-10', '2027-02-13', 2, ratesResponse, 'USD');

  // Mount: should immediately hydrate exact breakdown for the selected Breakfast + Refundable plan
  co.componentDidMount();
  const snapVals = co.renderVals();
  assert.equal(snapVals.gridClass, 'cg-co-grid cg-co-grid-details');
  assert.equal(snapVals.hasBreakdown, true);
  assert.equal(snapVals.roomSubtotalLabel, 'Room (3 nights)');
  assert.equal(snapVals.roomSubtotalValue, 'US$302.60');
  assert.equal(snapVals.taxesLabel, 'Taxes & fees');
  assert.equal(snapVals.taxesValue, 'US$40.20');
  assert.equal(snapVals.totalLabel, 'Total due now');
  assert.equal(snapVals.totalSubLabel, 'incl. prepaid taxes');
  assert.equal(snapVals.priceLabel, 'US$342.80');
  assert.equal(snapVals.hasPropFees, true);
  assert.equal(snapVals.propFeeLabel, 'Resort fee');
  assert.equal(snapVals.propFeeValue, 'US$149.85');
  assert.equal(snapVals.propFeeNote, 'Due at property · paid directly to the hotel at check-in');
  assert.equal(snapVals.hasGrandTotal, true);
  assert.equal(snapVals.grandTotalLabel, 'Est. total stay cost');
  assert.equal(snapVals.grandTotalAmount, 'US$492.65');

  // Wait for async findOffer() to resolve
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(co.state.offerId, 'offer-ref-bf', 'must pick the Breakfast + Refundable offer, not the first matching room name');
  assert.equal(co.state.rateChecking, false);
  const ratesCall = apiCalls.find(c => c.path === '/hotels/rates');
  assert.equal(ratesCall.body.timeout, 10);

  // Trigger mocked prebook -> persists rateBreakdown to pending booking for return=1 leg
  await co.doPrebook();
  assert.equal(co.state.phase, 'payment');
  assert.equal(co.renderVals().gridClass, 'cg-co-grid');
  assert.equal(co.state.priceUpdated, false);
  const pending = JSON.parse(localStorage.getItem('cg_pending_booking'));
  assert.ok(pending.rateBreakdown);
  assert.equal(pending.rateBreakdown.includedTaxes, 40.20);
  assert.equal(pending.rateBreakdown.excludedTaxes, 149.85);

  // Verify return=1 restores rateBreakdown in sidebar while confirming
  const { inst: coReturn } = makePageComp(checkoutHtml, '?return=1&prebookId=pb_test_1&transactionId=tx_test_1', {
    localStorage,
    fetch: async () => ({ ok: true }),
    cgApiFetch: async (path) => {
      if (path === '/rates/book') {
        return new Promise(() => {}); // keep in confirming state to inspect sidebar
      }
      throw new Error('Unexpected path: ' + path);
    }
  });
  coReturn.componentDidMount();
  const retVals = coReturn.renderVals();
  assert.equal(retVals.confirming, true);
  assert.equal(retVals.hasBreakdown, true);
  assert.equal(retVals.roomSubtotalValue, 'US$302.60');
  assert.equal(retVals.taxesValue, 'US$40.20');
  assert.equal(retVals.priceLabel, 'US$342.80');
  assert.equal(retVals.hasPropFees, true);
  assert.equal(retVals.propFeeValue, 'US$149.85');
});

test('checkout.html clears stale breakdown if prebook returns a changed top-level price without roomTypes', async () => {
  const fields = { 'cg-co-first': 'Alex', 'cg-co-last': 'Morgan', 'cg-co-email': 'alex@example.com' };
  const { inst: co, ctx } = makePageComp(
    checkoutHtml,
    '?hotelId=lp1a278&checkin=2027-02-10&checkout=2027-02-13&adults=2&room=King&board=Room+Only&price=266&refund=1',
    {
      document: {
        addEventListener: () => {},
        removeEventListener: () => {},
        getElementById: (id) => (id in fields ? { value: fields[id] } : null)
      },
      cgApiFetch: async (path) => {
        if (path === '/rates/prebook') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: { prebookId: 'pb_2', transactionId: 'tx_2', secretKey: 'sec_2', currency: 'USD', price: 299.50 }
            })
          };
        }
        throw new Error('Unexpected path: ' + path);
      }
    }
  );
  co._P = co.params();
  co.state.offerId = 'offer-1';
  co.state.rateBreakdown = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 265.61, currency: 'USD' }],
      taxesAndFees: [{ included: true, description: 'TAX', amount: 31.34, currency: 'USD' }]
    }
  }, 3);
  co.state.price = 265.61;

  await co.doPrebook();
  const vals = co.renderVals();
  assert.equal(co.state.priceUpdated, true);
  assert.equal(vals.hasBreakdown, false, 'stale breakdown must not conflict with updated prebook total');
  assert.equal(vals.priceLabel, 'US$299.50');
  assert.ok(vals.priceUpdatedNote.includes('US$299.50'));
});

test('templates hide taxes/fees on search-results & hotel-detail, show them on checkout, and all 5 pages load cg-rates.js?v=119', () => {
  for (const forbidden of ['{{ h.taxLine }}', '{{ h.propFeeLine }}', 'incl. taxes']) {
    assert.equal(searchHtml.includes(forbidden), false, 'search-results.html must not contain ' + forbidden);
  }
  for (const forbidden of ['{{ fromTaxNote }}', '{{ r.taxLine }}', '{{ r.propFeeLine }}']) {
    assert.equal(detailHtml.includes(forbidden), false, 'hotel-detail.html must not contain ' + forbidden);
  }
  for (const required of [
    '{{ gridClass }}', '{{ hasBreakdown }}', '{{ roomSubtotalLabel }}', '{{ roomSubtotalValue }}',
    '{{ taxesLabel }}', '{{ taxesValue }}', '{{ totalLabel }}', '{{ totalSubLabel }}',
    '{{ hasPropFees }}', '{{ propFeeLabel }}', '{{ propFeeValue }}', '{{ propFeeNote }}',
    '{{ hasGrandTotal }}', '{{ grandTotalLabel }}', '{{ grandTotalAmount }}'
  ]) {
    assert.ok(checkoutHtml.includes(required), 'checkout.html missing template binding ' + required);
  }
  for (const page of ['index.html', 'search-results.html', 'hotel-detail.html', 'checkout.html', 'my-trips.html']) {
    const content = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
    assert.ok(content.includes('cg-rates.js?v=119'), page + ' must load cg-rates.js?v=119');
  }
});

test('checkout.html falls back to fresh snapshot offerId if live /hotels/rates transiently errors', async () => {
  const sessionStorage = makeMockStorage();
  const calls = [];
  const snapRates = {
    data: [{
      hotelId: 'lp1a278',
      roomTypes: [{
        offerId: 'snap-offer-lv-1',
        rates: [{
          name: 'Resort Studio Suite King',
          boardName: 'Room Only',
          retailRate: {
            total: [{ amount: 265.61, currency: 'USD' }],
            taxesAndFees: [
              { included: true, description: 'TAX', amount: 31.34, currency: 'USD' },
              { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
            ]
          },
          cancellationPolicies: { refundableTag: 'RFN' }
        }]
      }]
    }]
  };

  const { inst: co, ctx } = makePageComp(
    checkoutHtml,
    '?hotelId=lp1a278&checkin=2027-02-10&checkout=2027-02-13&adults=2&room=Resort+Studio+Suite+King&board=Room+Only&price=266&refund=1',
    {
      sessionStorage,
      cgApiFetch: async (path, init) => {
        if (path.startsWith('/data/hotel?')) {
          return { ok: true, status: 200, json: async () => ({ data: { name: 'Horseshoe Las Vegas' } }) };
        }
        if (path === '/hotels/rates') {
          calls.push(JSON.parse(init.body));
          return { ok: false, status: 502, text: async () => 'upstream timeout' };
        }
        throw new Error('Unexpected path: ' + path);
      }
    }
  );
  ctx.cgSaveRateSnapshot('lp1a278', '2027-02-10', '2027-02-13', 2, snapRates, 'USD');
  co.componentDidMount();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(calls.length, 2, 'must retry without roomMapping when primary call fails');
  assert.equal(calls[0].roomMapping, true);
  assert.equal('roomMapping' in calls[1], false);
  assert.equal(co.state.fullyBooked, false, 'must not show false sold-out when fresh snapshot offerId exists');
  assert.equal(co.state.offerId, 'snap-offer-lv-1');
  const vals = co.renderVals();
  assert.equal(vals.continueReady, true);
  assert.equal(vals.priceLabel, 'US$265.61');
  assert.equal(vals.grandTotalAmount, 'US$415.46');
});

test('api/recommended.js extracts pre-tax beforeTax and apples-to-apples sspBeforeTax without fabricating strikes', () => {
  const extract = recommendedHandler._extractRecommendedRate;
  assert.equal(typeof extract, 'function');

  // Hotel with included VAT + excluded destination fee + real SSP spread
  const r1 = extract({
    hotelId: 'lpa440f',
    roomTypes: [{
      rates: [{
        retailRate: {
          total: [{ amount: 643.36, currency: 'USD' }],
          suggestedSellingPrice: [{ amount: 720.00, currency: 'USD' }],
          taxesAndFees: [
            { included: true, description: 'City Tax', amount: 94.80, currency: 'USD' },
            { included: false, description: 'Destination Fee', amount: 105.00, currency: 'USD' }
          ]
        }
      }]
    }]
  });
  assert.equal(r1.total, 643.36);
  assert.equal(r1.beforeTax, 548.56);
  assert.equal(r1.ssp, 720);
  // Pre-tax SSP proportional: 720 * (548.56 / 643.36) = 613.91
  assert.equal(r1.sspBeforeTax, 613.91);
  assert.equal(r1.currency, 'USD');

  // Hotel with SSP within 2% of total -> no fake strike from tax gap
  const r2 = extract({
    hotelId: 'lp1b9f6',
    roomTypes: [{
      rates: [{
        retailRate: {
          total: [{ amount: 906.37, currency: 'USD' }],
          suggestedSellingPrice: [{ amount: 920.87, currency: 'USD' }],
          taxesAndFees: [{ included: true, description: 'VAT', amount: 159.97, currency: 'USD' }]
        }
      }]
    }]
  });
  assert.equal(r2.beforeTax, 746.4);
  assert.equal(r2.sspBeforeTax, null);

  // Malformed included taxes >= total -> falls back safely to total
  const r3 = extract({
    hotelId: 'lpbad',
    roomTypes: [{
      rates: [{
        retailRate: {
          total: [{ amount: 200, currency: 'USD' }],
          taxesAndFees: [{ included: true, description: 'Bad', amount: 250, currency: 'USD' }]
        }
      }]
    }]
  });
  assert.equal(r3.beforeTax, 200);
});

test('index.html displays pre-tax nightly rates across all 3 homepage grids and never mentions taxes or fees', () => {
  const { inst: hp } = makePageComp(indexHtml, '');
  const e1 = hp.buildHotelEntry(
    { id: 'lp1b845', name: 'Test Luxury Hotel', city: 'Paris' },
    '2027-02-10', '2027-02-11',
    { lp1b845: { total: 773.69, beforeTax: 635.29, ssp: 900.00, sspBeforeTax: 739.00, currency: 'USD' } }
  );
  assert.equal(Math.round(e1.perNight), 635);
  assert.equal(e1.hasStrike, true);
  assert.equal(Math.round(e1.sspPerNight), 739);

  // 2-night weekend deal: divides beforeTax by 2 nights
  const e2 = hp.buildHotelEntry(
    { id: 'lpa440f', name: 'Test Weekend Hotel', city: 'New York' },
    '2027-02-12', '2027-02-14',
    { lpa440f: { total: 643.36, beforeTax: 548.56, ssp: 660.00, sspBeforeTax: 562.75, currency: 'USD' } }
  );
  assert.equal(Math.round(e2.perNight), 274);

  // Graceful fallback if cached /api/recommended entry only has total
  const e3 = hp.buildHotelEntry(
    { id: 'lpold', name: 'Cached Hotel', city: 'Miami' },
    '2027-02-12', '2027-02-14',
    { lpold: { total: 400, ssp: 500, currency: 'USD' } }
  );
  assert.equal(Math.round(e3.perNight), 200);
  assert.equal(Math.round(e3.sspPerNight), 250);

  // Zero tax/fee mentions in homepage copy
  assert.equal(indexHtml.includes('incl. taxes'), false, 'index.html must not say incl. taxes');
  assert.equal(indexHtml.includes('Zero hidden fees'), false, 'index.html must not mention fees before checkout');
  assert.ok(indexHtml.includes('1 night, 1 room'));
});

test('search-results.html club card and syncPageMeta use pre-tax prices and import/meta never mention taxes before checkout', () => {
  const sampleRow = {
    hotelId: 'lp1a278',
    hotelData: { name: 'Horseshoe Las Vegas', address: '3645 S Las Vegas Blvd', city: 'Las Vegas', city_name: 'Las Vegas', rating: 8.6, stars: 4, review_count: 2418 },
    roomTypes: [{
      offerId: 'offer-lv-1',
      rates: [{
        name: 'Resort Studio Suite King',
        boardName: 'Room Only',
        retailRate: {
          total: [{ amount: 265.61, currency: 'USD' }],
          suggestedSellingPrice: [{ amount: 380.00, currency: 'USD' }],
          taxesAndFees: [
            { included: true, description: 'TAX', amount: 31.34, currency: 'USD' },
            { included: false, description: 'Resort fee', amount: 149.85, currency: 'USD' }
          ]
        },
        cancellationPolicies: { refundableTag: 'RFN' }
      }]
    }]
  };

  let capturedMeta = null;
  const { inst: sr } = makePageComp(searchHtml, '?q=Las+Vegas&checkin=2027-02-10&checkout=2027-02-13&adults=2', {
    cgUpdateStayMeta: (payload) => { capturedMeta = payload; }
  });
  sr._P = sr.params();
  sr.state.loading = false;
  sr.state.results = [sampleRow];
  const srVals = sr.renderVals();

  // Card #1 nightly price is pre-tax: 234.27 / 3 = 78.09 -> US$78
  assert.equal(srVals.cards[0].price, 'US$78');
  // Club Card uses pre-tax SSP (380 * 234.27 / 265.61 = 335.16 -> US$335), NOT tax-inclusive US$380
  assert.equal(srVals.clubPublicPrice, 'US$335');
  assert.equal(srVals.clubMemberPrice, 'US$168');

  // syncPageMeta also receives pre-tax perNight (~78.09, NOT tax-inclusive 88.54)
  sr.syncPageMeta(sr._P, [sampleRow], { intent: 'place', hotelName: '', cityHint: 'Las Vegas' });
  assert.ok(capturedMeta);
  assert.equal(Math.round(capturedMeta.perNight), 78);

  // import.html & cg-meta.js must not mention taxes before checkout
  assert.equal(importHtml.includes('Taxes &amp; fees included'), false);
  assert.equal(importHtml.includes('Taxes & fees included'), false);
  assert.equal(importHtml.includes('Taxes included'), false);
  assert.equal(metaCode.includes('Taxes included'), false);

  for (const page of ['search-results.html', 'hotel-detail.html', 'import.html', 'checkout.html', 'booking-confirmed.html']) {
    const content = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
    assert.ok(content.includes('cg-meta.js?v=3'), page + ' must load cg-meta.js?v=3');
  }
});


