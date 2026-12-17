// node --test tests/taxes-fees-display.test.mjs
// Verifies taxes and fees are shown separately in search-results.html and hotel-detail.html,
// across all real LiteAPI taxesAndFees shapes (included taxes, pay-at-property resort/city fees,
// foreign-currency property fees, null/empty fallback, and apples-to-apples SSP discounts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');
const searchHtml = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');
const detailHtml = readFileSync(new URL('../hotel-detail.html', import.meta.url), 'utf8');

function makeRatesCtx() {
  const ctx = {
    Date, Number, Math, String, Object, Array, Boolean, JSON,
    Infinity, NaN, isNaN, isFinite, encodeURIComponent
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  return ctx;
}

function makePageComp(html, search = '') {
  const m = html.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'page must contain x-dc script');
  const ctx = {
    location: { search },
    URLSearchParams, Intl, Date, Number, Math, String, Object, Array, Boolean, JSON,
    Infinity, NaN, isNaN, isFinite, Set, encodeURIComponent,
    React: { createElement: (type, props, ...children) => ({ type, props, children }) },
    DCLogic: class {
      setState(patch) {
        const next = typeof patch === 'function' ? patch(this.state) : patch;
        this.state = { ...this.state, ...next };
      }
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(m[1] + '\nComponent;', ctx);
  return new Comp();
}

test('cgRateBreakdown & cgFormatTaxLines: included taxes only (Cambria NYC)', () => {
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
  assert.equal(bd.hasStrike, true);
  assert.equal(bd.offPct, 11);
  // Pre-tax SSP proportional: 1005.26 * (769.08 / 891.19) / 3 = 289.17 -> US$289
  assert.equal(ctx.cgMoney(bd.sspDisplayPerNight, bd.currency), 'US$289');

  const lines = ctx.cgFormatTaxLines(bd, 3);
  assert.equal(lines.taxLine, '+ US$122 taxes & fees');
  assert.equal(lines.propFeeLine, '');
  assert.equal(lines.stayNote, '3 nights, 1 room · US$891 total');
  assert.equal(lines.fromTaxNote, '+ US$122 taxes & fees');
});

test('cgRateBreakdown & cgFormatTaxLines: included taxes + pay-at-property Resort fee (Las Vegas)', () => {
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
  assert.equal(bd.totalTaxes, 181.19);
  assert.equal(ctx.cgMoney(bd.displayPerNight, bd.currency), 'US$78');

  const lines = ctx.cgFormatTaxLines(bd, 3);
  assert.equal(lines.taxLine, '+ US$31 taxes & fees');
  assert.equal(lines.propFeeLine, '+ US$150 Resort fee due at property');
  assert.equal(lines.stayNote, '3 nights, 1 room · US$266 due now');
  assert.equal(lines.fromTaxNote, '+ US$181 taxes & fees');
});

test('cgRateBreakdown & cgFormatTaxLines: pay-at-property only, foreign currency, sub-dollar, null fallback, and malformed guard', () => {
  const ctx = makeRatesCtx();

  // 1. Pay-at-property City Tax only (no included breakdown)
  const bdCity = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 466.75, currency: 'USD' }],
      taxesAndFees: [{ included: false, description: 'City Tax', amount: 32.13, currency: 'USD' }]
    }
  }, 3);
  const lCity = ctx.cgFormatTaxLines(bdCity, 3);
  assert.equal(ctx.cgMoney(bdCity.displayPerNight, 'USD'), 'US$156');
  assert.equal(lCity.taxLine, '');
  assert.equal(lCity.propFeeLine, '+ US$32 City tax due at property');
  assert.equal(lCity.stayNote, '3 nights, 1 room · US$467 due now');
  assert.equal(lCity.fromTaxNote, '+ US$32 due at property');

  // 2. Foreign-currency excluded fee (USD rate + EUR City Tax)
  const bdEur = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 291.47, currency: 'USD' }],
      taxesAndFees: [
        { included: true, description: 'VAT', amount: 26.49, currency: 'USD' },
        { included: false, description: 'City Tax', amount: 18, currency: 'EUR' }
      ]
    }
  }, 3);
  const lEur = ctx.cgFormatTaxLines(bdEur, 3);
  assert.equal(lEur.taxLine, '+ US$26 taxes & fees');
  assert.equal(lEur.propFeeLine, '+ EUR 18 City tax due at property');
  assert.equal(lEur.stayNote, '3 nights, 1 room · US$291 due now');
  assert.equal(lEur.fromTaxNote, '+ taxes & fees');

  // 3. Sub-dollar tax renders with cents instead of US$0
  const bdTiny = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 100.40, currency: 'USD' }],
      taxesAndFees: [{ included: true, description: 'Levy', amount: 0.40, currency: 'USD' }]
    }
  }, 1);
  assert.equal(ctx.cgFormatTaxLines(bdTiny, 1).taxLine, '+ US$0.40 taxes & fees');

  // 4. Null / empty taxesAndFees -> honest fallback (never fabricates taxes)
  const bdNull = ctx.cgRateBreakdown({
    retailRate: { total: [{ amount: 500, currency: 'USD' }], taxesAndFees: null }
  }, 2);
  const lNull = ctx.cgFormatTaxLines(bdNull, 2);
  assert.equal(bdNull.beforeTax, 500);
  assert.equal(lNull.taxLine, '');
  assert.equal(lNull.propFeeLine, '');
  assert.equal(lNull.stayNote, '2 nights, 1 room · US$500 total (incl. taxes & fees)');
  assert.equal(lNull.fromTaxNote, '');

  // 5. Malformed supplier feed where includedTaxes >= total never produces $0 headline
  const bdBad = ctx.cgRateBreakdown({
    retailRate: {
      total: [{ amount: 200, currency: 'USD' }],
      taxesAndFees: [{ included: true, description: 'Broken', amount: 250, currency: 'USD' }]
    }
  }, 2);
  assert.equal(bdBad.beforeTax, 200);
  assert.equal(bdBad.includedTaxes, 0);
  assert.equal(ctx.cgMoney(bdBad.displayPerNight, 'USD'), 'US$100');

  // 6. Apples-to-apples SSP check prevents fake tax-gap discount (real lp1b9f6 case)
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

test('search-results.html & hotel-detail.html show matching pre-tax rates and separate taxes/fees, keeping checkout total intact', () => {
  const sampleRow = {
    hotelId: 'lp1a278',
    hotelData: { name: 'Downtown Grand Hotel & Casino', address: '206 N 3rd St', city_name: 'Las Vegas', rating: 8.6, stars: 4, review_count: 2418 },
    roomTypes: [{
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
  const sr = makePageComp(searchHtml, '?q=Las+Vegas&checkin=2027-02-10&checkout=2027-02-13&adults=2');
  sr._P = sr.params();
  sr.state.loading = false;
  sr.state.results = [sampleRow];
  const srVals = sr.renderVals();
  assert.equal(srVals.cards.length, 1);
  const card = srVals.cards[0];
  assert.equal(card.price, 'US$78');
  assert.equal(card.taxLine, '+ US$31 taxes & fees');
  assert.equal(card.propFeeLine, '+ US$150 Resort fee due at property');
  assert.equal(card.stayNote, '3 nights, 1 room · US$266 due now');
  assert.ok(!card.stayNote.includes('incl. taxes & fees'));

  // Hotel detail page
  const hd = makePageComp(detailHtml, '?hotelId=lp1a278&checkin=2027-02-10&checkout=2027-02-13&adults=2');
  hd._P = hd.params();
  hd._hotelId = 'lp1a278';
  hd.state.loading = false;
  hd.state.hotel = { name: 'Downtown Grand Hotel & Casino', city: 'Las Vegas', country: 'US', stars: 4, rating: 8.6, hotelImages: [{ url: 'assets/weekend-family.webp' }], rooms: [] };
  hd.state.rates = sampleRow.roomTypes[0].rates;
  const hdVals = hd.renderVals();

  // Exact search <-> hotel-detail nightly price parity
  assert.equal(hdVals.fromPrice, card.price);
  assert.equal(hdVals.fromTaxNote, '+ US$181 taxes & fees');
  const row = hdVals.roomGroups[0].rateRows[0];
  assert.equal(row.price, card.price);
  assert.equal(row.taxLine, card.taxLine);
  assert.equal(row.propFeeLine, card.propFeeLine);
  assert.equal(row.stayLine, card.stayNote);
  // Checkout href MUST preserve full prepaid total (266), not pre-tax (234)
  assert.match(row.href, /&price=266&/);
});

test('search-results.html and hotel-detail.html templates bind all separated tax fields and every page loads cg-rates.js?v=118', () => {
  for (const tok of ['{{ h.taxLine }}', '{{ h.propFeeLine }}', '{{ h.stayNote }}', '{{ h.hasPrice }}']) {
    assert.ok(searchHtml.includes(tok), 'search-results.html missing template binding ' + tok);
  }
  for (const tok of ['{{ fromTaxNote }}', '{{ r.taxLine }}', '{{ r.propFeeLine }}', '{{ r.stayLine }}']) {
    assert.ok(detailHtml.includes(tok), 'hotel-detail.html missing template binding ' + tok);
  }
  for (const page of ['index.html', 'search-results.html', 'hotel-detail.html', 'checkout.html', 'my-trips.html']) {
    const content = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
    assert.ok(content.includes('cg-rates.js?v=118'), page + ' must load cg-rates.js?v=118');
  }
});
