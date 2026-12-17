// cg-meta.js — dynamic hotel-stay <title>, <meta name="description">, Open Graph,
// and Twitter Card metadata builder & DOM synchronizer for cheapgetaway.com.
//
// Modeled after Booking.com's property-specific metadata and tailored to each
// hotel stay (property name, location, stay dates, nights, guests, live member
// rate / verified savings, hotel description excerpt, and hero photo).
//
// Loaded on import.html, hotel-detail.html, search-results.html, checkout.html,
// and booking-confirmed.html. Exposes globals:
//   cgFormatStayDates(checkin, checkout)
//   cgCleanHotelSnippet(raw, maxLen)
//   cgParseWrappedStayHint(rawUrl)
//   cgBuildStayMeta(opts)
//   cgApplyStayMeta(meta, doc)
//   cgUpdateStayMeta(opts, doc)

(function (global) {
  var SITE_NAME = 'cheapgetaway.com';
  var DEFAULT_IMAGE = 'https://www.cheapgetaway.com/assets/hero-stays.webp';
  var MAX_DESC_LEN = 160;

  var SOURCE_LABELS = {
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

  var CITY_ALIASES = {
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

  var TRAILING_STOP_WORDS = {
    a: 1, an: 1, and: 1, are: 1, as: 1, at: 1, be: 1, by: 1, for: 1, from: 1,
    in: 1, into: 1, is: 1, of: 1, on: 1, or: 1, that: 1, the: 1, to: 1, with: 1
  };

  function isValidIso(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T12:00:00Z').getTime());
  }

  function calcNights(checkin, checkout) {
    if (!isValidIso(checkin) || !isValidIso(checkout)) return 0;
    try {
      var ms = new Date(checkout + 'T12:00:00Z').getTime() - new Date(checkin + 'T12:00:00Z').getTime();
      var n = Math.round(ms / 86400000);
      return n > 0 ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  function parseIsoParts(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  function fmtMonthDay(iso) {
    try {
      return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
        .format(new Date(iso + 'T12:00:00Z'));
    } catch (e) {
      return iso || '';
    }
  }

  function cgFormatStayDates(checkin, checkout) {
    var hasCi = isValidIso(checkin);
    var hasCo = isValidIso(checkout);
    if (!hasCi && !hasCo) return '';
    if (hasCi && !hasCo) {
      var pOnly = parseIsoParts(checkin);
      return fmtMonthDay(checkin) + (pOnly ? ', ' + pOnly.y : '');
    }
    if (!hasCi && hasCo) {
      var pEnd = parseIsoParts(checkout);
      return fmtMonthDay(checkout) + (pEnd ? ', ' + pEnd.y : '');
    }
    var a = parseIsoParts(checkin);
    var b = parseIsoParts(checkout);
    if (!a || !b) return '';
    if (a.y === b.y && a.m === b.m) {
      return fmtMonthDay(checkin) + '\u2013' + b.d + ', ' + b.y;
    }
    if (a.y === b.y) {
      return fmtMonthDay(checkin) + '\u2013' + fmtMonthDay(checkout) + ', ' + b.y;
    }
    return fmtMonthDay(checkin) + ', ' + a.y + '\u2013' + fmtMonthDay(checkout) + ', ' + b.y;
  }

  function normalizeText(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function prettyCity(city) {
    var c = String(city || '').replace(/\s+/g, ' ').trim();
    if (!c) return '';
    var norm = normalizeText(c);
    if (CITY_ALIASES[norm]) return CITY_ALIASES[norm];
    if (c.length > 3 && (c === c.toUpperCase() || c === c.toLowerCase())) {
      return c.toLowerCase().replace(/\b([a-z])/g, function (ch) { return ch.toUpperCase(); });
    }
    return c;
  }

  function prettyHotelName(name) {
    var n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n) return '';
    if (n.length > 4 && n === n.toUpperCase()) {
      return n.toLowerCase().replace(/\b([a-z])/g, function (ch) { return ch.toUpperCase(); });
    }
    return n;
  }

  function formatHotelPlace(hotelName, city) {
    var h = prettyHotelName(hotelName);
    var c = prettyCity(city);
    if (!h) return c;
    if (!c) return h;
    var hn = normalizeText(h);
    var cn = normalizeText(c);
    if (!cn) return h;
    if ((' ' + hn + ' ').indexOf(' ' + cn + ' ') !== -1) return h;
    return h + ', ' + c;
  }

  function formatMoney(amount, currency) {
    var n = Number(amount);
    if (!isFinite(n) || n <= 0) return '';
    var cur = String(currency || 'USD').toUpperCase();
    var rounded = n >= 100 || Math.abs(n - Math.round(n)) < 0.005 ? Math.round(n) : Math.round(n * 100) / 100;
    var whole = Math.abs(rounded - Math.round(rounded)) < 0.005;
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: cur,
        minimumFractionDigits: whole ? 0 : 2,
        maximumFractionDigits: whole ? 0 : 2
      }).format(rounded);
    } catch (e) {
      return '$' + Math.round(rounded).toLocaleString();
    }
  }

  function decodeHtmlEntities(s) {
    return String(s || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;|&rsquo;/gi, '\u2019')
      .replace(/&lsquo;/gi, '\u2018')
      .replace(/&ldquo;|&rdquo;/gi, '"')
      .replace(/&ndash;/gi, '\u2013')
      .replace(/&mdash;/gi, '\u2014')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#(\d+);/g, function (_m, num) {
        var code = Number(num);
        return isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      })
      .replace(/&#x([0-9a-f]+);/gi, function (_m, hex) {
        var code = parseInt(hex, 16);
        return isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      });
  }

  function trimToBoundary(text, maxLen, preferSentence) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s || maxLen <= 0) return '';
    if (s.length <= maxLen) return s;

    // Prefer a complete sentence inside the budget if it uses a meaningful portion.
    if (preferSentence !== false) {
      var slice = s.slice(0, maxLen);
      var lastSent = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
      if (lastSent >= Math.floor(maxLen * 0.48)) {
        return slice.slice(0, lastSent + 1).trim();
      }
      if (/[.!?]$/.test(slice)) return slice;
    }

    // Otherwise trim cleanly on a word boundary and strip dangling stop-words/punctuation.
    var cut = s.slice(0, Math.max(1, maxLen - 1));
    var lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > Math.floor(maxLen * 0.4)) {
      cut = cut.slice(0, lastSpace);
    }
    cut = cut.replace(/[,;:\u2013\u2014\-(\[\s]+$/, '');
    var words = cut.split(' ');
    while (words.length > 3 && TRAILING_STOP_WORDS[words[words.length - 1].toLowerCase().replace(/[^a-z]/g, '')]) {
      words.pop();
    }
    cut = words.join(' ').replace(/[,;:\u2013\u2014\-(\[\s]+$/, '');
    if (!cut) return '';
    if (/[.!?]$/.test(cut)) return cut;
    return cut + '\u2026';
  }

  function cgCleanHotelSnippet(raw, maxLen) {
    if (!raw) return '';
    var text = String(raw)
      .replace(/<(?:\/p|p|\/div|div|br|li|h[1-6])[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    text = decodeHtmlEntities(text);
    var lines = text.split(/\r?\n/).map(function (l) {
      return l.replace(/\s+/g, ' ').trim();
    }).filter(Boolean);

    // Skip short heading-only lines (e.g. "Luxurious Accommodations" or "Property Location").
    while (lines.length > 1 && lines[0].length <= 42 && !/[.!?]/.test(lines[0])) {
      lines.shift();
    }
    var joined = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (!joined) return '';
    var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : 140;
    return trimToBoundary(joined, limit, true);
  }

  function sourceLabelFor(src, fallbackLabel) {
    var key = String(src || '').toLowerCase().trim();
    if (key && SOURCE_LABELS[key]) return SOURCE_LABELS[key];
    var fb = String(fallbackLabel || '').trim();
    if (fb && fb !== 'the hotel site' && fb !== 'the booking site' && fb !== 'this website') return fb;
    return '';
  }

  function buildStaySpan(checkin, checkout, nights, adults) {
    var dateStr = cgFormatStayDates(checkin, checkout);
    var n = Number(nights) || calcNights(checkin, checkout);
    var a = Number(adults) || 0;
    var details = [];
    if (n > 0) details.push(n === 1 ? '1 night' : n + ' nights');
    if (a > 0) details.push(a === 1 ? '1 adult' : a + ' adults');
    var detailStr = details.length ? '(' + details.join(', ') + ')' : '';
    if (dateStr && detailStr) return dateStr + ' ' + detailStr;
    return dateStr || (details.length ? details.join(', ') : '');
  }

  function formatYearHint(checkin, checkout) {
    var p = parseIsoParts(checkin) || parseIsoParts(checkout);
    return p ? String(p.y) : String(new Date().getUTCFullYear());
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return String(s || ''); }
  }

  function titleCaseWords(slug) {
    return String(slug || '')
      .replace(/[-_+]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b([a-z])/g, function (ch) { return ch.toUpperCase(); });
  }

  // Lightweight synchronous hint parser for wrapped OTA URLs (Booking.com,
  // Hotels.com, Expedia, etc.) so meta tags update immediately on page boot
  // and at the edge before any API calls run.
  function cgParseWrappedStayHint(rawUrl) {
    var s = String(rawUrl || '').trim();
    if (!s) return null;
    if (/^\/?https?%3a/i.test(s)) s = safeDecode(s.replace(/^\/+/, ''));
    s = s.replace(/^\/+/, '');
    s = s.replace(/^(https?):\/+(?=[^/])/i, function (_m, p) { return p.toLowerCase() + '://'; });
    if (!/^https?:\/\//i.test(s) && /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(s)) {
      s = 'https://' + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }

    var host = u.hostname.toLowerCase().replace(/^www\./, '');
    var path = safeDecode(u.pathname || '');
    var qs = u.searchParams;

    var source = '';
    var hostChecks = [
      ['booking', 'booking.'],
      ['hotels', 'hotels.'],
      ['hotels', 'hoteles.'],
      ['expedia', 'expedia.'],
      ['agoda', 'agoda.'],
      ['trip', 'trip.com'],
      ['kayak', 'kayak.'],
      ['priceline', 'priceline.'],
      ['tripadvisor', 'tripadvisor.'],
      ['google', 'google.'],
      ['orbitz', 'orbitz.'],
      ['travelocity', 'travelocity.'],
      ['cheaptickets', 'cheaptickets.'],
      ['hotwire', 'hotwire.'],
      ['trivago', 'trivago.'],
      ['skyscanner', 'skyscanner.'],
      ['marriott', 'marriott.'],
      ['hilton', 'hilton.'],
      ['hyatt', 'hyatt.'],
      ['ihg', 'ihg.'],
      ['accor', 'accor.']
    ];
    for (var i = 0; i < hostChecks.length; i++) {
      if (host.indexOf(hostChecks[i][1]) !== -1) {
        source = hostChecks[i][0];
        break;
      }
    }

    var checkin = qs.get('checkin') || qs.get('checkIn') || qs.get('chkin') || qs.get('startDate') || qs.get('fromDate') || '';
    var checkout = qs.get('checkout') || qs.get('checkOut') || qs.get('chkout') || qs.get('endDate') || qs.get('toDate') || '';
    if (!isValidIso(checkin)) checkin = '';
    if (!isValidIso(checkout) || (checkin && checkout <= checkin)) checkout = '';
    var nights = calcNights(checkin, checkout);

    var adults = 0;
    var rm1 = qs.get('rm1') || '';
    var rmMatch = rm1.match(/a(\d+)/i);
    if (rmMatch) adults = Number(rmMatch[1]);
    if (!adults) {
      var rawAdults = qs.get('group_adults') || qs.get('adults') || qs.get('numAdults') || qs.get('guests') || '';
      if (/^\d+$/.test(rawAdults)) adults = Number(rawAdults);
    }
    if (!adults || adults < 1 || adults > 20) adults = 2;

    var competitorPrice = null;
    var competitorCurrency = (qs.get('top_cur') || qs.get('selected_currency') || qs.get('currency') || 'USD').toUpperCase();
    var competitorPriceScope = '';

    // Booking.com sr_pri_blocks=<roomId>_<policy>_<occ>_<meal>_<extra>__<priceInMinorUnits>
    var priBlocks = qs.get('sr_pri_blocks') || '';
    if (priBlocks) {
      var blockMatch = priBlocks.match(/__(\d{3,9})(?:[_,;]|$)/);
      if (blockMatch) {
        var val = Number(blockMatch[1]) / 100;
        if (isFinite(val) && val > 0) {
          competitorPrice = val;
          var pType = (qs.get('sb_price_type') || qs.get('type') || '').toLowerCase();
          competitorPriceScope = pType === 'total' || nights > 1 ? 'total' : 'per_night';
        }
      }
    }
    if (competitorPrice == null) {
      var topDp = Number(qs.get('top_dp') || '');
      if (isFinite(topDp) && topDp > 0) {
        competitorPrice = topDp;
        competitorPriceScope = 'per_night';
      }
    }

    var hotelName = '';
    var cityName = '';

    // Destination query param (Hotels.com, Expedia, Booking searchresults)
    var destRaw = qs.get('destination') || qs.get('dest') || qs.get('ss') || qs.get('city') || '';
    if (destRaw) {
      cityName = prettyCity(destRaw.split(',')[0].trim());
    }

    // Booking.com /hotel/<cc>/<slug>.html
    var bMatch = path.match(/\/hotel\/[a-z]{2}\/([^/.?#]+)/i);
    if (bMatch) {
      var slug = bMatch[1].replace(/\.[a-z]{2}(?:-[a-z]{2})?$/i, '');
      var parts = slug.split('-').filter(Boolean);
      if (parts.length >= 2) {
        var lastTok = parts[parts.length - 1].toLowerCase();
        if (CITY_ALIASES[lastTok]) {
          cityName = cityName || CITY_ALIASES[lastTok];
          hotelName = titleCaseWords(parts.slice(0, -1).join(' '));
        } else {
          hotelName = titleCaseWords(slug);
        }
      } else {
        hotelName = titleCaseWords(slug);
      }
    }

    // Hotels.com /ho<id>/<slug>
    if (!hotelName) {
      var hoMatch = path.match(/\/ho\d+\/([^/?#]+)/i);
      if (hoMatch && hoMatch[1]) {
        hotelName = titleCaseWords(hoMatch[1].replace(/-(?:united-states-of-america|united-kingdom|canada|mexico|france|italy|spain|germany|austria|japan|australia)$/i, ''));
      }
    }

    // Expedia /<City>-Hotels-<Name>.h<id>.Hotel-Information
    if (!hotelName) {
      var expMatch = path.match(/\/([^/]+)\.h\d+(?:\.[^/]+)?/i);
      if (expMatch && expMatch[1]) {
        var sep = expMatch[1].match(/^(.+?)-(?:Hotels|Hoteles|Hoteis|Hotel)-(.+)$/i);
        if (sep) {
          cityName = cityName || titleCaseWords(sep[1]);
          hotelName = titleCaseWords(sep[2]);
        } else {
          hotelName = titleCaseWords(expMatch[1]);
        }
      }
    }

    return {
      source: source,
      sourceLabel: sourceLabelFor(source, host),
      hotelName: hotelName,
      cityName: cityName,
      checkin: checkin,
      checkout: checkout,
      nights: nights,
      adults: adults,
      competitorPrice: competitorPrice,
      competitorCurrency: competitorCurrency,
      competitorPriceScope: competitorPriceScope
    };
  }

  function appendDescriptionOrFallback(lead, hotelDescription, fallbackTail, maxLen) {
    var limit = maxLen || MAX_DESC_LEN;
    var cleanLead = String(lead || '').replace(/\s+/g, ' ').trim();
    if (!cleanLead) return trimToBoundary(hotelDescription || fallbackTail || '', limit, true);
    if (!/[.!?]$/.test(cleanLead)) cleanLead += '.';
    if (cleanLead.length >= limit) return trimToBoundary(cleanLead, limit, false);

    var remaining = limit - cleanLead.length - 1;
    var snippet = hotelDescription ? cgCleanHotelSnippet(hotelDescription, remaining) : '';
    if (snippet && snippet.length >= 28 && remaining >= 38) {
      return cleanLead + ' ' + snippet;
    }

    if (fallbackTail) {
      var fb = String(fallbackTail).replace(/\s+/g, ' ').trim();
      if (fb && cleanLead.length + 1 + fb.length <= limit) {
        return cleanLead + ' ' + fb;
      }
      if (fb && remaining >= 28) {
        return cleanLead + ' ' + trimToBoundary(fb, remaining, true);
      }
    }

    return cleanLead;
  }

  function normalizeImageUrl(photo) {
    var p = String(photo || '').trim();
    if (!p) return DEFAULT_IMAGE;
    if (/^https?:\/\//i.test(p)) return p;
    if (p.charAt(0) === '/') return 'https://www.cheapgetaway.com' + p;
    return 'https://www.cheapgetaway.com/' + p;
  }

  function cgBuildStayMeta(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var page = String(o.page || 'hotel_detail').toLowerCase();
    var hotelName = prettyHotelName(o.hotelName || '');
    var city = prettyCity(o.city || o.cityName || '');
    var place = formatHotelPlace(hotelName, city);
    var checkin = isValidIso(o.checkin) ? o.checkin : '';
    var checkout = isValidIso(o.checkout) ? o.checkout : '';
    var nights = Number(o.nights) || calcNights(checkin, checkout);
    var adults = Number(o.adults) > 0 ? Math.round(Number(o.adults)) : 0;
    var dateStr = cgFormatStayDates(checkin, checkout);
    var staySpan = buildStaySpan(checkin, checkout, nights, adults);
    var yearHint = formatYearHint(checkin, checkout);
    var currency = String(o.currency || 'USD').toUpperCase();
    var perNightStr = o.perNight > 0 ? formatMoney(o.perNight, currency) : '';
    var totalStr = o.total > 0 ? formatMoney(o.total, currency) : '';
    var savedStr = o.savedTotal > 0 ? formatMoney(o.savedTotal, currency) : '';
    var pctOff = Number(o.pctOff) > 0 ? Math.round(Number(o.pctOff)) : 0;
    var srcLabel = sourceLabelFor(o.source, o.sourceLabel);
    var compPriceStr = o.competitorPrice > 0 ? formatMoney(o.competitorPrice, o.competitorCurrency || currency) : '';
    var compSuffix = String(o.competitorPriceScope || '').toLowerCase() === 'per_night' ? '/nt' : '';
    var stars = Number(o.stars) >= 2 ? Math.min(5, Math.round(Number(o.stars))) : 0;
    var rating = Number(o.rating) >= 5 ? Number(o.rating).toFixed(1) : '';
    var reviewCount = Number(o.reviewCount) > 0 ? Number(o.reviewCount).toLocaleString('en-US') : '';
    var hotelDescription = o.hotelDescription || '';
    var roomName = String(o.roomName || '').replace(/\s+/g, ' ').trim();
    var query = String(o.query || '').replace(/\s+/g, ' ').trim();
    var aiQuery = String(o.aiQuery || '').replace(/\s+/g, ' ').trim();
    var resultCount = Number(o.resultCount) > 0 ? Math.round(Number(o.resultCount)) : 0;
    var image = normalizeImageUrl(o.photo || o.image || '');
    var url = String(o.url || '').trim();

    var title = '';
    var description = '';

    if (page === 'hotel_detail') {
      if (place) {
        title = place + ' (' + (dateStr || 'updated prices ' + yearHint) + ') \u2014 ' + SITE_NAME;
        var hdLead = place;
        if (staySpan) hdLead += ' \u2014 ' + staySpan;
        if (perNightStr) hdLead += ' from ' + perNightStr + '/nt';
        else if (totalStr) hdLead += ' from ' + totalStr + ' total';

        var hdFacts = [];
        if (stars) hdFacts.push(stars + '-star stay');
        if (rating) hdFacts.push('rated ' + rating + '/10' + (reviewCount ? ' (' + reviewCount + ' reviews)' : ''));
        var hdFallback = hdFacts.length
          ? hdFacts.join(', ').replace(/^[a-z]/, function (c) { return c.toUpperCase(); }) + '. Book member rates on ' + SITE_NAME + '.'
          : 'Compare photos, amenities, guest reviews, and member rates on ' + SITE_NAME + '.';

        description = appendDescriptionOrFallback(hdLead, hotelDescription, hdFallback, MAX_DESC_LEN);
      } else {
        title = 'Hotel details' + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        description = staySpan
          ? 'View photos, amenities, guest reviews, and live member pricing for ' + staySpan + ' on ' + SITE_NAME + '.'
          : 'View photos, amenities, guest reviews, and real-time member pricing for this hotel, then book your discounted stay directly on ' + SITE_NAME + '.';
      }
    } else if (page === 'import') {
      var mode = String(o.mode || '').toLowerCase();
      if (place && (mode === 'verified_competitor' || mode === 'verified_public') && savedStr) {
        title = 'Save ' + savedStr + ' on ' + place + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var vsWho = mode === 'verified_competitor' && srcLabel ? ('off ' + srcLabel) : 'off public rates';
        var saveLead = 'Save ' + savedStr + (pctOff ? ' (' + pctOff + '% ' + vsWho + ')' : '') + ' at ' + place;
        if (staySpan) saveLead += ' \u2014 ' + staySpan;
        var saveTail = totalStr
          ? 'Member rate ' + totalStr + ' total on ' + SITE_NAME + '.'
          : 'Book member rates on ' + SITE_NAME + '.';
        description = appendDescriptionOrFallback(saveLead, '', saveTail, MAX_DESC_LEN);
      } else if (place && mode === 'live_rate' && totalStr) {
        title = place + ' (' + (dateStr || 'updated prices ' + yearHint) + ') \u2014 ' + SITE_NAME;
        var liveLead = place + (staySpan ? ' \u2014 ' + staySpan : '') + ': live rate ' + totalStr + ' total' + (perNightStr ? ' (' + perNightStr + '/nt)' : '');
        description = appendDescriptionOrFallback(liveLead, hotelDescription, 'Taxes included on ' + SITE_NAME + '.', MAX_DESC_LEN);
      } else if (hotelName) {
        title = place + ' (' + (dateStr || 'updated prices ' + yearHint) + ') \u2014 ' + SITE_NAME;
        var vsPart = srcLabel
          ? (' vs. ' + srcLabel + (compPriceStr ? ' (' + compPriceStr + compSuffix + ')' : ''))
          : '';
        if (hotelDescription) {
          var matchLead = place + (staySpan ? ' (' + staySpan.replace(' (', ' \u00b7 ').replace(/\)$/, '') + ')' : '') + vsPart;
          description = appendDescriptionOrFallback(matchLead, hotelDescription, 'Compare member rates on ' + SITE_NAME + '.', MAX_DESC_LEN);
        } else {
          var impDesc = 'Compare member rates for ' + place;
          if (staySpan) impDesc += ' \u2014 ' + staySpan;
          impDesc += vsPart + ' on ' + SITE_NAME + '.';
          description = trimToBoundary(impDesc, MAX_DESC_LEN, false);
        }
      } else if (city) {
        title = city + ' Hotels' + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var destDesc = 'Compare member hotel rates in ' + city;
        if (staySpan) destDesc += ' for ' + staySpan;
        if (srcLabel) destDesc += ' vs. ' + srcLabel + (compPriceStr ? ' (' + compPriceStr + compSuffix + ')' : '');
        destDesc += ' on ' + SITE_NAME + '.';
        description = trimToBoundary(destDesc, MAX_DESC_LEN, false);
      } else {
        title = 'Finding your hotel \u2014 ' + SITE_NAME;
        description = 'Paste any hotel link to unlock lower member rates for the exact same stay and dates on ' + SITE_NAME + '.';
      }
    } else if (page === 'search_results') {
      if (hotelName) {
        title = place + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var srHotelLead = place + (staySpan ? ' \u2014 ' + staySpan : '') + (perNightStr ? ' from ' + perNightStr + '/nt' : '');
        var srHotelTail = srcLabel
          ? ('Compare member rates vs. ' + srcLabel + (city ? ' and nearby ' + city + ' stays.' : ' on ' + SITE_NAME + '.'))
          : ('Compare live member rates' + (city ? ' and nearby ' + city + ' hotels' : '') + ' on ' + SITE_NAME + '.');
        description = appendDescriptionOrFallback(srHotelLead, hotelDescription, srHotelTail, MAX_DESC_LEN);
      } else if (aiQuery) {
        var capAi = aiQuery.charAt(0).toUpperCase() + aiQuery.slice(1);
        title = capAi + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var aiDesc = 'Compare ' + (resultCount ? resultCount + ' ' : '') + 'member-priced stays for "' + aiQuery + '"';
        if (staySpan) aiDesc += ' \u2014 ' + staySpan;
        if (perNightStr) aiDesc += ' from ' + perNightStr + '/nt';
        aiDesc += ' on ' + SITE_NAME + '.';
        description = trimToBoundary(aiDesc, MAX_DESC_LEN, false);
      } else {
        var destName = city || prettyCity(query.split(',')[0]);
        if (destName) {
          title = destName + ' Hotels' + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
          var srCityDesc = 'Compare ' + (resultCount ? resultCount + ' hotels' : 'live member hotel rates') + ' in ' + destName;
          if (staySpan) srCityDesc += ' for ' + staySpan;
          if (perNightStr) srCityDesc += ' \u2014 member rates from ' + perNightStr + '/nt';
          else if (srcLabel) srCityDesc += ' vs. ' + srcLabel + (compPriceStr ? ' (' + compPriceStr + compSuffix + ')' : '');
          srCityDesc += ' on ' + SITE_NAME + '.';
          description = trimToBoundary(srCityDesc, MAX_DESC_LEN, false);
        } else {
          title = 'Search hotels' + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
          description = 'Browse real-time hotel search results with member-only pricing, filters, and instant availability across 2M+ properties on ' + SITE_NAME + '.';
        }
      }
    } else if (page === 'checkout') {
      if (hotelName) {
        title = 'Checkout: ' + hotelName + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var coDesc = 'Complete your booking at ' + place;
        var coParts = [];
        if (roomName && roomName.toLowerCase() !== 'room') coParts.push(roomName);
        if (staySpan) coParts.push(staySpan);
        if (totalStr) coParts.push(totalStr + ' total');
        if (coParts.length) coDesc += ' \u2014 ' + coParts.join(', ');
        coDesc += ' on ' + SITE_NAME + '.';
        description = trimToBoundary(coDesc, MAX_DESC_LEN, false);
      } else {
        title = 'Checkout' + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        description = 'Complete your hotel booking securely. Review your room, dates, and member price before confirming your reservation on ' + SITE_NAME + '.';
      }
    } else if (page === 'booking_confirmed') {
      if (hotelName) {
        title = 'Booking confirmed: ' + hotelName + (dateStr ? ' (' + dateStr + ')' : '') + ' \u2014 ' + SITE_NAME;
        var bcDesc = 'Your stay at ' + place + (staySpan ? ' \u2014 ' + staySpan : '') + ' is confirmed on ' + SITE_NAME + '.';
        description = trimToBoundary(bcDesc, MAX_DESC_LEN, false);
      } else {
        title = 'Booking confirmed \u2014 ' + SITE_NAME;
        description = 'Your hotel booking is confirmed. Review your stay details, dates, and confirmation number, and manage upcoming trips from your ' + SITE_NAME + ' account.';
      }
    } else {
      title = (place || 'Cheap Getaway') + ' \u2014 ' + SITE_NAME;
      description = trimToBoundary(hotelDescription || ('Search 2M+ hotels at member prices on ' + SITE_NAME + '.'), MAX_DESC_LEN, true);
    }

    return {
      title: title,
      description: description,
      image: image,
      imageAlt: title,
      url: url,
      siteName: SITE_NAME,
      type: 'website'
    };
  }

  function upsertMeta(doc, attrName, attrVal, content) {
    if (!doc || !doc.head || content == null || content === '') return;
    var selector = 'meta[' + attrName + '="' + attrVal + '"]';
    var existing = typeof doc.querySelectorAll === 'function' ? doc.querySelectorAll(selector) : [];
    var el = existing && existing.length ? existing[0] : (typeof doc.querySelector === 'function' ? doc.querySelector(selector) : null);
    if (existing && existing.length > 1) {
      for (var i = 1; i < existing.length; i++) {
        if (existing[i] && typeof existing[i].remove === 'function') existing[i].remove();
      }
    }
    if (!el && typeof doc.createElement === 'function') {
      el = doc.createElement('meta');
      el.setAttribute(attrName, attrVal);
      if (typeof doc.head.appendChild === 'function') doc.head.appendChild(el);
    }
    if (el && typeof el.setAttribute === 'function') {
      el.setAttribute('content', String(content));
    }
  }

  function cgApplyStayMeta(meta, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !meta) return meta;
    var pageUrl = meta.url || (typeof location !== 'undefined' && location.href ? location.href : '');
    if (meta.title) d.title = meta.title;
    upsertMeta(d, 'name', 'description', meta.description);
    upsertMeta(d, 'property', 'og:site_name', meta.siteName || SITE_NAME);
    upsertMeta(d, 'property', 'og:type', meta.type || 'website');
    if (pageUrl) upsertMeta(d, 'property', 'og:url', pageUrl);
    upsertMeta(d, 'property', 'og:title', meta.title);
    upsertMeta(d, 'property', 'og:description', meta.description);
    if (meta.image) {
      upsertMeta(d, 'property', 'og:image', meta.image);
      upsertMeta(d, 'property', 'og:image:alt', meta.imageAlt || meta.title);
    }
    upsertMeta(d, 'name', 'twitter:card', 'summary_large_image');
    upsertMeta(d, 'name', 'twitter:title', meta.title);
    upsertMeta(d, 'name', 'twitter:description', meta.description);
    if (meta.image) upsertMeta(d, 'name', 'twitter:image', meta.image);
    return meta;
  }

  function cgUpdateStayMeta(opts, doc) {
    var meta = cgBuildStayMeta(opts);
    return cgApplyStayMeta(meta, doc);
  }

  global.cgFormatStayDates = cgFormatStayDates;
  global.cgCleanHotelSnippet = cgCleanHotelSnippet;
  global.cgParseWrappedStayHint = cgParseWrappedStayHint;
  global.cgBuildStayMeta = cgBuildStayMeta;
  global.cgApplyStayMeta = cgApplyStayMeta;
  global.cgUpdateStayMeta = cgUpdateStayMeta;
})(typeof window !== 'undefined' ? window : globalThis);
