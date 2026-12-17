import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { parseHotelUrl, unwrapImportUrl } from '../api/import-url.js';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
const booking = 'www.booking.com/hotel/us/the-plaza-new-york.html';
const dates = '?checkin=2027-01-10&checkout=2027-01-12';

// Mirrors @vercel/routing-utils sourceToRegex (path-to-regexp v6.1/6.3 with
// strict: true, sensitive: true, delimiter: '/') plus checkRegexSyntax.
function compileVercelSource(source) {
  // Vercel's checkRegexSyntax runs new RegExp(source) before path-to-regexp.
  new RegExp(source);

  const escapeRe = (s) => s.replace(/([.+*?=^!:${}()[\]|/\\])/g, '\\$1');
  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (ch === '*' || ch === '+' || ch === '?') {
      tokens.push({ type: 'MODIFIER', index: i, value: source[i++] });
      continue;
    }
    if (ch === '\\') {
      if (i + 1 >= source.length) throw new TypeError(`Trailing escape at ${i}`);
      tokens.push({ type: 'ESCAPED_CHAR', index: i++, value: source[i++] });
      continue;
    }
    if (ch === '{') {
      tokens.push({ type: 'OPEN', index: i, value: source[i++] });
      continue;
    }
    if (ch === '}') {
      tokens.push({ type: 'CLOSE', index: i, value: source[i++] });
      continue;
    }
    if (ch === ':') {
      let name = '';
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) name += source[j++];
      if (!name) throw new TypeError(`Missing parameter name at ${i}`);
      tokens.push({ type: 'NAME', index: i, value: name });
      i = j;
      continue;
    }
    if (ch === '(') {
      let count = 1;
      let pattern = '';
      let j = i + 1;
      if (source[j] === '?') throw new TypeError(`Pattern cannot start with "?" at ${j}`);
      while (j < source.length) {
        if (source[j] === '\\') {
          pattern += source[j++] + source[j++];
          continue;
        }
        if (source[j] === ')') {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (source[j] === '(') {
          count++;
          if (source[j + 1] !== '?') {
            throw new TypeError(`Capturing groups are not allowed at ${j}`);
          }
        }
        pattern += source[j++];
      }
      if (count) throw new TypeError(`Unbalanced pattern at ${i}`);
      if (!pattern) throw new TypeError(`Missing pattern at ${i}`);
      tokens.push({ type: 'PATTERN', index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: 'CHAR', index: i, value: source[i++] });
  }
  tokens.push({ type: 'END', index: i, value: '' });

  const prefixes = './';
  const defaultPattern = '[^\\/]+?';
  const parsed = [];
  let key = 0;
  let pos = 0;
  let literal = '';
  const tryConsume = (t) => (pos < tokens.length && tokens[pos].type === t ? tokens[pos++].value : undefined);
  const mustConsume = (t) => {
    const v = tryConsume(t);
    if (v !== undefined) return v;
    throw new TypeError(`Unexpected ${tokens[pos].type} at ${tokens[pos].index}, expected ${t}`);
  };
  const consumeText = () => {
    let out = '';
    let v;
    while ((v = tryConsume('CHAR') || tryConsume('ESCAPED_CHAR'))) out += v;
    return out;
  };

  while (pos < tokens.length) {
    const ch = tryConsume('CHAR');
    const name = tryConsume('NAME');
    const pattern = tryConsume('PATTERN');
    if (name || pattern) {
      let prefix = ch || '';
      if (!prefixes.includes(prefix)) {
        literal += prefix;
        prefix = '';
      }
      if (literal) {
        parsed.push(literal);
        literal = '';
      }
      parsed.push({
        name: name || key++,
        prefix,
        suffix: '',
        pattern: pattern || defaultPattern,
        modifier: tryConsume('MODIFIER') || ''
      });
      continue;
    }
    const val = ch || tryConsume('ESCAPED_CHAR');
    if (val) {
      literal += val;
      continue;
    }
    if (literal) {
      parsed.push(literal);
      literal = '';
    }
    if (tryConsume('OPEN')) {
      const prefix = consumeText();
      const gName = tryConsume('NAME') || '';
      const gPattern = tryConsume('PATTERN') || '';
      const suffix = consumeText();
      mustConsume('CLOSE');
      parsed.push({
        name: gName || (gPattern ? key++ : ''),
        pattern: gName && !gPattern ? defaultPattern : gPattern,
        prefix,
        suffix,
        modifier: tryConsume('MODIFIER') || ''
      });
      continue;
    }
    mustConsume('END');
  }

  let route = '^';
  for (const tok of parsed) {
    if (typeof tok === 'string') {
      route += escapeRe(tok);
    } else {
      const prefix = escapeRe(tok.prefix);
      const suffix = escapeRe(tok.suffix);
      if (tok.pattern) {
        if (prefix || suffix) {
          if (tok.modifier === '+' || tok.modifier === '*') {
            const mod = tok.modifier === '*' ? '?' : '';
            route += `(?:${prefix}((?:${tok.pattern})(?:${suffix}${prefix}(?:${tok.pattern}))*)${suffix})${mod}`;
          } else {
            route += `(?:${prefix}(${tok.pattern})${suffix})${tok.modifier}`;
          }
        } else {
          if (tok.modifier === '+' || tok.modifier === '*') {
            throw new TypeError(`Can not repeat "${tok.name}" without a prefix and suffix`);
          }
          route += `(${tok.pattern})${tok.modifier}`;
        }
      } else {
        route += `(?:${prefix}${suffix})${tok.modifier}`;
      }
    }
  }
  route += '$';
  // Vercel normalizeRoutes strips \/ -> / and validates with new RegExp.
  new RegExp(route.replace(/\\\//g, '/'));
  return new RegExp(route);
}

const compiledRewrites = config.rewrites.map((rule, index) => ({
  index,
  source: rule.source,
  destination: rule.destination,
  re: compileVercelSource(rule.source)
}));

function matchRewrite(pathname) {
  return compiledRewrites.find((rule) => rule.re.test(pathname)) || null;
}

function makeStubNode() {
  return {
    textContent: '',
    innerHTML: '',
    className: '',
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    removeAttribute() {},
    appendChild() {},
    addEventListener() {},
    querySelector() { return makeStubNode(); },
    querySelectorAll() { return []; }
  };
}

function postedUrl(pathname, search = '') {
  const html = readFileSync(new URL('../import.html', import.meta.url), 'utf8');
  const scriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'import.html must contain an inline <script> block');
  let posted;
  const node = makeStubNode();
  const sandbox = {
    URLSearchParams,
    Date,
    Intl,
    Math,
    JSON,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    location: {
      origin: 'https://www.cheapgetaway.com',
      pathname,
      search,
      assign() {},
      replace() {}
    },
    document: {
      getElementById: () => node,
      createElement: () => makeStubNode(),
      querySelector: () => node,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    fetch: (url, options) => {
      if (url === '/api/import-url' && options && options.body) {
        posted = JSON.parse(options.body).url;
      }
      return new Promise(() => {});
    }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(scriptMatch[1], sandbox);
  return posted;
}

test('apex redirect and legacy redirect are preserved verbatim', () => {
  // :path* rejects empty path segments, including the // inside a wrapped URL.
  assert.deepEqual(config.redirects[0], {
    source: '/:path(.*)',
    has: [{ type: 'host', value: 'cheapgetaway.com' }],
    destination: 'https://www.cheapgetaway.com/:path',
    permanent: false
  });
  assert.deepEqual(config.redirects[1], {
    source: '/travorium-landing',
    destination: '/join-the-club',
    permanent: true
  });
});

test('all vercel.json redirect, rewrite, and header sources compile cleanly under Vercel path-to-regexp v6', () => {
  for (const section of ['redirects', 'rewrites', 'headers']) {
    for (const rule of config[section]) {
      assert.doesNotThrow(
        () => compileVercelSource(rule.source),
        `${section} rule has invalid Vercel source pattern: ${rule.source}`
      );
    }
  }
});

test('rewrite ordering keeps LiteAPI first, explicit schemes next, expanded OTAs/brands, and universal catch-all last', () => {
  assert.deepEqual(config.rewrites[0], {
    source: '/api/liteapi/:path*',
    destination: '/api/liteapi?path=:path*'
  });

  const wraps = config.rewrites.filter((r) => r.source.includes(':wrapped'));
  assert.deepEqual(wraps.slice(0, 4).map((r) => r.source), [
    '/https\\://:wrapped(.*)',
    '/https\\:/:wrapped(.*)',
    '/http\\://:wrapped(.*)',
    '/http\\:/:wrapped(.*)'
  ]);
  for (const requiredScheme of [
    '/https%3A:wrapped(.*)',
    '/https%3a:wrapped(.*)',
    '/http%3A:wrapped(.*)',
    '/http%3a:wrapped(.*)',
    '/HTTPS\\://:wrapped(.*)',
    '/HTTPS\\:/:wrapped(.*)',
    '/HTTP\\://:wrapped(.*)',
    '/HTTP\\:/:wrapped(.*)'
  ]) {
    assert.ok(wraps.some((r) => r.source === requiredScheme), `missing scheme rewrite: ${requiredScheme}`);
  }
  for (const rule of wraps) assert.equal(rule.destination, '/import');
  // Under cleanUrls: true, Vercel strips .html at build time, so rewrite
  // destinations must omit .html or edge rewrites return 404.
  for (const rule of config.rewrites) {
    assert.ok(!rule.destination.endsWith('.html'), `rewrite destination "${rule.destination}" must omit .html under cleanUrls: true`);
  }

  // Legacy explicit rules preserved
  assert.ok(config.rewrites.some((r) => r.source === '/www.booking.com/:path*'));
  assert.ok(config.rewrites.some((r) => r.source === '/www.hotels.com/:path*'));

  // Expanded OTA & major hotel brand rules present explicitly
  const requiredBrands = [
    'expedia', 'hotels', 'booking', 'kayak', 'priceline', 'agoda', 'tripadvisor',
    'orbitz', 'travelocity', 'cheaptickets', 'google', 'trip', 'trivago',
    'skyscanner', 'momondo', 'hotwire', 'hotelscombined', 'hostelworld',
    'vio', 'super', 'lastminute', 'ebookers', 'wotif', 'marriott', 'hilton',
    'hyatt', 'ihg', 'accor', 'fourseasons', 'ritzcarlton', 'wyndhamhotels',
    'choicehotels', 'bestwestern', 'radissonhotels', 'melia', 'nh-hotels',
    'tablethotels', 'mrandmrssmith', 'airbnb', 'vrbo', 'hrs', 'klook',
    'makemytrip', 'despegar', 'zenhotels'
  ];
  for (const brand of requiredBrands) {
    assert.ok(
      config.rewrites.some((r) => r.source.includes(`*${brand}\\.`) && r.destination === '/import'),
      `missing explicit host rewrite for brand: ${brand}`
    );
  }

  // Last rewrite must be the zero-404 universal catch-all to /import
  const last = config.rewrites.at(-1);
  assert.equal(last.destination, '/import');
  assert.match(last.source, /^\/\(\(\?!/);

  // Sanity-check that our Vercel compiler rejects known deploy-breaking patterns
  assert.throws(() => compileVercelSource('/https://www.booking.com/:path*'));
  assert.throws(() => compileVercelSource('/(?!api/).+'));
});

test('universal catch-all NEVER swallows real HTML pages, static assets, APIs, or reserved prefixes', () => {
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
    .filter((f) => f.endsWith('.js') && !f.startsWith('_') && f !== 'liteapi.js')
    .map((f) => `/api/${f.slice(0, -3)}`);

  const mustNotRewriteToImport = [
    '/',
    '/travorium-landing',
    '/favicon.ico',
    '/robots.txt',
    '/sitemap.xml',
    '/api',
    '/assets',
    '/_vercel',
    '/_vercel/image',
    '/_vercel/insights/script.js',
    '/.well-known/acme-challenge/token123',
    ...htmlRoutes,
    ...rootScripts,
    ...assetPaths,
    ...apiRoutes
  ];

  for (const pathname of mustNotRewriteToImport) {
    const matched = matchRewrite(pathname);
    assert.equal(
      matched,
      null,
      `native site path "${pathname}" must NOT match any rewrite (matched #${matched?.index}: ${matched?.source})`
    );
  }

  // LiteAPI endpoints must hit rule 0 (proxy), never /import.html
  for (const litePath of ['/api/liteapi', '/api/liteapi/data/hotels', '/api/liteapi/hotels/rates']) {
    const matched = matchRewrite(litePath);
    assert.ok(matched, `${litePath} must match LiteAPI rewrite`);
    assert.equal(matched.index, 0);
    assert.equal(matched.destination, '/api/liteapi?path=:path*');
  }
});

test('35+ wrapped URL forms and arbitrary unknown paths rewrite to /import.html (zero 404s)', () => {
  const mustRewriteToImport = [
    // Scheme-prefixed & slash-collapsed (lowercase & uppercase)
    '/https://www.booking.com/hotel/us/the-plaza-new-york.html',
    '/https:/www.booking.com/hotel/us/the-plaza-new-york.html',
    '/http://www.theritzlondon.com/',
    '/http:/hotel.example/rooms/',
    '/HTTPS://www.expedia.com/New-York-Hotels.h12345.Hotel-Information',
    '/HTTPS:/www.hotels.com/ho105375/hotel-valley-ho/',
    '/HTTP://www.claridges.co.uk/',
    '/HTTP:/boutique.example/stay',
    // URL-encoded schemes
    '/https%3A%2F%2Fwww.trip.com%2Fhotels%2Flondon-hotel-detail-123',
    '/https%3a%2f%2Fwww.booking.com%2Fhotel%2Ffr%2Fritz-paris.html',
    '/http%3A%2F%2Fwww.theritzlondon.com%2Frooms',
    '/http%3a%2f%2Fhotel.example%2Fstay',
    '/HTTPS%3A%2F%2Fwww.marriott.com%2Fhotels',
    // Major OTAs (host-only, www, regional subdomains, multi-TLD, trailing slashes)
    '/trip.com/hotels/london-hotel-detail-123',
    '/www.trip.com/hotels/detail/',
    '/uk.trip.com/hotels/london-123',
    '/www.booking.com/hotel/us/the-plaza-new-york.html',
    '/m.booking.com/hotel/gr/eteoro-suites.html',
    '/m.en.booking.com/hotel/fr/ritz.html',
    '/expedia.co.uk/London-Hotels.h12345.Hotel-Information',
    '/uk.hotels.com/ho105375/hotel-valley-ho-scottsdale/',
    '/www.trivago.com/en-US/oar/park-terrace-hotel',
    '/www.skyscanner.net/hotels/united-kingdom/london',
    '/www.momondo.com/hotels/paris',
    '/www.hotwire.com/hotels/details/123',
    '/www.hotelscombined.com/Hotel/The_Plaza.htm',
    '/www.hostelworld.com/pwa/hosteldetails.php/foo',
    '/vio.com/Hotel/12345',
    '/super.com/travel/hotel/67890',
    '/www.lastminute.com/hotels/london',
    '/www.ebookers.com/London-Hotels.h123',
    '/www.wotif.com/Sydney-Hotels.h456',
    '/www.cheaptickets.com/Miami-Hotels.h789',
    '/www.airbnb.com/rooms/12345678',
    '/www.vrbo.com/9876543',
    '/www.hrs.com/en/hotel/123',
    '/www.klook.com/hotels/detail/123',
    '/www.makemytrip.com/hotels/hotel-details',
    '/www.despegar.com/hoteles/h-123',
    '/www.zenhotels.com/hotel/usa/new_york/the_plaza/',
    // Major hotel brands
    '/www.marriott.com/en-us/hotels/nycmq-new-york-marriott-marquis/overview/',
    '/www.hilton.com/en/hotels/nycmlhh-new-york-hilton-midtown/',
    '/www.hyatt.com/en-US/hotel/new-york/park-hyatt-new-york/nycph',
    '/www.ihg.com/intercontinental/hotels/us/en/new-york/nycha/hoteldetail',
    '/all.accor.com/hotel/1234/index.en.shtml',
    '/www.fourseasons.com/newyork/',
    '/www.ritzcarlton.com/en/hotels/nycrt-the-ritz-carlton-new-york',
    '/www.wyndhamhotels.com/wyndham/new-york/hotel',
    '/www.choicehotels.com/new-york/new-york/cambria-hotels',
    '/www.bestwestern.com/en_US/book/hotel-rooms.12345.html',
    '/www.radissonhotels.com/en-us/hotels/radisson-blu-london',
    '/www.melia.com/en/hotels/spain/madrid/melia-madrid',
    '/www.nh-hotels.com/en/hotel/nh-collection-madrid',
    '/www.tablethotels.com/en/new-york-hotels/the-beakman',
    '/www.mrandmrssmith.com/luxury-hotels/claridges',
    // Arbitrary boutique hotel domains (with and without trailing path)
    '/theritzlondon.com/rooms',
    '/theritzlondon.com',
    '/www.claridges.co.uk/',
    '/www.claridges.co.uk',
    '/some-hotel.com/stay',
    '/aman.com/resorts/amangiri',
    // Domains whose prefixes collide with native route names
    '/api.hotels.com/room',
    '/assets.hotel.com/stay',
    '/about.com/hotels/nyc',
    '/help.booking.com/en',
    '/import.example.com/stay',
    // Arbitrary unknown/unmatched paths (zero 404s)
    '/nonexistent-page',
    '/some-hotel-slug',
    '/about/extra',
    '/deep/nested/unknown/route'
  ];

  for (const pathname of mustRewriteToImport) {
    const matched = matchRewrite(pathname);
    assert.ok(matched, `expected "${pathname}" to match a rewrite, got null (would 404!)`);
    assert.equal(matched.destination, '/import', `"${pathname}" matched unexpected dest: ${matched.destination}`);
  }
});

test('browser and parser preserve Booking dates through full, collapsed and host-only wraps', () => {
  for (const prefix of ['https://', 'https:/', 'http://', 'http:/', '']) {
    const path = '/' + prefix + booking;
    const raw = postedUrl(path, dates);
    const expected = (prefix.startsWith('http:') ? 'http://' : 'https://') + booking + dates;
    assert.equal(raw, expected);
    assert.equal(unwrapImportUrl('https://cheapgetaway.com' + path + dates), expected);
    const parsed = parseHotelUrl(raw);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.hotelName, 'The Plaza New York');
    assert.equal(parsed.checkin, '2027-01-10');
    assert.equal(parsed.checkout, '2027-01-12');
  }
});

test('Hotels.com trailing-slash wraps and boutique hosts retain their original URLs', () => {
  for (const inner of [
    'www.hotels.com/ho105375/hotel-valley-ho-scottsdale-united-states-of-america/',
    'www.theritzlondon.com/'
  ]) {
    const raw = postedUrl('/https:/' + inner, dates);
    assert.equal(raw, 'https://' + inner + dates);
    assert.equal(unwrapImportUrl('https://cheapgetaway.com/https:/' + inner + dates), raw);
    assert.equal(parseHotelUrl(raw).checkin, '2027-01-10');
  }
});

test('hotel query u/url cannot override the wrapped path; import envelope still works', () => {
  assert.equal(
    postedUrl('/https://' + booking, dates + '&url=tracking&u=campaign'),
    'https://' + booking + dates + '&url=tracking&u=campaign'
  );
  for (const path of ['/import', '/import.html', '/']) {
    assert.equal(
      postedUrl(path, '?url=' + encodeURIComponent('https://' + booking + dates)),
      'https://' + booking + dates
    );
    assert.equal(postedUrl(path), undefined);
  }
});

test('nested wrap routes load analytics from the site root', () => {
  const html = readFileSync(new URL('../import.html', import.meta.url), 'utf8');
  assert.match(html, /src="\/cg-analytics\.js\?v=1"/);
});
