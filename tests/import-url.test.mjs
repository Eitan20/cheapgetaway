// node --test tests/  — offline URL → hotel/city/date parsing & mocked resolution (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import handler, {
  parseHotelUrl,
  unwrapImportUrl,
  segmentWords,
  decodeGoogleEntity,
  nameQueryVariants,
  identityScore,
  pickBest,
  resolveLiteHotel,
  parsePlaceAddress
} from '../api/import-url.js';

const P = (u) => parseHotelUrl('https://www.cheapgetaway.com/' + u); // canonical /https://… wrap

test('booking hyphenless slugs segment into words', () => {
  assert.deepEqual(segmentWords('novotellondontower'), ['novotel', 'london', 'tower']);
  assert.equal(P('https://www.booking.com/hotel/gb/novotellondontower.html').hotelName, 'Novotel London Tower');
  assert.match(P('https://www.booking.com/hotel/gb/londonbridgehotel.html').hotelName, /London Bridge Hotel/);
});

test('tripadvisor pagination does not leak and region tail sets country', () => {
  const a = P('https://www.tripadvisor.com/Hotel_Review-g60982-d596760-Reviews-or50-Hotel_Renew_Waikiki_Beach-Honolulu_Oahu_Hawaii.html');
  assert.equal(a.hotelName, 'Hotel Renew Waikiki Beach');
  assert.equal(a.cityName, 'Honolulu');
  assert.equal(a.countryCode, 'US');
  const b = P('https://www.tripadvisor.com/Hotel_Review-g187234-d195659-Reviews-or30-Hotel_Negresco-Nice_French_Riviera_Cote_d_Azur_Provence_Alpes_Cote_d_Azur.html');
  assert.equal(b.hotelName, 'Hotel Negresco');
  assert.equal(b.countryCode, 'FR');
});

test('priceline hotel-deals .ssp slug', () => {
  const a = P('https://www.priceline.com/hotel-deals/en-us/P5000463463/H30001603/hotel-relax-marrakech.ssp');
  assert.equal(a.ok, true);
  assert.equal(a.cityName, 'Marrakech');
  assert.equal(a.countryCode, 'MA');
});

test('uk.hotels.com regional host parses', () => {
  const a = P('https://uk.hotels.com/ho2516048704/hotel-ho-merida-mexico/?locale=en_GB');
  assert.equal(a.source, 'hotels');
  assert.equal(a.countryCode, 'MX');
});

test('kayak details + dates', () => {
  const a = P('https://www.kayak.com/hotels/Hampton-Inn-Gatlinburg,Gatlinburg-p56518-h79337-details');
  assert.equal(a.hotelName, 'Hampton Inn Gatlinburg');
  assert.equal(a.cityName, 'Gatlinburg');
  const b = P('https://www.kayak.com/hotels/The-Waldorf-Astoria%2CNew-York-City%2CNew-York-c49192-h1070238072/2026-05-07/2026-05-14/2adults');
  assert.equal(b.checkin, '2026-05-07');
  assert.equal(b.checkout, '2026-05-14');
  assert.equal(b.countryCode, 'US');
  assert.equal(b.cityName, 'New York');
});

test('world city table gives country for non-hardcoded cities', () => {
  assert.equal(P('https://www.travelocity.com/Manila-Hotels-The-Manila-Hotel.h24224.Hotel-Information').countryCode, 'PH');
  assert.equal(P('https://www.hotels.com/ho105375/hotel-valley-ho-scottsdale-united-states-of-america/').cityName, 'Scottsdale');
});

test('apostrophe-dropped names get apostrophe + bare-token variants', () => {
  const p = P('https://www.expedia.com/Rome-Hotels-Hotel-DInghilterra-Roma.h34840.Hotel-Information');
  const v = nameQueryVariants(p);
  assert.ok(v.includes("Hotel D'Inghilterra Roma"));
  assert.ok(v.includes('Inghilterra'));
  assert.ok(nameQueryVariants(P('https://www.orbitz.com/Chicago-Hotels-Hyatt-Regency-OHare-Chicago.h5403.Hotel-Information')).includes("Hyatt Regency O'Hare"));
});

test('google entity ids expose KG mids when present', () => {
  assert.equal(decodeGoogleEntity('ChcI-6i_l_nu1O-mARoKL20vMDI3Z3B2dBAB').mid, '/m/027gpvt');
  const a = P('https://www.google.com/travel/hotels/entity/ChkI1obc9_L_9a9AGg0vZy8xMXJwNmJ4NW40EAE');
  assert.equal(a.googleMid, '/g/11rp6bx5n4');
  const q = P('https://www.google.com/travel/search?q=Pullman%20Paris%20Tour%20Eiffel%2C%20Paris');
  assert.equal(q.hotelName, 'Pullman Paris Tour Eiffel');
  assert.equal(q.cityName, 'Paris');
});

test('identity scoring rejects same-city different hotels', () => {
  const pick = pickBest([
    { id: 'a', name: 'Hotel Adeline', city: 'Scottsdale' },
    { id: 'b', name: 'Hotel Valley Ho', city: 'Scottsdale' }
  ], { hotelName: 'Hotel Valley Ho', cityName: 'Scottsdale' });
  assert.equal(pick.row.id, 'b');
  assert.ok(identityScore('Manila Grand Opera Hotel', 'The Manila Hotel', 'Manila') < 0.6);
  const w = pickBest([
    { id: 'pc', name: 'Waldorf Astoria Park City', city: 'Park City' },
    { id: 'ny', name: 'Waldorf Astoria New York', city: 'New York' }
  ], { hotelName: 'The Waldorf Astoria', cityName: 'New York' });
  assert.equal(w.row.id, 'ny');
});

test('canonical /https:// wrap, collapsed https:/ and legacy host-only wraps all decode', () => {
  const u = 'https://www.expedia.com/Vienna-Hotels-Hotel-Sacher-Wien.h25831.Hotel-Information';
  for (const w of ['https://www.cheapgetaway.com/' + u, 'https://www.cheapgetaway.com/https:/www.expedia.com/Vienna-Hotels-Hotel-Sacher-Wien.h25831.Hotel-Information', 'https://www.cheapgetaway.com/www.expedia.com/Vienna-Hotels-Hotel-Sacher-Wien.h25831.Hotel-Information', '/https://www.expedia.com/Vienna-Hotels-Hotel-Sacher-Wien.h25831.Hotel-Information']) {
    const p = parseHotelUrl(w);
    assert.equal(p.hotelName, 'Hotel Sacher Wien', w);
    assert.equal(p.countryCode, 'AT');
  }
});

test('kayak .ksp hotel pages and agoda -hNNN slugs parse', () => {
  const k = P('https://www.kayak.com/London-Hotels-K-Hotel-Kensington.136817.ksp');
  assert.equal(k.hotelName, 'K Hotel Kensington');
  assert.equal(k.countryCode, 'GB');
  assert.equal(P('https://www.agoda.com/conrad-new-york-midtown-h55831834/hotel/new-york-ny-us.html').hotelName, 'Conrad New York Midtown');
});

test('a single shared token is not enough to accept a LiteAPI match', () => {
  assert.ok(identityScore('South', '1 Hotel South Beach', 'Miami Beach') < 0.7);
});

test('priceline P-city id gives the city for city-less slugs', () => {
  const p = P('https://www.priceline.com/hotel-deals/en-us/P3000015284/H49325/mgm-grand-hotel-and-casino.ssp');
  assert.equal(p.cityName, 'Las Vegas');
  assert.equal(p.countryCode, 'US');
});

test('booking hyphenless slugs keep whole words and city', () => {
  const b = (x) => P('https://www.booking.com/hotel/' + x + '.html');
  assert.equal(b('nl/hoteartemisamsterdam').hotelName, 'Hotel Artemis');
  assert.equal(b('nl/hoteartemisamsterdam').cityName, 'Amsterdam');
  assert.equal(b('at/rathauspark').hotelName, 'Rathauspark');
  assert.equal(b('at/pensionaviano').hotelName, 'Pension Aviano');
  assert.equal(b('nl/damsterdam').hotelName, 'Damsterdam');
  assert.equal(b('nl/i').hotelName, 'I Hotel');
  assert.equal(b('de/new-berlin').hotelName, 'New Berlin');
  assert.equal(b('fr/kensington').urlCountry, 'FR');
});

test('url city/country are hard filters in pickBest', async () => {
  const { pickBest } = await import('../api/import-url.js');
  const p = { hotelName: 'Hotel du Louvre', cityName: 'Paris', urlCity: 'Paris', countryCode: 'FR' };
  const best = pickBest([{ name: 'Hotel du Louvre', city: 'Cherbourg', country: 'fr' }, { name: 'Hotel du Louvre', city: 'Paris', country: 'fr' }], p);
  assert.equal(best.row.city, 'Paris');
  const k = pickBest([{ name: 'The Kensington Hotel', city: 'London', country: 'gb' }], { hotelName: 'Kensington', urlCountry: 'FR', countryCode: 'FR' });
  assert.equal(k, null);
});

test('hotels.com strips marketing noise and peels lake buena vista', () => {
  const a = P('https://www.hotels.com/ho2541600928/so-paris-hotel-opening-summer-2022-paris-france/');
  assert.equal(a.hotelName, 'So Paris Hotel');
  assert.equal(a.cityName, 'Paris');
  assert.equal(a.countryCode, 'FR');
  const b = P('https://www.hotels.com/ho121463/b-resort-spa-in-the-disney-springs-resort-area-lake-buena-vista-united-states-of-america/');
  assert.equal(b.cityName, 'Lake Buena Vista');
  assert.match(b.hotelName, /B Resort/i);
  const c = P('https://www.hotels.com/ho3198568960/hotel-mousai-cancun-adults-only-punta-sam-mexico/');
  assert.equal(c.countryCode, 'MX');
  assert.equal(c.cityName, 'Punta Sam');
  assert.match(c.hotelName, /Mousai/i);
  // Bare /hoNNNN/ must not invent a name
  const d = P('https://www.hotels.com/ho2981195328/');
  assert.equal(d.ok, false);
  assert.equal(d.error, 'no-hotel-or-destination');
  assert.equal(d.expediaHotelId, '2981195328');
  assert.match(d.scrapableUrl, /hotels\.com\/ho2981195328/);
});

test('booking country-aware peel, amp entity, trailing digit, intercontinental', () => {
  const b = (x) => P('https://www.booking.com/hotel/' + x + '.html');
  // "best" is a Dutch town — must not peel when path country is TR
  assert.equal(b('tr/the-best').hotelName, 'The Best');
  assert.equal(b('tr/the-best').urlCountry, 'TR');
  assert.equal(b('tr/the-best').cityName, '');
  assert.equal(b('tr/blue-istanbul').hotelName, 'Blue Istanbul');
  assert.equal(b('tr/blue-istanbul').cityName, 'Istanbul');
  assert.equal(b('tr/istanbul-amp-suites').hotelName, 'Istanbul Suites');
  assert.equal(b('us/the-new-yorker1').hotelName, 'The New Yorker');
  assert.equal(b('us/inter-continental-miami').hotelName, 'Intercontinental');
  assert.equal(b('us/inter-continental-miami').cityName, 'Miami');
  // Famous city name in the wrong country keeps path country
  assert.equal(b('rs/amsterdam').countryCode, 'RS');
  assert.equal(b('rs/amsterdam').urlCountry, 'RS');
  assert.match(b('rs/amsterdam').hotelName, /Amsterdam/i);
  assert.equal(b('fr/kensington').urlCountry, 'FR');
  // pickBest rejects cross-country weak matches even without row.country
  const k = pickBest(
    [{ name: 'Eindhovenseweg Best', city: 'Best', country: '' }],
    { hotelName: 'The Best', urlCountry: 'TR', countryCode: 'TR' }
  );
  // empty country on row → city Best maps to NL → filtered
  assert.equal(k, null);
});

test('brand city: New Yorker defaults to New York', () => {
  const a = P('https://www.booking.com/hotel/us/the-new-yorker1.html');
  assert.equal(a.hotelName, 'The New Yorker');
  assert.equal(a.cityName, 'New York');
  assert.equal(a.countryCode, 'US');
});

test('W brand keeps a space; brick keeps Barcelona; cityhotelams splits', () => {
  assert.equal(P('https://www.booking.com/hotel/th/w-bangkok.html').hotelName, 'W Bangkok');
  assert.equal(P('https://www.hotels.com/ho120975/w-toronto-toronto-canada/').hotelName, 'W Toronto');
  const b = P('https://www.booking.com/hotel/es/brick-barcelona.html');
  assert.equal(b.hotelName, 'Brick');
  assert.equal(b.cityName, 'Barcelona');
  const c = P('https://www.booking.com/hotel/nl/cityhotelams.html');
  assert.equal(c.hotelName, 'City Hotel Amsterdam');
  assert.equal(c.cityName, 'Amsterdam');
  assert.equal(P('https://www.booking.com/hotel/pt/marquesdepombal.html').hotelName, 'Marques De Pombal');
});

test('hotels.com does not peel olympia over sydney; la is not a city', () => {
  const a = P('https://www.hotels.com/ho3800495168/25hours-hotel-sydney-the-olympia/');
  assert.equal(a.cityName, 'Sydney');
  assert.equal(a.countryCode, 'AU');
  assert.match(a.hotelName, /Olympia/i);
  const b = P('https://www.hotels.com/ho3340583872/la-fondation/');
  assert.equal(b.hotelName, 'La Fondation');
  assert.equal(b.cityName, '');
});

// ---------------------------------------------------------------------------
// Expanded 40+ travel site, brand, booking engine, price, date & Places tests
// ---------------------------------------------------------------------------

test('Booking.com sr_pri_blocks, semicolon params, split dates, m.booking & city search', () => {
  const a = P('https://www.booking.com/hotel/us/park-terrace.en-gb.html?aid=356980;checkin=2026-12-18;checkout=2026-12-20;group_adults=2;sb_price_type=total;sr_pri_blocks=219025201_0_2_0_0__154142;selected_currency=USD');
  assert.equal(a.ok, true);
  assert.equal(a.source, 'booking');
  assert.equal(a.sourceLabel, 'Booking.com');
  assert.equal(a.hotelName, 'Park Terrace');
  assert.equal(a.checkin, '2026-12-18');
  assert.equal(a.checkout, '2026-12-20');
  assert.equal(a.nights, 2);
  assert.equal(a.adults, 2);
  assert.equal(a.competitorPrice, 1541.42);
  assert.equal(a.competitorCurrency, 'USD');
  assert.equal(a.competitorPriceScope, 'total');

  const splitDates = P('https://m.booking.com/hotel/fr/le-meurice.fr.html?checkin_year=2026&checkin_month=7&checkin_monthday=5&checkout_year=2026&checkout_month=7&checkout_monthday=9&req_adults=3');
  assert.equal(splitDates.hotelName, 'Le Meurice');
  assert.equal(splitDates.countryCode, 'FR');
  assert.equal(splitDates.checkin, '2026-07-05');
  assert.equal(splitDates.checkout, '2026-07-09');
  assert.equal(splitDates.nights, 4);
  assert.equal(splitDates.adults, 3);

  const search = P('https://www.booking.com/searchresults.html?ss=Paris%2C+France&checkin=2026-08-01&checkout=2026-08-05&group_adults=2');
  assert.equal(search.ok, true);
  assert.equal(search.matchType, 'destination');
  assert.equal(search.hotelName, '');
  assert.equal(search.cityName, 'Paris');
  assert.equal(search.countryCode, 'FR');
  assert.equal(search.nights, 4);
});

test('Expedia Group regional TLDs, localized paths, /Hotel-Search, Vrbo & prices', () => {
  const de = P('https://www.expedia.de/Berlin-Hotels-Hotel-Adlon-Kempinski.h19214.Hotel-Beschreibung?d1=2026-07-01&d2=2026-07-04&rm1=a2&top_dp=450&top_cur=EUR');
  assert.equal(de.source, 'expedia');
  assert.equal(de.hotelName, 'Hotel Adlon Kempinski');
  assert.equal(de.cityName, 'Berlin');
  assert.equal(de.countryCode, 'DE');
  assert.equal(de.checkin, '2026-07-01');
  assert.equal(de.checkout, '2026-07-04');
  assert.equal(de.adults, 2);
  assert.equal(de.competitorPrice, 450);
  assert.equal(de.competitorCurrency, 'EUR');
  assert.equal(de.competitorPriceScope, 'per_night');

  const eb = P('https://www.ebookers.co.uk/London-Hotels-The-Savoy.h12345.Hotel-Information?ratePlanPrice=1200&currency=GBP');
  assert.equal(eb.source, 'ebookers');
  assert.equal(eb.hotelName, 'The Savoy');
  assert.equal(eb.competitorPrice, 1200);
  assert.equal(eb.competitorPriceScope, 'total');

  const wotif = P('https://www.wotif.com/Sydney-Hotels-Park-Hyatt-Sydney.h19843.Hotel-Information');
  assert.equal(wotif.source, 'wotif');
  assert.equal(wotif.countryCode, 'AU');

  const search = P('https://www.expedia.com/Hotel-Search?destination=Miami%2C%20FL&startDate=2026-09-10&endDate=2026-09-14&adults=2');
  assert.equal(search.ok, true);
  assert.equal(search.matchType, 'destination');
  assert.equal(search.cityName, 'Miami');
  assert.equal(search.countryCode, 'US');

  const vrbo = P('https://www.vrbo.com/search?destination=Austin%2C%20TX&startDate=2026-10-01&endDate=2026-10-04');
  assert.equal(vrbo.source, 'vrbo');
  assert.equal(vrbo.matchType, 'destination');
  assert.equal(vrbo.cityName, 'Austin');
});

test('Agoda locales, los checkout calculation, US state stripping & ignoring finalPriceView flag', () => {
  const a = P('https://www.agoda.com/en-gb/the-peninsula-hong-kong/hotel/hong-kong-hk.html?checkIn=2026-09-01&los=3&adults=2&finalPriceView=1');
  assert.equal(a.source, 'agoda');
  assert.equal(a.hotelName, 'The Peninsula Hong Kong');
  assert.equal(a.cityName, 'Hong Kong');
  assert.equal(a.countryCode, 'HK');
  assert.equal(a.checkin, '2026-09-01');
  assert.equal(a.checkout, '2026-09-04');
  assert.equal(a.nights, 3);
  assert.equal(a.competitorPrice, null); // finalPriceView=1 must NOT be treated as $1!

  const b = P('https://www.agoda.com/conrad-new-york-midtown-h55831834/hotel/new-york-ny-us.html?checkIn=2026-11-10&los=2&price=389');
  assert.equal(b.cityName, 'New York');
  assert.equal(b.countryCode, 'US');
  assert.equal(b.checkout, '2026-11-12');
  assert.equal(b.competitorPrice, 389);
});

test('Trip.com, Kayak family, Trivago, Skyscanner, Tripadvisor & Google destinations/dates', () => {
  const trip = P('https://uk.trip.com/hotels/tokyo-hotel-detail-719937/park-hyatt-tokyo/?checkIn=2026-08-01&checkOut=2026-08-04&adult=2&crn=1');
  assert.equal(trip.source, 'trip');
  assert.equal(trip.sourceLabel, 'Trip.com');
  assert.equal(trip.hotelName, 'Park Hyatt Tokyo');
  assert.equal(trip.cityName, 'Tokyo');
  assert.equal(trip.countryCode, 'JP');
  assert.equal(trip.checkin, '2026-08-01');
  assert.equal(trip.checkout, '2026-08-04');
  assert.equal(trip.adults, 2);

  const momondo = P('https://www.momondo.com/hotels/Paris,France-c36014/2026-06-01/2026-06-05/2adults');
  assert.equal(momondo.source, 'momondo');
  assert.equal(momondo.matchType, 'destination');
  assert.equal(momondo.cityName, 'Paris');
  assert.equal(momondo.countryCode, 'FR');

  const hc = P('https://www.hotelscombined.com/Hotel/The_Ritz_London.htm');
  assert.equal(hc.source, 'hotelscombined');
  assert.match(hc.hotelName, /Ritz/i);

  const triv = P('https://www.trivago.com/en-US/oar/bellagio-las-vegas?search=100-8621;dr-20260710-20260713;rc-1-3');
  assert.equal(triv.source, 'trivago');
  assert.equal(triv.hotelName, 'Bellagio');
  assert.equal(triv.cityName, 'Las Vegas');
  assert.equal(triv.checkin, '2026-07-10');
  assert.equal(triv.checkout, '2026-07-13');
  assert.equal(triv.adults, 3);

  const trivDest = P('https://www.trivago.com/en-US/lm/hotels-paris-france');
  assert.equal(trivDest.matchType, 'destination');
  assert.equal(trivDest.cityName, 'Paris');

  const sky = P('https://www.skyscanner.net/hotels/united-kingdom/london-hotels/the-savoy/ht-46940254?checkin=2026-06-01&checkout=2026-06-03&adults=2');
  assert.equal(sky.source, 'skyscanner');
  assert.equal(sky.hotelName, 'The Savoy');
  assert.equal(sky.cityName, 'London');
  assert.equal(sky.countryCode, 'GB');

  const taDest = P('https://www.tripadvisor.co.uk/Hotels-g60763-New_York_City_New_York-Hotels.html');
  assert.equal(taDest.source, 'tripadvisor');
  assert.equal(taDest.matchType, 'destination');
  assert.equal(taDest.cityName, 'New York');
  assert.equal(taDest.countryCode, 'US');

  const gMaps = P('https://www.google.com/maps/place/Claridge%27s,+Brook+St,+London,+UK/@51.512,-0.148,17z');
  assert.equal(gMaps.source, 'google');
  assert.equal(gMaps.hotelName, "Claridge's");
  assert.equal(gMaps.cityName, 'London');
  assert.equal(gMaps.countryCode, 'GB');

  const gDates = P('https://www.google.com/travel/search?q=Hotel+Sacher+Wien%2C+Vienna&dates=2026-09-10_2026-09-13');
  assert.equal(gDates.checkin, '2026-09-10');
  assert.equal(gDates.checkout, '2026-09-13');
});

test('Regional OTAs, Hostelworld, ZenHotels, MakeMyTrip, Klook, Airbnb & luxury collections', () => {
  const hw = P('https://www.hostelworld.com/pwa/hosteldetails.php/Generator-London/London/71645?from=2026-07-01&to=2026-07-03&guests=2');
  assert.equal(hw.source, 'hostelworld');
  assert.equal(hw.hotelName, 'Generator London');
  assert.equal(hw.cityName, 'London');
  assert.equal(hw.checkin, '2026-07-01');

  const zh = P('https://www.zenhotels.com/hotel/france/paris/mid123456/hotel_le_bristol/?dates=10.07.2026-14.07.2026&guests=2');
  assert.equal(zh.source, 'zenhotels');
  assert.equal(zh.hotelName, 'Hotel Le Bristol');
  assert.equal(zh.cityName, 'Paris');
  assert.equal(zh.countryCode, 'FR');
  assert.equal(zh.checkin, '2026-07-10');
  assert.equal(zh.checkout, '2026-07-14');

  const mmt = P('https://www.makemytrip.com/hotels/taj_mahal_palace-details-mumbai.html?checkin=08152026&checkout=08182026&roomStayQualifier=2e0e');
  assert.equal(mmt.source, 'makemytrip');
  assert.equal(mmt.hotelName, 'Taj Mahal Palace');
  assert.equal(mmt.cityName, 'Mumbai');
  assert.equal(mmt.checkin, '2026-08-15');
  assert.equal(mmt.checkout, '2026-08-18');

  const klook = P('https://www.klook.com/en-US/hotels/detail/99112-park-hyatt-tokyo/');
  assert.equal(klook.source, 'klook');
  assert.equal(klook.hotelName, 'Park Hyatt Tokyo');
  assert.equal(klook.cityName, 'Tokyo');

  const abnb = P('https://www.airbnb.com/s/Tokyo--Japan/homes?check_in=2026-10-01&check_out=2026-10-05&adults=2');
  assert.equal(abnb.source, 'airbnb');
  assert.equal(abnb.matchType, 'destination');
  assert.equal(abnb.isVacationRental, true);
  assert.equal(abnb.cityName, 'Tokyo');
  assert.equal(abnb.countryCode, 'JP');
  assert.equal(abnb.checkin, '2026-10-01');

  const tablet = P('https://www.tablethotels.com/en/paris-hotels/hotel-lutetia');
  assert.equal(tablet.source, 'tablethotels');
  assert.equal(tablet.hotelName, 'Hotel Lutetia');
  assert.equal(tablet.cityName, 'Paris');

  const smith = P('https://www.mrandmrssmith.com/luxury-hotels/the-connaught');
  assert.equal(smith.source, 'mrandmrssmith');
  assert.equal(smith.hotelName, 'The Connaught');

  const lhw = P('https://www.lhw.com/hotel/Hotel-de-Crillon-Paris-France/1234');
  assert.equal(lhw.source, 'lhw');
  assert.equal(lhw.countryCode, 'FR');
});

test('Direct hotel chains strip MARSHA/CTYHOCN codes, map IHG brands/dates & prefix brand names', () => {
  const mar = P('https://www.marriott.com/en-us/hotels/nycmq-new-york-marriott-marquis/overview/?fromDate=06/10/2026&toDate=06/13/2026');
  assert.equal(mar.source, 'marriott');
  assert.equal(mar.hotelName, 'New York Marriott Marquis');
  assert.equal(mar.cityName, 'New York');
  assert.equal(mar.checkin, '2026-06-10');
  assert.equal(mar.checkout, '2026-06-13');

  const hil = P('https://www.hilton.com/en/hotels/nycmhhh-new-york-hilton-midtown/?arrivalDate=2026-07-01&departureDate=2026-07-04');
  assert.equal(hil.source, 'hilton');
  assert.equal(hil.hotelName, 'New York Hilton Midtown');
  assert.equal(hil.checkin, '2026-07-01');
  assert.equal(hil.checkout, '2026-07-04');

  const hya = P('https://www.hyatt.com/en-US/hotel/new-york/park-hyatt-new-york/nycph?checkinDate=2026-07-01&checkoutDate=2026-07-03');
  assert.equal(hya.source, 'hyatt');
  assert.equal(hya.hotelName, 'Park Hyatt New York');
  assert.equal(hya.cityName, 'New York');
  assert.equal(hya.checkin, '2026-07-01');

  const ihg = P('https://www.ihg.com/intercontinental/hotels/us/en/paris/parhb/hoteldetail?qCiD=15&qCiMy=052026&qCoD=18&qCoMy=052026&qAdlt=3');
  assert.equal(ihg.source, 'ihg');
  assert.equal(ihg.hotelName, 'InterContinental Paris');
  assert.equal(ihg.cityName, 'Paris');
  assert.equal(ihg.countryCode, 'FR');
  assert.equal(ihg.checkin, '2026-06-15'); // 05 is 0-indexed June
  assert.equal(ihg.checkout, '2026-06-18');
  assert.equal(ihg.adults, 3);

  const fs = P('https://www.fourseasons.com/newyork/');
  assert.equal(fs.source, 'fourseasons');
  assert.equal(fs.hotelName, 'Four Seasons Hotel New York');
  assert.equal(fs.cityName, 'New York');

  const rc = P('https://www.ritzcarlton.com/en/hotels/nycrt-the-ritz-carlton-new-york-central-park/');
  assert.equal(rc.source, 'ritzcarlton');
  assert.match(rc.hotelName, /Ritz Carlton/i);

  const ed = P('https://www.editionhotels.com/miami-beach/');
  assert.equal(ed.hotelName, 'The Miami Beach EDITION');
  assert.equal(ed.cityName, 'Miami Beach');

  const one = P('https://www.1hotels.com/south-beach');
  assert.equal(one.hotelName, '1 Hotel South Beach');

  const hox = P('https://www.thehoxton.com/london/shoreditch/');
  assert.equal(hox.hotelName, 'The Hoxton Shoreditch');
  assert.equal(hox.cityName, 'London');

  const fm = P('https://www.fairmont.com/san-francisco/');
  assert.equal(fm.source, 'accor');
  assert.equal(fm.hotelName, 'Fairmont San Francisco');
  assert.equal(fm.cityName, 'San Francisco');
});

test('Boutique domains, booking engines, URL-encoded wraps & non-hotel fast rejection', () => {
  const ritz = P('https://www.theritzlondon.com/rooms-and-suites/');
  assert.equal(ritz.ok, true);
  assert.equal(ritz.source, 'boutique');
  assert.equal(ritz.hotelName, 'The Ritz London');
  assert.equal(ritz.cityName, 'London');
  assert.equal(ritz.countryCode, 'GB');

  const clar = P('https://www.claridges.co.uk/dining/');
  assert.equal(clar.hotelName, 'Claridges');
  assert.equal(clar.countryCode, 'GB');
  assert.equal(clar.sourceDomain, 'claridges.co.uk');

  const plaza = P('https://www.theplazany.com/');
  assert.match(plaza.hotelName, /Plaza/i);
  assert.equal(plaza.cityName, 'New York');

  const bh = P('https://www.beverlyhillshotel.com/');
  assert.equal(bh.hotelName, 'Beverly Hills Hotel');
  assert.equal(bh.cityName, 'Beverly Hills');

  // URL-encoded scheme wrap
  const enc = unwrapImportUrl('https://www.cheapgetaway.com/https%3A%2F%2Fwww.booking.com%2Fhotel%2Fgb%2Fthe-savoy.html');
  assert.equal(enc, 'https://www.booking.com/hotel/gb/the-savoy.html');

  // Independent booking engines
  const db = P('https://direct-book.com/properties/hotel-artemis-amsterdam-direct?checkInDate=2026-07-01&checkOutDate=2026-07-03');
  assert.equal(db.source, 'booking-engine');
  assert.equal(db.hotelName, 'Hotel Artemis');
  assert.equal(db.cityName, 'Amsterdam');

  const syn = P('https://be.synxis.com/?hotel=12345&arrive=2026-07-01&depart=2026-07-03&adult=2');
  assert.equal(syn.ok, false);
  assert.equal(syn.error, 'no-hotel-or-destination');
  assert.equal(syn.source, 'booking-engine');
  assert.equal(syn.checkin, '2026-07-01');

  // Non-hotel websites rejected cleanly
  for (const bad of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.instagram.com/p/abc123/',
    'https://www.reddit.com/r/travel/',
    'https://en.wikipedia.org/wiki/Hotel',
    'https://www.amazon.com/dp/B000123',
    'https://www.espn.com/nba/',
    'https://github.com/Eitan20/cheapgetaway',
    'https://docs.google.com/document/d/123'
  ]) {
    const res = P(bad);
    assert.equal(res.ok, false, bad);
    assert.equal(res.error, 'non-hotel-site', bad);
    assert.equal(res.matchType, 'non_hotel', bad);
  }
});

test('Tier 2 Google Places API -> /data/hotels?placeId resolves boutique domains, never calls LiteAPI /data/places, and enforces urlCountry guard', async () => {
  assert.deepEqual(parsePlaceAddress('5th Avenue, New York, NY, USA'), { cityName: 'New York', countryCode: 'US' });
  assert.deepEqual(parsePlaceAddress('Brook Street, London, UK'), { cityName: 'London', countryCode: 'GB' });

  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('places.googleapis.com/v1/places:searchText')) {
      assert.equal(init && init.method, 'POST');
      assert.equal(init && init.headers && init.headers['X-Goog-Api-Key'], 'gmaps-test-key');
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          places: [
            { id: 'p_mall', displayName: { text: 'The Plaza' }, formattedAddress: 'Staten Island, NY, USA', types: ['shopping_mall'] },
            { id: 'p_claridges', displayName: { text: "Claridge's" }, formattedAddress: 'Brook Street, London, UK', types: ['lodging', 'hotel'] }
          ]
        })
      };
    }
    if (url.includes('placeId=p_claridges')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            { id: 'lp2a32c', name: "Claridge's", city: 'London', country: 'gb', stars: 5, rating: 9.6, main_photo: 'https://img.example/clar.jpg' },
            { id: 'lp99999', name: 'Nearby Unrelated Inn', city: 'London', country: 'gb' }
          ]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ data: [] }) };
  };

  const parsed = P('https://www.claridges.co.uk/dining/');
  const resolved = await resolveLiteHotel(parsed, {
    apiKey: 'test',
    googleApiKey: 'gmaps-test-key',
    baseUrl: 'https://lite.mock',
    fetchImpl: mockFetch
  });
  assert.ok(resolved);
  assert.equal(resolved.id, 'lp2a32c');
  assert.equal(resolved.name, "Claridge's");
  assert.equal(resolved.city, 'London');
  assert.equal(resolved.country, 'GB');
  assert.equal(resolved.stars, 5);
  assert.equal(resolved.rating, 9.6);
  assert.equal(resolved.photo, 'https://img.example/clar.jpg');
  assert.ok(calls.some((c) => c.url.includes('places.googleapis.com/v1/places:searchText')));
  assert.ok(!calls.some((c) => c.url.includes('/data/places')), 'Must never call LiteAPI /data/places');
  assert.ok(calls.some((c) => c.url.includes('placeId=p_claridges')));

  // Hard urlCountry guard: FR booking URL must NOT accept a GB place!
  const frParsed = P('https://www.booking.com/hotel/fr/kensington.html');
  const gbOnlyFetch = async (url) => {
    if (url.includes('places.googleapis.com/v1/places:searchText')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          places: [{ id: 'p_gb', displayName: { text: 'The Kensington' }, formattedAddress: 'South Kensington, London, UK', types: ['hotel'] }]
        })
      };
    }
    return { ok: true, status: 200, json: async () => ({ data: [] }) };
  };
  const rejected = await resolveLiteHotel(frParsed, {
    apiKey: 'test',
    googleApiKey: 'gmaps-test-key',
    baseUrl: 'https://lite.mock',
    fetchImpl: gbOnlyFetch
  });
  assert.equal(rejected, null);
});

test('handler returns backward-compatible + rich fields for exact, name_only, destination, and non_hotel', async () => {
  const invoke = async (url) => {
    let statusCode = 0;
    let payload = null;
    await handler(
      { method: 'POST', body: { url }, headers: {} },
      { status(code) { statusCode = code; return this; }, json(obj) { payload = obj; } }
    );
    return { statusCode, payload };
  };

  // Destination search
  const dest = await invoke('https://www.booking.com/searchresults.html?ss=Paris&checkin=2026-07-01&checkout=2026-07-04&group_adults=2');
  assert.equal(dest.statusCode, 200);
  assert.equal(dest.payload.ok, true);
  assert.equal(dest.payload.matchType, 'destination');
  assert.equal(dest.payload.cityName, 'Paris');
  assert.equal(dest.payload.nights, 3);
  assert.equal(dest.payload.hotelDetailPath, '');
  assert.match(dest.payload.searchResultsPath, /\/search-results\?.*q=Paris/);

  // Non-hotel site
  const nh = await invoke('https://www.youtube.com/watch?v=abc');
  assert.equal(nh.statusCode, 200);
  assert.equal(nh.payload.ok, false);
  assert.equal(nh.payload.error, 'non-hotel-site');
  assert.equal(nh.payload.matchType, 'non_hotel');
  assert.equal(nh.payload.sourceDomain, 'youtube.com');

  // name_only (no LITEAPI_KEY) gives fallbackSearchPath when cityName is known
  const prevKey = process.env.LITEAPI_KEY;
  delete process.env.LITEAPI_KEY;
  try {
    const noKey = await invoke('https://www.booking.com/hotel/us/park-terrace.html?checkin=2026-12-18&checkout=2026-12-20&ss=New+York');
    assert.equal(noKey.payload.ok, true);
    assert.equal(noKey.payload.matchType, 'name_only');
    assert.equal(noKey.payload.sourceDomain, 'booking.com');
    assert.equal(noKey.payload.nights, 2);
    assert.equal(noKey.payload.hotelDetailPath, '');
    assert.match(noKey.payload.fallbackSearchPath, /\/search-results\?q=New\+York/);
  } finally {
    if (prevKey !== undefined) process.env.LITEAPI_KEY = prevKey;
  }
});

test('Round 2/3 regressions: momondo, cheapflights, hotwire, choice, vio, accor, ritz, hyatt subdomains, hilton legacy, belmond, shangri-la', () => {
  const mo = P('https://www.momondo.com/hotels/regensburg/Ibis-Budget-Regensburg-Ost.mhd156604.ksp');
  assert.equal(mo.hotelName, 'Ibis Budget Regensburg Ost');
  assert.equal(mo.cityName, 'Regensburg');
  assert.equal(mo.countryCode, 'DE');

  const cf = P('https://www.cheapflights.com/hotels/geneva/Warwick-Geneva.11011.ksp');
  assert.equal(cf.hotelName, 'Warwick Geneva');
  assert.equal(cf.cityName, 'Geneva');
  assert.equal(cf.countryCode, 'CH');

  const hw = P('https://www.hotwire.com/hotels/details/copenhagen/scandic-falkoner-11056?startDate=2027-04-01&endDate=2027-04-04&adults=2');
  assert.equal(hw.hotelName, 'Scandic Falkoner');
  assert.equal(hw.cityName, 'Copenhagen');
  assert.equal(hw.countryCode, 'DK');

  const ch = P('https://www.choicehotels.com/united-states-of-america/tampa/quality-inn-and-conference-center-tampa-brandon/ch100');
  assert.equal(ch.hotelName, 'Quality Inn And Conference Center Tampa Brandon');
  assert.equal(ch.cityName, 'Tampa');
  assert.equal(ch.countryCode, 'US');

  const vio = P('https://www.vio.com/Hotel/Search?hotelName=Electra%20Metropolis%20Athens&city=Athens&checkIn=2027-04-10&checkOut=2027-04-12');
  assert.equal(vio.hotelName, 'Electra Metropolis Athens');
  assert.equal(vio.cityName, 'Athens');
  assert.equal(vio.countryCode, 'GR');

  const acc = P('https://all.accor.com/hotel/1000/pullman-saigon-centre-ho-chi-minh-city.en.shtml');
  assert.equal(acc.hotelName, 'Pullman Saigon Centre');
  assert.equal(acc.countryCode, 'VN');

  const rc1 = P('https://www.ritzcarlton.com/en/hotels/rc100-the-ritz-carlton-rancho-mirage/overview/');
  assert.equal(rc1.hotelName, 'The Ritz Carlton Rancho Mirage');
  const rc2 = P('https://www.ritzcarlton.com/en/hotels/japan/osaka');
  assert.equal(rc2.hotelName, 'The Ritz-Carlton Osaka');
  assert.equal(rc2.countryCode, 'JP');

  const hySub = P('https://sanfrancisco.grand.hyatt.com/');
  assert.equal(hySub.hotelName, 'Grand Hyatt San Francisco');
  assert.equal(hySub.cityName, 'San Francisco');
  const hy2 = P('https://www.hyatt.com/grand-hyatt/ja-JP/tyogh-grand-hyatt-tokyo');
  assert.equal(hy2.hotelName, 'Grand Hyatt Tokyo');

  const hilLeg = P('http://www3.hilton.com/en/hotels/new-york/millennium-hilton-new-york-one-un-plaza-NYCUPHH/index.html');
  assert.match(hilLeg.hotelName, /Millennium Hilton New York One Un Plaza/i);
  assert.equal(hilLeg.countryCode, 'US');

  const bel = P('https://www.belmond.com/hotels/south-america/peru/cusco/belmond-hotel-monasterio/');
  assert.equal(bel.hotelName, 'Belmond Hotel Monasterio');
  assert.equal(bel.cityName, 'Cusco');
  assert.equal(bel.countryCode, 'PE');

  const sl = P('https://www.shangri-la.com/batuferringhi/shangrilarasasayangpenang/');
  assert.match(sl.hotelName, /Shangri-La Rasa Sayang/i);
  assert.equal(sl.cityName, 'Batu Ferringhi');
  assert.equal(sl.countryCode, 'MY');
});

test('Round 2/3 regressions: false-city guards, DP segmentation, Expedia -Hotel- split, non-hotel airlines/search, pickBest brand guard', () => {
  // Expedia must split only on first -Hotels-, keeping Nobu-Hotel-Chicago & LUMA-Hotel-Times-Square intact
  const nobu = P('https://www.expedia.co.uk/Chicago-Hotels-Nobu-Hotel-Chicago.h110098.Hotel-Information');
  assert.equal(nobu.hotelName, 'Nobu Hotel Chicago');
  assert.equal(nobu.cityName, 'Chicago');

  // Booking hotelrexzurich -> Hotel Rex (not Hotel Lrex)
  const rex = P('https://www.booking.com/hotel/ch/hotelrexzurich.html');
  assert.equal(rex.hotelName, 'Hotel Rex');
  assert.equal(rex.cityName, 'Zurich');

  // Proper nouns never shredded by DP short connectors or WORLD_CITIES
  const ml = P('https://www.marienlyst.dk/');
  assert.equal(ml.hotelName, 'Marienlyst');
  assert.equal(ml.countryCode, 'DK');

  // Rightmost city wins + false-city words blocked + Queens Jamaica protected
  const nh = P('https://www.nh-hotels.com/en/hotel/anantara-new-york-palace-budapest-a-leading-hotel-of-the-world');
  assert.equal(nh.cityName, 'Budapest');
  assert.equal(nh.countryCode, 'HU');

  const jq = P('https://www.marriott.com/en-us/hotels/nycqj-courtyard-new-york-queens-jamaica/overview/');
  assert.equal(jq.countryCode, 'US');

  const pos = P('https://www.trivago.com/en-US/oar/tstays-smart-hotel-port-of-spain');
  assert.equal(pos.countryCode, 'TT');

  // Airlines & non-hotel Google /search rejected cleanly
  assert.equal(P('https://www.delta.com/us/en/flight-search').error, 'non-hotel-site');
  assert.equal(P('https://www.google.com/search?q=weather+today').error, 'non-hotel-site');
  assert.equal(P('https://www.cloudflare.com/plans/').error, 'non-hotel-site');

  // pickBest: brand-wrapper tolerance accepts Mandarin Oriental Lutetia for Hôtel Lutetia,
  // while conflicting-brand guard rejects Fairfield Inn for Days Inn and Delta Hotels for LUMA
  const lutetia = pickBest([{ id: 'lpc1bda', name: 'Mandarin Oriental Lutetia, Paris', city: 'Paris', country: 'FR' }], {
    hotelName: 'Hôtel Lutetia', cityName: 'Paris', urlCity: 'Paris', urlCountry: 'FR'
  });
  assert.ok(lutetia && lutetia.score >= 0.8, 'Lutetia wrapper score: ' + (lutetia && lutetia.score));

  const wrongBrand = pickBest([{ id: 'lp1', name: 'Fairfield Inn & Suites by Marriott Dayton North', city: 'Dayton', country: 'US' }], {
    hotelName: 'Days Inn And Suites Dayton North', cityName: 'Dayton', urlCity: 'Dayton', urlCountry: 'US'
  });
  assert.ok(!wrongBrand || wrongBrand.score < 0.7, 'wrong chain brand must be rejected: ' + (wrongBrand && wrongBrand.score));
});

test('Round 5 polish: private flat rejection, brand+missing-location guard, suburb cityInRowName, Belmond wrappers, multi-property brand stems, CA/AU address parsing', () => {
  // Private flat listing rejected in favor of actual hotel
  const sharm = pickBest([
    { id: 'lpFlat', name: '2-Bed Flat in Four Seasons hotel Sharm El Sheikh', city: 'Sharm El Sheikh', country: 'EG' },
    { id: 'lpReal', name: 'Four Seasons Resort Sharm El Sheikh', city: 'Sharm El Sheikh', country: 'EG' }
  ], { hotelName: 'Four Seasons Hotel Sharm El Sheikh', cityName: 'Sharm El Sheikh', urlCity: 'Sharm El Sheikh', urlCountry: 'EG' });
  assert.equal(sharm && sharm.row.id, 'lpReal');

  // Brand + missing-location guard rejects wrong-city brand match ("Four Seasons Hotel Nicolosi" ↛ Toronto)
  const nico = pickBest([
    { id: 'lpTor', name: 'Four Seasons Hotel Toronto', city: 'Toronto', country: 'CA' }
  ], { hotelName: 'Four Seasons Hotel Nicolosi', cityName: '', urlCity: '', urlCountry: '' });
  assert.ok(!nico || nico.score < 0.7, 'Toronto must not match Nicolosi: ' + (nico && nico.score));

  // Suburb cityInRowName allows Dallas hotel whose row.city is Irving
  const dallas = pickBest([
    { id: 'lp1c1d5', name: 'The Ritz-Carlton Dallas, Las Colinas', city: 'Irving', country: 'US' }
  ], { hotelName: 'The Ritz Carlton Dallas Las Colinas', cityName: 'Dallas', urlCity: 'Dallas', urlCountry: 'US' });
  assert.ok(dallas && dallas.score >= 0.85, 'Dallas/Irving score: ' + (dallas && dallas.score));

  // Belmond wrapper + country token tolerance
  const bel = pickBest([
    { id: 'lp4c305', name: 'Cap Juluca, A Belmond Hotel, Anguilla', city: 'West End Village', country: 'AI' }
  ], { hotelName: 'Cap Juluca', cityName: '', urlCity: '', urlCountry: '' });
  assert.ok(bel && bel.score >= 0.85, 'Belmond Cap Juluca score: ' + (bel && bel.score));

  // Multi-property chain domains prepend brand stem onto property slug
  assert.equal(P('https://www.sunrise-resorts.com/ru/holidays-resort').hotelName, 'Sunrise Holidays Resort');
  const pick = P('https://www.pickalbatros.com/laguna-vista-hotel-sharm-el-sheikh');
  assert.equal(pick.hotelName, 'Pickalbatros Laguna Vista Hotel');
  assert.equal(pick.cityName, 'Sharm El Sheikh');

  // Catarina not peeled from Awasi Santa Catarina
  assert.equal(P('https://www.relaischateaux.com/us/hotel/awasi-santa-catarina/').hotelName, 'Awasi Santa Catarina');
});



