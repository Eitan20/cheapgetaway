// Competitor hotel price extraction (multi-currency regex + structured parser),
// TypeSafe Jev (jev-latest) System One typed classifier, normalization, and
// 100% exact penny-consistent savings math (zero fake discounts).

export const TYPESAFE_SYSTEMONE_URL = 'https://api.typesafe.ai/v1/systemone';
export const TYPESAFE_JEV_MODEL = 'jev-latest';
export const JEV_TIMEOUT_MS = 2200;
export const JEV_MIN_NOUL = 0.65;
export const JEV_MIN_CHOICE_CONF = 0.60;
export const JEV_MIN_TAX_CONF = 0.55;

const MAX_ROOM_CANDIDATES = 12;
const MAX_TAX_CANDIDATES = 3;

const HIGH_UNIT_CURRENCIES = new Set([
  'JPY', 'KRW', 'INR', 'THB', 'HUF', 'CZK', 'MXN', 'TWD', 'HKD',
  'CLP', 'COP', 'IDR', 'VND', 'PHP', 'TRY', 'SEK', 'NOK', 'DKK', 'ZAR', 'RUB'
]);

const VALID_BASES = new Set([
  'total_incl_tax',
  'total_excl_tax',
  'per_night_incl_tax',
  'per_night_excl_tax',
  'unclear'
]);

export function round2(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  const r = Math.round((n + (n >= 0 ? 1e-12 : -1e-12)) * 100) / 100;
  return r === 0 ? 0 : r;
}

function round4(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

const SYMBOL_TO_CURRENCY = {
  'US$': 'USD',
  'USD$': 'USD',
  'U.S.$': 'USD',
  '$': 'USD',
  'CA$': 'CAD',
  'CAD$': 'CAD',
  'C$': 'CAD',
  'AU$': 'AUD',
  'AUD$': 'AUD',
  'A$': 'AUD',
  'NZ$': 'NZD',
  'NZD$': 'NZD',
  'HK$': 'HKD',
  'HKD$': 'HKD',
  'SG$': 'SGD',
  'SGD$': 'SGD',
  'S$': 'SGD',
  'MX$': 'MXN',
  'MXN$': 'MXN',
  'R$': 'BRL',
  'CN¥': 'CNY',
  'RMB': 'CNY',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  '￥': 'JPY',
  '₹': 'INR',
  '₩': 'KRW',
  '฿': 'THB',
  '₺': 'TRY',
  'Fr.': 'CHF'
};

const ISO_CODES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'MXN', 'SGD', 'NZD',
  'HKD', 'AED', 'THB', 'INR', 'KRW', 'SEK', 'NOK', 'DKK', 'PLN', 'BRL',
  'CNY', 'TRY', 'CZK', 'HUF', 'ZAR', 'SAR', 'TWD', 'PHP', 'MYR', 'IDR'
];
const ISO_CODE_SET = new Set(ISO_CODES);
const ISO_ALT = ISO_CODES.join('|');

function normalizeCurrencyCode(raw, fallback = 'USD') {
  const s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return String(fallback || 'USD').toUpperCase();
  if (SYMBOL_TO_CURRENCY[s]) return SYMBOL_TO_CURRENCY[s];
  const upper = s.toUpperCase();
  if (SYMBOL_TO_CURRENCY[upper]) return SYMBOL_TO_CURRENCY[upper];
  const letters = upper.replace(/[^A-Z]/g, '');
  if (ISO_CODE_SET.has(letters)) return letters;
  return String(fallback || 'USD').toUpperCase();
}

export function parseLocalizedAmount(rawNum, currency = 'USD') {
  if (rawNum == null) return null;
  let s = String(rawNum).trim().replace(/[\u00A0\u202F\s]/g, '');
  if (!s || !/\d/.test(s)) return null;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // European: 1.234,56
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK: 1,234.56
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    // 1,234,567 or 1,234 (thousands) vs 345,50 (European decimal)
    if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (/^\d+,\d{1,2}$/.test(s)) {
      s = s.replace(',', '.');
    } else {
      return null;
    }
  } else if (hasDot) {
    // 1.234.567 or 1.234 (European thousands — hotel rooms are never $1.234)
    if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    } else if (!/^\d+\.\d{1,2}$/.test(s)) {
      return null;
    }
  }

  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;

  // Guard absurd values
  const maxAllowed = HIGH_UNIT_CURRENCIES.has(currency) ? 50_000_000 : 100_000;
  if (n > maxAllowed) return null;
  return round2(n);
}

// Prefix currency + amount OR amount + suffix currency.
// Carefully crafted so bare numbers (years, ratings, sizes, distances, review counts) never match.
const NUM_CORE = '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,3}(?:[\\u00A0\\u202F]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const NUM_WITH_SPACE_THOUSANDS = '(?:\\d{1,3}(?:[ \\u00A0\\u202F]\\d{3})+(?:,\\d{1,2})?|' + NUM_CORE + ')';
const PREFIX_SYM = '(?:(?:USD|CAD|AUD|NZD|HKD|SGD|MXN|TWD)[ \\u00A0]?\\$|US\\$|U\\.S\\.\\$|CA\\$|C\\$|AU\\$|A\\$|NZ\\$|HK\\$|SG\\$|S\\$|MX\\$|CN¥|RMB|R\\$|Fr\\.|€|£|¥|￥|₹|₩|฿|₺|\\$)';
const SUFFIX_SYM = '(?:€|£|¥|￥)';

const MONEY_SCAN_RE = new RegExp(
  // Group 1: prefix symbol, Group 2: number
  `(?:(?<![A-Za-z0-9])(${PREFIX_SYM})[ \\u00A0\\u202F]{0,2}(${NUM_CORE})(?![A-Za-z0-9]))` +
  `|` +
  // Group 3: prefix ISO code, Group 4: number
  `(?:\\b(${ISO_ALT})[ \\u00A0\\u202F]+(${NUM_CORE})(?![A-Za-z0-9]))` +
  `|` +
  // Group 5: number, Group 6: suffix symbol or ISO code
  `(?:(?<![A-Za-z0-9.,])(${NUM_WITH_SPACE_THOUSANDS})[ \\u00A0\\u202F]*(${SUFFIX_SYM}|\\b(?:${ISO_ALT})\\b)(?![A-Za-z0-9]))`,
  'g'
);

const OTHER_HOTEL_SECTION_RE = /\b(?:similar\s+(?:properties|hotels|stays|accommodations)|nearby\s+(?:hotels|properties|stays)|other\s+(?:hotels|properties|stays)|guests?\s+also\s+(?:viewed|booked|liked|considered)|you\s+(?:might|may)\s+also\s+like|people\s+also\s+(?:viewed|searched)|recommended\s+(?:hotels|properties|alternatives)|more\s+hotels\s+in|popular\s+hotels\s+in|compare\s+(?:with\s+)?similar|alternatives?\s+nearby|recently\s+viewed)\b/i;
const MAIN_HOTEL_SECTION_RE = /\b(?:rooms?\b|availability|choose\s+your\s+room|select\s+a?\s*room|rates?\b|room\s+options|deals?\s+for|prices?\s+for|booking\s+options|price\s+summary|your\s+stay)\b/i;

const PAGE_INCL_TAX_RE = /\b(?:all\s+prices?\s+(?:shown\s+)?(?:include|incl\.?)\s+(?:all\s+)?(?:taxes|vat|fees|charges)|prices?\s+(?:shown\s+)?(?:include|incl\.?)\s+(?:all\s+)?(?:taxes|vat|fees|charges)|all\s+taxes?\s*(?:(?:&|and)\s*(?:fees|charges)\s*)?are\s+included)\b/i;
const PAGE_EXCL_TAX_RE = /\b(?:all\s+prices?\s+(?:shown\s+)?(?:do\s+not\s+include|exclude|excl\.?)\s+(?:taxes|vat|fees|charges)|prices?\s+(?:shown\s+)?(?:do\s+not\s+include|exclude|excl\.?)\s+(?:taxes|vat|fees|charges)|prices?\s+before\s+taxes?|taxes?\s*(?:(?:&|and)\s*(?:fees|charges)\s*)?are\s+(?:not\s+included|excluded|additional))\b/i;
const PAGE_TOTAL_FOR_NIGHTS_RE = /\b(?:prices?\s+(?:shown\s+)?(?:are\s+)?for\s+(\d+)\s+nights?)\b/i;
const PAGE_PER_NIGHT_HEADER_RE = /\b(?:all\s+prices?\s+(?:are\s+)?per\s+night|prices?\s+(?:shown\s+)?are\s+per\s+night)\b/i;

const STRIKE_BEFORE_RE = /\b(?:was|originally|old\s+price|original\s+price|regular(?:ly)?(?:\s+price)?|list\s+price|retail\s+price|rack\s+rate|standard\s+price|usual\s+price|before\s+discount|crossed\s+out|strike(?:through)?|prev(?:ious)?\s+price)\s*[:\-–—]?\s*$/i;
const STRIKE_AFTER_RE = /^\s*(?:\(\s*(?:was|original|old|regular)\s*\)|was\b|original\s+price|→|->|=>)/i;

const TAX_BEFORE_RE = /(?:\b(?:taxes?\s*(?:&|and)\s*(?:fees|charges)|taxes?\s*(?:&|and)\s*vat|estimated\s+taxes?(?:\s*(?:&|and)\s*(?:fees|charges))?|total\s+taxes?(?:\s*(?:&|and)\s*(?:fees|charges))?|room\s+taxes?(?:\s*(?:&|and)\s*(?:fees|charges))?|taxes?\s*(?:&|and)\s*other\s+fees|tax(?:es)?|vat)\s*(?:of\s*)?[:\-–—+]?\s*)$/i;
const TAX_AFTER_RE = /^\s*(?:(?:in\s+)?taxes?\s*(?:&|and)\s*(?:fees|charges)|(?:in\s+)?taxes?(?:\s*(?:&|and)\s*vat)?(?:\s*(?:per\s+night|\/\s*(?:night|nt)|total|per\s+stay))?(?:\s|$|[.,;)|])|(?:in\s+)?vat\b|tax\s*(?:&|and)\s*(?:fees|charges))/i;
const TAX_INCLUDED_BREAKDOWN_BEFORE_RE = /\b(?:includes?|including|incl\.?)\s+(?:about\s+|approx\.?\s+)?$/i;

const FEE_NOUNS = '(?:resort|destination|facility|amenity|urban|mandatory\\s+property|property|parking|valet(?:\\s+parking)?|self[- ]parking|garage|pet|pets|damage|security|incidental(?:s)?|cancellation|cancel|cleaning|housekeeping|extra\\s+bed|rollaway(?:\\s+bed)?|crib|breakfast|buffet\\s+breakfast|airport\\s+shuttle|shuttle|transfer|wi[- ]?fi|internet|late\\s+check[- ]?out|early\\s+check[- ]?in|city\\s+tax|tourist\\s+tax|tourism\\s+tax|municipal\\s+tax|local\\s+tax|occupancy\\s+tax|spa|pool\\s+access|service|booking|admin(?:istration)?|processing)';
const FEE_EXEMPT_BEFORE_RE = /\b(?:free|no|without|waived|complimentary|includes?|including|incl\.?|with)\s+(?:all\s+)?(?:[\w-]+\s+){0,2}$/i;
const FEE_BEFORE_RE = new RegExp(`\\b${FEE_NOUNS}(?:\\s+(?:fee|fees|charge|charges|deposit|hold|surcharge|cost|rate|available|is|of|starts?\\s+at))?\\s*(?:of\\s*|is\\s*|starts?\\s+at\\s*|from\\s*|for\\s*)?[:\\-–—+]?\\s*$`, 'i');
const FEE_AFTER_RE = new RegExp(`^\\s*(?:\\/\\s*(?:night|nt|day|stay|pet|person|room)\\s*|per\\s+(?:night|nt|day|stay|pet|person|room)\\s*)*(?:refundable\\s+|mandatory\\s+|daily\\s+|nightly\\s+)?${FEE_NOUNS}(?:\\s+(?:fee|fees|charge|charges|deposit|hold|surcharge|cost))?(?:\\b|$)`, 'i');
const FEE_DEPOSIT_RE = /\b(?:deposit|security\s+hold|incidental\s+hold|damage\s+waiver|pre[- ]?authorization|pet\s+fee|resort\s+fee|destination\s+fee|facility\s+fee|amenity\s+fee|parking\s+fee|valet\s+parking|cleaning\s+fee|cancellation\s+fee|city\s+tax|tourist\s+tax|tourism\s+tax|municipal\s+tax|extra\s+bed|rollaway|airport\s+shuttle|late\s+check[- ]?out|early\s+check[- ]?in)\b/i;

const PROMO_BEFORE_RE = /(?:(?:^|[\s([\-–—])(?:save|save\s+up\s+to|you\s+save|you're\s+saving|saving|savings?\s+of|instant\s+savings?\s+of|discount\s+of|member\s+discount|promo\s+discount|earn|earn\s+up\s+to|get|get\s+up\s+to|receive|bonus\s+of|cash\s*back(?:\s+of)?|statement\s+credit(?:\s+of)?|hotel\s+credit(?:\s+of)?|resort\s+credit(?:\s+of)?|dining\s+credit(?:\s+of)?|spa\s+credit(?:\s+of)?|credit\s+of|gift\s+card(?:\s+of)?|voucher(?:\s+of)?|coupon(?:\s+of)?|rewards?(?:\s+of)?|onekeycash(?:\s+of)?|up\s+to|under|below|less\s+than|over|more\s+than|min(?:imum)?\s+spend(?:\s+of)?|spend|payments?\s+of|installments?\s+of|annual\s+fee(?:\s+of)?)\s*[:\-–—]?\s*$|(?:^|[\s(])-\s*$)/i;
const PROMO_AFTER_RE = /^\s*(?:off\b|back\b|cash\s*back\b|statement\s+credit\b|(?:hotel|resort|dining|spa|food|beverage|f&b|property|travel|booking|welcome|instant)?\s*credit\b|gift\s+card\b|voucher\b|coupon\b|bonus\b|in\s+(?:rewards?|onekeycash|points|credits?)\b|savings?\b|discount\b|\/\s*mo(?:nth)?\b|per\s+month\b|a\s+month\b|monthly\b|with\s+(?:affirm|klarna|afterpay|zip|uplift)\b|(?:million|billion|thousand)\b|[kmb]\b|sq\.?\s*ft|sqft|m²|m2|sqm|mi\b|miles?\b|km\b|reviews?\b|ratings?\b|\/\s*(?:10|5)\b|stars?\b)/i;
const PROMO_CLAUSE_RE = /\b(?:statement\s+credit|credit\s+card|welcome\s+bonus|sign[- ]?up\s+bonus|cardmember|gift\s+card|onekeycash|cash\s*back|affirm|klarna|afterpay|uplift|flex\s*pay|interest[- ]free\s+payments?|monthly\s+payments?|\d+\s+payments?\s+of|earn\s+up\s+to|save\s+up\s+to|annual\s+fee|renovation|remodel)\b/i;

const TOTAL_RE = /\b(?:total(?:\s+(?:price|stay|cost|amount|with|incl|excl|before|for))?|for\s+\d+\s+nights?|all\s+\d+\s+nights?|\d+\s+nights?\s+total|stay\s+total|trip\s+total|grand\s+total|full\s+stay|entire\s+stay|per\s+stay|\/\s*stay|for\s+your\s+stay|for\s+\d+\s+nights?,?\s+\d+\s+adults?)\b/i;
const PER_NIGHT_RE = /(?:\/\s*(?:night|nt|nite)\b|\bper\s+(?:night|nt|nite)\b|\ba\s+night\b|\bnightly(?:\s+(?:rate|price|avg|average))?\b|\bavg\.?\s*(?:\/|\s*per)\s*night\b|\baverage\s+per\s+night\b|\beach\s+night\b|\bnight\s+rate\b)/i;
const INCL_TAX_RE = /(?<!\b(?:not|doesn't|does\s+not|don't|do\s+not)\s)\b(?:includes?\s+(?:all\s+)?(?:taxes|tax|vat|fees|charges|resort\s+fee)|incl?\.?\s*(?:all\s+)?(?:taxes|tax|vat|fees|charges)|including\s+(?:all\s+)?(?:taxes|tax|vat|fees|charges)|taxes?\s*(?:(?:&|and)\s*(?:fees|charges)\s*)?included|all\s+taxes?\s*(?:(?:&|and)\s*(?:fees|charges)\s*)?included|with\s+taxes?(?:\s*(?:&|and)\s*(?:fees|charges))?|w\/\s*taxes?|all[- ]in(?:clusive)?(?:\s+(?:price|total|rate))?|tax(?:es)?\s+incl?\.?|vat\s+included)\b/i;
const EXCL_TAX_RE = /\b(?:excludes?\s+(?:taxes|tax|vat|fees|charges)|excl\.?\s*(?:taxes|tax|vat|fees|charges)|excluding\s+(?:taxes|tax|vat|fees|charges)|before\s+(?:taxes|tax|fees|charges)|plus\s+(?:taxes|tax|vat|fees|charges)|\+\s*(?:taxes|tax|vat|fees|charges)|taxes?\s*(?:(?:&|and)\s*(?:fees|charges)\s*)?(?:not\s+included|extra|excluded|additional)|does\s+not\s+include\s+(?:taxes|tax|fees)|doesn't\s+include\s+(?:taxes|tax|fees)|not\s+including\s+(?:taxes|tax|fees)|pre[- ]?tax)\b/i;
const FOLLOWED_BY_TAX_ADDON_RE = /^\s*(?:\|\s*)?(?:\+|plus)\s*(?:US\$|CA\$|A\$|MX\$|S\$|HK\$|NZ\$|C\$|R\$|[$€£¥₹]|(?:USD|EUR|GBP|CAD|AUD|CHF|JPY|MXN|SGD)\s*)?\d[\d.,\u00A0]*\s*(?:€|£|¥|USD|EUR|GBP|CAD|AUD|CHF|JPY|MXN|SGD)?\s*(?:in\s+)?(?:taxes?|vat|tax\s*(?:&|and)\s*(?:fees|charges))/i;
const RANGE_AFTER_RE = /^\s*(?:[-–—]|to)\s*(?:US\$|CA\$|A\$|MX\$|S\$|HK\$|NZ\$|C\$|R\$|[$€£¥₹]|(?:USD|EUR|GBP|CAD|AUD|CHF|JPY|MXN|SGD)\s*)\d/i;
const RANGE_BEFORE_RE = /(?:US\$|CA\$|A\$|MX\$|S\$|HK\$|NZ\$|C\$|R\$|[$€£¥₹]|(?:USD|EUR|GBP|CAD|AUD|CHF|JPY|MXN|SGD)\s*)\d[\d.,]*\s*(?:€|£|¥|USD|EUR|GBP|CAD|AUD|CHF|JPY|MXN|SGD)?\s*(?:[-–—]|to)\s*$/i;

function compactSpace(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function detectPageDefaults(markdown) {
  const md = String(markdown || '');
  if (!md) return { inclTax: false, exclTax: false, isTotal: false, isPerNight: false, headerNights: null };

  // Strip other-hotel sections before reading page defaults.
  const lines = md.split(/\r?\n/);
  const kept = [];
  let skipping = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^(?:#{1,6}\s+(.+)|\*\*([^*]{3,90})\*\*)$/);
    if (headingMatch) {
      const h = (headingMatch[1] || headingMatch[2] || '').trim();
      if (OTHER_HOTEL_SECTION_RE.test(h)) {
        skipping = true;
        continue;
      }
      if (MAIN_HOTEL_SECTION_RE.test(h)) {
        skipping = false;
      }
    }
    if (!skipping) kept.push(line);
  }
  const cleanMd = kept.join('\n').slice(0, 6000);

  const hasIncl = PAGE_INCL_TAX_RE.test(cleanMd);
  const hasExcl = PAGE_EXCL_TAX_RE.test(cleanMd);
  const totalMatch = cleanMd.match(PAGE_TOTAL_FOR_NIGHTS_RE);
  const hasPerNight = PAGE_PER_NIGHT_HEADER_RE.test(cleanMd);

  return {
    inclTax: hasIncl && !hasExcl,
    exclTax: hasExcl && !hasIncl,
    isTotal: Boolean(totalMatch) && !hasPerNight,
    isPerNight: hasPerNight && !totalMatch,
    headerNights: totalMatch ? Number(totalMatch[1] || totalMatch[2] || totalMatch[3]) || null : null
  };
}

function buildSectionMask(markdown) {
  // Returns sorted array of [start, end] ranges belonging to "Similar properties / Nearby hotels" sections.
  const ranges = [];
  const lines = String(markdown || '').split(/\n/);
  let offset = 0;
  let skipStart = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^(?:#{1,6}\s+(.+)|\*\*([^*]{3,90})\*\*)$/);
    if (headingMatch) {
      const h = (headingMatch[1] || headingMatch[2] || '').trim();
      if (OTHER_HOTEL_SECTION_RE.test(h)) {
        if (skipStart === -1) skipStart = offset;
      } else if (skipStart !== -1 && (MAIN_HOTEL_SECTION_RE.test(h) || /^#{1,2}\s+/.test(trimmed))) {
        ranges.push([skipStart, offset]);
        skipStart = -1;
      }
    }
    offset += line.length + 1;
  }
  if (skipStart !== -1) {
    ranges.push([skipStart, offset]);
  }
  return ranges;
}

function isInRanges(pos, ranges) {
  for (let i = 0; i < ranges.length; i += 1) {
    if (pos >= ranges[i][0] && pos < ranges[i][1]) return true;
  }
  return false;
}

function cutBeforeClause(rawBefore) {
  // Cut at last hard separator (\n, |, •, ·, ;)
  const idx = Math.max(
    rawBefore.lastIndexOf('\n'),
    rawBefore.lastIndexOf('|'),
    rawBefore.lastIndexOf('•'),
    rawBefore.lastIndexOf('·'),
    rawBefore.lastIndexOf(';')
  );
  return idx >= 0 ? rawBefore.slice(idx + 1) : rawBefore;
}

function cutAfterClause(rawAfter) {
  const m = rawAfter.search(/[\n|•·;]/);
  return m >= 0 ? rawAfter.slice(0, m) : rawAfter;
}

function isDirectlyStruck(text, start, end, prevEnd, nextStart) {
  const beforeSlice = text.slice(Math.max(prevEnd, start - 18), start);
  const afterSlice = text.slice(end, Math.min(nextStart, end + 28));

  // Markdown strikethrough: ~~$450~~ or ~~$450 / night~~
  const tildeBefore = beforeSlice.lastIndexOf('~~');
  const tildeAfter = afterSlice.indexOf('~~');
  if (tildeBefore !== -1 && tildeAfter !== -1) {
    // Ensure there isn't a newline between ~~ and the price
    const betweenBefore = beforeSlice.slice(tildeBefore + 2);
    const betweenAfter = afterSlice.slice(0, tildeAfter);
    if (!betweenBefore.includes('\n') && !betweenAfter.includes('\n')) {
      // Check odd number of ~~ before in this span so a closed ~~$450~~ before doesn't bleed into $320
      const countBefore = (beforeSlice.match(/~~/g) || []).length;
      if (countBefore % 2 === 1) return true;
    }
  }

  // HTML strikethrough: <del>$450</del>, <s>$450</s>, <strike>$450</strike>
  if (/<(?:del|s|strike)\b[^>]*>[^<]*$/i.test(beforeSlice) && /^[^<]*<\/(?:del|s|strike)>/i.test(afterSlice)) {
    return true;
  }

  return false;
}

function inferUrlParamHint(url, source) {
  if (!url) return '';
  try {
    const u = new URL(url);
    const qs = u.searchParams;
    if (qs.get('sr_pri_blocks')) return 'Booking.com sr_pri_blocks';
    if (qs.get('top_dp') || qs.get('top_price')) return `${source || 'Expedia'} top_dp`;
    if (qs.get('totalPrice')) return 'URL totalPrice';
    if (qs.get('ratePlanPrice')) return 'URL ratePlanPrice';
    if (qs.get('priceToShow') || qs.get('displayPrice') || qs.get('price')) return 'URL price param';
  } catch {
    // ignore invalid URL
  }
  return 'URL query price';
}

function extractMetadataPrices(metadata) {
  const out = [];
  if (!metadata || typeof metadata !== 'object') return out;

  const pushMeta = (rawPrice, rawCurrency, label) => {
    if (rawPrice == null || rawPrice === '') return;
    const str = String(rawPrice).trim();
    // Skip vague ballpark ranges like "$$$" or "$150 - $450"
    if (/^\$+$/.test(str)) return;
    if (/\d\s*(?:[-–—]|to)\s*(?:[$€£¥]|\d)/.test(str)) return;

    const currency = normalizeCurrencyCode(rawCurrency || (str.match(/^(US\$|CA\$|A\$|MX\$|S\$|HK\$|NZ\$|€|£|¥|\$)/) || [])[1] || 'USD');
    const numericStr = str.replace(/^[^\d]+/, '').replace(/[^\d.,]+$/, '');
    const amount = parseLocalizedAmount(numericStr, currency);
    if (!amount) return;
    const minRoom = HIGH_UNIT_CURRENCIES.has(currency) ? 50 : 15;
    if (amount < minRoom) return;

    out.push({
      amount,
      currency,
      rawMatch: str.length <= 24 ? str : `${currency} ${amount}`,
      origin: 'metadata',
      context: compactSpace(`Metadata ${label}: ${str}`),
      signals: {
        isTotal: /total/i.test(label),
        isPerNight: /night/i.test(label),
        inclTax: /incl/i.test(label),
        exclTax: false,
        isStrike: false,
        isFeeNoise: false,
        isPromoNoise: false,
        isTaxAmount: false
      },
      _pos: -1
    });
  };

  const defaultCur =
    metadata['og:price:currency'] ||
    metadata['product:price:currency'] ||
    metadata.priceCurrency ||
    metadata.currency ||
    'USD';

  if (metadata['og:price:amount'] != null) {
    pushMeta(metadata['og:price:amount'], metadata['og:price:currency'] || defaultCur, 'og:price:amount');
  }
  if (metadata['product:price:amount'] != null) {
    pushMeta(metadata['product:price:amount'], metadata['product:price:currency'] || defaultCur, 'product:price:amount');
  }
  if (metadata.price != null && typeof metadata.price !== 'object') {
    pushMeta(metadata.price, defaultCur, 'price');
  }
  if (metadata.lowPrice != null && typeof metadata.lowPrice !== 'object') {
    pushMeta(metadata.lowPrice, defaultCur, 'lowPrice');
  }
  if (metadata.priceRange != null && typeof metadata.priceRange === 'string') {
    pushMeta(metadata.priceRange, defaultCur, 'priceRange');
  }

  // Inspect nested JSON-LD / offers objects if present
  const walkLd = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    if (Array.isArray(node)) {
      for (const item of node) walkLd(item, depth + 1);
      return;
    }
    const cur = node.priceCurrency || defaultCur;
    if (node.price != null && typeof node.price !== 'object') {
      pushMeta(node.price, cur, 'jsonld.price');
    }
    if (node.lowPrice != null && typeof node.lowPrice !== 'object') {
      pushMeta(node.lowPrice, cur, 'jsonld.lowPrice');
    }
    if (node.offers) walkLd(node.offers, depth + 1);
    if (node.priceSpecification) walkLd(node.priceSpecification, depth + 1);
    if (node['@graph']) walkLd(node['@graph'], depth + 1);
  };
  if (metadata.jsonLd) walkLd(metadata.jsonLd);
  if (metadata.ldJson) walkLd(metadata.ldJson);
  if (metadata.offers) walkLd(metadata.offers);

  return out;
}

function stripMdInline(s) {
  // Strip pure markdown emphasis / link brackets without collapsing newlines
  return String(s || '')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/[*[\]]/g, '');
}

function maskMarkdownUrls(md) {
  // Replace link/image targets `](https://...)` with spaces of equal length so character
  // offsets remain stable while URL query params inside markdown links are never scanned as prices.
  return String(md || '').replace(/\]\((https?:\/\/[^)\s]+)\)/gi, (full, url) => '](' + ' '.repeat(url.length) + ')');
}

const TRAILING_MODIFIER_LINE_RE = /^\s*(?:(?:per\s+(?:night|nt|nite|stay)|\/\s*(?:night|nt|nite|stay)|a\s+night|nightly|each\s+night)|(?:total\b|for\s+\d+\s+nights?|stay\s+total|trip\s+total|all\s+\d+\s+nights?)|(?:includes?\b|incl\.?\b|including\b|taxes?\b|tax\b|all\s+taxes?\b|with\s+taxes?\b|vat\b|excludes?\b|excl\.?\b|excluding\b|before\s+taxes?|plus\s+taxes?|\+\s*(?:taxes?|vat|US\$|CA\$|A\$|[$€£¥₹])|does\s+not\s+include|doesn't\s+include|pre[- ]?tax)|(?:off\b|back\b|cash\s*back|statement\s+credit|gift\s+card|credit\b|with\s+(?:affirm|klarna|afterpay|zip|uplift)|\/\s*mo\b|per\s+month)|(?:resort\s+fee|destination\s+fee|parking|valet|pet\s+fee|deposit|cancellation\s+fee))/i;

const LEADING_LABEL_LINE_RE = /^(?:(?:total(?:\s+(?:price|for\s+stay|for\s+\d+\s+nights?|stay|cost))?|grand\s+total|stay\s+total|room\s+subtotal|subtotal|for\s+\d+\s+nights?|\d+\s+nights?(?:,\s*\d+\s+(?:adults?|guests?))?|price\s+for\s+\d+\s+nights?)|(?:taxes?\s*(?:&|and)\s*(?:fees|charges)|estimated\s+(?:government\s+)?taxes?(?:\s*(?:&|and)\s*(?:fees|charges))?|total\s+taxes?|vat)|(?:was|originally|original\s+price|old\s+price|regular\s+price|list\s+price|now|current\s+price|from|starting\s+(?:at|from))|(?:save|you\s+save|earn|get|up\s+to|instant\s+savings?|\d+\s+(?:interest[- ]free\s+)?payments?\s+of)|(?:(?:mandatory\s+|refundable\s+|daily\s+)?(?:resort|destination|facility|amenity|property|parking|valet|self[- ]parking|pet|damage|security|incidental|cancellation|cleaning|extra\s+bed|breakfast|shuttle|wi[- ]?fi|city\s+tax|tourist\s+tax)(?:\s+(?:fee|fees|charge|charges|deposit|hold|parking))?))\s*[:\-–—]?\s*$/i;

const SITE_BANNER_PROMO_RE = /\bhotels?\s+in\s+[A-Za-z][A-Za-z\s.-]{1,28}\s+(?:from|starting\s+(?:at|from))\s*$/i;

function extractMultiLineBefore(rawBeforeBounded) {
  // Always keep current line fragment after last hard inline separator (|, •, ·, ;)
  const lines = rawBeforeBounded.split('\n');
  const curLine = stripMdInline(cutBeforeClause(lines[lines.length - 1] || ''));
  if (lines.length < 2) return curLine;

  // Check immediate non-empty line above ONLY if there is no blank line (\n\n) separating them
  const prevRaw = lines[lines.length - 2];
  if (!prevRaw || !prevRaw.trim()) return curLine;
  const prevClean = stripMdInline(cutBeforeClause(prevRaw)).trim();
  if (!prevClean || prevClean.length > 70) return curLine;

  // Only inherit the line above if it's an explicit leading label (never a previous price's trailing "per night"!)
  if (LEADING_LABEL_LINE_RE.test(prevClean) && !PER_NIGHT_RE.test(prevClean)) {
    return `${prevClean} ${curLine}`.trim();
  }
  return curLine;
}

function extractMultiLineAfter(rawAfterBounded) {
  const lines = rawAfterBounded.split('\n');
  const curLine = stripMdInline(cutAfterClause(lines[0] || ''));
  const parts = [curLine];

  // Allow peeking up to 2 consecutive non-blank continuation lines that are short trailing modifiers
  for (let k = 1; k < Math.min(lines.length, 3); k += 1) {
    const ln = lines[k];
    if (!ln || !ln.trim()) break; // stop at blank line
    const clean = stripMdInline(cutAfterClause(ln)).trim();
    if (!clean || clean.length > 85) break;
    if (/^(?:#{1,6}\s+|[-*]\s+[A-Z])/.test(ln.trim())) break; // new heading or list item
    if (TRAILING_MODIFIER_LINE_RE.test(clean)) {
      parts.push(clean);
    } else {
      break;
    }
  }
  return parts.join(' ');
}

function normalizeEntities(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;|&#160;/gi, ' ');
}

function scanTextForPrices(text, origin, pageDefaults, skipRanges = []) {
  const raw = normalizeEntities(text);
  const src = origin === 'markdown' ? maskMarkdownUrls(raw) : raw;
  if (!src) return { rooms: [], taxes: [], filteredCount: 0 };

  const matches = [];
  MONEY_SCAN_RE.lastIndex = 0;
  let m;
  while ((m = MONEY_SCAN_RE.exec(src)) !== null) {
    const start = m.index;
    const rawMatch = m[0];
    const end = start + rawMatch.length;
    if (skipRanges.length && isInRanges(start, skipRanges)) continue;

    let rawCur = '';
    let rawNum = '';
    if (m[1] && m[2]) {
      rawCur = m[1];
      rawNum = m[2];
    } else if (m[3] && m[4]) {
      rawCur = m[3];
      rawNum = m[4];
    } else if (m[5] && m[6]) {
      rawNum = m[5];
      rawCur = m[6];
    } else {
      continue;
    }

    const currency = normalizeCurrencyCode(rawCur, 'USD');
    const amount = parseLocalizedAmount(rawNum, currency);
    if (amount == null) continue;

    matches.push({ start, end, rawMatch, currency, amount });
  }

  const rooms = [];
  const taxes = [];
  let filteredCount = 0;

  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const prevEnd = i > 0 ? matches[i - 1].end : 0;
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : src.length;

    const rawBeforeFull = src.slice(Math.max(0, cur.start - 65), cur.start);
    const rawAfterFull = src.slice(cur.end, Math.min(src.length, cur.end + 75));

    // Bound by neighboring prices so adjacent prices on the same line never contaminate signals.
    const rawBeforeBounded = src.slice(Math.max(prevEnd, cur.start - 90), cur.start);
    const rawAfterBounded = src.slice(cur.end, Math.min(nextStart, cur.end + 110));

    // Check strikethrough BEFORE stripping markdown `~~`!
    const isDirectStrike = isDirectlyStruck(src, cur.start, cur.end, prevEnd, nextStart);

    const localBefore = extractMultiLineBefore(rawBeforeBounded);
    const localAfter = extractMultiLineAfter(rawAfterBounded);
    const localClause = `${localBefore} ${cur.rawMatch} ${localAfter}`;

    // Context window ~140 chars around match for Jev & debugging.
    const context = compactSpace(src.slice(Math.max(0, cur.start - 70), Math.min(src.length, cur.end + 70)));

    // 1. Check range / filter noise (e.g. "$100 - $200", "Filter: $50 to $300")
    const isRange =
      RANGE_AFTER_RE.test(stripMdInline(rawAfterFull)) ||
      RANGE_BEFORE_RE.test(stripMdInline(rawBeforeFull));
    if (isRange) {
      filteredCount += 1;
      continue;
    }

    // 2. Check strikethrough ("was", ~~$450~~, <del>$450</del>, $450 -> $320)
    const isStrike =
      isDirectStrike ||
      STRIKE_BEFORE_RE.test(localBefore) ||
      STRIKE_AFTER_RE.test(localAfter);

    // 3. Check tax-only line (e.g. "+$144 taxes and charges", "Taxes & fees: $86")
    const taxMatchBefore = TAX_BEFORE_RE.test(localBefore);
    const taxMatchAfter = TAX_AFTER_RE.test(localAfter);
    const isPlusTaxAfter = /\+\s*$/.test(localBefore) && /^\s*(?:in\s+)?(?:taxes?|vat|fees?\s*(?:&|and)\s*taxes?)/i.test(localAfter);
    const isTaxAmount = !isStrike && (taxMatchBefore || taxMatchAfter || isPlusTaxAfter);
    const isIncludedBreakdown = isTaxAmount && TAX_INCLUDED_BREAKDOWN_BEFORE_RE.test(localBefore);

    // 4. Check non-room fee noise (resort fee, parking, pet, deposit, cancellation, etc.)
    let isFeeNoise = false;
    if (!isTaxAmount) {
      const feeInBefore = FEE_BEFORE_RE.test(localBefore) && !FEE_EXEMPT_BEFORE_RE.test(localBefore);
      const feeInAfter = FEE_AFTER_RE.test(localAfter) && !/\b(?:included|waived|free)\b/i.test(localAfter);
      const feeNounInClause = FEE_DEPOSIT_RE.test(localClause) &&
        !FEE_EXEMPT_BEFORE_RE.test(localBefore) &&
        !/\b(?:includes?\s+(?:all\s+)?(?:taxes|resort|destination|amenity|facility)|free\s+(?:parking|breakfast|cancellation|wi[- ]?fi)|no\s+(?:resort|pet|booking|cancellation)\s+fee|included)\b/i.test(localClause);
      isFeeNoise = feeInBefore || feeInAfter || feeNounInClause;
    }

    // 5. Check promo / cashback / credit-card / financing / discount-delta / site-banner / unit noise
    const isPromoNoise =
      PROMO_BEFORE_RE.test(localBefore) ||
      PROMO_AFTER_RE.test(localAfter) ||
      PROMO_CLAUSE_RE.test(localClause) ||
      SITE_BANNER_PROMO_RE.test(localBefore);

    // Minimum amount threshold
    const minRoom = HIGH_UNIT_CURRENCIES.has(cur.currency) ? 50 : 15;
    const minTax = HIGH_UNIT_CURRENCIES.has(cur.currency) ? 5 : 1;

    if (isFeeNoise || isPromoNoise) {
      filteredCount += 1;
      continue;
    }

    if (isTaxAmount) {
      if (cur.amount >= minTax && !isIncludedBreakdown) {
        taxes.push({
          amount: cur.amount,
          currency: cur.currency,
          rawMatch: cur.rawMatch,
          isPerNight: PER_NIGHT_RE.test(localAfter) || PER_NIGHT_RE.test(localBefore),
          context,
          _pos: cur.start
        });
      } else {
        filteredCount += 1;
      }
      continue;
    }

    if (cur.amount < minRoom) {
      filteredCount += 1;
      continue;
    }

    // 6. Scope & tax inclusion signals (clause-local first, then multi-line addon & table-row check)
    let isTotal = TOTAL_RE.test(localBefore) || TOTAL_RE.test(localAfter);
    let isPerNight = PER_NIGHT_RE.test(localBefore) || PER_NIGHT_RE.test(localAfter);
    let inclTax = INCL_TAX_RE.test(localBefore) || INCL_TAX_RE.test(localAfter);
    let exclTax = EXCL_TAX_RE.test(localBefore) || EXCL_TAX_RE.test(localAfter);

    // Check if immediately followed by "+$X taxes and charges" on same line OR very next line (no blank line)
    const afterTwoLines = stripMdInline(
      src.slice(cur.end, Math.min(src.length, cur.end + 110)).split(/\n\s*\n/)[0]
    ).replace(/\n/g, ' ');
    if (!inclTax && FOLLOWED_BY_TAX_ADDON_RE.test(afterTwoLines)) {
      exclTax = true;
    }

    // Check same markdown table line for "3 nights" or "includes taxes" ONLY when local signals are empty
    if (!isTotal && !isPerNight) {
      const lineStart = src.lastIndexOf('\n', cur.start - 1) + 1;
      const beforeOnLine = stripMdInline(src.slice(Math.max(lineStart, prevEnd), cur.start));
      if (TOTAL_RE.test(beforeOnLine)) isTotal = true;
      else if (PER_NIGHT_RE.test(beforeOnLine)) isPerNight = true;
    }

    // Also check if an explicit stay-duration header line (e.g. "3 nights, 2 adults" or "### Room (3 nights)")
    // sits 1–2 lines above a strike+current price pair (Booking.com multi-line card style)
    if (!isTotal && !isPerNight) {
      const upLines = src.slice(Math.max(0, cur.start - 140), cur.start).split('\n');
      for (let k = upLines.length - 2; k >= Math.max(0, upLines.length - 4); k -= 1) {
        const ln = stripMdInline(upLines[k] || '').trim();
        if (!ln) break; // stop at paragraph break
        if (/\b\d+\s+nights?\b/i.test(ln) && !PER_NIGHT_RE.test(ln)) {
          isTotal = true;
          break;
        }
        // Only walk past a struck-through price line, not past another active room price
        if (/\d/.test(ln) && !/~~|<del>|was\b|original/i.test(upLines[k] || '')) break;
      }
    }

    // Conflict resolution: if both isTotal and isPerNight somehow matched, look at the closest phrase after the match
    if (isTotal && isPerNight) {
      if (TOTAL_RE.test(localAfter) && !PER_NIGHT_RE.test(localAfter)) {
        isPerNight = false;
      } else if (PER_NIGHT_RE.test(localAfter) && !TOTAL_RE.test(localAfter)) {
        isTotal = false;
      }
    }

    // Apply page-level banner defaults ONLY when local clause has no conflicting signal
    if (!inclTax && !exclTax && pageDefaults) {
      if (pageDefaults.inclTax) inclTax = true;
      else if (pageDefaults.exclTax) exclTax = true;
    }
    if (!isTotal && !isPerNight && pageDefaults) {
      if (pageDefaults.isTotal) isTotal = true;
      else if (pageDefaults.isPerNight) isPerNight = true;
    }

    rooms.push({
      amount: cur.amount,
      currency: cur.currency,
      rawMatch: cur.rawMatch,
      origin,
      context,
      signals: {
        isTotal,
        isPerNight,
        inclTax,
        exclTax,
        isStrike,
        isFeeNoise: false,
        isPromoNoise: false,
        isTaxAmount: false
      },
      _pos: cur.start
    });
  }

  return { rooms, taxes, filteredCount };
}

function prelimBasisOf(signals) {
  if (!signals) return 'unknown';
  if (signals.isTotal && signals.inclTax) return 'total_incl_tax';
  if (signals.isTotal && signals.exclTax) return 'total_excl_tax';
  if (signals.isPerNight && signals.inclTax) return 'per_night_incl_tax';
  if (signals.isPerNight && signals.exclTax) return 'per_night_excl_tax';
  if (signals.isTotal) return 'total_unknown';
  if (signals.isPerNight) return 'per_night_unknown';
  if (signals.inclTax) return 'unknown_incl_tax';
  if (signals.exclTax) return 'unknown_excl_tax';
  return 'unknown';
}

function candidateStructuralTier(c) {
  const s = c.signals || {};
  if (s.isStrike) return 0;
  if (c.origin === 'url') return 1;
  if (s.isTotal && s.inclTax) return 5;
  if (s.isPerNight && s.inclTax) return 4;
  if (s.isTotal || s.isPerNight) return 3;
  return 2;
}

function signalRichness(c) {
  let score = candidateStructuralTier(c) * 10;
  const s = c.signals || {};
  if (s.exclTax) score += 2;
  if (c.origin === 'markdown') score += 3;
  else if (c.origin === 'title' || c.origin === 'metadata') score += 1;
  score += Math.min(2, (c.context || '').length / 70);
  return score;
}

function deduplicateRoomCandidates(rawList) {
  // Step 1: dedup exact (amount, currency, prelimBasis, isStrike) keeping richest context
  const byExact = new Map();
  for (const c of rawList) {
    const key = `${round2(c.amount)}|${c.currency}|${prelimBasisOf(c.signals)}|${c.signals.isStrike ? 1 : 0}`;
    const existing = byExact.get(key);
    if (!existing) {
      byExact.set(key, c);
    } else if (signalRichness(c) > signalRichness(existing)) {
      byExact.set(key, c);
    }
  }

  // Step 2: if a non-strike candidate with same (amount, currency) exists in both
  // a rich basis (e.g. total_incl_tax) and an 'unknown' / 'url' basis, drop the weaker duplicate.
  const list = [...byExact.values()];
  const bestByAmountCur = new Map();
  for (const c of list) {
    if (c.signals.isStrike) continue;
    const k = `${round2(c.amount)}|${c.currency}`;
    const prev = bestByAmountCur.get(k);
    if (!prev || signalRichness(c) > signalRichness(prev)) {
      bestByAmountCur.set(k, c);
    }
  }

  return list.filter((c) => {
    if (c.signals.isStrike) return true;
    const b = prelimBasisOf(c.signals);
    const k = `${round2(c.amount)}|${c.currency}`;
    const best = bestByAmountCur.get(k);
    if (best && best !== c && (b === 'unknown' || c.origin === 'url')) {
      return false;
    }
    return true;
  });
}

function deduplicateTaxCandidates(rawTaxes) {
  const byKey = new Map();
  for (const t of rawTaxes) {
    const key = `${round2(t.amount)}|${t.currency}|${t.isPerNight ? 1 : 0}`;
    const prev = byKey.get(key);
    if (!prev || t.context.length > prev.context.length) {
      byKey.set(key, t);
    }
  }
  return [...byKey.values()];
}

/**
 * Extract structured & textual room-price candidates + tax-fee candidates from
 * URL query params, page metadata / JSON-LD, page title, and scraped markdown.
 */
export function extractPriceCandidates({
  url = '',
  title = '',
  markdown = '',
  metadata = null,
  source = '',
  nights = 1,
  urlPrice = null,
  urlCurrency = 'USD',
  urlPriceScope = ''
} = {}) {
  const stayNights = Math.max(1, Math.round(Number(nights) || 1));
  const rawRooms = [];
  const rawTaxes = [];
  let filteredCount = 0;

  // 1. Verified URL query price candidate
  const parsedUrlPrice = Number(urlPrice);
  if (Number.isFinite(parsedUrlPrice) && parsedUrlPrice > 0) {
    const cur = normalizeCurrencyCode(urlCurrency, 'USD');
    const minRoom = HIGH_UNIT_CURRENCIES.has(cur) ? 50 : 15;
    if (parsedUrlPrice >= minRoom) {
      const scope = String(urlPriceScope || '').toLowerCase();
      const paramHint = inferUrlParamHint(url, source);
      const isTotal = scope === 'total';
      const isPerNight = scope === 'per_night';
      const isExpediaTopDp = /top_dp/i.test(paramHint);
      rawRooms.push({
        amount: round2(parsedUrlPrice),
        currency: cur,
        rawMatch: `${cur} ${round2(parsedUrlPrice)}`,
        origin: 'url',
        context: compactSpace(`${paramHint}: ${cur} ${round2(parsedUrlPrice)} (${scope || 'unspecified scope'} for ${stayNights} ${stayNights === 1 ? 'night' : 'nights'})`),
        signals: {
          isTotal,
          isPerNight,
          inclTax: false,
          exclTax: isExpediaTopDp,
          isStrike: false,
          isFeeNoise: false,
          isPromoNoise: false,
          isTaxAmount: false
        },
        _pos: -1
      });
    }
  }

  // 2. JSON-LD / Metadata price fields
  const metaRooms = extractMetadataPrices(metadata);
  rawRooms.push(...metaRooms);

  // 3. Multi-currency regex scan over markdown + title
  const cleanMarkdown = markdown ? normalizeEntities(markdown) : '';
  const cleanTitle = title ? normalizeEntities(title) : '';
  const pageDefaults = detectPageDefaults(cleanMarkdown);
  const skipRanges = buildSectionMask(cleanMarkdown);

  if (cleanMarkdown) {
    const mdScan = scanTextForPrices(cleanMarkdown, 'markdown', pageDefaults, skipRanges);
    rawRooms.push(...mdScan.rooms);
    rawTaxes.push(...mdScan.taxes);
    filteredCount += mdScan.filteredCount;
  }

  if (cleanTitle) {
    const titleScan = scanTextForPrices(cleanTitle, 'title', pageDefaults, []);
    rawRooms.push(...titleScan.rooms);
    rawTaxes.push(...titleScan.taxes);
    filteredCount += titleScan.filteredCount;
  }

  // Deduplicate and rank candidates: non-strike structural tier first, then cheapest amount first
  // so expensive suites with long descriptions never crowd out the cheapest room!
  const dedupedRooms = deduplicateRoomCandidates(rawRooms);
  dedupedRooms.sort((a, b) => {
    const tierDiff = candidateStructuralTier(b) - candidateStructuralTier(a);
    if (tierDiff !== 0) return tierDiff;
    return a.amount - b.amount || a._pos - b._pos;
  });

  const keptRooms = dedupedRooms.slice(0, MAX_ROOM_CANDIDATES).map((c, idx) => ({
    id: `c${idx}`,
    amount: c.amount,
    currency: c.currency,
    rawMatch: c.rawMatch,
    origin: c.origin,
    context: c.context,
    signals: { ...c.signals },
    _pos: c._pos
  }));

  // Keep up to 3 tax-fee candidates (cheapest first so the cheapest room's tax is never dropped!)
  const dedupedTaxes = deduplicateTaxCandidates(rawTaxes);
  dedupedTaxes.sort((a, b) => a.amount - b.amount || a._pos - b._pos);
  const keptTaxes = dedupedTaxes.slice(0, MAX_TAX_CANDIDATES).map((t, idx) => ({
    id: `t${idx}`,
    amount: t.amount,
    currency: t.currency,
    rawMatch: t.rawMatch,
    isPerNight: Boolean(t.isPerNight),
    context: t.context,
    _pos: t._pos
  }));

  return {
    candidates: keptRooms,
    taxCandidates: keptTaxes,
    pageDefaults,
    filteredCount
  };
}

function inferCandidateBasis(candidate, nights) {
  const s = candidate.signals || {};
  const n = Math.max(1, Math.round(Number(nights) || 1));

  if (s.isTotal && !s.isPerNight) {
    return s.inclTax && !s.exclTax ? 'total_incl_tax' : 'total_excl_tax';
  }
  if (s.isPerNight && !s.isTotal) {
    return s.inclTax && !s.exclTax ? 'per_night_incl_tax' : 'per_night_excl_tax';
  }
  if (s.isTotal && s.isPerNight) {
    // Both flagged; for 1-night stay total === per_night
    if (n === 1) return s.inclTax && !s.exclTax ? 'total_incl_tax' : 'total_excl_tax';
    return 'unclear';
  }
  // Neither isTotal nor isPerNight
  if (n === 1) {
    return s.inclTax && !s.exclTax ? 'total_incl_tax' : 'total_excl_tax';
  }
  return 'unclear';
}

function findMatchingTaxCandidate(candidate, taxCandidates, basis, nights) {
  if (!basis || !basis.endsWith('_excl_tax')) return null;
  if (!Array.isArray(taxCandidates) || !taxCandidates.length) return null;

  const n = Math.max(1, Math.round(Number(nights) || 1));
  const baseStay = basis === 'per_night_excl_tax' ? candidate.amount * n : candidate.amount;
  const sameCur = taxCandidates.filter((t) => t && t.currency === candidate.currency && t.amount > 0);
  if (!sameCur.length) return null;

  // Prefer tax candidate immediately following this room price in the markdown
  const cPos = typeof candidate._pos === 'number' ? candidate._pos : -1;
  let best = null;
  let bestDist = Infinity;

  for (const t of sameCur) {
    const taxTotal = t.isPerNight ? round2(t.amount * n) : round2(t.amount);
    // Sanity bound: taxes & fees are never > 65% of room stay base
    if (!(taxTotal > 0 && taxTotal <= baseStay * 0.65)) continue;

    const tPos = typeof t._pos === 'number' ? t._pos : -1;
    if (cPos >= 0 && tPos >= 0) {
      const delta = tPos - cPos;
      // Strongly prefer tax immediately after room price (0..220 chars), allow slightly before (-40..0)
      if (delta >= -40 && delta <= 260) {
        const dist = delta >= 0 ? delta : Math.abs(delta) + 80;
        if (dist < bestDist) {
          bestDist = dist;
          best = { taxCandidate: t, taxAmount: taxTotal };
        }
      }
    }
  }

  // Fallback: if there is a single tax candidate on a single-summary page (within 420 chars)
  if (!best && sameCur.length === 1 && cPos >= 0) {
    const t = sameCur[0];
    const taxTotal = t.isPerNight ? round2(t.amount * n) : round2(t.amount);
    const tPos = typeof t._pos === 'number' ? t._pos : -1;
    if (taxTotal > 0 && taxTotal <= baseStay * 0.65 && (tPos < 0 || Math.abs(tPos - cPos) <= 450)) {
      best = { taxCandidate: t, taxAmount: taxTotal };
    }
  }

  return best;
}

/**
 * Deterministic high-precision regex scorer used when TYPESAFE_API_KEY is absent
 * or TypeSafe API is unreachable. Never guesses on ambiguous multi-night prices,
 * never picks struck-through/fee/promo prices, prefers total incl. tax for the
 * cheapest current room.
 */
export function scoreCandidatesDeterministic({
  candidates = [],
  taxCandidates = [],
  nights = 1,
  urlCurrency = ''
} = {}) {
  const n = Math.max(1, Math.round(Number(nights) || 1));
  const eligible = (candidates || []).filter(
    (c) =>
      c &&
      Number.isFinite(c.amount) &&
      c.amount > 0 &&
      c.signals &&
      !c.signals.isStrike &&
      !c.signals.isFeeNoise &&
      !c.signals.isPromoNoise &&
      !c.signals.isTaxAmount
  );

  if (!eligible.length) {
    const hasStrike = (candidates || []).some((c) => c && c.signals && c.signals.isStrike);
    return {
      accepted: false,
      reason: hasStrike ? 'only-strikethrough-prices' : 'no-eligible-candidates'
    };
  }

  // Prefer live scraped page candidates over bare URL query params when scraped page has valid room prices
  const pageCandidates = eligible.filter((c) => c.origin !== 'url');
  const pool = pageCandidates.length ? pageCandidates : eligible;

  // Determine dominant currency in the pool (if urlCurrency appears in scraped pool, prefer it)
  const curCounts = new Map();
  for (const c of pool) {
    curCounts.set(c.currency, (curCounts.get(c.currency) || 0) + 1);
  }
  let targetCurrency = pool[0].currency;
  const normUrlCur = urlCurrency ? normalizeCurrencyCode(urlCurrency, '') : '';
  if (normUrlCur && curCounts.has(normUrlCur) && curCounts.get(normUrlCur) >= 1) {
    // Only prefer urlCurrency if it has at least as many candidates or no other currency dominates heavily
    let maxCount = 0;
    let dominant = targetCurrency;
    for (const [k, cnt] of curCounts) {
      if (cnt > maxCount) {
        maxCount = cnt;
        dominant = k;
      }
    }
    targetCurrency = curCounts.get(normUrlCur) * 2 >= maxCount ? normUrlCur : dominant;
  } else {
    let maxCount = 0;
    for (const [k, cnt] of curCounts) {
      if (cnt > maxCount) {
        maxCount = cnt;
        targetCurrency = k;
      }
    }
  }

  const scored = [];
  for (const c of pool) {
    if (c.currency !== targetCurrency) continue;
    const basis = inferCandidateBasis(c, n);
    if (basis === 'unclear') continue;

    const taxMatch = findMatchingTaxCandidate(c, taxCandidates, basis, n);
    const taxAmount = taxMatch ? taxMatch.taxAmount : 0;
    const normalized = normalizeCompetitorTotal({
      amount: c.amount,
      currency: c.currency,
      basis,
      taxAmount,
      nights: n
    });
    if (!normalized) continue;

    let rank = 2;
    if (c.origin === 'url') {
      rank = 1;
    } else if (basis === 'total_incl_tax') {
      rank = 4;
    } else if (basis === 'per_night_incl_tax' || taxAmount > 0) {
      rank = 3;
    }

    scored.push({
      candidate: c,
      basis,
      taxAmount,
      taxCandidate: taxMatch ? taxMatch.taxCandidate : null,
      normalized,
      rank
    });
  }

  // If page candidates all had unclear scope on multi-night stay, fall back to URL candidate if it has explicit scope
  if (!scored.length && pageCandidates.length && eligible.length > pageCandidates.length) {
    const urlOnly = eligible.filter((c) => c.origin === 'url');
    for (const c of urlOnly) {
      const basis = inferCandidateBasis(c, n);
      if (basis === 'unclear') continue;
      const normalized = normalizeCompetitorTotal({
        amount: c.amount,
        currency: c.currency,
        basis,
        taxAmount: 0,
        nights: n
      });
      if (!normalized) continue;
      scored.push({
        candidate: c,
        basis,
        taxAmount: 0,
        taxCandidate: null,
        normalized,
        rank: 1
      });
    }
  }

  if (!scored.length) {
    return { accepted: false, reason: 'ambiguous-price-scope' };
  }

  // Pick cheapest exact (tax-included) room rate unless an un-taxed room rate is genuinely
  // a cheaper room tier (i.e. exact > cheapestAny * 1.45).
  const byTotalThenRank = (a, b) => {
    const diff = a.normalized.total - b.normalized.total;
    if (Math.abs(diff) > 1.5) return diff;
    return b.rank - a.rank;
  };

  const exactList = scored.filter((x) => x.rank >= 3).sort(byTotalThenRank);
  const allSorted = scored.slice().sort(byTotalThenRank);
  const cheapestExact = exactList[0] || null;
  const cheapestAny = allSorted[0];

  let winner = cheapestAny;
  if (cheapestExact && cheapestExact.normalized.total <= cheapestAny.normalized.total * 1.45) {
    // Also prefer total_incl_tax (rank 4) over per_night_incl_tax / excl+tax (rank 3) if within $2
    const topExact = exactList.filter((x) => x.normalized.total <= cheapestExact.normalized.total + 2);
    topExact.sort((a, b) => b.rank - a.rank || a.normalized.total - b.normalized.total);
    winner = topExact[0];
  }

  const confidence =
    winner.rank === 4 ? 0.92 :
    winner.rank === 3 ? 0.86 :
    winner.rank === 2 ? 0.74 :
    0.68;

  return {
    accepted: true,
    candidate: winner.candidate,
    basis: winner.basis,
    taxAmount: winner.taxAmount,
    taxCandidate: winner.taxCandidate,
    normalized: winner.normalized,
    confidence
  };
}

function reconcileBasisWithCandidateSignals(jevBasis, candidate, nights) {
  const n = Math.max(1, Math.round(Number(nights) || 1));
  const s = candidate.signals || {};
  let basis = VALID_BASES.has(jevBasis) ? jevBasis : 'unclear';

  if (basis === 'unclear') {
    const inferred = inferCandidateBasis(candidate, n);
    return inferred;
  }

  // Guard against parallel-question drift when chosen candidate has unambiguous local signals
  let scope = basis.startsWith('total') ? 'total' : 'per_night';
  let tax = basis.endsWith('_incl_tax') ? 'incl_tax' : 'excl_tax';

  if (s.isTotal && !s.isPerNight && scope === 'per_night') {
    scope = 'total';
  } else if (s.isPerNight && !s.isTotal && scope === 'total') {
    scope = 'per_night';
  }

  if (s.inclTax && !s.exclTax && tax === 'excl_tax') {
    tax = 'incl_tax';
  } else if (s.exclTax && !s.inclTax && tax === 'incl_tax') {
    tax = 'excl_tax';
  }

  return `${scope}_${tax}`;
}

/**
 * Call TypeSafe System One (jev-latest) with ONE parallel typed request asking:
 *   1. has_valid_room_price (noul)
 *   2. best_candidate (choice: c0..cN + none)
 *   3. price_basis (choice: total_incl_tax | total_excl_tax | per_night_incl_tax | per_night_excl_tax | unclear)
 *   4. tax_candidate (choice: none + t0..tK, included when taxCandidates is non-empty)
 *
 * Strict calibrated gate: accept ONLY if noul >= 0.65 AND best_candidate !== 'none'
 * AND best_candidate.confidence >= 0.60. Never guesses and never throws.
 */
export async function classifyPriceWithJev({
  hotelName = '',
  sourceLabel = '',
  checkin = '',
  checkout = '',
  nights = 1,
  adults = 2,
  pageTitle = '',
  candidates = [],
  taxCandidates = [],
  apiKey = '',
  fetchImpl = globalThis.fetch,
  timeoutMs = JEV_TIMEOUT_MS
} = {}) {
  const key = String(apiKey || '').trim();
  if (!key) {
    return { accepted: false, upstreamError: false, reason: 'no-api-key', ms: 0 };
  }

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { accepted: false, upstreamError: false, reason: 'no-candidates', ms: 0 };
  }

  const stayNights = Math.max(1, Math.round(Number(nights) || 1));
  const stayAdults = Math.max(1, Math.round(Number(adults) || 2));

  // Build candidate criteria map (c0..cN + none)
  const bestCriteria = {};
  for (const c of candidates) {
    const tag = c.signals && c.signals.isStrike ? ' [STRUCK-THROUGH OLD PRICE - DO NOT PICK]' : '';
    bestCriteria[c.id] = `${c.rawMatch} (${c.currency} ${c.amount}, origin=${c.origin})${tag}: ${String(c.context || '').slice(0, 120)}`;
  }
  bestCriteria.none = 'No candidate is a valid current bookable room price for this exact target hotel and stay.';

  const questions = {
    has_valid_room_price: {
      type: 'noul',
      instructions:
        'Does the state contain a real current bookable room price for this exact target hotel and stay (not a fee, deposit, promo, struck-through old price, or different hotel)?',
      criteria: {
        true: 'At least one candidate is a real current bookable room price for the target hotel.',
        false: 'No candidate is a valid current bookable room price (only fees, deposits, promos, struck-through prices, wrong hotel, or blocked page).'
      }
    },
    best_candidate: {
      type: 'choice',
      instructions:
        'Pick the exact candidate ID for the cheapest current bookable room price for this hotel. Strongly prefer a total-stay price including taxes & fees over per-night or pre-tax for the same room; never pick struck-through "was" prices, parking/resort/pet/deposit fees, taxes-only amounts, promos, or prices for another hotel.',
      criteria: bestCriteria
    },
    price_basis: {
      type: 'choice',
      instructions:
        'For the cheapest current bookable room price for this hotel (strongly preferring total-stay including taxes & fees over per-night or pre-tax), classify its exact stay scope and tax inclusion.',
      criteria: {
        total_incl_tax: 'Total stay price for all nights including taxes and fees.',
        total_excl_tax: 'Total stay price for all nights excluding/before taxes and fees.',
        per_night_incl_tax: 'Per-night room price including taxes and fees.',
        per_night_excl_tax: 'Per-night room price excluding/before taxes and fees.',
        unclear: 'Scope (total vs per-night) cannot be reliably determined.'
      }
    }
  };

  if (Array.isArray(taxCandidates) && taxCandidates.length > 0) {
    const taxCriteria = {
      none: 'Taxes are already included in the chosen room price, or no matching taxes & fees line applies.'
    };
    for (const t of taxCandidates) {
      taxCriteria[t.id] = `${t.rawMatch} (${t.currency} ${t.amount}${t.isPerNight ? ' per night' : ' total'}): ${String(t.context || '').slice(0, 120)}`;
    }
    questions.tax_candidate = {
      type: 'choice',
      instructions:
        'If the chosen cheapest bookable room price excludes taxes and fees, select the matching taxes & fees candidate ID to add to that room price; otherwise select none.',
      criteria: taxCriteria
    };
  }

  const payload = {
    model: TYPESAFE_JEV_MODEL,
    state: {
      target_hotel: String(hotelName || ''),
      source_site: String(sourceLabel || ''),
      stay: {
        checkin: String(checkin || ''),
        checkout: String(checkout || ''),
        nights: stayNights,
        adults: stayAdults
      },
      page_title: String(pageTitle || '').slice(0, 200),
      price_candidates: candidates.map((c) => ({
        id: c.id,
        amount: c.amount,
        currency: c.currency,
        raw: c.rawMatch,
        origin: c.origin,
        signals: c.signals,
        context: c.context
      })),
      tax_candidates: (taxCandidates || []).map((t) => ({
        id: t.id,
        amount: t.amount,
        currency: t.currency,
        raw: t.rawMatch,
        is_per_night: Boolean(t.isPerNight),
        context: t.context
      }))
    },
    questions
  };

  const ctl = new AbortController();
  const parsedTimeout = Number(timeoutMs);
  const budget = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.max(20, parsedTimeout) : JEV_TIMEOUT_MS;
  const started = Date.now();
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      reject(new Error('jev-timeout'));
    }, budget);
  });

  try {
    const fetchAndReadPromise = Promise.resolve(
      fetchImpl(TYPESAFE_SYSTEMONE_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload),
        signal: ctl.signal
      })
    ).then(async (res) => {
      if (!res) return { ok: false, status: 'error', data: null };
      if (!res.ok) return { ok: false, status: res.status, data: null };
      const data = await res.json().catch(() => null);
      return { ok: true, status: res.status, data };
    });
    fetchAndReadPromise.catch(() => {});

    const { ok, status, data } = await Promise.race([fetchAndReadPromise, timeoutPromise]);
    const ms = Math.max(0, Date.now() - started);

    if (!ok) {
      return {
        accepted: false,
        upstreamError: true,
        reason: `jev-http-${status}`,
        ms
      };
    }

    const answers = data && data.answers;
    if (!answers || typeof answers !== 'object') {
      return { accepted: false, upstreamError: true, reason: 'jev-malformed-response', ms };
    }

    const noulAns = answers.has_valid_room_price;
    const bestAns = answers.best_candidate;
    const basisAns = answers.price_basis;
    const taxAns = answers.tax_candidate;

    const noul = typeof (noulAns && noulAns.noul) === 'number' ? noulAns.noul : 0;
    const bestChoice = bestAns && typeof bestAns.choice === 'string' ? bestAns.choice : 'none';
    const bestConf = typeof (bestAns && bestAns.confidence) === 'number' ? bestAns.confidence : 0;

    // Strict calibrated confidence gate
    if (noul < JEV_MIN_NOUL) {
      return { accepted: false, upstreamError: false, reason: 'jev-noul-below-threshold', noul, confidence: bestConf, ms };
    }
    if (bestChoice === 'none') {
      return { accepted: false, upstreamError: false, reason: 'jev-chose-none', noul, confidence: bestConf, ms };
    }
    if (bestConf < JEV_MIN_CHOICE_CONF) {
      return { accepted: false, upstreamError: false, reason: 'jev-low-choice-confidence', noul, confidence: bestConf, ms };
    }

    const chosen = candidates.find((c) => c.id === bestChoice);
    if (!chosen) {
      return { accepted: false, upstreamError: false, reason: 'jev-unknown-candidate', noul, confidence: bestConf, ms };
    }

    // Hard safety guard: never accept struck-through, fee, promo, or tax-only candidates
    if (
      chosen.signals &&
      (chosen.signals.isStrike || chosen.signals.isFeeNoise || chosen.signals.isPromoNoise || chosen.signals.isTaxAmount)
    ) {
      return { accepted: false, upstreamError: false, reason: 'jev-rejected-noise-candidate', noul, confidence: bestConf, ms };
    }

    const rawBasis = basisAns && typeof basisAns.choice === 'string' ? basisAns.choice : 'unclear';
    const basis = reconcileBasisWithCandidateSignals(rawBasis, chosen, stayNights);
    if (basis === 'unclear') {
      return { accepted: false, upstreamError: false, reason: 'jev-unclear-basis', noul, confidence: bestConf, ms };
    }

    let taxAmount = 0;
    let taxCandidate = null;
    if (basis === 'total_excl_tax' || basis === 'per_night_excl_tax') {
      const taxChoice = taxAns && typeof taxAns.choice === 'string' ? taxAns.choice : 'none';
      const taxConf = typeof (taxAns && taxAns.confidence) === 'number' ? taxAns.confidence : 0;
      if (taxChoice !== 'none' && taxConf >= JEV_MIN_TAX_CONF && Array.isArray(taxCandidates)) {
        const tc = taxCandidates.find((t) => t.id === taxChoice);
        if (tc && tc.currency === chosen.currency && tc.amount > 0) {
          const candidateTaxTotal = tc.isPerNight ? round2(tc.amount * stayNights) : round2(tc.amount);
          const baseStay = basis === 'per_night_excl_tax' ? chosen.amount * stayNights : chosen.amount;
          if (candidateTaxTotal > 0 && candidateTaxTotal <= baseStay * 0.65) {
            taxAmount = candidateTaxTotal;
            taxCandidate = tc;
          }
        }
      }
    }

    return {
      accepted: true,
      upstreamError: false,
      candidate: chosen,
      basis,
      taxAmount,
      taxCandidate,
      noul: round4(noul),
      choiceConfidence: round4(bestConf),
      confidence: round4(Math.min(noul, bestConf)),
      ms
    };
  } catch (err) {
    return {
      accepted: false,
      upstreamError: true,
      reason: err && err.message === 'jev-timeout' ? 'jev-timeout' : 'jev-network-error',
      ms: Math.max(0, Date.now() - started)
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Normalize a classified competitor price to total stay & per-night.
 * Strictly conservative when taxes are missing: NEVER adds invented tax percentages!
 */
export function normalizeCompetitorTotal({
  amount,
  currency = 'USD',
  basis,
  taxAmount = 0,
  nights = 1
} = {}) {
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) return null;

  const n = Math.max(1, Math.round(Number(nights) || 1));
  const tax = Number(taxAmount);
  const validTax = Number.isFinite(tax) && tax > 0 ? round2(tax) : 0;
  const cur = normalizeCurrencyCode(currency, 'USD');

  if (basis === 'total_incl_tax') {
    const total = round2(amt);
    return {
      total,
      perNight: round2(total / n),
      currency: cur,
      basis,
      taxIncluded: true,
      exact: true,
      rawAmount: round2(amt),
      taxAmount: 0
    };
  }

  if (basis === 'per_night_incl_tax') {
    const perNight = round2(amt);
    const total = round2(amt * n);
    return {
      total,
      perNight,
      currency: cur,
      basis,
      taxIncluded: true,
      exact: true,
      rawAmount: round2(amt),
      taxAmount: 0
    };
  }

  if (basis === 'total_excl_tax') {
    if (validTax > 0) {
      const total = round2(amt + validTax);
      return {
        total,
        perNight: round2(total / n),
        currency: cur,
        basis,
        taxIncluded: true,
        exact: true,
        rawAmount: round2(amt),
        taxAmount: validTax
      };
    }
    const total = round2(amt);
    return {
      total,
      perNight: round2(total / n),
      currency: cur,
      basis,
      taxIncluded: false,
      exact: false,
      rawAmount: round2(amt),
      taxAmount: 0
    };
  }

  if (basis === 'per_night_excl_tax') {
    if (validTax > 0) {
      const total = round2(amt * n + validTax);
      return {
        total,
        perNight: round2(total / n),
        currency: cur,
        basis,
        taxIncluded: true,
        exact: true,
        rawAmount: round2(amt),
        taxAmount: validTax
      };
    }
    const perNight = round2(amt);
    const total = round2(amt * n);
    return {
      total,
      perNight,
      currency: cur,
      basis,
      taxIncluded: false,
      exact: false,
      rawAmount: round2(amt),
      taxAmount: 0
    };
  }

  return null;
}

/**
 * 100% exact, penny-consistent, zero-fake-savings math engine.
 *
 * Priority 1: Verified competitor price (matching currency, within [0.25x, 3.5x] sanity bounds).
 *   - If competitor.total > ourTotal + 1 → verified_competitor savings.
 *   - If competitor.total <= ourTotal + 1 → live_rate (NEVER falls back to ourSsp!).
 * Priority 2: Verified LiteAPI SSP on the exact same winning rate plan (ONLY when no verified competitor exists).
 *   - If ourSsp > ourTotal * 1.02 && (ourSsp - ourTotal) >= 2 → verified_public savings.
 * Priority 3: live_rate (ZERO fake discounts!).
 */
export function computeExactSavings({
  ourTotal,
  ourCurrency = 'USD',
  ourSsp = null,
  ourBeforeTax = null,
  nights = 1,
  competitor = null,
  sourceLabel = ''
} = {}) {
  const rawOur = Number(ourTotal);
  if (!Number.isFinite(rawOur) || rawOur <= 0) return null;

  const finalTotal = round2(rawOur);
  const cur = String(ourCurrency || 'USD').trim().toUpperCase() || 'USD';
  const n = Math.max(1, Math.round(Number(nights) || 1));
  const label = String(sourceLabel || '').trim() || 'the hotel site';

  // Validate competitor price (exact currency match + sanity bounds [0.25x, 3.5x])
  let validCompTotal = null;
  let compTaxIncluded = true;
  if (competitor && typeof competitor === 'object') {
    const compTot = Number(competitor.total);
    const compCur = String(competitor.currency || '').trim().toUpperCase();
    if (
      Number.isFinite(compTot) &&
      compTot > 0 &&
      compCur === cur &&
      compTot >= finalTotal * 0.25 &&
      compTot <= finalTotal * 3.5
    ) {
      validCompTotal = round2(compTot);
      compTaxIncluded = competitor.taxIncluded !== false;
    }
  }

  // Priority 1: Verified Competitor
  if (validCompTotal !== null) {
    if (validCompTotal > finalTotal + 1) {
      const savedTotal = round2(validCompTotal - finalTotal);
      const savedPerNight = round2(savedTotal / n);
      const pctOff = Math.round((savedTotal / validCompTotal) * 100);
      return {
        mode: 'verified_competitor',
        publicTotal: validCompTotal,
        finalTotal,
        savedTotal,
        savedPerNight,
        pctOff,
        currency: cur,
        nights: n,
        taxNote: compTaxIncluded ? '' : 'before competitor taxes',
        comparedTo: label
      };
    }
    // Competitor is equal or cheaper — NEVER fall back to ourSsp and fabricate savings!
    return {
      mode: 'live_rate',
      publicTotal: null,
      finalTotal,
      savedTotal: 0,
      savedPerNight: 0,
      pctOff: 0,
      currency: cur,
      nights: n,
      competitorTotal: validCompTotal,
      comparedTo: label
    };
  }

  // Priority 2: Verified LiteAPI SSP on same winning rate plan (ONLY when no verified competitor exists)
  const sspNum = Number(ourSsp);
  if (Number.isFinite(sspNum) && sspNum > finalTotal * 1.02 && (sspNum - finalTotal) >= 2) {
    const publicTotal = round2(sspNum);
    const savedTotal = round2(publicTotal - finalTotal);
    const savedPerNight = round2(savedTotal / n);
    const pctOff = Math.round((savedTotal / publicTotal) * 100);
    return {
      mode: 'verified_public',
      publicTotal,
      finalTotal,
      savedTotal,
      savedPerNight,
      pctOff,
      currency: cur,
      nights: n,
      taxNote: '',
      comparedTo: 'standard public retail rates'
    };
  }

  // Priority 3: No verified savings — ZERO fake discounts!
  return {
    mode: 'live_rate',
    publicTotal: null,
    finalTotal,
    savedTotal: 0,
    savedPerNight: 0,
    pctOff: 0,
    currency: cur,
    nights: n
  };
}
