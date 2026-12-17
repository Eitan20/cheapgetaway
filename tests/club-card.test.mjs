// node --test tests/club-card.test.mjs — verify tailored club card copy & math.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');
const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');
const scriptMatch = html.match(/<script type="text\/x-dc" data-dc-script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, 'search-results.html must contain the x-dc script');

function makeComponent(search = '') {
  const ctx = {
    location: { search },
    URLSearchParams,
    Intl,
    Date,
    Number,
    Math,
    String,
    Object,
    Array,
    Boolean,
    DCLogic: class {}
  };
  ctx.window = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(scriptMatch[1] + '\nComponent;', ctx);
  return new Comp();
}

test('Booking.com path trick tailors headline, body, CTA, and receipt to exact trip and savings', () => {
  const c = makeComponent(
    '?q=Park+Terrace+Hotel+New+York&hotelId=lp999&hn=Park+Terrace+Hotel&city=New+York&cc=US&adults=2&checkin=2026-12-18&checkout=2026-12-20&src=booking&srcCur=USD'
  );
  const P = c.params();
  assert.equal(P.src, 'booking');

  const first = {
    hotelId: 'lp999',
    name: 'Park Terrace Hotel',
    hd: { city: 'New York', city_name: 'New York' },
    total: 2004,
    sspAmt: 2304,
    currency: 'USD'
  };
  const S = { searchIntent: 'hotel_name', hotelNameQuery: 'Park Terrace Hotel', cityHint: 'New York' };
  const card = c.buildClubCard(P, S, first, 2);

  assert.equal(card.clubHasExample, true);
  assert.equal(card.clubGridCols, 'minmax(0,1fr) 280px');
  assert.equal(card.clubEyebrow, 'Your Booking.com trip · Dec 18 – Dec 20');
  assert.equal(
    card.clubHeadlinePre + card.clubHeadlineHighlight + card.clubHeadlinePost,
    'Your 2 nights at Park Terrace Hotel could cost US$1,152 less in the club.'
  );
  assert.equal(card.clubHeadlineHighlight, 'US$1,152 less');
  assert.match(card.clubBody, /Before you book Park Terrace Hotel on Booking\.com for Dec 18 – Dec 20 \(2 guests\), see why members don’t pay US\$2,304\./);
  assert.match(card.clubBody, /Booking Holdings and Expedia own 95% of them/);
  assert.match(card.clubBody, /about US\$1,152 back in your pocket on a stay like this\./);
  assert.equal(card.clubCtaText, 'See how to join & save ~US$1,152 →');
  assert.ok(card.clubCtaHref.startsWith('/webinar-optin?'));
  assert.match(card.clubCtaHref, /hotel=Park\+Terrace\+Hotel/);
  assert.match(card.clubCtaHref, /save=1152/);
  assert.match(card.clubCtaHref, /src=booking/);
  assert.equal(card.clubExampleTitle, 'Park Terrace Hotel');
  assert.equal(card.clubExampleMeta, 'Dec 18 – Dec 20 · 2 nights · 2 guests');
  assert.equal(card.clubPublicLabel, '2-night public total');
  assert.equal(card.clubPublicPrice, 'US$2,304');
  assert.equal(card.clubMemberPrice, 'US$1,152');
  assert.equal(card.clubSavings, 'US$1,152');
  assert.match(card.clubFinePrint, /Modeled at 50% off the 2-night public total/);
  assert.match(card.clubFinePrint, /not a live member quote for Park Terrace Hotel\./);
});

test('path trick with no live price hides right receipt card and switches to single-column layout', () => {
  const c = makeComponent(
    '?q=Park+Terrace+Hotel+New+York&hotelId=lp999&hn=Park+Terrace+Hotel&city=New+York&cc=US&adults=1&checkin=2026-12-18&checkout=2026-12-19&src=expedia'
  );
  const P = c.params();
  const first = {
    hotelId: 'lp999',
    name: 'Park Terrace Hotel',
    hd: { city: 'New York' },
    total: 0,
    sspAmt: 0,
    currency: 'USD'
  };
  const S = { searchIntent: 'hotel_name', hotelNameQuery: 'Park Terrace Hotel', cityHint: 'New York' };
  const card = c.buildClubCard(P, S, first, 1);

  assert.equal(card.clubHasExample, false);
  assert.equal(card.clubGridCols, 'minmax(0,1fr)');
  assert.equal(card.clubEyebrow, 'Your Expedia trip · Dec 18 – Dec 19');
  assert.equal(
    card.clubHeadlinePre + card.clubHeadlineHighlight + card.clubHeadlinePost,
    'Your night at Park Terrace Hotel could cost 40–65% less in the club.'
  );
  assert.match(card.clubBody, /Before you book Park Terrace Hotel on Expedia for Dec 18 – Dec 19 \(1 guest\), see how closed-club pricing works\./);
  assert.equal(card.clubCtaText, 'See how to join the club →');
  assert.ok(!card.clubCtaHref.includes('save='));
});

test('boutique wrap omits OTA name cleanly; filtering away from pinned hotel drops OTA attribution', () => {
  const c1 = makeComponent(
    '?q=The+Ritz+London&hotelId=lp1&hn=The+Ritz+London&city=London&cc=GB&adults=2&checkin=2026-12-18&checkout=2026-12-20&src=boutique'
  );
  const card1 = c1.buildClubCard(
    c1.params(),
    { searchIntent: 'hotel_name', hotelNameQuery: 'The Ritz London', cityHint: 'London' },
    { hotelId: 'lp1', name: 'The Ritz London', hd: { city: 'London' }, total: 1800, sspAmt: 0, currency: 'USD' },
    2
  );
  assert.equal(card1.clubEyebrow, 'Your imported trip · Dec 18 – Dec 20');
  assert.match(card1.clubBody, /Before you book The Ritz London for Dec 18 – Dec 20 \(2 guests\),/);
  assert.ok(!card1.clubBody.includes('The Ritz London on '));
  assert.ok(!/boutique/i.test(card1.clubBody));

  // User filtered to a different property — do not attribute Booking.com to the other hotel.
  const c2 = makeComponent(
    '?q=Park+Terrace+Hotel+New+York&hotelId=lp999&hn=Park+Terrace+Hotel&city=New+York&cc=US&adults=2&checkin=2026-12-18&checkout=2026-12-20&src=booking'
  );
  const card2 = c2.buildClubCard(
    c2.params(),
    { searchIntent: 'hotel_name', hotelNameQuery: 'Park Terrace Hotel', cityHint: 'New York' },
    { hotelId: 'lp777', name: 'LUMA Hotel - Times Square', hd: { city: 'New York' }, total: 1400, sspAmt: 1600, currency: 'USD' },
    2
  );
  assert.equal(card2.clubEyebrow, 'Your stay · Dec 18 – Dec 20');
  assert.equal(card2.clubExampleTitle, 'LUMA Hotel - Times Square');
  assert.ok(!card2.clubBody.includes('Booking.com'));
  assert.match(card2.clubBody, /US\$800 back in your pocket/);
});

test('regular city search tailors copy to city, nights, and modeled savings', () => {
  const c = makeComponent('?q=Las+Vegas&checkin=2026-12-30&checkout=2027-01-02&adults=2');
  const card = c.buildClubCard(
    c.params(),
    { searchIntent: 'place', hotelNameQuery: '', cityHint: '' },
    { hotelId: 'lp1a278', name: 'Downtown Grand Hotel & Casino', hd: { city_name: 'Las Vegas' }, total: 267, sspAmt: 402, currency: 'USD' },
    3
  );
  assert.equal(card.clubEyebrow, 'Your Las Vegas trip · Dec 30 – Jan 2');
  assert.equal(
    card.clubHeadlinePre + card.clubHeadlineHighlight + card.clubHeadlinePost,
    'Your 3 nights in Las Vegas could cost US$201 less in the club.'
  );
  assert.equal(card.clubExampleTitle, 'Las Vegas stay');
  assert.equal(card.clubExampleMeta, 'Dec 30 – Jan 2 · 3 nights · 2 guests');
  assert.equal(card.clubPublicLabel, '3-night public total');
  assert.equal(card.clubSavings, 'US$201');
  assert.equal(card.clubCtaText, 'See how to join & save ~US$201 →');
  assert.match(card.clubFinePrint, /not a live member quote\.$/);
});

test('demo fallback on a wrapped OTA import keeps wrapped hotel name and never leaks demo Las Vegas prices', () => {
  const c = makeComponent(
    '?q=Park+Terrace+Hotel+New+York&hn=Park+Terrace+Hotel&city=New+York&cc=US&adults=2&checkin=2026-12-18&checkout=2026-12-20&src=booking'
  );
  const card = c.buildClubCard(
    c.params(),
    { demo: true, searchIntent: 'place', hotelNameQuery: '', cityHint: '' },
    { hotelId: 'lp1a278', name: 'Downtown Grand Hotel & Casino', hd: { city_name: 'Las Vegas' }, total: 267, sspAmt: 402, currency: 'USD' },
    2
  );
  assert.equal(card.clubHasExample, false);
  assert.equal(card.clubGridCols, 'minmax(0,1fr)');
  assert.equal(card.clubEyebrow, 'Your Booking.com trip · Dec 18 – Dec 20');
  assert.equal(
    card.clubHeadlinePre + card.clubHeadlineHighlight + card.clubHeadlinePost,
    'Your 2 nights at Park Terrace Hotel could cost 40–65% less in the club.'
  );
  assert.ok(!card.clubBody.includes('Downtown Grand'));
  assert.ok(!card.clubBody.includes('402'));
  assert.match(card.clubBody, /Before you book Park Terrace Hotel on Booking\.com for Dec 18 – Dec 20 \(2 guests\),/);
});

test('template binds all dynamic club fields and keeps GA4 /webinar-optin tracking contract', () => {
  for (const token of [
    '{{ clubGridCols }}',
    '{{ clubEyebrow }}',
    '{{ clubHeadlinePre }}',
    '{{ clubHeadlineHighlight }}',
    '{{ clubHeadlinePost }}',
    '{{ clubBody }}',
    '{{ clubCtaHref }}',
    '{{ clubCtaText }}',
    '{{ clubExampleTitle }}',
    '{{ clubExampleMeta }}',
    '{{ clubPublicLabel }}',
    '{{ clubPublicPrice }}',
    '{{ clubMemberPrice }}',
    '{{ clubSavings }}',
    '{{ clubFinePrint }}'
  ]) {
    assert.ok(html.includes(token), 'search-results.html missing template binding ' + token);
  }
});
