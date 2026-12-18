// Source for the existing Cloudflare Worker of the same name (not a new service).
// Safe to attach to BOTH the existing specific wrap routes AND wildcard routes
// (`cheapgetaway.com/*` and `www.cheapgetaway.com/*`) without intercepting real
// site pages, API endpoints, or static assets.
//
// Also injects dynamic hotel-stay <title>, <meta name="description">, Open Graph,
// and Twitter Card tags at the edge for wrapped hotel URLs and stay routes so
// link previews and crawlers see stay-specific metadata before JS executes.

const NATIVE_PREFIXES = ['/api', '/assets', '/_vercel', '/.well-known'];

const NATIVE_PAGES = new Set([
  'index',
  'search-results',
  'hotel-detail',
  'checkout',
  'booking-confirmed',
  'my-trips',
  'sign-in',
  'import',
  'about',
  'contact',
  'help',
  'privacy',
  'terms',
  'join-the-club',
  'webinar-optin',
  'webinar-optin-creator',
  'registration-confirmed',
  'travorium-landing',
  '404'
]);

const NATIVE_ROOT_FILES = new Set([
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
  '/support.js'
]);

const NATIVE_ROOT_SCRIPT_RE = /^\/cg-[a-z0-9-]+\.js$/;
const NATIVE_ROOT_ASSET_RE = /^\/[^/]+\.(?:png|webp|svg|css|woff2|ico|json|jpg|jpeg|webmanifest)$/i;
const NATIVE_PAGE_RE = /^\/([a-z0-9-]+)(?:\.html)?$/;

const SITE_NAME = 'cheapgetaway.com';
const MAX_DESC_LEN = 160;

const SOURCE_LABELS = {
  booking: 'Booking.com',
  expedia: 'Expedia',
  hotels: 'Hotels.com',
  agoda: 'Agoda',
  trip: 'Trip.com',
  google: 'Google Hotels',
  kayak: 'Kayak',
  priceline: 'Priceline',
  tripadvisor: 'Tripadvisor',
  trivago: 'trivago',
  skyscanner: 'Skyscanner',
  hotwire: 'Hotwire',
  orbitz: 'Orbitz',
  travelocity: 'Travelocity',
  cheaptickets: 'CheapTickets',
  hostelworld: 'Hostelworld',
  vio: 'Vio.com',
  airbnb: 'Airbnb',
  vrbo: 'Vrbo',
  marriott: 'Marriott',
  hilton: 'Hilton',
  hyatt: 'Hyatt',
  ihg: 'IHG',
  accor: 'Accor'
};

const CITY_ALIASES = {
  wien: 'Vienna',
  roma: 'Rome',
  milano: 'Milan',
  firenze: 'Florence',
  venezia: 'Venice',
  napoli: 'Naples',
  torino: 'Turin',
  munchen: 'Munich',
  muenchen: 'Munich',
  koln: 'Cologne',
  koeln: 'Cologne',
  praha: 'Prague',
  lisboa: 'Lisbon',
  sevilla: 'Seville',
  geneve: 'Geneva',
  bruxelles: 'Brussels',
  nyc: 'New York',
  'new york city': 'New York'
};

export function isSiteNativePath(pathname) {
  if (!pathname || pathname === '/') return true;

  for (const prefix of NATIVE_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) {
      return true;
    }
  }

  if (NATIVE_ROOT_FILES.has(pathname)) return true;
  if (NATIVE_ROOT_SCRIPT_RE.test(pathname)) return true;
  if (NATIVE_ROOT_ASSET_RE.test(pathname)) return true;

  const pageMatch = pathname.match(NATIVE_PAGE_RE);
  if (pageMatch && NATIVE_PAGES.has(pageMatch[1])) return true;

  return false;
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return String(s || ''); }
}

function isValidIso(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T12:00:00Z').getTime());
}

function calcNights(checkin, checkout) {
  if (!isValidIso(checkin) || !isValidIso(checkout)) return 0;
  const ms = new Date(checkout + 'T12:00:00Z').getTime() - new Date(checkin + 'T12:00:00Z').getTime();
  const n = Math.round(ms / 86400000);
  return n > 0 ? n : 0;
}

function fmtMonthDay(iso) {
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
      .format(new Date(iso + 'T12:00:00Z'));
  } catch {
    return iso || '';
  }
}

function formatStayDates(checkin, checkout) {
  const hasCi = isValidIso(checkin);
  const hasCo = isValidIso(checkout);
  if (!hasCi && !hasCo) return '';
  if (hasCi && !hasCo) return `${fmtMonthDay(checkin)}, ${checkin.slice(0, 4)}`;
  if (!hasCi && hasCo) return `${fmtMonthDay(checkout)}, ${checkout.slice(0, 4)}`;
  const [y1, m1] = checkin.split('-');
  const [y2, m2, d2] = checkout.split('-');
  if (y1 === y2 && m1 === m2) return `${fmtMonthDay(checkin)}\u2013${Number(d2)}, ${y2}`;
  if (y1 === y2) return `${fmtMonthDay(checkin)}\u2013${fmtMonthDay(checkout)}, ${y2}`;
  return `${fmtMonthDay(checkin)}, ${y1}\u2013${fmtMonthDay(checkout)}, ${y2}`;
}

function buildStaySpan(checkin, checkout, nights, adults) {
  const dateStr = formatStayDates(checkin, checkout);
  const n = Number(nights) || calcNights(checkin, checkout);
  const a = Number(adults) || 0;
  const parts = [];
  if (n > 0) parts.push(n === 1 ? '1 night' : `${n} nights`);
  if (a > 0) parts.push(a === 1 ? '1 adult' : `${a} adults`);
  const detail = parts.length ? `(${parts.join(', ')})` : '';
  if (dateStr && detail) return `${dateStr} ${detail}`;
  return dateStr || parts.join(', ');
}

function normalizeText(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function prettyCity(city) {
  const c = String(city || '').replace(/\s+/g, ' ').trim();
  if (!c) return '';
  const norm = normalizeText(c);
  if (CITY_ALIASES[norm]) return CITY_ALIASES[norm];
  if (c.length > 3 && (c === c.toUpperCase() || c === c.toLowerCase())) {
    return c.toLowerCase().replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
  }
  return c;
}

function titleCaseWords(slug) {
  return String(slug || '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
}

function formatHotelPlace(hotelName, city) {
  const h = String(hotelName || '').replace(/\s+/g, ' ').trim();
  const c = prettyCity(city);
  if (!h) return c;
  if (!c) return h;
  const hn = normalizeText(h);
  const cn = normalizeText(c);
  if (cn && (` ${hn} `).includes(` ${cn} `)) return h;
  return `${h}, ${c}`;
}

function formatMoney(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cur = String(currency || 'USD').toUpperCase();
  const rounded = n >= 100 || Math.abs(n - Math.round(n)) < 0.005 ? Math.round(n) : Math.round(n * 100) / 100;
  const whole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2
    }).format(rounded);
  } catch {
    return '$' + Math.round(rounded).toLocaleString();
  }
}

function trimDesc(text, maxLen = MAX_DESC_LEN) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  let cut = s.slice(0, maxLen - 1);
  const sp = cut.lastIndexOf(' ');
  if (sp > Math.floor(maxLen * 0.45)) cut = cut.slice(0, sp);
  cut = cut.replace(/[,;:\u2013\u2014\-(\[\s]+$/, '');
  return /[.!?]$/.test(cut) ? cut : cut + '\u2026';
}

function escapeHtmlAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseWrappedStayUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return null;
  if (/^\/?https?%3a/i.test(s)) s = safeDecode(s.replace(/^\/+/, ''));
  s = s.replace(/^\/+/, '');
  s = s.replace(/^(https?):\/+(?=[^/])/i, (_m, p) => p.toLowerCase() + '://');
  if (!/^https?:\/\//i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(s)) {
    s = 'https://' + s;
  }
  let u;
  try { u = new URL(s); } catch { return null; }

  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = safeDecode(u.pathname || '');
  const qs = u.searchParams;

  let source = '';
  const hostChecks = [
    ['booking', 'booking.'], ['hotels', 'hotels.'], ['hotels', 'hoteles.'],
    ['expedia', 'expedia.'], ['agoda', 'agoda.'], ['trip', 'trip.com'],
    ['kayak', 'kayak.'], ['priceline', 'priceline.'], ['tripadvisor', 'tripadvisor.'],
    ['google', 'google.'], ['orbitz', 'orbitz.'], ['travelocity', 'travelocity.'],
    ['cheaptickets', 'cheaptickets.'], ['hotwire', 'hotwire.'], ['trivago', 'trivago.'],
    ['skyscanner', 'skyscanner.'], ['marriott', 'marriott.'], ['hilton', 'hilton.'],
    ['hyatt', 'hyatt.'], ['ihg', 'ihg.'], ['accor', 'accor.']
  ];
  for (const [key, pat] of hostChecks) {
    if (host.includes(pat)) { source = key; break; }
  }

  let checkin = qs.get('checkin') || qs.get('checkIn') || qs.get('chkin') || qs.get('startDate') || qs.get('fromDate') || '';
  let checkout = qs.get('checkout') || qs.get('checkOut') || qs.get('chkout') || qs.get('endDate') || qs.get('toDate') || '';
  if (!isValidIso(checkin)) checkin = '';
  if (!isValidIso(checkout) || (checkin && checkout <= checkin)) checkout = '';
  const nights = calcNights(checkin, checkout);

  let adults = 0;
  const rmMatch = (qs.get('rm1') || '').match(/a(\d+)/i);
  if (rmMatch) adults = Number(rmMatch[1]);
  if (!adults) {
    const rawAdults = qs.get('group_adults') || qs.get('adults') || qs.get('numAdults') || qs.get('guests') || '';
    if (/^\d+$/.test(rawAdults)) adults = Number(rawAdults);
  }
  if (!adults || adults < 1 || adults > 20) adults = 2;

  let competitorPrice = null;
  const competitorCurrency = (qs.get('top_cur') || qs.get('selected_currency') || qs.get('currency') || 'USD').toUpperCase();
  let competitorPriceScope = '';

  const priBlocks = qs.get('sr_pri_blocks') || '';
  const blockMatch = priBlocks.match(/__(\d{3,9})(?:[_,;]|$)/);
  if (blockMatch) {
    const val = Number(blockMatch[1]) / 100;
    if (Number.isFinite(val) && val > 0) {
      competitorPrice = val;
      const pType = (qs.get('sb_price_type') || qs.get('type') || '').toLowerCase();
      competitorPriceScope = pType === 'total' || nights > 1 ? 'total' : 'per_night';
    }
  }
  if (competitorPrice == null) {
    const topDp = Number(qs.get('top_dp') || '');
    if (Number.isFinite(topDp) && topDp > 0) {
      competitorPrice = topDp;
      competitorPriceScope = 'per_night';
    }
  }

  let hotelName = '';
  let cityName = '';
  const destRaw = qs.get('destination') || qs.get('dest') || qs.get('ss') || qs.get('city') || '';
  if (destRaw) cityName = prettyCity(destRaw.split(',')[0].trim());

  const bMatch = path.match(/\/hotel\/[a-z]{2}\/([^/.?#]+)/i);
  if (bMatch) {
    const slug = bMatch[1].replace(/\.[a-z]{2}(?:-[a-z]{2})?$/i, '');
    const parts = slug.split('-').filter(Boolean);
    if (parts.length >= 2 && CITY_ALIASES[parts[parts.length - 1].toLowerCase()]) {
      cityName = cityName || CITY_ALIASES[parts[parts.length - 1].toLowerCase()];
    }
    hotelName = titleCaseWords(slug);
  }
  if (!hotelName) {
    const hoMatch = path.match(/\/ho\d+\/([^/?#]+)/i);
    if (hoMatch && hoMatch[1]) {
      hotelName = titleCaseWords(hoMatch[1].replace(/-(?:united-states-of-america|united-kingdom|canada|mexico|france|italy|spain|germany|austria|japan|australia)$/i, ''));
    }
  }
  if (!hotelName) {
    const expMatch = path.match(/\/([^/]+)\.h\d+(?:\.[^/]+)?/i);
    if (expMatch && expMatch[1]) {
      const sep = expMatch[1].match(/^(.+?)-(?:Hotels|Hoteles|Hoteis|Hotel)-(.+)$/i);
      if (sep) {
        cityName = cityName || titleCaseWords(sep[1]);
        hotelName = titleCaseWords(sep[2]);
      } else {
        hotelName = titleCaseWords(expMatch[1]);
      }
    }
  }

  return {
    source,
    sourceLabel: SOURCE_LABELS[source] || host,
    hotelName,
    cityName,
    checkin,
    checkout,
    nights,
    adults,
    competitorPrice,
    competitorCurrency,
    competitorPriceScope
  };
}

function formatYearHint(checkin, checkout) {
  const src = isValidIso(checkin) ? checkin : (isValidIso(checkout) ? checkout : '');
  return src ? src.slice(0, 4) : String(new Date().getUTCFullYear());
}

export function buildEdgeStayMeta(reqUrl) {
  const url = reqUrl instanceof URL ? reqUrl : new URL(String(reqUrl));
  const pathname = url.pathname || '/';
  const qs = url.searchParams;

  // 1. Wrapped hotel URLs (non-native paths) or /import?url=...
  const isImportRoute = pathname === '/import' || pathname === '/import.html';
  if (!isSiteNativePath(pathname) || isImportRoute) {
    let raw = '';
    if (isImportRoute) {
      raw = qs.get('u') || qs.get('url') || '';
    } else {
      raw = pathname.replace(/^\/+/, '') + url.search;
    }
    const hint = parseWrappedStayUrl(raw);
    if (!hint || (!hint.hotelName && !hint.cityName)) return null;

    const place = formatHotelPlace(hint.hotelName, hint.cityName);
    const yearHint = formatYearHint(hint.checkin, hint.checkout);
    const updatedPricesTag = `(updated prices ${yearHint})`;
    const staySpan = buildStaySpan(hint.checkin, hint.checkout, hint.nights, hint.adults);
    const compStr = hint.competitorPrice > 0 ? formatMoney(hint.competitorPrice, hint.competitorCurrency) : '';
    const compSuffix = hint.competitorPriceScope === 'per_night' ? '/nt' : '';
    const vsPart = hint.sourceLabel ? ` vs. ${hint.sourceLabel}${compStr ? ` (${compStr}${compSuffix})` : ''}` : '';

    if (hint.hotelName) {
      const title = `${hint.hotelName} ${updatedPricesTag}`;
      const description = trimDesc(
        `Compare member rates for ${place}${staySpan ? ` \u2014 ${staySpan}` : ''}${vsPart} on ${SITE_NAME}.`
      );
      return { title, description, url: url.toString() };
    }
    const title = `${hint.cityName} Hotels ${updatedPricesTag}`;
    const description = trimDesc(
      `Compare member hotel rates in ${hint.cityName}${staySpan ? ` for ${staySpan}` : ''}${vsPart} on ${SITE_NAME}.`
    );
    return { title, description, url: url.toString() };
  }

  // 2. Native stay routes with query params (/search-results, /hotel-detail, /checkout)
  const checkin = isValidIso(qs.get('checkin') || '') ? qs.get('checkin') : '';
  const checkout = isValidIso(qs.get('checkout') || '') ? qs.get('checkout') : '';
  const nights = calcNights(checkin, checkout);
  const adults = Number(qs.get('adults') || 0) || (checkin && checkout ? 2 : 0);
  const yearHint = formatYearHint(checkin, checkout);
  const updatedPricesTag = `(updated prices ${yearHint})`;
  const staySpan = buildStaySpan(checkin, checkout, nights, adults);

  if (pathname === '/search-results' || pathname === '/search-results.html') {
    const hn = (qs.get('hn') || '').trim();
    const city = prettyCity(qs.get('city') || '');
    const q = (qs.get('q') || '').trim();
    const ai = (qs.get('ai') || '').trim();
    const src = SOURCE_LABELS[(qs.get('src') || '').toLowerCase()] || '';
    const srcPrice = Number(qs.get('srcPrice') || 0);
    const srcCur = qs.get('srcCur') || 'USD';
    const compStr = srcPrice > 0 ? formatMoney(srcPrice, srcCur) : '';
    if (hn) {
      const place = formatHotelPlace(hn, city);
      return {
        title: `${hn} ${updatedPricesTag}`,
        description: trimDesc(`${place}${staySpan ? ` \u2014 ${staySpan}` : ''}. Compare member rates${src ? ` vs. ${src}${compStr ? ` (${compStr})` : ''}` : ''} on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
    if (ai) {
      const cap = ai.charAt(0).toUpperCase() + ai.slice(1);
      return {
        title: `${cap} ${updatedPricesTag}`,
        description: trimDesc(`Compare member-priced stays for "${ai}"${staySpan ? ` \u2014 ${staySpan}` : ''} on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
    const dest = city || prettyCity(q.split(',')[0]);
    if (dest) {
      return {
        title: `${dest} Hotels ${updatedPricesTag}`,
        description: trimDesc(`Compare live member hotel rates in ${dest}${staySpan ? ` for ${staySpan}` : ''}${src ? ` vs. ${src}${compStr ? ` (${compStr})` : ''}` : ''} on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
    return null;
  }

  if (pathname === '/hotel-detail' || pathname === '/hotel-detail.html') {
    const hn = (qs.get('hn') || qs.get('q') || '').trim();
    const city = prettyCity(qs.get('city') || '');
    if (hn) {
      const place = formatHotelPlace(hn, city);
      return {
        title: `${hn} ${updatedPricesTag}`,
        description: trimDesc(`${place}${staySpan ? ` \u2014 ${staySpan}` : ''}. View photos, guest reviews, and live member rates on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
    if (staySpan) {
      return {
        title: `Hotel details ${updatedPricesTag}`,
        description: trimDesc(`View photos, amenities, guest reviews, and live member pricing for ${staySpan} on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
    return null;
  }

  if (pathname === '/checkout' || pathname === '/checkout.html') {
    const hn = (qs.get('hotelName') || qs.get('hn') || '').trim();
    const room = (qs.get('room') || '').trim();
    const cleanRoom = room && room.toLowerCase() !== 'room' ? room : '';
    const price = Number(qs.get('price') || 0);
    const priceStr = price > 0 ? formatMoney(price, 'USD') : '';
    if (hn || staySpan || cleanRoom) {
      const bits = [cleanRoom, staySpan, priceStr ? `${priceStr} total` : ''].filter(Boolean).join(', ');
      return {
        title: `${hn || 'Checkout'} ${updatedPricesTag}`,
        description: trimDesc(`Complete your booking${hn ? ` at ${hn}` : ' securely'}${bits ? ` \u2014 ${bits}` : ''} on ${SITE_NAME}.`),
        url: url.toString()
      };
    }
  }

  return null;
}

function rewriteMetaSegment(segment, meta) {
  const escTitle = escapeHtmlAttr(meta.title);
  const escDesc = escapeHtmlAttr(meta.description);
  const escUrl = meta.url ? escapeHtmlAttr(meta.url) : '';

  let out = segment
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escTitle}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, () => `<meta name="description" content="${escDesc}">`)
    .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, () => `<meta property="og:title" content="${escTitle}">`)
    .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, () => `<meta property="og:description" content="${escDesc}">`)
    .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i, () => `<meta name="twitter:title" content="${escTitle}">`)
    .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i, () => `<meta name="twitter:description" content="${escDesc}">`);

  if (escUrl) {
    if (/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, () => `<meta property="og:url" content="${escUrl}">`);
    } else {
      out = out.replace(/<meta\s+property="og:title"/i, () => `<meta property="og:url" content="${escUrl}">\n<meta property="og:title"`);
    }
  }
  return out;
}

export function injectStayMetaHtml(html, meta) {
  if (!html || !meta || typeof html !== 'string') return html;
  const headCloseIdx = html.search(/<\/head>/i);
  const headSlice = headCloseIdx !== -1 ? html.slice(0, headCloseIdx) : html;

  // Only rewrite real HTML documents containing a meta description tag.
  if (!/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i.test(headSlice)) return html;

  const updatedHead = rewriteMetaSegment(headSlice, meta);
  if (updatedHead === headSlice) return html;
  return headCloseIdx !== -1 ? updatedHead + html.slice(headCloseIdx) : updatedHead;
}

function streamInjectStayMeta(response, meta) {
  let sawOgUrl = false;
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  const cleanRes = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });

  const rewriter = new HTMLRewriter()
    .on('head title', {
      element(el) {
        el.setInnerContent(meta.title);
      }
    })
    .on('head meta[name="description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      }
    })
    .on('head meta[property="og:url"]', {
      element(el) {
        sawOgUrl = true;
        if (meta.url) el.setAttribute('content', meta.url);
      }
    })
    .on('head meta[property="og:title"]', {
      element(el) {
        if (meta.url && !sawOgUrl) {
          el.before(`<meta property="og:url" content="${escapeHtmlAttr(meta.url)}">\n`, { html: true });
          sawOgUrl = true;
        }
        el.setAttribute('content', meta.title);
      }
    })
    .on('head meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      }
    })
    .on('head meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', meta.title);
      }
    })
    .on('head meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      }
    });

  return rewriter.transform(cleanRes);
}

async function maybeInjectStayMeta(response, url, method) {
  if (!response || (method !== 'GET' && method !== 'HEAD')) return response;
  const ctype = response.headers.get('content-type') || '';
  if (!ctype.toLowerCase().includes('text/html')) return response;

  const meta = buildEdgeStayMeta(url);
  if (!meta) return response;

  if (method === 'HEAD') return response;

  // Use zero-buffer streaming HTMLRewriter in Cloudflare Workers runtime.
  if (typeof HTMLRewriter === 'function') {
    return streamInjectStayMeta(response, meta);
  }

  const html = await response.text();
  const updated = injectStayMetaHtml(html, meta);
  if (updated === html) {
    return new Response(html, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    });
  }
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(updated, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const method = (request.method || 'GET').toUpperCase();

    // Canonicalize BEFORE rewriting: Vercel's domain redirect otherwise sees
    // /import, not the wrapped hotel URL, and loses the hotel path and dates.
    if (url.hostname === 'cheapgetaway.com') {
      url.hostname = 'www.cheapgetaway.com';
      return new Response(null, {
        status: 307,
        headers: {
          location: url.toString(),
          'cache-control': 'public, max-age=300'
        }
      });
    }

    // Native pages, APIs, and static assets pass straight through to the Vercel
    // origin untouched so the Worker can safely run on `www.cheapgetaway.com/*`.
    if (isSiteNativePath(url.pathname)) {
      const originRes = await fetch(request);
      return maybeInjectStayMeta(originRes, url, method);
    }

    // Any wrapped hotel URL (scheme-prefixed, slash-collapsed, URL-encoded,
    // host-only OTA/brand/boutique domain) or unknown path proxies invisibly to
    // /import so the browser retains the URL and never sees a 404.
    const dest = new URL('/import', url.origin);
    const importReq = new Request(dest, request);
    const importRes = typeof caches !== 'undefined'
      ? await fetch(importReq, { cf: { cacheTtl: 300, cacheEverything: true } })
      : await fetch(importReq);
    return maybeInjectStayMeta(importRes, url, method);
  }
};
