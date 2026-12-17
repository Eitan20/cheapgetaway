// Modular OTA, metasearch, luxury collection, hotel brand, booking-engine,
// non-hotel classifier, date decoder, and competitor price extractor.
// Imported by api/import-url.js (no direct network calls).

export const SOURCE_LABELS = {
  // Major OTAs & Expedia Group
  booking: 'Booking.com',
  expedia: 'Expedia',
  hotels: 'Hotels.com',
  agoda: 'Agoda',
  trip: 'Trip.com',
  priceline: 'Priceline',
  orbitz: 'Orbitz',
  travelocity: 'Travelocity',
  cheaptickets: 'CheapTickets',
  ebookers: 'ebookers',
  wotif: 'Wotif',
  lastminute: 'lastminute.com',
  hotwire: 'Hotwire',
  vrbo: 'Vrbo',
  airbnb: 'Airbnb',
  // Metasearch
  google: 'Google Hotels',
  kayak: 'Kayak',
  momondo: 'momondo',
  hotelscombined: 'HotelsCombined',
  cheapflights: 'Cheapflights',
  swoodoo: 'SWOODOO',
  checkfelix: 'checkfelix',
  tripadvisor: 'Tripadvisor',
  trivago: 'trivago',
  skyscanner: 'Skyscanner',
  // Regional & Specialty OTAs
  vio: 'Vio.com',
  super: 'Super.com',
  hostelworld: 'Hostelworld',
  hrs: 'HRS',
  logitravel: 'Logitravel',
  destinia: 'Destinia',
  edreams: 'eDreams',
  opodo: 'Opodo',
  cheapoair: 'CheapOair',
  hopper: 'Hopper',
  klook: 'Klook',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo',
  cleartrip: 'Cleartrip',
  despegar: 'Despegar',
  traveloka: 'Traveloka',
  tiket: 'tiket.com',
  zenhotels: 'ZenHotels',
  ostrovok: 'Ostrovok',
  jalan: 'Jalan',
  rakuten: 'Rakuten Travel',
  // Luxury & Curated Collections
  tablethotels: 'Tablet Hotels',
  mrandmrssmith: 'Mr & Mrs Smith',
  luxuryescapes: 'Luxury Escapes',
  secretescapes: 'Secret Escapes',
  virtuoso: 'Virtuoso',
  slh: 'Small Luxury Hotels',
  lhw: 'Leading Hotels of the World',
  preferredhotels: 'Preferred Hotels',
  relaischateaux: 'Relais & Châteaux',
  splendia: 'Splendia',
  kiwicollection: 'Kiwi Collection',
  // Hotel Brands
  marriott: 'Marriott',
  hilton: 'Hilton',
  hyatt: 'Hyatt',
  ihg: 'IHG',
  accor: 'Accor',
  fourseasons: 'Four Seasons',
  ritzcarlton: 'The Ritz-Carlton',
  wyndham: 'Wyndham',
  choicehotels: 'Choice Hotels',
  bestwestern: 'Best Western',
  radisson: 'Radisson Hotels',
  melia: 'Meliá',
  'nh-hotels': 'NH Hotels',
  barcelo: 'Barceló',
  riu: 'RIU Hotels',
  iberostar: 'Iberostar',
  kempinski: 'Kempinski',
  rosewood: 'Rosewood',
  mandarinoriental: 'Mandarin Oriental',
  peninsula: 'The Peninsula',
  'shangri-la': 'Shangri-La',
  langham: 'The Langham',
  belmond: 'Belmond',
  aman: 'Aman',
  sixsenses: 'Six Senses',
  omni: 'Omni Hotels',
  loews: 'Loews Hotels',
  sonesta: 'Sonesta',
  citizenm: 'citizenM',
  edition: 'EDITION',
  '1hotels': '1 Hotels',
  acehotel: 'Ace Hotel',
  thehoxton: 'The Hoxton',
  sonder: 'Sonder',
  brand: 'the hotel site',
  'booking-engine': 'the booking site',
  boutique: 'the hotel site',
  'non-hotel': 'this website'
};

// Obvious non-hotel / non-travel websites so we fail fast without wasting LiteAPI calls.
export const NON_HOTEL_DOMAINS = new Set([
  'youtube.com', 'youtu.be', 'instagram.com', 'tiktok.com', 'reddit.com',
  'twitter.com', 'x.com', 'facebook.com', 'fb.com', 'messenger.com',
  'whatsapp.com', 'snapchat.com', 'pinterest.com', 'linkedin.com', 'tumblr.com',
  'discord.com', 'discord.gg', 'twitch.tv', 'vimeo.com', 'threads.net',
  'bsky.app', 'telegram.org', 't.me', 'quora.com',
  'wikipedia.org', 'wikimedia.org', 'wiktionary.org',
  'nytimes.com', 'washingtonpost.com', 'wsj.com', 'cnn.com', 'bbc.com', 'bbc.co.uk',
  'theguardian.com', 'reuters.com', 'bloomberg.com', 'forbes.com', 'espn.com', 'espn.co.uk',
  'foxnews.com', 'nbcnews.com', 'cnbc.com', 'techcrunch.com', 'theverge.com',
  'netflix.com', 'hulu.com', 'disneyplus.com', 'max.com', 'spotify.com',
  'soundcloud.com', 'imdb.com', 'rottentomatoes.com', 'medium.com', 'substack.com',
  'amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.ca', 'amazon.fr', 'amazon.co.jp',
  'amazon.es', 'amazon.it', 'amazon.com.au', 'amzn.to',
  'ebay.com', 'ebay.co.uk', 'ebay.de', 'etsy.com', 'walmart.com', 'target.com', 'bestbuy.com',
  'costco.com', 'homedepot.com', 'ikea.com', 'nike.com', 'adidas.com',
  'alibaba.com', 'aliexpress.com', 'shopify.com',
  'github.com', 'gitlab.com', 'stackoverflow.com', 'npmjs.com',
  'apple.com', 'microsoft.com', 'zoom.us', 'slack.com', 'notion.so', 'figma.com',
  'canva.com', 'dropbox.com', 'paypal.com', 'stripe.com', 'salesforce.com',
  'cloudflare.com', 'vercel.com', 'netlify.com', 'heroku.com', 'atlassian.com', 'linear.app',
  'openai.com', 'chatgpt.com', 'anthropic.com', 'claude.ai',
  'craigslist.org', 'zillow.com', 'realtor.com', 'redfin.com', 'yelp.com', 'yelp.co.uk',
  'weather.com', 'accuweather.com',
  'indeed.com', 'glassdoor.com', 'uber.com', 'lyft.com', 'doordash.com', 'grubhub.com',
  // Airlines (not hotel booking pages)
  'delta.com', 'united.com', 'aa.com', 'southwest.com', 'jetblue.com', 'alaskaair.com',
  'spirit.com', 'flyfrontier.com', 'britishairways.com', 'lufthansa.com', 'airfrance.com',
  'airfrance.fr', 'klm.com', 'emirates.com', 'qatarairways.com', 'singaporeair.com',
  'ryanair.com', 'easyjet.com', 'aircanada.com', 'qantas.com', 'virginaustralia.com'
]);

const NON_HOTEL_HOST_PATTERNS = [
  /(^|\.)(amazon|ebay|espn|yelp|bbc|airfrance|wikipedia|netflix|spotify|pinterest)\./i
];

const NON_HOTEL_GOOGLE_SUBDOMAINS = new Set([
  'docs', 'drive', 'mail', 'calendar', 'meet', 'sheets', 'slides',
  'photos', 'play', 'news', 'translate', 'scholar', 'books', 'finance', 'cloud', 'ads', 'analytics'
]);

const GOOGLE_LODGING_QUERY_RE = /\b(hotel|hotels|resort|resorts|inn|suites|hostel|motel|lodge|palace|marriott|hilton|hyatt|ritz|four seasons|sheraton|westin|fairmont|sofitel|kempinski|intercontinental|holiday inn|crowne plaza|radisson|novotel|ibis|accor|wyndham|best western|waldorf|conrad|st\.?\s*regis|peninsula|mandarin oriental|shangri-la|rosewood|belmond|aman|claridge|savoy)\b/i;

const US_CA_AU_STATE_CODES = new Set([
  'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'de', 'fl', 'ga', 'hi', 'id', 'il', 'in', 'ia', 'ks', 'ky', 'la', 'me', 'md',
  'ma', 'mi', 'mn', 'ms', 'mo', 'mt', 'ne', 'nv', 'nh', 'nj', 'nm', 'ny', 'nc', 'nd', 'oh', 'ok', 'or', 'pa', 'ri', 'sc',
  'sd', 'tn', 'tx', 'ut', 'vt', 'va', 'wa', 'wv', 'wi', 'wy', 'dc',
  'on', 'qc', 'bc', 'ab', 'mb', 'sk', 'ns', 'nb', 'nl', 'pe',
  'nsw', 'vic', 'qld', 'wa', 'sa', 'tas', 'act', 'nt'
]);

const CCTLD_TO_COUNTRY = {
  uk: 'GB', gb: 'GB', fr: 'FR', de: 'DE', it: 'IT', es: 'ES', nl: 'NL', at: 'AT', ch: 'CH',
  pt: 'PT', ie: 'IE', be: 'BE', se: 'SE', no: 'NO', dk: 'DK', fi: 'FI', gr: 'GR', cz: 'CZ',
  hu: 'HU', pl: 'PL', tr: 'TR', jp: 'JP', au: 'AU', nz: 'NZ', ca: 'CA', mx: 'MX', br: 'BR',
  sg: 'SG', hk: 'HK', th: 'TH', ae: 'AE', in: 'IN', za: 'ZA', kr: 'KR', id: 'ID', my: 'MY',
  ph: 'PH', ma: 'MA', is: 'IS', hr: 'HR', il: 'IL', ar: 'AR', cl: 'CL', pe: 'PE', cr: 'CR',
  do: 'DO', vn: 'VN', tw: 'TW', cn: 'CN', eg: 'EG', ro: 'RO', bg: 'BG', si: 'SI', sk: 'SK',
  lu: 'LU', mt: 'MT', cy: 'CY', ee: 'EE', lv: 'LV', lt: 'LT', rs: 'RS'
};

export const IHG_BRANDS = {
  intercontinental: 'InterContinental',
  kimptonhotels: 'Kimpton',
  kimpton: 'Kimpton',
  holidayinn: 'Holiday Inn',
  holidayinnexpress: 'Holiday Inn Express',
  hiexpress: 'Holiday Inn Express',
  holidayinnclub: 'Holiday Inn Club Vacations',
  holidayinnresorts: 'Holiday Inn Resort',
  crowneplaza: 'Crowne Plaza',
  hotelindigo: 'Hotel Indigo',
  sixsenses: 'Six Senses',
  regent: 'Regent',
  voco: 'voco',
  staybridge: 'Staybridge Suites',
  candlewood: 'Candlewood Suites',
  evenhotels: 'EVEN Hotel',
  avidhotels: 'avid hotel',
  atwellsuites: 'Atwell Suites',
  vignettecollection: 'Vignette Collection',
  garner: 'Garner Hotel',
  hualuxe: 'HUALUXE',
  iberostar: 'Iberostar'
};

// Compound location slugs Four Seasons, Hyatt subdomains, and Shangri-La write without hyphens.
const COMPOUND_LOCATIONS = {
  newyork: 'New York',
  newyorkdowntown: 'New York Downtown',
  losangeles: 'Los Angeles',
  beverlyhills: 'Beverly Hills',
  beverlywilshire: 'Beverly Wilshire',
  sanfrancisco: 'San Francisco',
  lasvegas: 'Las Vegas',
  neworleans: 'New Orleans',
  frenchquarter: 'French Quarter',
  palmbeach: 'Palm Beach',
  santabarbara: 'Santa Barbara',
  jacksonhole: 'Jackson Hole',
  hongkong: 'Hong Kong',
  borabora: 'Bora Bora',
  puntamita: 'Punta Mita',
  chiangmai: 'Chiang Mai',
  kohsamui: 'Koh Samui',
  goldentriangle: 'Golden Triangle',
  loscabos: 'Los Cabos',
  mexicocity: 'Mexico City',
  buenosaires: 'Buenos Aires',
  costarica: 'Costa Rica',
  stlouis: 'St. Louis',
  sandiego: 'San Diego',
  siliconvalley: 'Silicon Valley',
  westlakevillage: 'Westlake Village',
  fortlauderdale: 'Fort Lauderdale',
  southbeach: 'South Beach',
  miamibeach: 'Miami Beach',
  abudhabi: 'Abu Dhabi',
  kualalumpur: 'Kuala Lumpur',
  kotakinabalu: 'Kota Kinabalu',
  batuferringhi: 'Batu Ferringhi',
  sharmelsheikh: 'Sharm El Sheikh',
  capferrat: 'Cap-Ferrat',
  saintjeancapferrat: 'Saint-Jean-Cap-Ferrat',
  megève: 'Megeve',
  saintjean: 'Saint-Jean',
  amalficoast: 'Amalfi Coast',
  lakecomo: 'Lake Como',
  centralpark: 'Central Park',
  timessquare: 'Times Square',
  westend: 'West End',
  parklane: 'Park Lane',
  tenTrinity: 'Ten Trinity Square',
  tentrinity: 'Ten Trinity Square',
  georgev: 'George V Paris',
  sanantonio: 'San Antonio',
  keywest: 'Key West',
  saltlakecity: 'Salt Lake City',
  kansascity: 'Kansas City',
  elpaso: 'El Paso',
  santafe: 'Santa Fe',
  palmsprings: 'Palm Springs',
  ranchomirage: 'Rancho Mirage',
  longbeach: 'Long Beach',
  newportbeach: 'Newport Beach',
  hochiminh: 'Ho Chi Minh City',
  siemreap: 'Siem Reap',
  phnompenh: 'Phnom Penh',
  taormina: 'Taormina',
  hoian: 'Hoi An',
  stpetersburg: 'St. Petersburg',
  cittadicastello: 'Citta di Castello',
  shatin: 'Sha Tin'
};

// Expanded Priceline city ids (the P… segment) seen on public pages.
export const PRICELINE_CITY = {
  '3000007436': 'Topeka', '3000007174': 'Kansas City', '3000007194': 'Lawrence',
  '3000004819': 'Sioux City', '3000014119': 'Omaha', '3000001349': 'Phoenix',
  '3000005381': 'Chicago', '3000005929': 'North Chicago', '3000002573': 'Denver',
  '3000018569': 'Denver', '3000002795': 'Westminster', '3000023414': 'Seattle',
  '3000008602': 'Boston', '3000008568': 'Allston', '3000003349': 'Orlando',
  '3000096129': 'Celebration', '3000015123': 'Las Vegas', '3000015284': 'Las Vegas',
  '3000096159': 'Paradise', '3000003496': 'Atlanta', '3000020854': 'Atlanta',
  '3000097481': 'East Point', '3000016152': 'New York', '3000015470': 'Brooklyn',
  '3000003311': 'Miami', '3000017745': 'Miami', '3000090052': 'Miami Beach',
  '3000001331': 'Miami', '3000090293': 'North Miami Beach', '3000090615': 'Miami Gardens',
  '3000002244': 'San Francisco', '3000002333': 'South San Francisco',
  '3000035825': 'London', '3000033081': 'London', '5000437895': 'London', '5000436232': 'London',
  '3000020633': 'Nashville', '3000006672': 'Nashville', '3000020364': 'Brentwood',
  '3000002145': 'Los Angeles', '3000002243': 'San Diego', '3000021242': 'Austin',
  '3000021393': 'Dallas', '3000021622': 'Houston', '3000008052': 'New Orleans',
  '3000003084': 'Washington', '3000019264': 'Philadelphia', '3000004628': 'Honolulu',
  '3000035821': 'Paris', '3000035827': 'Rome', '3000035823': 'Barcelona',
  '3000035820': 'Amsterdam', '3000035822': 'Berlin', '3000035826': 'Madrid',
  '3000035828': 'Tokyo', '3000035824': 'Dubai', '3000035829': 'Sydney',
  '3000035830': 'Toronto', '3000035831': 'Cancun', '5000463463': 'Marrakech'
};

export function safeDecode(value) {
  const s = String(value || '');
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function cleanDomain(hostname) {
  return String(hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
}

export function isNonHotelHost(hostname, pathname = '', search = '') {
  const h = cleanDomain(hostname);
  if (!h) return false;
  if (NON_HOTEL_DOMAINS.has(h)) return true;
  if (NON_HOTEL_HOST_PATTERNS.some((re) => re.test(h))) return true;
  // Subdomain match (e.g. m.youtube.com, en.wikipedia.org, old.reddit.com)
  const parts = h.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (NON_HOTEL_DOMAINS.has(parent)) return true;
  }
  // Google non-travel subdomains (docs.google.com, mail.google.com, etc.)
  const gMatch = h.match(/^([a-z0-9-]+)\.google\./);
  if (gMatch && NON_HOTEL_GOOGLE_SUBDOMAINS.has(gMatch[1])) return true;
  // Generic Google web search (google.com/search?q=weather+today) without hotel intent
  if (/(^|\.)google\./.test(h) && /^\/search(?:\/|$)/i.test(pathname || '')) {
    const qs = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    const q = (qs.get('q') || '').trim();
    if (!q || !GOOGLE_LODGING_QUERY_RE.test(q)) return true;
  }
  // Note: cheapgetaway.com itself with nothing wrapped is not a hotel site
  if (h === 'cheapgetaway.com') return true;
  return false;
}

export function ccTldCountry(hostname) {
  const h = cleanDomain(hostname);
  const labels = h.split('.').filter(Boolean);
  if (labels.length < 2) return '';
  const last = labels[labels.length - 1];
  return CCTLD_TO_COUNTRY[last] || '';
}

export function sourceFromHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  // Expedia Group
  if (/(^|\.)expedia\./.test(h)) return 'expedia';
  if (/(^|\.)hotels\.com$/.test(h) || /(^|\.)hoteles\.com$/.test(h) || /(^|\.)hoteis\.com$/.test(h)) return 'hotels';
  if (/(^|\.)orbitz\./.test(h)) return 'orbitz';
  if (/(^|\.)travelocity\./.test(h)) return 'travelocity';
  if (/(^|\.)cheaptickets\./.test(h)) return 'cheaptickets';
  if (/(^|\.)ebookers\./.test(h)) return 'ebookers';
  if (/(^|\.)wotif\./.test(h)) return 'wotif';
  if (/(^|\.)lastminute\.com\.au$/.test(h)) return 'lastminute';
  if (/(^|\.)(vrbo|stayz|abritel|fewo-direkt)\./.test(h)) return 'vrbo';

  // Booking Holdings & Kayak family
  if (/(^|\.)booking\.com$/.test(h)) return 'booking';
  if (/(^|\.)priceline\.com$/.test(h)) return 'priceline';
  if (/(^|\.)agoda\./.test(h)) return 'agoda';
  if (/(^|\.)kayak\./.test(h)) return 'kayak';
  if (/(^|\.)momondo\./.test(h)) return 'momondo';
  if (/(^|\.)hotelscombined\./.test(h)) return 'hotelscombined';
  if (/(^|\.)cheapflights\./.test(h)) return 'cheapflights';
  if (/(^|\.)swoodoo\./.test(h)) return 'swoodoo';
  if (/(^|\.)checkfelix\./.test(h)) return 'checkfelix';

  // Trip.com / Ctrip / Google / Tripadvisor / Trivago / Skyscanner
  if (/(^|\.)trip\.com$/.test(h) || /(^|\.)ctrip\.com$/.test(h)) return 'trip';
  if (/(^|\.)google\./.test(h)) return 'google';
  if (/(^|\.)tripadvisor\./.test(h)) return 'tripadvisor';
  if (/(^|\.)trivago\./.test(h)) return 'trivago';
  if (/(^|\.)skyscanner\./.test(h)) return 'skyscanner';

  // More OTAs & Metasearch
  if (/(^|\.)hotwire\.com$/.test(h)) return 'hotwire';
  if (/(^|\.)vio\.com$/.test(h)) return 'vio';
  if (/(^|\.)super\.com$/.test(h) || /(^|\.)snaptravel\.com$/.test(h)) return 'super';
  if (/(^|\.)hostelworld\.com$/.test(h)) return 'hostelworld';
  if (/(^|\.)lastminute\./.test(h)) return 'lastminute';
  if (/(^|\.)hrs\./.test(h) || /(^|\.)hotel\.de$/.test(h)) return 'hrs';
  if (/(^|\.)logitravel\./.test(h)) return 'logitravel';
  if (/(^|\.)destinia\./.test(h)) return 'destinia';
  if (/(^|\.)edreams\./.test(h)) return 'edreams';
  if (/(^|\.)opodo\./.test(h)) return 'opodo';
  if (/(^|\.)cheapoair\.com$/.test(h)) return 'cheapoair';
  if (/(^|\.)hopper\.com$/.test(h)) return 'hopper';
  if (/(^|\.)klook\.com$/.test(h)) return 'klook';
  if (/(^|\.)makemytrip\.com$/.test(h)) return 'makemytrip';
  if (/(^|\.)goibibo\.com$/.test(h)) return 'goibibo';
  if (/(^|\.)cleartrip\.com$/.test(h)) return 'cleartrip';
  if (/(^|\.)despegar\./.test(h) || /(^|\.)decolar\.com$/.test(h)) return 'despegar';
  if (/(^|\.)traveloka\.com$/.test(h)) return 'traveloka';
  if (/(^|\.)tiket\.com$/.test(h)) return 'tiket';
  if (/(^|\.)zenhotels\.com$/.test(h) || /(^|\.)ratehawk\.com$/.test(h)) return 'zenhotels';
  if (/(^|\.)ostrovok\.ru$/.test(h)) return 'ostrovok';
  if (/(^|\.)jalan\.net$/.test(h)) return 'jalan';
  if (/(^|\.)travel\.rakuten\./.test(h)) return 'rakuten';
  if (/(^|\.)airbnb\./.test(h)) return 'airbnb';

  // Luxury / Curated Collections
  if (/(^|\.)tablethotels\.com$/.test(h)) return 'tablethotels';
  if (/(^|\.)mrandmrssmith\.com$/.test(h)) return 'mrandmrssmith';
  if (/(^|\.)luxuryescapes\.com$/.test(h)) return 'luxuryescapes';
  if (/(^|\.)secretescapes\.com$/.test(h)) return 'secretescapes';
  if (/(^|\.)virtuoso\.com$/.test(h)) return 'virtuoso';
  if (/(^|\.)slh\.com$/.test(h)) return 'slh';
  if (/(^|\.)lhw\.com$/.test(h)) return 'lhw';
  if (/(^|\.)preferredhotels\.com$/.test(h)) return 'preferredhotels';
  if (/(^|\.)relaischateaux\.com$/.test(h)) return 'relaischateaux';
  if (/(^|\.)splendia\.com$/.test(h)) return 'splendia';
  if (/(^|\.)kiwicollection\.com$/.test(h)) return 'kiwicollection';

  // Direct Hotel Brand Sites
  if (/(^|\.)marriott\./.test(h)) return 'marriott';
  if (/(^|\.)ritzcarlton\.com$/.test(h)) return 'ritzcarlton';
  if (/(^|\.)hilton\./.test(h) || /(^|\.)hiltonhotels\./.test(h)) return 'hilton';
  if (/(^|\.)hyatt\./.test(h)) return 'hyatt';
  if (/(^|\.)ihg\./.test(h) || /(^|\.)ihgplc\./.test(h)) return 'ihg';
  if (/(^|\.)(accor|fairmont|sofitel|raffles|banyantree|pullmanhotels|novotel|mercure|ibis|mgallery|swissotel|movenpick)\./.test(h)) return 'accor';
  if (/(^|\.)fourseasons\.com$/.test(h)) return 'fourseasons';
  if (/(^|\.)wyndhamhotels\.com$/.test(h)) return 'wyndham';
  if (/(^|\.)choicehotels\.com$/.test(h)) return 'choicehotels';
  if (/(^|\.)bestwestern\./.test(h)) return 'bestwestern';
  if (/(^|\.)radissonhotels\.com$/.test(h)) return 'radisson';
  if (/(^|\.)melia\.com$/.test(h)) return 'melia';
  if (/(^|\.)nh-hotels\./.test(h)) return 'nh-hotels';
  if (/(^|\.)barcelo\.com$/.test(h)) return 'barcelo';
  if (/(^|\.)riu\.com$/.test(h)) return 'riu';
  if (/(^|\.)iberostar\.com$/.test(h)) return 'iberostar';
  if (/(^|\.)kempinski\.com$/.test(h)) return 'kempinski';
  if (/(^|\.)rosewoodhotels\.com$/.test(h)) return 'rosewood';
  if (/(^|\.)mandarinoriental\.com$/.test(h)) return 'mandarinoriental';
  if (/(^|\.)peninsula\.com$/.test(h)) return 'peninsula';
  if (/(^|\.)shangri-la\.com$/.test(h)) return 'shangri-la';
  if (/(^|\.)(?:the)?langhamhotels\.com$/.test(h)) return 'langham';
  if (/(^|\.)belmond\.com$/.test(h)) return 'belmond';
  if (/(^|\.)aman\.com$/.test(h)) return 'aman';
  if (/(^|\.)sixsenses\.com$/.test(h)) return 'sixsenses';
  if (/(^|\.)omnihotels\.com$/.test(h)) return 'omni';
  if (/(^|\.)loewshotels\.com$/.test(h)) return 'loews';
  if (/(^|\.)sonesta\.com$/.test(h)) return 'sonesta';
  if (/(^|\.)citizenm\.com$/.test(h)) return 'citizenm';
  if (/(^|\.)editionhotels\.com$/.test(h)) return 'edition';
  if (/(^|\.)1hotels\.com$/.test(h)) return '1hotels';
  if (/(^|\.)acehotel\.com$/.test(h)) return 'acehotel';
  if (/(^|\.)thehoxton\.com$/.test(h)) return 'thehoxton';
  if (/(^|\.)sonder\.com$/.test(h)) return 'sonder';

  // Independent Hotel Booking Engines
  if (/(^|\.)(synxis|direct-book|siteminder|book-directonline|thebookingbutton|cloudbeds|mews|travelclick|simplebooking|book-secure|d-edge|roiback|mirai)\./.test(h)) {
    return 'booking-engine';
  }

  return 'boutique';
}

// Parse URL query parameters, also handling semicolon-delimited params used by
// Booking.com (`checkin=2026-05-01;checkout=2026-05-03;sr_pri_blocks=...`).
export function parseQueryParams(parsed) {
  const raw = (parsed && parsed.search ? parsed.search : '').replace(/^\?/, '');
  if (!raw.includes(';')) return parsed.searchParams;
  const normalized = raw.replace(/;(?=[a-zA-Z0-9_.-]+=)/g, '&');
  return new URLSearchParams(normalized);
}

export function normalizeDate(value) {
  if (!value) return '';
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isValidIsoDate(s) ? s : '';
  if (/^\d{8}$/.test(s)) {
    // Disambiguate YYYYMMDD vs MMDDYYYY (MakeMyTrip uses MMDDYYYY like 05122026)
    const first4 = parseInt(s.slice(0, 4), 10);
    if (first4 >= 1990 && first4 <= 2100) {
      const iso = s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
      return isValidIsoDate(iso) ? iso : '';
    }
    const last4 = parseInt(s.slice(4, 8), 10);
    if (last4 >= 1990 && last4 <= 2100) {
      const iso = s.slice(4, 8) + '-' + s.slice(0, 2) + '-' + s.slice(2, 4);
      return isValidIsoDate(iso) ? iso : '';
    }
    return '';
  }
  const isoish = s.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/);
  if (isoish) {
    const iso = isoish[1] + '-' + isoish[2].padStart(2, '0') + '-' + isoish[3].padStart(2, '0');
    return isValidIsoDate(iso) ? iso : '';
  }
  const dmyDot = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (dmyDot) {
    // DD.MM.YYYY (ZenHotels / European style)
    const d = parseInt(dmyDot[1], 10);
    const m = parseInt(dmyDot[2], 10);
    const iso = m <= 12
      ? dmyDot[3] + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
      : dmyDot[3] + '-' + String(d).padStart(2, '0') + '-' + String(m).padStart(2, '0');
    return isValidIsoDate(iso) ? iso : '';
  }
  const mdY = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (mdY) {
    const a = parseInt(mdY[1], 10);
    const b = parseInt(mdY[2], 10);
    // MM/DD/YYYY default; if first > 12, treat as DD/MM/YYYY
    const iso = a > 12 && b <= 12
      ? mdY[3] + '-' + String(b).padStart(2, '0') + '-' + String(a).padStart(2, '0')
      : mdY[3] + '-' + String(a).padStart(2, '0') + '-' + String(b).padStart(2, '0');
    return isValidIsoDate(iso) ? iso : '';
  }
  return '';
}

function isValidIsoDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function addDays(isoDate, days) {
  const n = parseInt(days, 10);
  if (!isoDate || !Number.isFinite(n) || n <= 0 || n > 90) return '';
  const ms = Date.parse(isoDate + 'T00:00:00Z');
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + n * 86400000).toISOString().slice(0, 10);
}

export function computeNights(checkin, checkout) {
  if (!checkin || !checkout) return null;
  const a = Date.parse(checkin + 'T00:00:00Z');
  const b = Date.parse(checkout + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const diff = Math.round((b - a) / 86400000);
  return diff > 0 && diff <= 365 ? diff : null;
}

function ihgDate(dayStr, myStr) {
  const d = parseInt(dayStr || '', 10);
  const my = String(myStr || '').trim();
  if (!Number.isFinite(d) || d < 1 || d > 31 || !/^\d{6}$/.test(my)) return '';
  const rawMonth = parseInt(my.slice(0, 2), 10);
  const year = my.slice(2, 6);
  // IHG uses 0-indexed months (00=Jan .. 11=Dec); tolerate 12 as Dec defensively.
  const month = rawMonth >= 0 && rawMonth <= 11 ? rawMonth + 1 : (rawMonth === 12 ? 12 : 0);
  if (!month) return '';
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : '';
}

export function extractDates(parsed, qs, source) {
  const inKeys = [
    'chkin', 'checkin', 'check-in', 'checkIn', 'check_in', 'q-check-in',
    'checkinDate', 'checkInDate', 'startDate', 'start_date', 'arrival', 'arrivalDate',
    'arrive', 'date_from', 'fromDate', 'dateIn', 'DateIn', 'd1', 'ci', 'from', 'in',
    'checkin_year_month_monthday'
  ];
  const outKeys = [
    'chkout', 'checkout', 'check-out', 'checkOut', 'check_out', 'q-check-out',
    'checkoutDate', 'checkOutDate', 'endDate', 'end_date', 'departure', 'departureDate',
    'depart', 'date_to', 'toDate', 'dateOut', 'DateOut', 'd2', 'co', 'to', 'out',
    'checkout_year_month_monthday'
  ];
  let checkin = '';
  let checkout = '';
  for (const key of inKeys) {
    checkin = normalizeDate(qs.get(key) || '');
    if (checkin) break;
  }
  for (const key of outKeys) {
    checkout = normalizeDate(qs.get(key) || '');
    if (checkout) break;
  }

  // Booking.com split year/month/monthday params
  if (!checkin && qs.get('checkin_year') && qs.get('checkin_month') && qs.get('checkin_monthday')) {
    checkin = normalizeDate(`${qs.get('checkin_year')}-${qs.get('checkin_month')}-${qs.get('checkin_monthday')}`);
  }
  if (!checkout && qs.get('checkout_year') && qs.get('checkout_month') && qs.get('checkout_monthday')) {
    checkout = normalizeDate(`${qs.get('checkout_year')}-${qs.get('checkout_month')}-${qs.get('checkout_monthday')}`);
  }

  // IHG split qCiD/qCiMy + qCoD/qCoMy
  if (!checkin && qs.get('qCiD') && qs.get('qCiMy')) {
    checkin = ihgDate(qs.get('qCiD'), qs.get('qCiMy'));
  }
  if (!checkout && qs.get('qCoD') && qs.get('qCoMy')) {
    checkout = ihgDate(qs.get('qCoD'), qs.get('qCoMy'));
  }

  // Agoda `los` (length of stay) or Accor/generic `nights`
  if (checkin && !checkout) {
    const los = qs.get('los') || qs.get('nights') || qs.get('numNights');
    if (los) checkout = addDays(checkin, los);
  }

  // Trivago `dr=YYYYMMDD-YYYYMMDD` or `search=...;dr-YYYYMMDD-YYYYMMDD`
  if (!checkin || !checkout) {
    const drRaw = qs.get('dr') || '';
    const searchRaw = qs.get('search') || '';
    const drMatch = (drRaw + ';' + searchRaw).match(/dr[-=]?(\d{8})[-_](\d{8})/i)
      || drRaw.match(/^(\d{4}-\d{2}-\d{2})[-_](\d{4}-\d{2}-\d{2})$/);
    if (drMatch) {
      if (!checkin) checkin = normalizeDate(drMatch[1]);
      if (!checkout) checkout = normalizeDate(drMatch[2]);
    }
  }

  // Combined `dates=` param (ZenHotels DD.MM.YYYY-DD.MM.YYYY, Google YYYY-MM-DD_YYYY-MM-DD)
  if (!checkin || !checkout) {
    const combined = qs.get('dates') || '';
    const cMatch = combined.match(/^(\d{4}-\d{2}-\d{2})[_~,-](\d{4}-\d{2}-\d{2})$/)
      || combined.match(/^(\d{2}\.\d{2}\.\d{4})[-_](\d{2}\.\d{2}\.\d{4})$/);
    if (cMatch) {
      if (!checkin) checkin = normalizeDate(cMatch[1]);
      if (!checkout) checkout = normalizeDate(cMatch[2]);
    }
  }

  // Google Hotels encoded `ts` / `qs` base64url protobuf carrying YYYY-MM-DD dates
  if (source === 'google' && (!checkin || !checkout)) {
    for (const k of ['ts', 'qs']) {
      const val = qs.get(k) || '';
      if (!val) continue;
      let haystack = val;
      if (/^[A-Za-z0-9_-]{12,}$/.test(val)) {
        try {
          haystack += ' ' + Buffer.from(val.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('latin1');
        } catch { /* ignore */ }
      }
      const found = haystack.match(/\b(20\d{2}-\d{2}-\d{2})\b/g);
      if (found && found.length >= 2) {
        if (!checkin) checkin = normalizeDate(found[0]);
        if (!checkout) checkout = normalizeDate(found[1]);
        break;
      }
    }
  }

  // Path-embedded dates (Kayak /2026-05-07/2026-05-14, Priceline /from/20260507/to/20260514)
  const path = safeDecode(parsed.pathname || '');
  if (!checkin || !checkout) {
    const pathDates = path.match(/(\d{4}-\d{2}-\d{2})/g);
    if (pathDates && pathDates.length >= 2) {
      if (!checkin) checkin = normalizeDate(pathDates[0]);
      if (!checkout) checkout = normalizeDate(pathDates[1]);
    }
    const compact = path.match(/\/from\/(\d{8})\/to\/(\d{8})/i);
    if (compact) {
      if (!checkin) checkin = normalizeDate(compact[1]);
      if (!checkout) checkout = normalizeDate(compact[2]);
    }
  }

  const nights = computeNights(checkin, checkout);
  return { checkin, checkout, nights };
}

export function extractAdults(qs, pathname, source) {
  let total = 0;
  for (const [key, value] of qs.entries()) {
    if (/^rm\d+$/i.test(key)) {
      const match = String(value).match(/a(\d+)/i);
      if (match) total += parseInt(match[1], 10);
    }
  }
  if (total > 0) return total;

  // Booking `room1=A,A` (count 'A' tokens)
  const room1 = qs.get('room1');
  if (room1 && /^A(?:,A)*$/i.test(room1)) {
    const count = room1.split(',').filter((x) => /^A$/i.test(x)).length;
    if (count > 0 && !qs.get('group_adults') && !qs.get('req_adults')) return count;
  }

  const keys = [
    'adults', 'adult', 'group_adults', 'req_adults', 'q-room-0-adults',
    'num_adults', 'numAdults', 'adultCount', 'adults_count', 'qAdlt',
    'guests', 'guestCount', 'compositions'
  ];
  for (const key of keys) {
    const raw = qs.get(key) || '';
    if (!raw) continue;
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0 && n <= 20) return n;
  }

  // Trivago `search=...;rc-1-2` (rooms-adults)
  if (source === 'trivago') {
    const s = qs.get('search') || '';
    const rc = s.match(/rc-\d+-(\d+)/i);
    if (rc) {
      const n = parseInt(rc[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 20) return n;
    }
  }

  // MakeMyTrip `roomStayQualifier=2e0e` (2 adults, 0 children)
  const rsq = qs.get('roomStayQualifier') || '';
  if (rsq) {
    const m = rsq.match(/^(\d+)e/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n <= 20) return n;
    }
  }

  const p = String(pathname || '');
  const pathMatch = p.match(/\/(\d+)\s*(?:adults?|guests?)/i);
  if (pathMatch) {
    const n = parseInt(pathMatch[1], 10);
    if (Number.isFinite(n) && n > 0 && n <= 20) return n;
  }

  return 2;
}

function parsePriceNumber(value) {
  if (value == null || value === '') return null;
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseCompetitorPrice(qs, source) {
  const currency = (
    qs.get('top_cur') ||
    qs.get('selected_currency') ||
    qs.get('currency') ||
    qs.get('currencyCode') ||
    qs.get('cur') ||
    qs.get('curr') ||
    'USD'
  ).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'USD';

  // Booking.com `sr_pri_blocks=219025201_0_2_0_0__154142` (minor units / cents)
  const srPri = qs.get('sr_pri_blocks') || '';
  if (source === 'booking' && srPri) {
    const blocks = srPri.split(',').map((b) => b.trim()).filter(Boolean);
    const highlighted = (qs.get('highlighted_blocks') || qs.get('matching_block_id') || '').split(',')[0].trim();
    const chosen = (highlighted && blocks.find((b) => b.startsWith(highlighted + '__'))) || blocks[0] || '';
    const m = chosen.match(/__(\d+(?:\.\d+)?)$/);
    if (m) {
      const rawStr = m[1];
      const rawNum = Number(rawStr);
      if (Number.isFinite(rawNum) && rawNum > 0) {
        // Booking encodes sr_pri_blocks integers in hundredths (minor units: 8000 -> 80.00, 154142 -> 1541.42)
        const amount = rawStr.includes('.') ? rawNum : Math.round(rawNum) / 100;
        if (amount >= 5 && amount < 1_000_000) {
          const pt = (qs.get('sb_price_type') || qs.get('type') || '').toLowerCase();
          const scope = /night/.test(pt) ? 'per_night' : 'total';
          return { price: amount, currency, scope };
        }
      }
    }
  }

  // Expedia Group `top_dp` (display nightly price), `ratePlanPrice` / `totalPrice`
  const topDp = parsePriceNumber(qs.get('top_dp') || qs.get('top_price'));
  if (topDp != null && topDp >= 5) {
    const pt = (qs.get('price_type') || qs.get('priceType') || '').toLowerCase();
    const scope = pt === 'total' ? 'total' : 'per_night';
    return { price: topDp, currency, scope };
  }

  const totalP = parsePriceNumber(qs.get('totalPrice') || qs.get('ratePlanPrice'));
  if (totalP != null && totalP >= 5) {
    return { price: totalP, currency, scope: 'total' };
  }

  // Generic / Agoda `price`, `displayPrice`, `priceToShow`
  // Note: ignore Agoda's `finalPriceView=1` / `2` boolean display mode flag!
  const genericP = parsePriceNumber(qs.get('price') || qs.get('displayPrice') || qs.get('priceToShow'));
  if (genericP != null && genericP >= 5) {
    const scope = qs.get('finalPriceView') === '2' ? 'total' : 'per_night';
    return { price: genericP, currency, scope };
  }

  return { price: null, currency, scope: '' };
}

// Navigation / non-hotel subpage path segments that boutique hotel sites use.
const GENERIC_PATH_SKIP = new Set([
  'en', 'us', 'uk', 'gb', 'fr', 'de', 'es', 'it', 'nl', 'pt', 'jp', 'ja', 'zh', 'ko', 'ru', 'ar', 'sv', 'da', 'no', 'fi', 'pl', 'tr', 'th', 'vi', 'id',
  'en-us', 'en-gb', 'en-ca', 'en-au', 'fr-fr', 'de-de', 'es-es', 'it-it', 'pt-br', 'ja-jp', 'zh-cn', 'zh-tw', 'ko-kr',
  'en_us', 'en_gb', 'fr_fr', 'de_de', 'es_es', 'it_it',
  'hotel', 'hotels', 'book', 'booking', 'bookings', 'rooms', 'room', 'rooms-and-suites', 'rooms-suites', 'suites',
  'reservations', 'reservation', 'reserve', 'stay', 'stays', 'offers', 'specials', 'special-offers', 'packages', 'deals',
  'availability', 'search', 'travel', 'shop', 'properties', 'property', 'accommodation', 'accommodations',
  'index', 'index.cfm', 'home', 'welcome', 'www', 'html', 'pages', 'page', 'overview', 'detail', 'details', 'hoteldetail', 'info', 'information',
  'dining', 'dine', 'dine-with-us', 'restaurant', 'restaurants', 'bar', 'bars', 'food-and-drink',
  'spa', 'wellness', 'spa-wellness', 'spa-and-wellness', 'fitness', 'pool', 'gym',
  'gallery', 'photos', 'images', 'media', 'press', 'news', 'blog', 'journal', 'magazine',
  'contact', 'contact-us', 'location', 'map', 'directions', 'getting-here',
  'about', 'about-us', 'our-story', 'history', 'the-hotel', 'our-hotel', 'amenities', 'facilities', 'services',
  'experiences', 'activities', 'things-to-do', 'explore', 'discover', 'neighborhood', 'neighbourhood',
  'weddings', 'meetings', 'events', 'meetings-and-events', 'conferences', 'celebrations',
  'rates', 'book-now', 'gift-cards', 'vouchers', 'gifts', 'membership', 'loyalty', 'rewards',
  'careers', 'jobs', 'faq', 'faqs', 'help', 'support', 'privacy', 'privacy-policy', 'terms', 'terms-of-use',
  'sitemap', 'accessibility', 'sustainability', 'covid', 'safety', 'groups', 'business', 'corporate',
  'bed-and-breakfasts', 'hostels', 'guesthouses', 'apartments',
  'landingpage', 'english', 'deutsch', 'francais', 'italiano', 'espanol',
  'zh-hant', 'zh-hans', 'zh-hk', 'zh-sg',
  'chambres-suites', 'chambres', 'zimmer', 'habitaciones', 'camere', 'microsite', 'index.do'
]);

const HOTEL_DOMAIN_WORDS = /(hotel|hotels|resort|resorts|inn|inns|suites|suite|lodge|palace|plaza|ritz|manor|villa|villas|house|hostel|motel|chateau|grand|savoy|claridge|dorchester|connaught|berkeley|crillon|meurice|costes|negresco|carlyle|mercer|bowery|marmont|bellagio|venetian|wynn|caesars|sacher|adlon|hassler|danieli|gritti|cipriani|lutetia|bristol|peninsula|mandarin|fairmont|sofitel|raffles|kempinski|rosewood|belmond|aman|waldorf|conrad|marriott|hilton|hyatt|sheraton|westin|intercontinental|stregis|langham|shangri|okura|imperial)/i;

const NOT_BRAND_CODES = new Set([
  'hotel', 'grand', 'royal', 'plaza', 'villa', 'palace', 'paris', 'tokyo', 'miami', 'dubai',
  'osaka', 'milan', 'china', 'japan', 'spain', 'italy', 'india', 'hilton', 'hyatt', 'marriott',
  'ritz', 'westin', 'sheraton', 'fairmont', 'sofitel', 'raffles', 'double', 'hampton', 'embassy',
  'conrad', 'curio', 'canopy', 'moxy', 'aloft', 'delta', 'accor', 'novotel', 'mercure', 'north',
  'south', 'beach', 'ocean', 'river', 'park', 'urban', 'central', 'luxury', 'resort', 'suites'
]);

function cleanBrandCode(slug) {
  // Strip Marriott/Ritz 5-char MARSHA (`nycmq-`, `rc100-`), Hilton 7-char CTYHOCN (`nycmhhh-`), Hyatt 5-char (`nycph-`).
  const s = String(slug || '');
  const m = s.match(/^([a-z]{2}\d{3,4}|[a-z]{3}[a-z0-9]{2,4})-(?=[a-z])/i);
  if (m && !NOT_BRAND_CODES.has(m[1].toLowerCase())) {
    return s.slice(m[0].length);
  }
  return s;
}

function stripTrailingState(citySlug, cc) {
  if (!citySlug) return '';
  if (cc !== 'US' && cc !== 'CA' && cc !== 'AU') return citySlug;
  const m = citySlug.match(/^(.+)-([a-z]{2,3})$/i);
  if (m && US_CA_AU_STATE_CODES.has(m[2].toLowerCase())) return m[1];
  return citySlug;
}

function expandCompoundLocation(slug, h) {
  const key = String(slug || '').toLowerCase().replace(/[^a-z]/g, '');
  if (COMPOUND_LOCATIONS[key]) return COMPOUND_LOCATIONS[key];
  const spaced = String(slug || '').replace(/[-_]+/g, ' ').trim();
  if (h.isKnownCity(spaced)) return h.titleCase(spaced);
  if (!/[-_\s]/.test(slug) && slug.length > 7) {
    const seg = h.segmentWords(slug);
    const hasCore = h.isCoreSegWord ? seg.some((w) => w.length >= 3 && h.isCoreSegWord(w)) : true;
    if (seg.length > 1 && hasCore && seg.every((w) => w.length >= 3)) return h.titleCase(seg.join(' '));
  }
  return h.titleCase(spaced);
}

function prependBrand(brandName, rawName, h) {
  const name = String(rawName || '').trim();
  if (!name) return '';
  const bn = h.normKey(brandName);
  const nn = h.normKey(name);
  if (nn.includes(bn)) return name;
  return `${brandName} ${name}`.replace(/\s+/g, ' ').trim();
}

function firstMeaningfulSegments(pathname) {
  return safeDecode(pathname || '')
    .split('/')
    .map((s) => s.replace(/\.(?:html?|php|aspx?|shtml|jsp|cfm)$/i, '').trim())
    .filter((s) => s && !/^[a-z]{2}(?:[-_][a-z]{2})?$/i.test(s));
}

// ---------------------------------------------------------------------------
// Site-specific parsers
// ---------------------------------------------------------------------------

function parseExpediaGroup(parsed, qs, source, h) {
  const decoded = safeDecode(parsed.pathname || '');

  // Destination guide pages: /London-Hotels.d2114.Travel-Guide-Hotels
  const guideMatch = decoded.match(/\/([^/]+?)-(?:Hotels|Hoteles|Hoteis|Hotel)\.d\d+\.Travel-Guide/i);
  if (guideMatch) {
    const cityName = h.titleCase(guideMatch[1].replace(/-/g, ' '));
    return {
      hotelName: '',
      cityName,
      countryCode: h.countryFromCity(cityName) || h.countryFromName(cityName),
      hotelId: '',
      isDestination: true
    };
  }

  // Destination search pages
  if (/\/(?:Hotel-Search|Hotel-Suche|Recherche-Hotel|Buscar-Hoteles|Ricerca-Hotel|Hoteis-Pesquisa|search)(?:\/|$)/i.test(decoded)) {
    const dest = h.parseDestination(qs.get('destination') || qs.get('dest') || qs.get('q') || '');
    if (dest.cityName) {
      return {
        hotelName: '',
        cityName: dest.cityName,
        countryCode: dest.countryCode || h.countryFromCity(dest.cityName),
        hotelId: '',
        isDestination: true
      };
    }
  }

  // Hotels.com / Hoteles.com / Hoteis.com `/hoNNNN/slug`
  const hoMatch = decoded.match(/\/ho(\d+)(?:\/([^/?#]+))?/i);
  if (hoMatch) {
    if (!hoMatch[2]) return { ...h.emptyHotel(), hotelId: hoMatch[1] };
    const loc = h.parseLocationSlug(hoMatch[2]);
    return { ...loc, hotelId: hoMatch[1], urlCountryStrong: Boolean(loc.countryCode) };
  }

  // Expedia `.hNNNN.Hotel-Information` (and localized equivalents like `.Hotel-Beschreibung`, `.Informacion-Hotel`)
  const infoMatch = decoded.match(/\/([^/]+)\.h(\d+)(?:\.[a-zA-Z0-9-]+)?(?:\/|$)/i);
  if (infoMatch) {
    const slug = infoMatch[1];
    const hotelId = infoMatch[2];
    // Split ONLY on the first `-Hotels-` separator so `Chicago-Hotels-Nobu-Hotel-Chicago`
    // keeps `Nobu-Hotel-Chicago` intact instead of corrupting `-Hotel-` into `-Hotels-`!
    const firstSep = slug.match(/^(.+?)-(?:Hotels|Hoteles|Hoteis|Hotel)-(.+)$/i);
    let cityFromSlug = '';
    let hotelSlug = slug;
    if (firstSep) {
      cityFromSlug = firstSep[1].replace(/-/g, ' ').trim();
      hotelSlug = firstSep[2];
    }
    let parts = hotelSlug.split('-').filter(Boolean);
    if (cityFromSlug && parts.length >= 2) {
      const cityKey = cityFromSlug.toLowerCase();
      const last = (parts[parts.length - 1] || '').toLowerCase();
      if (last === cityKey) {
        const stripped = parts.slice(0, -1).join(' ').trim();
        // Do not strip city when what remains would be a bare chain brand ("Shangri La" + "Singapore").
        if (!h.isWeakHotelStub(stripped)) {
          parts = parts.slice(0, -1);
        }
      }
    }
    const hotelName = parts.join(' ').replace(/\s+/g, ' ').trim();
    const dest = h.parseDestination(qs.get('destination') || qs.get('dest') || '');
    const cityName = dest.cityName || cityFromSlug;
    const countryCode = dest.countryCode || h.countryFromCity(cityName);
    return {
      hotelName,
      cityName,
      countryCode,
      hotelId: qs.get('selected') || hotelId,
      urlCountryStrong: Boolean(dest.countryCode)
    };
  }

  // Vrbo / Stayz / Abritel / FeWo-direkt vacation rentals
  if (source === 'vrbo') {
    const dest = h.parseDestination(qs.get('destination') || qs.get('dest') || qs.get('q') || '');
    const pMatch = decoded.match(/\/(?:p|unit|vacation-rentals\/)?([^/?#]+)/i);
    if (dest.cityName) {
      return {
        hotelName: '',
        cityName: dest.cityName,
        countryCode: dest.countryCode || h.countryFromCity(dest.cityName),
        hotelId: '',
        isDestination: true,
        isVacationRental: true
      };
    }
    // /vacation-rentals/usa/florida/miami
    const vrLoc = decoded.match(/\/vacation-rentals\/(.+)/i);
    if (vrLoc) {
      const segs = vrLoc[1].split('/').filter(Boolean);
      const city = h.titleCase((segs[segs.length - 1] || '').replace(/-/g, ' '));
      if (city && h.isKnownCity(city)) {
        return { hotelName: '', cityName: city, countryCode: h.countryFromCity(city), hotelId: '', isDestination: true, isVacationRental: true };
      }
    }
    return { ...h.emptyHotel(), hotelId: (pMatch && /^\d+$/.test(pMatch[1]) ? pMatch[1] : ''), isVacationRental: true };
  }

  const idOnly = decoded.match(/\.h(\d+)/i);
  if (idOnly) return { ...h.emptyHotel(), hotelId: idOnly[1] };

  if (source === 'hotels') return h.emptyHotel();
  const dest = h.parseDestination(qs.get('destination') || qs.get('dest') || '');
  if (dest.cityName) {
    return { hotelName: '', cityName: dest.cityName, countryCode: dest.countryCode || h.countryFromCity(dest.cityName), hotelId: '', isDestination: true };
  }
  return h.emptyHotel();
}

function parseBooking(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');

  // Destination search: /searchresults.html?ss=Paris
  if (/\/searchresults(?:\.[a-z]{2}(?:-[a-z]{2})?)?\.html?/i.test(decoded)) {
    const ss = (qs.get('ss') || '').trim();
    const destType = (qs.get('dest_type') || '').toLowerCase();
    if (ss) {
      if (destType === 'hotel') {
        const dest = h.parseDestination(ss);
        return {
          hotelName: dest.cityName || ss,
          cityName: '',
          countryCode: dest.countryCode || '',
          hotelId: ''
        };
      }
      const dest = h.parseDestination(ss);
      return {
        hotelName: '',
        cityName: dest.cityName || ss,
        countryCode: dest.countryCode || h.countryFromCity(dest.cityName || ss),
        hotelId: '',
        isDestination: true
      };
    }
    return h.emptyHotel();
  }

  // City / region directory pages: /city/fr/paris.en-gb.html
  const cityDir = decoded.match(/\/(?:city|region)\/([a-z]{2})\/([^/?#]+)/i);
  if (cityDir) {
    const cc = cityDir[1].toUpperCase();
    const slug = cityDir[2].replace(/\.html?$/i, '').replace(/\.[a-z]{2}(?:-[a-z]{2})?$/i, '');
    return {
      hotelName: '',
      cityName: h.titleCase(slug.replace(/[-_]+/g, ' ')),
      countryCode: cc,
      hotelId: '',
      isDestination: true,
      urlCountryStrong: true
    };
  }

  const match = decoded.match(/\/hotel\/([a-z]{2})\/([^/?#]+)/i);
  if (!match) return h.hotelFromGenericPath(parsed.pathname);
  const countryCode = match[1].toUpperCase();
  let slug = match[2]
    .replace(/\.html?$/i, '')
    .replace(/\.[a-z]{2}(?:-[a-z]{2})?$/i, '')
    .replace(/-39-s(?=-|$)/g, 's')
    .replace(/-amp-/g, '-')
    .replace(/(\D)\d+$/g, '$1');
  slug = slug
    .replace(/\binter-continental\b/g, 'intercontinental')
    .replace(/\bac-hotel\b/g, 'ac-hotel')
    .replace(/\bac-(?=[a-z])/g, 'ac-');
  if (!/[-_]/.test(slug)) slug = h.splitBookingSlug(slug, countryCode);
  const loc = h.parseLocationSlug(slug, countryCode);
  const stub = h.normKey(loc.hotelName);
  if (loc.cityName && h.isWeakHotelStub(loc.hotelName) && !stub.includes(h.normKey(loc.cityName))) {
    let name;
    if (stub.length <= 1) {
      name = /^[dlo]$/i.test(stub)
        ? h.titleCase(stub + h.normKey(loc.cityName).replace(/ /g, ''))
        : h.titleCase(stub + ' ' + h.normKey(loc.cityName));
    } else {
      name = h.titleCase(stub + ' ' + h.normKey(loc.cityName));
    }
    return { hotelName: name, cityName: loc.cityName, countryCode, hotelId: '', urlCountryStrong: true };
  }
  if (!loc.hotelName) {
    return {
      hotelName: h.titleCase(slug.replace(/-/g, ' ')) + (slug.length <= 2 ? ' Hotel' : ''),
      cityName: '',
      countryCode,
      hotelId: '',
      urlCountryStrong: true
    };
  }
  if (h.normKey(loc.hotelName).replace(/ /g, '').length <= 2) loc.hotelName += ' Hotel';
  if (!loc.cityName && !/[ -]/.test(h.normKey(loc.hotelName)) && h.cityCc(h.normKey(loc.hotelName)) && h.cityCc(h.normKey(loc.hotelName)) !== countryCode) {
    return { hotelName: h.titleCase(loc.hotelName) + ' Hotel', cityName: '', countryCode, hotelId: '', urlCountryStrong: true };
  }
  return { ...loc, countryCode, hotelId: '', urlCountryStrong: true };
}

function parseAgoda(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // City destination page: /city/paris-fr.html
  const cityDir = decoded.match(/\/city\/([^/?#]+)/i);
  if (cityDir) {
    const cityPart = cityDir[1].replace(/\.html?$/i, '');
    const cm = cityPart.match(/^(.+)-([a-z]{2})$/i);
    const cc = cm ? cm[2].toUpperCase() : '';
    const citySlug = stripTrailingState(cm ? cm[1] : cityPart, cc);
    const cityName = h.titleCase(citySlug.replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: cc || h.countryFromCity(cityName), hotelId: '', isDestination: true, urlCountryStrong: Boolean(cc) };
  }
  // Property page: /[locale/]slug/hotel/city[-state]-cc.html
  const match = decoded.match(/\/([^/]+)\/hotel\/([^/?#]+)/i);
  if (!match) {
    const qCity = qs.get('city') || qs.get('textToSearch') || '';
    if (qCity && !/^\d+$/.test(qCity)) {
      const dest = h.parseDestination(qCity);
      return { hotelName: '', cityName: dest.cityName, countryCode: dest.countryCode || h.countryFromCity(dest.cityName), hotelId: '', isDestination: true };
    }
    return h.hotelFromGenericPath(parsed.pathname);
  }
  const cityPart = match[2].replace(/\.html?$/i, '');
  const cityMatch = cityPart.match(/^(.+)-([a-z]{2})$/i);
  const countryCode = cityMatch ? cityMatch[2].toUpperCase() : '';
  const cleanCitySlug = stripTrailingState(cityMatch ? cityMatch[1] : cityPart, countryCode);
  const cityName = h.titleCase(cleanCitySlug.replace(/-/g, ' '));
  const loc = h.parseLocationSlug(match[1].replace(/-h\d+$/i, '').replace(/_\d+$/, ''), countryCode);
  return {
    hotelName: loc.hotelName,
    cityName: cityName || loc.cityName,
    countryCode: countryCode || loc.countryCode || h.countryFromCity(cityName),
    hotelId: (match[1].match(/-h(\d+)$/i) || [])[1] || '',
    urlCountryStrong: Boolean(countryCode)
  };
}

function parseTripCom(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // /hotels/new-york-hotel-detail-123456/the-plaza/
  const detail = decoded.match(/\/hotels\/([a-z0-9-]+?)-hotel-detail-(\d+)(?:\/([^/?#]+))?/i);
  if (detail) {
    const cityName = h.titleCase(detail[1].replace(/-/g, ' '));
    const hotelId = detail[2];
    const slug = detail[3] || '';
    const countryCode = h.countryFromCity(cityName);
    if (slug) {
      const loc = h.parseLocationSlug(slug, countryCode);
      return {
        hotelName: loc.hotelName || h.titleCase(slug.replace(/-/g, ' ')),
        cityName: cityName || loc.cityName,
        countryCode: countryCode || loc.countryCode,
        hotelId
      };
    }
    return { hotelName: '', cityName, countryCode, hotelId };
  }
  // /hotels/paris-hotels-list-192/
  const list = decoded.match(/\/hotels\/([a-z0-9-]+?)-hotels(?:-list)?(?:-\d+)?(?:\/|$)/i);
  if (list) {
    const cityName = h.titleCase(list[1].replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }
  // /hotels/detail?hotelId=...&hotelName=...
  const qHotel = (qs.get('hotelName') || '').trim();
  const qCity = (qs.get('cityName') || '').trim();
  if (qHotel || qCity) {
    return {
      hotelName: qHotel,
      cityName: qCity,
      countryCode: h.countryFromCity(qCity),
      hotelId: qs.get('hotelId') || '',
      isDestination: !qHotel && Boolean(qCity)
    };
  }
  return { ...h.emptyHotel(), hotelId: qs.get('hotelId') || '' };
}

function parseKayakFamily(parsed, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // /Tokyo-Hotels-Park-Hyatt-Tokyo.12345.ksp
  const ksp = decoded.match(/\/([^/]+?)-Hotels-([^/]+?)\.\d+\.ksp/i);
  if (ksp) {
    const cityName = ksp[1].replace(/-/g, ' ');
    return { hotelName: ksp[2].replace(/-/g, ' '), cityName, countryCode: h.countryFromCity(cityName), hotelId: '' };
  }
  // Momondo / Cheapflights: /hotels/{city}/{Hotel-Name}.mhd{id}.ksp or /hotels/{city}/{Hotel-Name}.{id}.ksp
  const twoSegKsp = decoded.match(/\/hotels\/([^/]+)\/([^/?#]+?)\.(?:[a-z]{2,4})?(\d+)\.ksp/i);
  if (twoSegKsp) {
    const cityName = h.titleCase(twoSegKsp[1].replace(/[-_]+/g, ' '));
    const cc = h.countryFromCity(cityName);
    const hotelName = twoSegKsp[2].replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    return { hotelName, cityName, countryCode: cc, hotelId: twoSegKsp[3] };
  }
  // HotelsCombined /Hotel/The_Ritz_London.htm
  const hc = decoded.match(/\/Hotel\/([^/?#]+?)\.html?$/i);
  if (hc) {
    const loc = h.parseLocationSlug(hc[1]);
    return { ...loc, hotelId: '' };
  }
  const match = decoded.match(/\/hotels\/([^/]+)/i);
  if (!match) return h.emptyHotel();
  const raw = match[1];
  const idMatch = raw.match(/-h(\d+)/i);
  const hasPlaceId = /-p(\d+)/i.test(raw);
  const isCityOnlyToken = /-c\d+(?:$|\/)/i.test(raw) && !idMatch && !hasPlaceId;
  const token = raw.replace(/-(?:c|p|h)\d+(?:-.*)?$/i, '');
  const parts = token.split(',').map((s) => s.replace(/-/g, ' ').trim()).filter(Boolean);
  let countryCode = '';
  let cityName = '';
  let hotelName = '';
  if (isCityOnlyToken) {
    if (parts.length >= 2) {
      countryCode = h.countryFromName(parts[parts.length - 1]);
      cityName = countryCode ? parts[0] : parts.join(', ');
    } else {
      cityName = parts[0] || '';
    }
    return { hotelName: '', cityName, countryCode: countryCode || h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }
  if (parts.length >= 2) {
    countryCode = h.countryFromName(parts[parts.length - 1]);
    if (countryCode) {
      cityName = parts[parts.length - 2];
      hotelName = parts.slice(0, -2).join(' ');
    } else {
      cityName = parts[parts.length - 1];
      hotelName = parts.slice(0, -1).join(' ');
      countryCode = h.countryFromCity(cityName);
    }
  } else {
    hotelName = parts[0] || '';
  }
  return { hotelName, cityName, countryCode: countryCode || h.countryFromCity(cityName), hotelId: idMatch ? idMatch[1] : '' };
}

function parseTripadvisor(parsed, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // Destination page: Hotels-g60763-New_York_City_New_York-Hotels.html
  const destMatch = decoded.match(/Hotels-g\d+-(.+?)-Hotels(?:\.html)?$/i);
  if (destMatch) {
    const locBits = destMatch[1].replace(/^(?:oa\d+-)+/i, '').split('_').filter(Boolean);
    for (let n = Math.min(4, locBits.length); n >= 1; n -= 1) {
      const city = locBits.slice(0, n).join(' ');
      if (h.isKnownCity(city)) {
        const tail = locBits.slice(n);
        let cc = '';
        for (let k = 0; k < tail.length && !cc; k += 1) cc = h.countryFromName(tail.slice(k).join(' '));
        return { hotelName: '', cityName: city, countryCode: cc || h.countryFromCity(city), hotelId: '', isDestination: true };
      }
    }
    const cityName = locBits.join(' ');
    return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }

  const isVr = /VacationRentalReview-/i.test(decoded);
  const match = decoded.match(/(?:Hotel_Review|VacationRentalReview)-[^-]+-[^-]+-Reviews-(.+?)(?:\.html)?$/i);
  if (!match) return h.emptyHotel();
  const parts = match[1].replace(/^(?:or\d+-)+/i, '').split('-');
  if (parts.length >= 2) {
    const locBits = parts[parts.length - 1].split('_').filter(Boolean);
    const hotelName = parts.slice(0, -1).join(' ').replace(/_/g, ' ').trim();
    for (let n = Math.min(4, locBits.length); n >= 1; n -= 1) {
      const city = locBits.slice(0, n).join(' ');
      if (h.isKnownCity(city)) {
        const tail = locBits.slice(n);
        let cc = '';
        for (let k = 0; k < tail.length && !cc; k += 1) cc = h.countryFromName(tail.slice(k).join(' '));
        for (let k = tail.length; k > 0 && !cc; k -= 1) cc = h.countryFromName(tail.slice(0, k).join(' '));
        return { hotelName, cityName: city, countryCode: cc || h.countryFromCity(city), hotelId: '', isVacationRental: isVr, urlCountryStrong: Boolean(cc) };
      }
    }
  }
  let cityName = '';
  let countryCode = '';
  let hotelParts = parts;
  if (parts.length >= 2) {
    const locBits = parts[parts.length - 1].split('_').filter(Boolean);
    const last = (locBits[locBits.length - 1] || '').replace(/-/g, ' ');
    countryCode = h.countryFromName(last);
    if (countryCode) {
      cityName = locBits.slice(0, -1).join(' ');
      hotelParts = parts.slice(0, -1);
    } else {
      cityName = locBits.join(' ');
      hotelParts = parts.slice(0, -1);
      countryCode = h.countryFromCity(cityName);
    }
  }
  return {
    hotelName: hotelParts.join(' ').replace(/_/g, ' ').trim(),
    cityName,
    countryCode,
    hotelId: '',
    isVacationRental: isVr,
    urlCountryStrong: Boolean(countryCode)
  };
}

function parseGoogle(parsed, qs, h) {
  const q = (qs.get('q') || '').trim();
  let hotelName = q;
  let cityName = '';
  let countryCode = '';
  let isDestination = false;
  const path = safeDecode(parsed.pathname || '');

  const ent = path.match(/\/entity\/([A-Za-z0-9_-]{8,})/);
  const match = path.match(/\/travel\/hotels\/([^/]+)/i);
  if (match && !/^entity$/i.test(match[1])) {
    cityName = match[1].replace(/[-+]/g, ' ');
    if (!hotelName && !ent) {
      isDestination = true;
    }
  }

  const place = path.match(/\/maps\/place\/([^/@]+)/i);
  if (!hotelName && place) {
    const bits = place[1].replace(/\+/g, ' ').split(',').map((x) => x.trim()).filter(Boolean);
    hotelName = bits[0] || '';
    if (bits.length > 1) {
      for (let i = bits.length - 1; i >= 1; i -= 1) {
        const cleaned = bits[i].replace(/\b[A-Z]{2}\s*\d{4,}.*$/, '').replace(/\d+/g, '').trim();
        if (!countryCode) countryCode = h.countryFromName(cleaned);
        if (!cityName && h.isKnownCity(cleaned)) cityName = cleaned;
      }
    }
  }

  const mapSearch = path.match(/\/maps\/search\/([^/@]+)/i);
  if (!hotelName && mapSearch) {
    hotelName = mapSearch[1].replace(/\+/g, ' ').trim();
  }

  // ?q=Hotel Name, City → split on comma
  if (hotelName.includes(',') && !cityName) {
    const bits = hotelName.split(',').map((x) => x.trim());
    hotelName = bits[0];
    cityName = bits.slice(1).find((b) => h.isKnownCity(b)) || '';
    if (!countryCode) {
      for (let i = bits.length - 1; i >= 1; i -= 1) {
        const c = h.countryFromName(bits[i]);
        if (c) { countryCode = c; break; }
      }
    }
  }

  // Pure city query like ?q=Paris hotels or ?q=hotels in Tokyo
  if (hotelName && !ent) {
    const destQ = hotelName.match(/^(?:hotels?\s+in\s+(.+)|(.+?)\s+hotels?)$/i);
    const maybeCity = destQ ? (destQ[1] || destQ[2] || '').trim() : '';
    if (maybeCity && h.isKnownCity(maybeCity)) {
      hotelName = '';
      cityName = h.titleCase(maybeCity);
      isDestination = true;
    }
  }

  const googleMid = (!hotelName && ent) ? h.decodeGoogleEntity(ent[1]).mid : '';
  return {
    hotelName,
    cityName,
    countryCode: countryCode || h.countryFromCity(cityName),
    hotelId: '',
    googleMid,
    isDestination
  };
}

function parsePriceline(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  const pc = decoded.match(/\/P(\d{6,})\//);
  const pcity = pc ? (PRICELINE_CITY[pc[1]] || '') : '';

  // /hotel-deals/en-us/P3000016152/hotels-in-new-york.ssp → destination
  const destSsp = decoded.match(/\/hotels-in-([a-z0-9-]+)\.ssp/i);
  if (destSsp) {
    const cityName = pcity || h.titleCase(destSsp[1].replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }

  // /hotel-deals/en-us/P5000463463/H30001603/hotel-relax-marrakech.ssp
  const deals = decoded.match(/\/hotel-deals\/(?:[a-z]{2}-[a-z]{2}\/)?(?:[^/]+\/)*?([a-z0-9-]+)\.ssp/i);
  if (deals) {
    const loc = h.parseLocationSlug(deals[1]);
    if (pcity && !loc.cityName) { loc.cityName = pcity; loc.countryCode = loc.countryCode || h.countryFromCity(pcity); }
    return { ...loc, hotelId: '' };
  }

  // /relax/at/{hotelId}/from/YYYYMMDD/to/YYYYMMDD or /relax/in/{city}/...
  const relaxIn = decoded.match(/\/relax\/in\/([^/]+)/i);
  if (relaxIn && !/^\d+$/.test(relaxIn[1])) {
    const cityName = h.titleCase(relaxIn[1].replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }
  const relaxAt = decoded.match(/\/relax\/at\/([^/]+)/i);
  if (relaxAt) {
    if (/^\d+$/.test(relaxAt[1])) {
      return { ...h.emptyHotel(), hotelId: relaxAt[1] };
    }
    return { ...h.parseLocationSlug(relaxAt[1]), hotelId: '' };
  }

  // /stay/{city}/{hotel-slug}
  const stay = decoded.match(/\/stay\/([^/]+)\/([^/?#]+)/i);
  if (stay) {
    const cityName = h.titleCase(stay[1].replace(/-/g, ' '));
    const cc = h.countryFromCity(cityName);
    const loc = h.parseLocationSlug(stay[2], cc);
    return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: cc || loc.countryCode, hotelId: '' };
  }

  const named = decoded.match(/\/(?:hotel|hotels|hw)\/([^/]+)/i);
  if (named && !/^\d+$/.test(named[1])) {
    return { ...h.parseLocationSlug(named[1]), hotelId: '' };
  }
  return h.emptyHotel();
}

function parseTrivago(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // /en-US/oar/park-terrace-hotel-new-york
  const oar = decoded.match(/\/oar\/([^/?#]+)/i);
  if (oar) {
    const loc = h.parseLocationSlug(oar[1]);
    return { ...loc, hotelId: '' };
  }
  // /en-US/lm/hotels-paris-france or /en-US/srl/hotels-new-york-new-york
  const lm = decoded.match(/\/(?:lm|srl)\/hotels-([^/?#]+)/i);
  if (lm) {
    const loc = h.parseLocationSlug('x-' + lm[1]);
    const cityName = loc.cityName || h.titleCase(lm[1].replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: loc.countryCode || h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }
  // /en-US/srl/{slug}
  const srl = decoded.match(/\/srl\/([^/?#]+)/i);
  if (srl) {
    const isCitySearch = /^200-/.test(qs.get('search') || '');
    const loc = h.parseLocationSlug(srl[1]);
    if (isCitySearch) {
      return { hotelName: '', cityName: loc.cityName || loc.hotelName, countryCode: loc.countryCode || h.countryFromCity(loc.cityName || loc.hotelName), hotelId: '', isDestination: true };
    }
    return { ...loc, hotelId: '' };
  }
  return h.hotelFromGenericPath(parsed.pathname);
}

function parseSkyscanner(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // /hotels/united-kingdom/london-hotels/the-savoy/ht-46940254
  const prop = decoded.match(/\/hotels\/([^/]+)\/([^/]+?)-hotels\/([^/]+)\/ht-(\d+)/i);
  if (prop) {
    const cc = h.countryFromName(prop[1].replace(/-/g, ' '));
    const cityName = h.titleCase(prop[2].replace(/-/g, ' '));
    const loc = h.parseLocationSlug(prop[3], cc);
    return {
      hotelName: loc.hotelName || h.titleCase(prop[3].replace(/-/g, ' ')),
      cityName: cityName || loc.cityName,
      countryCode: cc || loc.countryCode || h.countryFromCity(cityName),
      hotelId: prop[4],
      urlCountryStrong: Boolean(cc)
    };
  }
  // /hotels/france/paris-hotels/ci-27539733
  const city = decoded.match(/\/hotels\/([^/]+)\/([^/]+?)-hotels(?:\/ci-\d+)?/i);
  if (city) {
    const cc = h.countryFromName(city[1].replace(/-/g, ' '));
    const cityName = h.titleCase(city[2].replace(/-/g, ' '));
    return { hotelName: '', cityName, countryCode: cc || h.countryFromCity(cityName), hotelId: '', isDestination: true };
  }
  return h.hotelFromGenericPath(parsed.pathname);
}

function parseAirbnb(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // /s/Tokyo--Japan/homes or /s/Paris/homes
  const sMatch = decoded.match(/\/s\/([^/]+)/i);
  if (sMatch) {
    const parts = sMatch[1].split('--').map((x) => x.replace(/[-+]/g, ' ').trim()).filter(Boolean);
    const dest = h.parseDestination(parts.join(', '));
    return {
      hotelName: '',
      cityName: dest.cityName || h.titleCase(parts[0] || ''),
      countryCode: dest.countryCode || h.countryFromCity(dest.cityName || parts[0]),
      hotelId: '',
      isDestination: true,
      isVacationRental: true
    };
  }
  // /rooms/12345678
  const rMatch = decoded.match(/\/rooms\/(\d+)/i);
  const locQ = qs.get('location') || qs.get('query') || qs.get('city') || '';
  if (locQ) {
    const dest = h.parseDestination(locQ);
    return {
      hotelName: '',
      cityName: dest.cityName,
      countryCode: dest.countryCode || h.countryFromCity(dest.cityName),
      hotelId: rMatch ? rMatch[1] : '',
      isDestination: true,
      isVacationRental: true
    };
  }
  return { ...h.emptyHotel(), hotelId: rMatch ? rMatch[1] : '', isVacationRental: true };
}

function parseOtherOta(parsed, qs, source, h) {
  const decoded = safeDecode(parsed.pathname || '');

  if (source === 'hostelworld') {
    // /pwa/hosteldetails.php/Generator-London/London/71645 or /hosteldetails.php/Name/City/Id
    const hw = decoded.match(/hosteldetails\.php\/([^/]+)\/([^/]+)(?:\/(\d+))?/i);
    if (hw) {
      const hotelName = h.titleCase(hw[1].replace(/-/g, ' '));
      const cityName = h.titleCase(hw[2].replace(/-/g, ' '));
      return { hotelName, cityName, countryCode: h.countryFromCity(cityName), hotelId: hw[3] || '' };
    }
    // /bed-and-breakfasts/p/301675/lo-de-ro/ or /hostels/p/12345/slug/
    const pSlug = decoded.match(/\/(?:hostels|hotels|bed-and-breakfasts|guesthouses|apartments|campsites|properties)\/p\/(\d+)\/([^/?#]+)/i);
    if (pSlug) {
      const loc = h.parseLocationSlug(pSlug[2]);
      return { ...loc, hotelName: loc.hotelName || h.titleCase(pSlug[2].replace(/-/g, ' ')), hotelId: pSlug[1] };
    }
    const st = decoded.match(/\/st\/hostels\/[^/]+\/([^/]+)\/([^/?#]+)/i);
    if (st) {
      const cc = h.countryFromName(st[1].replace(/-/g, ' '));
      const cityName = h.titleCase(st[2].replace(/-/g, ' '));
      return { hotelName: '', cityName, countryCode: cc || h.countryFromCity(cityName), hotelId: '', isDestination: true };
    }
  }

  if (source === 'klook') {
    // /en-US/hotels/detail/12345-park-hyatt-tokyo/
    const kd = decoded.match(/\/hotels\/detail\/(\d+)-([^/?#]+)/i);
    if (kd) return { ...h.parseLocationSlug(kd[2]), hotelId: kd[1] };
    const kc = decoded.match(/\/hotels\/city\/(\d+)-([^/?#]+)/i);
    if (kc) {
      const cityName = h.titleCase(kc[2].replace(/-/g, ' '));
      return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
    }
  }

  if (source === 'makemytrip') {
    // /hotels/taj_mahal_palace-details-mumbai.html
    const mm = decoded.match(/\/hotels\/([^/]+?)-details-([^/.]+)(?:\.html)?$/i);
    if (mm) {
      const cityName = h.titleCase(mm[2].replace(/[-_]+/g, ' '));
      const cc = h.countryFromCity(cityName) || 'IN';
      return { hotelName: h.titleCase(mm[1].replace(/[-_]+/g, ' ')), cityName, countryCode: cc, hotelId: '' };
    }
    const mc = decoded.match(/\/hotels\/([^/]+?)-hotels(?:\.html)?$/i);
    if (mc) {
      const cityName = h.titleCase(mc[1].replace(/[-_]+/g, ' '));
      return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
    }
  }

  if (source === 'goibibo') {
    // /hotels/taj-mahal-palace-hotel-in-mumbai-1234567/
    const gi = decoded.match(/\/hotels\/(.+?)-hotel-in-([a-z-]+?)(?:-\d+)?(?:\/|$)/i);
    if (gi) {
      const cityName = h.titleCase(gi[2].replace(/-/g, ' '));
      return { hotelName: h.titleCase(gi[1].replace(/-/g, ' ')), cityName, countryCode: h.countryFromCity(cityName), hotelId: '' };
    }
    const gc = decoded.match(/\/hotels\/hotels-in-([a-z-]+?)(?:-ct)?(?:\/|$)/i);
    if (gc) {
      const cityName = h.titleCase(gc[1].replace(/-/g, ' '));
      return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
    }
  }

  if (source === 'zenhotels' || source === 'ostrovok') {
    // /hotel/france/paris/mid123456/hotel_le_bristol/
    const zh = decoded.match(/\/hotel\/([^/]+)\/([^/]+)\/mid(\d+)\/([^/?#]+)/i);
    if (zh) {
      const cc = h.countryFromName(zh[1].replace(/[-_]/g, ' '));
      const cityName = h.titleCase(zh[2].replace(/[-_]/g, ' '));
      const loc = h.parseLocationSlug(zh[4], cc);
      return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: cc || loc.countryCode || h.countryFromCity(cityName), hotelId: zh[3], urlCountryStrong: Boolean(cc) };
    }
  }

  if (source === 'despegar') {
    // /hoteles/h-12345/hotel-faena-buenos-aires or /accommodations/detail/12345/slug
    const dp = decoded.match(/\/(?:hoteles\/h-|accommodations\/detail\/)(\d+)\/([^/?#]+)/i);
    if (dp) return { ...h.parseLocationSlug(dp[2]), hotelId: dp[1] };
    const dc = decoded.match(/\/hoteles-en-([^/?#]+)/i);
    if (dc) {
      const cityName = h.titleCase(dc[1].replace(/-/g, ' '));
      return { hotelName: '', cityName, countryCode: h.countryFromCity(cityName), hotelId: '', isDestination: true };
    }
  }

  if (source === 'traveloka' || source === 'tiket') {
    // /en-en/hotel/indonesia/the-mulia-bali-12345
    const tv = decoded.match(/\/hotel\/([^/]+)\/([^/?#]+)/i);
    if (tv) {
      const cc = h.countryFromName(tv[1].replace(/-/g, ' '));
      const slug = tv[2].replace(/-\d+$/, '');
      const loc = h.parseLocationSlug(slug, cc);
      return { ...loc, countryCode: cc || loc.countryCode, hotelId: '', urlCountryStrong: Boolean(cc) };
    }
  }

  if (source === 'rakuten') {
    // /hotel/japan/tokyo/park-hyatt-tokyo/12345
    const rk = decoded.match(/\/hotel\/([^/]+)\/([^/]+)\/([^/]+)(?:\/(\d+))?/i);
    if (rk) {
      const cc = h.countryFromName(rk[1].replace(/-/g, ' '));
      const cityName = h.titleCase(rk[2].replace(/-/g, ' '));
      const loc = h.parseLocationSlug(rk[3], cc);
      return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: cc || loc.countryCode || h.countryFromCity(cityName), hotelId: rk[4] || '' };
    }
    const rkid = decoded.match(/\/HOTEL\/(\d+)/i);
    if (rkid) return { ...h.emptyHotel(), hotelId: rkid[1] };
  }

  if (source === 'jalan') {
    const jid = decoded.match(/\/yad(\d+)/i);
    if (jid) return { ...h.emptyHotel(), countryCode: 'JP', hotelId: jid[1] };
  }

  if (source === 'hotwire') {
    // /hotels/details/{city}/{slug}-{id}
    const hd2 = decoded.match(/\/hotels\/details\/([^/]+)\/([^/?#]+)/i);
    if (hd2) {
      const cityName = h.titleCase(hd2[1].replace(/-/g, ' '));
      const cc = h.countryFromCity(cityName);
      const idMatch = hd2[2].match(/-(\d+)$/);
      const slug = hd2[2].replace(/-\d+$/, '');
      const loc = h.parseLocationSlug(slug, cc);
      return {
        hotelName: loc.hotelName || h.titleCase(slug.replace(/-/g, ' ')),
        cityName: cityName || loc.cityName,
        countryCode: cc || loc.countryCode,
        hotelId: idMatch ? idMatch[1] : ''
      };
    }
    const exp = parseExpediaGroup(parsed, qs, 'expedia', h);
    if (exp.hotelName || exp.cityName) return exp;
    const hd = decoded.match(/\/hotels\/details\/([^/?#]+)/i);
    if (hd) {
      const slug = hd[1].replace(/-\d+$/, '');
      return { ...h.parseLocationSlug(slug), hotelId: '' };
    }
  }

  if (source === 'vio') {
    // /Hotel/Search?hotelName=Electra%20Metropolis%20Athens&city=Athens
    const qHotel = (qs.get('hotelName') || qs.get('hotel') || qs.get('name') || '').trim();
    const qCity = (qs.get('city') || qs.get('location') || qs.get('destination') || '').trim();
    if (qHotel || qCity) {
      const dest = h.parseDestination(qCity);
      const cityName = dest.cityName || qCity;
      return {
        hotelName: qHotel,
        cityName,
        countryCode: dest.countryCode || h.countryFromCity(cityName),
        hotelId: qs.get('hotelId') || '',
        isDestination: !qHotel && Boolean(cityName)
      };
    }
    // /Hotel/Details/{slug} or /Hotel/The_Ritz_London
    const vm2 = decoded.match(/\/hotel\/details?\/([^/?#]+)/i);
    if (vm2) return { ...h.parseLocationSlug(vm2[1]), hotelId: '' };
    const vm = decoded.match(/\/hotel\/([^/?#]+)/i);
    if (vm && !/^(?:search|details?|results)$/i.test(vm[1])) {
      return { ...h.parseLocationSlug(vm[1]), hotelId: '' };
    }
    return h.emptyHotel();
  }

  if (source === 'super') {
    const sm = decoded.match(/\/(?:travel\/)?hotels?\/(?:\d+\/)?([^/?#]+)/i);
    if (sm && !/^\d+$/.test(sm[1])) return { ...h.parseLocationSlug(sm[1]), hotelId: '' };
  }

  if (source === 'hrs') {
    // /en/hotel/hotel-adlon-kempinski-berlin-12345
    const hm = decoded.match(/\/hotel\/([^/?#]+)/i);
    if (hm) {
      const slug = hm[1].replace(/-\d+$/, '');
      return { ...h.parseLocationSlug(slug), hotelId: '' };
    }
  }

  if (source === 'lastminute' || source === 'logitravel' || source === 'destinia' || source === 'edreams' || source === 'opodo' || source === 'cheapoair' || source === 'hopper' || source === 'cleartrip') {
    // Pattern: /hotels/{country}/{city}/{hotel-slug} or /hotels/{city}/{hotel-slug} or /hotel/{slug}
    const m3 = decoded.match(/\/hotels?\/([^/]+)\/([^/]+)\/([^/?#]+)/i);
    if (m3 && !/^(?:details?|search|results)$/i.test(m3[1])) {
      const cc = h.countryFromName(m3[1].replace(/-/g, ' '));
      if (cc) {
        const cityName = h.titleCase(m3[2].replace(/-/g, ' '));
        const slug = m3[3].replace(/\.html?$/i, '').replace(/-\d+$/, '');
        const loc = h.parseLocationSlug(slug, cc);
        return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: cc, hotelId: '', urlCountryStrong: true };
      }
    }
    const m2 = decoded.match(/\/(?:hotels?|stays)\/(?:details?\/)?([^/]+)\/([^/?#]+)/i);
    if (m2 && !/^\d+$/.test(m2[2]) && !/^(?:en|fr|de|es|it|us|uk)$/i.test(m2[1])) {
      const maybeCity = h.titleCase(m2[1].replace(/-/g, ' '));
      const slug = m2[2].replace(/\.html?$/i, '').replace(/-\d+$/, '');
      const loc = h.parseLocationSlug(slug, h.countryFromCity(maybeCity));
      return {
        hotelName: loc.hotelName,
        cityName: (h.isKnownCity(maybeCity) ? maybeCity : '') || loc.cityName,
        countryCode: loc.countryCode || h.countryFromCity(maybeCity),
        hotelId: ''
      };
    }
    const m1 = decoded.match(/\/(?:hotels?|stays)\/(?:details?\/)?([^/?#]+)/i);
    if (m1 && !/^\d+$/.test(m1[1])) {
      const slug = m1[1].replace(/\.html?$/i, '').replace(/-\d+$/, '');
      return { ...h.parseLocationSlug(slug), hotelId: '' };
    }
  }

  return h.hotelFromGenericPath(parsed.pathname);
}

function parseLuxuryCollection(parsed, source, h) {
  const decoded = safeDecode(parsed.pathname || '');

  if (source === 'tablethotels') {
    // /en/paris-hotels/hotel-lutetia or /en/Vlorë-hotels/yacht-hotel
    const m = decoded.match(/\/([^/]+?)-hotels\/([^/?#]+)/i);
    if (m) {
      const cityName = h.titleCase(m[1].replace(/-/g, ' '));
      const cc = h.countryFromCity(cityName);
      const loc = h.parseLocationSlug(m[2], cc);
      return { hotelName: loc.hotelName || h.titleCase(m[2].replace(/-/g, ' ')), cityName: cityName || loc.cityName, countryCode: cc || loc.countryCode, hotelId: '' };
    }
  }

  if (source === 'mrandmrssmith') {
    const m = decoded.match(/\/luxury-hotels\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  if (source === 'luxuryescapes') {
    // /us/hotels/location/los-angeles/california/united-states-of-america → destination
    const locDest = decoded.match(/\/hotels\/location\/([^/]+)(?:\/([^/]+))?(?:\/([^/?#]+))?/i);
    if (locDest) {
      const cityName = h.titleCase(locDest[1].replace(/-/g, ' '));
      const cc = (locDest[3] && h.countryFromName(locDest[3].replace(/-/g, ' ')))
        || (locDest[2] && h.countryFromName(locDest[2].replace(/-/g, ' ')))
        || h.countryFromCity(cityName);
      return { hotelName: '', cityName, countryCode: cc, hotelId: '', isDestination: true };
    }
    const m = decoded.match(/\/(?:offer|hotel)\/([^/?#]+)/i);
    if (m) {
      // Strip trailing continent markers Luxury Escapes appends (`...-thailand-asia`, `...-new-south-wales-australia`)
      const cleaned = m[1].replace(/-(?:asia|europe|oceania|africa|americas|middle-east|caribbean|south-pacific|north-america|south-america)$/i, '');
      return { ...h.parseLocationSlug(cleaned), hotelId: '' };
    }
  }

  if (source === 'secretescapes') {
    const m = decoded.match(/\/([^/]+)\/sale(?:\/|$)/i) || decoded.match(/\/hotel\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  if (source === 'virtuoso') {
    const m = decoded.match(/\/(?:hotels\/\d+|travel\/luxury-hotels)\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  if (source === 'slh') {
    const m = decoded.match(/\/hotels\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  if (source === 'lhw') {
    // /hotel/Hotel-de-Crillon-Paris-France/1234
    const m = decoded.match(/\/hotel\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  if (source === 'preferredhotels') {
    // /hotels/united-kingdom/the-beaumont
    const m = decoded.match(/\/hotels\/([^/]+)\/([^/?#]+)/i);
    if (m) {
      const cc = h.countryFromName(m[1].replace(/-/g, ' '));
      const loc = h.parseLocationSlug(m[2], cc);
      return { ...loc, countryCode: cc || loc.countryCode, hotelId: '', urlCountryStrong: Boolean(cc) };
    }
  }

  if (source === 'relaischateaux') {
    // /us/france/hotel-name-region-city or /us/hotel/twin-farms/
    const segs = firstMeaningfulSegments(parsed.pathname);
    if (segs.length >= 2) {
      const cc = h.countryFromName(segs[0].replace(/-/g, ' '));
      const slug = segs[segs.length - 1];
      const loc = h.parseLocationSlug(slug, cc);
      return { ...loc, countryCode: cc || loc.countryCode, hotelId: '', urlCountryStrong: Boolean(cc) };
    }
  }

  if (source === 'splendia') {
    // /en/hotel-costes-hotel-paris.html
    const m = decoded.match(/\/([^/]+?)-hotel-([^/.]+)\.html?/i);
    if (m) {
      const cityName = h.titleCase(m[2].replace(/-/g, ' '));
      return { hotelName: h.titleCase(m[1].replace(/-/g, ' ')), cityName, countryCode: h.countryFromCity(cityName), hotelId: '' };
    }
  }

  if (source === 'kiwicollection') {
    const m = decoded.match(/\/hotel-detail\/([^/?#]+)/i);
    if (m) return { ...h.parseLocationSlug(m[1]), hotelId: '' };
  }

  return h.hotelFromGenericPath(parsed.pathname);
}

const HYATT_SUBBRANDS = {
  grand: 'Grand Hyatt',
  park: 'Park Hyatt',
  regency: 'Hyatt Regency',
  centric: 'Hyatt Centric',
  place: 'Hyatt Place',
  house: 'Hyatt House',
  andaz: 'Andaz',
  thompson: 'Thompson',
  alila: 'Alila',
  miraval: 'Miraval',
  ziva: 'Hyatt Ziva',
  zilara: 'Hyatt Zilara',
  caption: 'Caption by Hyatt',
  unbound: 'The Unbound Collection by Hyatt'
};

function parseShangriLaProperty(citySeg, propSeg, h) {
  const cityRaw = expandCompoundLocation(citySeg, h);
  const cityCc = h.countryFromCity(cityRaw) || h.countryFromName(cityRaw);
  const propLower = String(propSeg || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!propLower || propLower === 'shangrila' || propLower === 'shangrilahotel') {
    return {
      hotelName: prependBrand('Shangri-La', cityRaw, h),
      cityName: h.isKnownCity(cityRaw) ? cityRaw : '',
      countryCode: cityCc,
      hotelId: ''
    };
  }
  // Parse compound Shangri-La slugs like `jinganshangrilashanghai`, `shangrilarasariakotakinabalu`,
  // `shangrilarasasayangpenang`, `shangrilagoldensandspenang`, `barraljissahresort`, `jenpenanggeorgetownbyshangrila`
  if (propLower.startsWith('jen') && propLower.includes('byshangrila')) {
    const mid = propLower.slice(3, propLower.indexOf('byshangrila'));
    const segsMid = mid ? h.segmentWords(mid) : [];
    const label = 'JEN ' + (segsMid.length ? h.titleCase(segsMid.join(' ')) : h.titleCase(mid)) + ' by Shangri-La';
    const penangMatch = /penang/i.test(propLower);
    return {
      hotelName: label.replace(/\s+/g, ' ').trim(),
      cityName: penangMatch ? 'Penang' : (h.isKnownCity(cityRaw) ? cityRaw : ''),
      countryCode: penangMatch ? 'MY' : cityCc,
      hotelId: ''
    };
  }
  const KNOWN_SL = [
    ['jinganshangrila', 'Jing An Shangri-La'],
    ['pudongshangrila', 'Pudong Shangri-La'],
    ['islandshangrila', 'Island Shangri-La'],
    ['kowloonshangrila', 'Kowloon Shangri-La'],
    ['shangrilarasaria', 'Shangri-La Rasa Ria'],
    ['shangrilarasasayang', 'Shangri-La Rasa Sayang'],
    ['shangrilagoldensands', 'Shangri-La Golden Sands'],
    ['shangrilatanjungaru', 'Shangri-La Tanjung Aru'],
    ['shangrilaboracay', 'Shangri-La Boracay'],
    ['shangrilamactan', 'Shangri-La Mactan'],
    ['barraljissah', 'Shangri-La Barr Al Jissah']
  ];
  for (const [pat, label] of KNOWN_SL) {
    if (propLower.includes(pat)) {
      const rest = propLower.slice(propLower.indexOf(pat) + pat.length);
      const tailLoc = rest ? expandCompoundLocation(rest, h) : '';
      const finalCity = h.isKnownCity(cityRaw) ? cityRaw : ((tailLoc && h.isKnownCity(tailLoc)) ? tailLoc : '');
      const fullName = tailLoc && !h.normKey(label).includes(h.normKey(tailLoc))
        ? `${label} ${tailLoc}`
        : (finalCity && !h.normKey(label).includes(h.normKey(finalCity)) ? `${label} ${finalCity}` : label);
      return {
        hotelName: fullName,
        cityName: finalCity,
        countryCode: h.countryFromCity(finalCity) || cityCc,
        hotelId: ''
      };
    }
  }
  const stripped = propLower.replace(/^shangrila/, '').replace(/shangrila$/, '');
  const expanded = stripped ? expandCompoundLocation(stripped, h) : cityRaw;
  const hotelName = prependBrand('Shangri-La', expanded, h);
  return {
    hotelName,
    cityName: h.isKnownCity(cityRaw) ? cityRaw : '',
    countryCode: cityCc,
    hotelId: ''
  };
}

function parseHotelBrand(parsed, qs, source, h) {
  const decoded = safeDecode(parsed.pathname || '').replace(/\/+/g, '/');
  const host = cleanDomain(parsed.hostname);

  // Marriott: /en-us/hotels/nycmq-new-york-marriott-marquis/overview/
  //   or legacy: /hotels/hotel-information/travel/chirs-renaissance-schaumburg-convention-center-hotel/
  if (source === 'marriott') {
    const m = decoded.match(/\/hotels\/(?:hotel-information\/)?(?:travel\/)?([^/?#]+)/i);
    if (m && !/^(?:maps|search|find-hotels|hotel-information|travel)$/i.test(m[1])) {
      const cleaned = cleanBrandCode(m[1]);
      return { ...h.parseLocationSlug(cleaned), hotelId: '' };
    }
  }

  // Ritz-Carlton: /en/hotels/rc100-the-ritz-carlton-rancho-mirage/overview/ OR /en/hotels/japan/osaka OR /en/hotels/singapore
  if (source === 'ritzcarlton') {
    const after = decoded.match(/\/hotels\/(.+?)(?:\/(?:overview|rooms|dining|spa|photos|offers|gallery|location|meetings|weddings)(?:\/|$)|$)/i);
    if (after) {
      const parts = after[1].split('/').map((s) => s.trim()).filter((s) => s && !GENERIC_PATH_SKIP.has(s.toLowerCase()));
      if (parts.length >= 2) {
        const cc = h.countryFromName(parts[0].replace(/-/g, ' '));
        const propSeg = cleanBrandCode(parts[parts.length - 1]);
        const loc = h.parseLocationSlug(propSeg, cc);
        const raw = loc.hotelName || loc.cityName || h.titleCase(propSeg.replace(/-/g, ' '));
        const cityName = loc.cityName || (h.isKnownCity(raw) ? raw : '');
        const name = prependBrand('The Ritz-Carlton', raw, h);
        return {
          hotelName: name,
          cityName,
          countryCode: cc || loc.countryCode || h.countryFromCity(cityName),
          hotelId: '',
          urlCountryStrong: Boolean(cc)
        };
      }
      if (parts.length === 1) {
        const seg = parts[0];
        const cleaned = cleanBrandCode(seg);
        const ccOnly = h.countryFromName(cleaned.replace(/-/g, ' '));
        const loc = h.parseLocationSlug(cleaned);
        const raw = loc.hotelName || loc.cityName || h.titleCase(cleaned.replace(/-/g, ' '));
        const cityName = loc.cityName || (h.isKnownCity(raw) ? raw : '');
        // Don't double-prepend "The Ritz-Carlton" if slug already contains "ritz carlton"
        const hasBrand = /\britz[\s-]*carlton\b/i.test(raw);
        const name = hasBrand ? raw : prependBrand('The Ritz-Carlton', raw, h);
        return {
          hotelName: name,
          cityName,
          countryCode: loc.countryCode || ccOnly || h.countryFromCity(cityName),
          hotelId: ''
        };
      }
    }
  }

  // Hilton:
  //   - modern: /en/hotels/nycmhhh-new-york-hilton-midtown/
  //   - legacy www3: /en/hotels/{state-or-country}/{slug}-{CTYHOCN}/index.html
  //   - legacy doubletree: /en_US/dt/hotel/{CTYHOCN}-{slug}/index.do
  if (source === 'hilton') {
    const legacy = decoded.match(/\/hotels\/([^/]+)\/([^/?#]+)(?:\/index\.(?:html?|do)|\/|$)/i);
    if (legacy && !GENERIC_PATH_SKIP.has(legacy[2].toLowerCase()) && !/^(?:search|locations)$/i.test(legacy[1])) {
      const regionRaw = legacy[1].replace(/-/g, ' ');
      const regionCc = h.countryFromName(regionRaw) || h.countryFromCity(regionRaw);
      const slug = legacy[2].replace(/-[A-Za-z0-9]{5,7}$/, '');
      const loc = h.parseLocationSlug(slug, regionCc);
      return {
        hotelName: loc.hotelName || h.titleCase(slug.replace(/-/g, ' ')),
        cityName: loc.cityName || (h.isKnownCity(regionRaw) ? h.titleCase(regionRaw) : ''),
        countryCode: loc.countryCode || regionCc,
        hotelId: '',
        urlCountryStrong: Boolean(h.countryFromName(regionRaw) && !['new york', 'georgia', 'washington'].includes(regionRaw.toLowerCase()))
      };
    }
    const m = decoded.match(/\/hotels?\/([^/?#]+)/i);
    if (m && !/^(?:search|locations)$/i.test(m[1])) {
      const cleaned = cleanBrandCode(m[1]);
      return { ...h.parseLocationSlug(cleaned), hotelId: '' };
    }
  }

  // Hyatt:
  //   - subdomain: sanfrancisco.grand.hyatt.com/, frenchquarter.centric.hyatt.com/, tokyo.park.hyatt.com/, hongkong.shatin.hyatt.com/, parkaviara.hyatt.com
  //   - /en-US/hotel/{region}/{hotel-slug}/{code}
  //   - /{brand}/{locale}/{code}-{hotel-slug}
  if (source === 'hyatt') {
    const m1 = decoded.match(/\/hotel\/([^/]+)\/([^/]+)(?:\/[a-z0-9]{4,6})?(?:\/|$)/i);
    if (m1) {
      const region = m1[1].replace(/-/g, ' ');
      const regionCc = h.countryFromName(region) || h.countryFromCity(region);
      const loc = h.parseLocationSlug(m1[2], regionCc);
      return {
        hotelName: loc.hotelName,
        cityName: loc.cityName || (h.isKnownCity(region) ? h.titleCase(region) : ''),
        countryCode: loc.countryCode || regionCc,
        hotelId: ''
      };
    }
    // Locale-anchored code-slug (avoids matching `/grand-hyatt/` as a 5-letter code!)
    const m2 = decoded.match(/\/[a-z]{2}(?:-[a-z]{2})?\/([a-z0-9]{5})-([a-z0-9-]+)(?:\/|$)/i);
    if (m2 && !NOT_BRAND_CODES.has(m2[1].toLowerCase())) {
      return { ...h.parseLocationSlug(m2[2]), hotelId: '' };
    }
    // Subdomain hotel URLs: {loc}.{brand}.hyatt.com OR {city}.{district}.hyatt.com OR {prop}.hyatt.com
    const sub2 = host.match(/^([a-z0-9-]+)\.([a-z0-9-]+)\.hyatt\./i);
    if (sub2) {
      const brandLabel = HYATT_SUBBRANDS[sub2[2].toLowerCase()];
      const locRaw = expandCompoundLocation(sub2[1], h);
      if (brandLabel) {
        const cityName = h.isKnownCity(locRaw) ? locRaw : '';
        return {
          hotelName: prependBrand(brandLabel, locRaw, h),
          cityName,
          countryCode: h.countryFromCity(locRaw) || h.countryFromName(locRaw),
          hotelId: ''
        };
      }
      if (!/^(?:www|m|world|shop|book)$/i.test(sub2[2])) {
        const subLoc = expandCompoundLocation(sub2[2], h);
        const cityName = h.isKnownCity(locRaw) ? locRaw : (h.isKnownCity(subLoc) ? subLoc : '');
        return {
          hotelName: `Hyatt ${locRaw} ${subLoc}`.replace(/\s+/g, ' ').trim(),
          cityName,
          countryCode: h.countryFromCity(cityName || locRaw) || h.countryFromName(locRaw),
          hotelId: ''
        };
      }
    }
    const sub1 = host.match(/^([a-z0-9-]+)\.hyatt\./i);
    if (sub1 && !/^(?:www|m|world|newsroom|careers|about|investors|meetings|shop|book)$/i.test(sub1[1])) {
      const rawSub = sub1[1].toLowerCase();
      for (const [k, brandLabel] of Object.entries(HYATT_SUBBRANDS)) {
        if (rawSub.startsWith(k) && rawSub.length - k.length >= 3) {
          const rest = expandCompoundLocation(rawSub.slice(k.length), h);
          return {
            hotelName: `${brandLabel} ${rest}`,
            cityName: h.isKnownCity(rest) ? rest : '',
            countryCode: h.countryFromCity(rest),
            hotelId: ''
          };
        }
      }
      const locRaw = expandCompoundLocation(rawSub, h);
      return {
        hotelName: prependBrand('Hyatt', locRaw, h),
        cityName: h.isKnownCity(locRaw) ? locRaw : '',
        countryCode: h.countryFromCity(locRaw),
        hotelId: ''
      };
    }
  }

  // IHG: /{brand}/hotels/{cc}/{lang}/{city}/{code}/hoteldetail OR /hotels/{cc}/{lang}/{city}/{code}/hoteldetail
  if (source === 'ihg') {
    const m = decoded.match(/\/([a-z0-9-]+)\/hotels\/([a-z]{2})\/[a-z]{2}\/([^/]+)\/([a-z0-9]+)(?:\/([^/?#]+))?/i);
    if (m) {
      const brandSlug = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
      const brandLabel = IHG_BRANDS[brandSlug] || h.titleCase(m[1].replace(/-/g, ' '));
      const cityName = h.titleCase(m[3].replace(/-/g, ' '));
      const cc = h.countryFromCity(cityName) || m[2].toUpperCase();
      const hotelName = prependBrand(brandLabel, cityName, h);
      return { hotelName, cityName, countryCode: cc, hotelId: m[4] };
    }
    const mNoBrand = decoded.match(/\/hotels\/([a-z]{2})\/[a-z]{2}\/([^/]+)\/([a-z0-9]+)(?:\/([^/?#]+))?/i);
    if (mNoBrand) {
      const cityName = h.titleCase(mNoBrand[2].replace(/-/g, ' '));
      const cc = h.countryFromCity(cityName) || mNoBrand[1].toUpperCase();
      return { hotelName: `IHG Hotel ${cityName}`, cityName, countryCode: cc, hotelId: mNoBrand[3] };
    }
  }

  // Four Seasons: /paris/, /newyork/, /maui/, /saintjeancapferrat/
  if (source === 'fourseasons') {
    const segs = firstMeaningfulSegments(parsed.pathname).filter((s) => !GENERIC_PATH_SKIP.has(s.toLowerCase()));
    if (segs.length) {
      const locRaw = expandCompoundLocation(segs[0], h);
      const cc = h.countryFromCity(locRaw) || h.countryFromName(locRaw);
      const cityName = h.isKnownCity(locRaw) ? locRaw : '';
      return {
        hotelName: prependBrand('Four Seasons Hotel', locRaw, h),
        cityName,
        countryCode: cc,
        hotelId: '',
        urlCountryStrong: Boolean(cc && cityName)
      };
    }
  }

  // Accor family (all.accor.com, fairmont.com, sofitel.*, raffles.com, banyantree.com, etc.)
  if (source === 'accor') {
    // all.accor.com/hotel/1000/pullman-saigon-centre-ho-chi-minh-city.en.shtml
    const accSlug = decoded.match(/\/(?:hotel|rates)\/([a-z0-9]{3,8})\/([^/?#]+)/i);
    if (accSlug) {
      const fileSlug = accSlug[2].replace(/(?:\.[a-z]{2}(?:-[a-z]{2})?)?\.s?html?$/i, '');
      if (fileSlug && !/^(?:index|overview|rooms|rates)$/i.test(fileSlug)) {
        return { ...h.parseLocationSlug(fileSlug), hotelId: accSlug[1] };
      }
      return { ...h.emptyHotel(), hotelId: accSlug[1] };
    }
    const subBrandMap = [
      [/fairmont\./, 'Fairmont'],
      [/sofitel\./, 'Sofitel'],
      [/raffles\./, 'Raffles'],
      [/banyantree\./, 'Banyan Tree'],
      [/pullmanhotels\./, 'Pullman'],
      [/novotel\./, 'Novotel'],
      [/mercure\./, 'Mercure'],
      [/ibis\./, 'ibis'],
      [/mgallery\./, 'MGallery'],
      [/swissotel\./, 'Swissotel'],
      [/movenpick\./, 'Movenpick']
    ];
    const matchedBrand = subBrandMap.find(([re]) => re.test(host));
    if (matchedBrand) {
      const segs = firstMeaningfulSegments(parsed.pathname).filter((s) => !GENERIC_PATH_SKIP.has(s.toLowerCase()) && !/^\d+$/.test(s));
      if (segs.length) {
        const slug = segs[segs.length - 1];
        const loc = h.parseLocationSlug(slug);
        const raw = loc.hotelName || loc.cityName || h.titleCase(slug.replace(/-/g, ' '));
        return {
          hotelName: prependBrand(matchedBrand[1], raw, h),
          cityName: loc.cityName || (h.isKnownCity(raw) ? raw : ''),
          countryCode: loc.countryCode || h.countryFromCity(loc.cityName || raw),
          hotelId: ''
        };
      }
      const numId = decoded.match(/\/hotels?\/(\d+)(?:\.html?)?$/i);
      if (numId) return { ...h.emptyHotel(), hotelId: numId[1] };
    }
    const accId = decoded.match(/\/(?:hotel|rates)\/([a-z0-9]{3,6})(?:\/|$)/i);
    if (accId && /\d/.test(accId[1])) {
      return { ...h.emptyHotel(), hotelId: accId[1] };
    }
  }

  // Choice Hotels:
  //   - /{country-or-state}/{city}/{hotel-slug}/{code} (e.g. /united-states-of-america/tampa/quality-inn-.../ch100)
  //   - /{state}/{city}/{brand}-hotels/{code}
  if (source === 'choicehotels') {
    const m = decoded.match(/^\/([a-z-]+)\/([a-z-]+)\/([a-z0-9-]+)\/([a-z]{2}\d{2,5})(?:\/|$)/i);
    if (m) {
      const regionCc = h.countryFromName(m[1].replace(/-/g, ' '));
      const cityName = h.titleCase(m[2].replace(/-/g, ' '));
      const slug = m[3];
      let hotelName;
      if (/-hotels$/i.test(slug)) {
        const brand = h.titleCase(slug.replace(/-hotels$/i, '').replace(/-/g, ' '));
        hotelName = `${brand} ${cityName}`;
      } else {
        hotelName = h.titleCase(slug.replace(/-/g, ' '));
      }
      return {
        hotelName,
        cityName,
        countryCode: regionCc || h.countryFromCity(cityName),
        hotelId: m[4],
        urlCountryStrong: Boolean(regionCc)
      };
    }
  }

  // Best Western: /en_US/book/hotels-in-{city}/{hotel-slug}/propertyCode.{code}.html
  if (source === 'bestwestern') {
    const m = decoded.match(/\/hotels-in-([^/]+)\/([^/]+)\/propertyCode\.(\d+)/i);
    if (m) {
      const cityName = h.titleCase(m[1].replace(/-/g, ' '));
      const loc = h.parseLocationSlug(m[2], h.countryFromCity(cityName));
      return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: h.countryFromCity(cityName) || loc.countryCode, hotelId: m[3] };
    }
  }

  // Radisson: /en-us/hotels/{hotel-slug}[/deals/...]
  if (source === 'radisson') {
    const m = decoded.match(/\/hotels\/([^/?#]+)/i);
    if (m && !GENERIC_PATH_SKIP.has(m[1].toLowerCase())) {
      return { ...h.parseLocationSlug(m[1]), hotelId: '' };
    }
  }

  // Wyndham: /{brand}/{city-state}/{hotel-slug}/overview
  if (source === 'wyndham') {
    const m = decoded.match(/^\/([a-z-]+)\/([a-z-]+)\/([a-z0-9-]+)(?:\/overview|\/rooms|\/|$)/i);
    if (m && !GENERIC_PATH_SKIP.has(m[3].toLowerCase())) {
      const loc = h.parseLocationSlug(m[3]);
      return { ...loc, hotelId: '' };
    }
  }

  // Meliá / RIU / Iberostar: /en/hotels/{country}/{city}/{hotel-slug}
  if (source === 'melia' || source === 'riu' || source === 'iberostar') {
    const m3 = decoded.match(/\/hotels?\/([^/]+)\/([^/]+)\/([^/?#]+)/i);
    if (m3) {
      const cc = h.countryFromName(m3[1].replace(/-/g, ' '));
      const cityName = h.titleCase(m3[2].replace(/-/g, ' '));
      const loc = h.parseLocationSlug(m3[3], cc);
      return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: cc || loc.countryCode || h.countryFromCity(cityName), hotelId: '', urlCountryStrong: Boolean(cc) };
    }
    const m2 = decoded.match(/\/hotels?\/([^/]+)\/([^/?#]+)/i);
    if (m2) {
      const cityName = h.titleCase(m2[1].replace(/-/g, ' '));
      const loc = h.parseLocationSlug(m2[2], h.countryFromCity(cityName));
      return { hotelName: loc.hotelName, cityName: cityName || loc.cityName, countryCode: h.countryFromCity(cityName) || loc.countryCode, hotelId: '' };
    }
  }

  // Belmond: /hotels/{region}/{country}[/{city}]/{hotel-slug}/
  if (source === 'belmond') {
    const bm = decoded.match(/\/hotels\/(.+)/i);
    if (bm) {
      const parts = bm[1].split('/').map((s) => s.trim()).filter((s) => s && !GENERIC_PATH_SKIP.has(s.toLowerCase()));
      if (parts.length >= 2) {
        const slug = parts[parts.length - 1];
        const prefixParts = parts.slice(0, -1);
        const cc = prefixParts.map((p) => h.countryFromName(p.replace(/-/g, ' '))).find(Boolean) || '';
        const cityFromPrefix = prefixParts.slice().reverse().map((p) => h.titleCase(p.replace(/-/g, ' '))).find((c) => h.isKnownCity(c)) || '';
        const loc = h.parseLocationSlug(slug, cc);
        return {
          hotelName: loc.hotelName || h.titleCase(slug.replace(/-/g, ' ')),
          cityName: loc.cityName || cityFromPrefix,
          countryCode: cc || loc.countryCode || h.countryFromCity(cityFromPrefix),
          hotelId: '',
          urlCountryStrong: Boolean(cc)
        };
      }
    }
  }

  // Simple prefix-brand sites
  const segs = firstMeaningfulSegments(parsed.pathname).filter((s) => !GENERIC_PATH_SKIP.has(s.toLowerCase()));

  if (source === 'edition' && segs.length) {
    const locRaw = expandCompoundLocation(segs[0], h);
    const loc = h.parseLocationSlug(segs[0]);
    const city = loc.cityName || (h.isKnownCity(locRaw) ? locRaw : '');
    return { hotelName: `The ${locRaw} EDITION`, cityName: city, countryCode: loc.countryCode || h.countryFromCity(city || locRaw), hotelId: '' };
  }

  if (source === '1hotels' && segs.length) {
    const locRaw = expandCompoundLocation(segs[0], h);
    const loc = h.parseLocationSlug(segs[0]);
    const city = loc.cityName || (h.isKnownCity(locRaw) ? locRaw : '');
    return { hotelName: `1 Hotel ${locRaw}`, cityName: city, countryCode: loc.countryCode || h.countryFromCity(city || locRaw), hotelId: '' };
  }

  if (source === 'acehotel' && segs.length) {
    const locRaw = expandCompoundLocation(segs[0], h);
    const city = h.isKnownCity(locRaw) ? locRaw : '';
    return { hotelName: `Ace Hotel ${locRaw}`, cityName: city, countryCode: h.countryFromCity(locRaw), hotelId: '' };
  }

  if (source === 'thehoxton' && segs.length) {
    const prop = segs.length >= 2 ? segs[1] : segs[0];
    const cityRaw = h.titleCase(segs[0].replace(/-/g, ' '));
    const propRaw = h.titleCase(prop.replace(/-/g, ' '));
    const city = h.isKnownCity(cityRaw) ? cityRaw : '';
    return { hotelName: prependBrand('The Hoxton', propRaw, h), cityName: city, countryCode: h.countryFromCity(city || propRaw), hotelId: '' };
  }

  if (source === 'sonder') {
    const m = decoded.match(/\/destinations\/([^/]+)\/([^/?#]+)/i);
    if (m) {
      const cityName = h.titleCase(m[1].replace(/[-_]+/g, ' '));
      const prop = h.titleCase(m[2].replace(/[-_]+/g, ' '));
      return { hotelName: prependBrand('Sonder', prop, h), cityName, countryCode: h.countryFromCity(cityName), hotelId: '' };
    }
  }

  if (source === 'peninsula' && segs.length) {
    const cityRaw = expandCompoundLocation(segs[0], h);
    return { hotelName: prependBrand('The Peninsula', cityRaw, h), cityName: h.isKnownCity(cityRaw) ? cityRaw : '', countryCode: h.countryFromCity(cityRaw), hotelId: '' };
  }

  if (source === 'langham' && segs.length) {
    const idx = segs.findIndex((s) => /^the-langham$/i.test(s));
    const locSeg = idx >= 0 && segs[idx + 1] ? segs[idx + 1] : segs[segs.length - 1];
    const cityRaw = expandCompoundLocation(locSeg, h);
    return { hotelName: prependBrand('The Langham', cityRaw, h), cityName: h.isKnownCity(cityRaw) ? cityRaw : '', countryCode: h.countryFromCity(cityRaw), hotelId: '' };
  }

  if (source === 'shangri-la' && segs.length) {
    return parseShangriLaProperty(segs[0], segs[1] || '', h);
  }

  if (source === 'mandarinoriental' && segs.length) {
    const cityRaw = expandCompoundLocation(segs[0], h);
    const sub = segs[1] && !/^(?:luxury-hotel|stay|overview|rooms)$/i.test(segs[1]) ? h.titleCase(segs[1].replace(/-/g, ' ')) : '';
    const full = sub && !h.normKey(sub).includes(h.normKey(cityRaw)) ? `${cityRaw} ${sub}` : cityRaw;
    return { hotelName: prependBrand('Mandarin Oriental', full, h), cityName: h.isKnownCity(cityRaw) ? cityRaw : '', countryCode: h.countryFromCity(cityRaw), hotelId: '' };
  }

  const brandPrefixes = {
    kempinski: 'Kempinski',
    rosewood: 'Rosewood',
    sixsenses: 'Six Senses',
    omni: 'Omni',
    loews: 'Loews',
    citizenm: 'citizenM'
  };
  if (brandPrefixes[source] && segs.length) {
    const slug = segs[segs.length - 1];
    const loc = h.parseLocationSlug(slug);
    const base = loc.hotelName || loc.cityName || h.titleCase(slug.replace(/-/g, ' '));
    const cityFromSegs = segs.slice(0, -1).map((s) => h.titleCase(s.replace(/-/g, ' '))).find((c) => h.isKnownCity(c)) || '';
    const cityName = loc.cityName || cityFromSegs;
    return {
      hotelName: prependBrand(brandPrefixes[source], base, h),
      cityName,
      countryCode: loc.countryCode || h.countryFromCity(cityName),
      hotelId: ''
    };
  }

  // Remaining chains (nh-hotels, barcelo, aman, sonesta)
  if (segs.length) {
    const slug = segs[segs.length - 1];
    const ccFromSegs = segs.slice(0, -1).map((s) => h.countryFromName(s.replace(/-/g, ' '))).find(Boolean) || '';
    const loc = h.parseLocationSlug(slug, ccFromSegs);
    const cityFromSegs = segs.slice(0, -1).map((s) => h.titleCase(s.replace(/-/g, ' '))).find((c) => h.isKnownCity(c)) || '';
    const cityName = loc.cityName || cityFromSegs;
    return {
      hotelName: loc.hotelName || h.titleCase(slug.replace(/-/g, ' ')),
      cityName,
      countryCode: loc.countryCode || ccFromSegs || h.countryFromCity(cityName),
      hotelId: ''
    };
  }

  return h.hotelFromGenericPath(parsed.pathname);
}

function parseBookingEngine(parsed, qs, h) {
  const decoded = safeDecode(parsed.pathname || '');
  // direct-book.com/properties/hotel-name-direct, siteminder/book-directonline/properties/{slug}
  const prop = decoded.match(/\/(?:properties|property|hotel|hotels|ibe)\/([^/?#]+)/i);
  if (prop && !/^\d+$/.test(prop[1]) && !/^[a-f0-9-]{20,}$/i.test(prop[1]) && !/^(?:hotelbooking|search|book|booking|reservations?)$/i.test(prop[1])) {
    const cleaned = prop[1].replace(/-(?:direct|booking|reservations?)$/i, '');
    if (cleaned.length >= 3) {
      return { ...h.parseLocationSlug(cleaned), hotelId: '' };
    }
  }
  const hotelQ = qs.get('hotelName') || qs.get('propertyName') || '';
  if (hotelQ) return { hotelName: hotelQ.trim(), cityName: '', countryCode: '', hotelId: qs.get('hotel') || qs.get('hid') || '' };
  // Opaque numeric/UUID booking engine URL (e.g. be.synxis.com/?hotel=12345) → let CRW handle if configured
  return { ...h.emptyHotel(), hotelId: qs.get('hotel') || qs.get('hid') || qs.get('Hotel') || '' };
}

export function parseBoutiqueHost(hostname, h) {
  let host = cleanDomain(hostname);
  host = host.replace(/^(book|booking|reservations|reserve|stay|rooms|hotel|go|secure|be|m|mobile|en|global|web|www\d*)\./, '');
  const tldCc = ccTldCountry(host);
  const labels = host.split('.').filter(Boolean);
  // Strip ccTLD second-level prefixes like .co.uk, .com.au, .co.jp, .ne.jp, .or.jp, .com.br
  if (labels.length >= 3 && /^(?:co|com|org|net|ac|gov|ne|or|go|ed|gr)$/i.test(labels[labels.length - 2])) {
    labels.splice(-2, 2);
  } else if (labels.length >= 2) {
    labels.pop();
  }
  const rawLabel = labels.join('-').trim();
  if (!rawLabel) return { hotelName: '', cityName: '', countryCode: tldCc, rawDomainLabel: '' };

  let slug = rawLabel.replace(/_+/g, '-').toLowerCase();
  // Expand article-prefixed hyphenated tokens (`leplaza-brussels` -> `le-plaza-brussels`)
  if (slug.includes('-')) {
    slug = slug.split('-').map((part) => {
      const m = part.match(/^(le|la|el|the)([a-z]{4,})$/);
      if (m && h.isCoreSegWord && h.isCoreSegWord(m[2])) return `${m[1]}-${m[2]}`;
      return part;
    }).join('-');
  }
  // Segment hyphenless boutique domains cleanly without shredding single proper nouns
  // (theritzlondon -> the-ritz-london, seelbachhilton -> seelbach-hilton, marienlyst -> marienlyst)
  if (!slug.includes('-') && slug.length >= 7) {
    let tailCity = '';
    const abbrevMap = { nyc: 'new york', ny: 'new york', la: 'los angeles', sf: 'san francisco', dc: 'washington' };
    let stem = slug;
    for (const [abbr, full] of Object.entries(abbrevMap)) {
      if (stem.endsWith(abbr) && stem.length - abbr.length >= 5) {
        const prefixSeg = h.segmentWords(stem.slice(0, -abbr.length));
        if (prefixSeg.length >= 2 || HOTEL_DOMAIN_WORDS.test(stem.slice(0, -abbr.length))) {
          stem = stem.slice(0, -abbr.length);
          tailCity = full;
          break;
        }
      }
    }
    const seg = h.segmentWords(stem);
    const hasCoreWord = h.isCoreSegWord ? seg.some((w) => w.length >= 3 && h.isCoreSegWord(w)) : true;
    // Require at least one core vocabulary/brand/major-city word so proper nouns like `marienlyst`
    // are never split on an obscure WORLD_CITIES fragment (`marie` + `nlyst`)!
    const cleanSeg = seg.length > 1 && hasCoreWord
      && seg.every((w) => w.length >= 3 || /^(?:the|st|de|la|le|du|of|at|by|in|on)$/i.test(w))
      && seg.filter((w) => w.length <= 2).length <= 1;
    if (cleanSeg) {
      slug = seg.join('-') + (tailCity ? '-' + tailCity.replace(/\s+/g, '-') : '');
    } else if (tailCity) {
      slug = stem + '-' + tailCity.replace(/\s+/g, '-');
    }
  }

  const loc = h.parseLocationSlug(slug, tldCc);
  let hotelName = loc.hotelName;
  if (loc.cityName && h.normKey(hotelName).split(' ').length <= 2 && !h.normKey(hotelName).includes(h.normKey(loc.cityName))) {
    if (/^(?:the\s+)?(?:ritz|savoy|plaza|dorchester|peninsula|langham|standard|edition|hoxton|ace|w)$/i.test(hotelName)) {
      hotelName = `${hotelName} ${loc.cityName}`;
    }
  }
  return {
    hotelName: hotelName || h.titleCase(slug.replace(/-/g, ' ')),
    cityName: loc.cityName,
    countryCode: loc.countryCode || tldCc,
    rawDomainLabel: rawLabel
  };
}

export function parseGenericHotel(parsed, h) {
  const hostInfo = parseBoutiqueHost(parsed.hostname, h);
  const segs = safeDecode(parsed.pathname || '')
    .split('/')
    .map((s) => s.replace(/\.(?:html?|php|aspx?|cfm|jsp|do)$/i, '').trim())
    .filter((s) => s && !GENERIC_PATH_SKIP.has(s.toLowerCase()) && !/^\d+$/.test(s) && s.length > 2);

  // Extract city/country from earlier path segments (e.g. dorchestercollection.com/it/milano/hotel-principe-di-savoia/)
  let pathCityFromSegs = '';
  let pathCcFromSegs = '';
  if (segs.length >= 2) {
    for (const seg of segs.slice(0, -1)) {
      const candidate = h.titleCase(seg.replace(/[-_]+/g, ' '));
      const cc = h.countryFromCity(candidate);
      if (cc && h.isKnownCity(candidate)) {
        pathCityFromSegs = candidate;
        pathCcFromSegs = cc;
        break;
      }
      const cName = h.countryFromName(candidate);
      if (cName && !pathCcFromSegs) pathCcFromSegs = cName;
    }
  }

  const bestSeg = segs.length ? segs.slice().sort((a, b) => b.length - a.length)[0] : '';
  const pathInfo = bestSeg
    ? { ...h.parseLocationSlug(bestSeg, pathCcFromSegs || hostInfo.countryCode), hotelId: '' }
    : h.emptyHotel();

  const pathCityCc = pathInfo.hotelName ? h.countryFromCity(pathInfo.hotelName) : '';
  const pathIsCityOnly = pathInfo.hotelName && !pathInfo.cityName && h.isKnownCity(pathInfo.hotelName)
    && (!hostInfo.countryCode || !pathCityCc || pathCityCc === hostInfo.countryCode);
  if (pathIsCityOnly && hostInfo.hotelName) {
    return {
      hotelName: hostInfo.hotelName,
      cityName: pathInfo.hotelName,
      countryCode: pathCityCc || hostInfo.countryCode,
      hotelId: '',
      rawDomainLabel: hostInfo.rawDomainLabel
    };
  }

  // If the domain itself explicitly names a hotel (e.g. theritzlondon.com/afternoon-tea,
  // regencyplazasharm.com/regencyplaza/), prefer the cleaner domain hotel name when path
  // is a subpage or unsegmented abbreviation!
  if (hostInfo.hotelName && HOTEL_DOMAIN_WORDS.test(hostInfo.rawDomainLabel || hostInfo.hotelName)) {
    const pathLooksLikeHotel = pathInfo.hotelName && HOTEL_DOMAIN_WORDS.test(pathInfo.hotelName) && /\s/.test(pathInfo.hotelName);
    if (!pathLooksLikeHotel) {
      return {
        hotelName: hostInfo.hotelName,
        cityName: hostInfo.cityName || pathInfo.cityName || pathCityFromSegs,
        countryCode: hostInfo.countryCode || pathInfo.countryCode || pathCcFromSegs || h.countryFromCity(hostInfo.cityName || pathInfo.cityName || pathCityFromSegs),
        hotelId: '',
        rawDomainLabel: hostInfo.rawDomainLabel
      };
    }
  }

  const chosenCity = pathInfo.cityName || pathCityFromSegs || (pathInfo.hotelName ? '' : hostInfo.cityName);
  const chosenCc = pathInfo.countryCode || pathCcFromSegs || h.countryFromCity(chosenCity) || hostInfo.countryCode;
  let chosenHotel = pathInfo.hotelName || hostInfo.hotelName;
  // Multi-property chain domains (`sunrise-resorts.com/ru/holidays-resort`, `pickalbatros.com/laguna-vista-hotel-...`):
  // when path explicitly names a property and host is a short chain brand stem, prepend the brand stem!
  if (pathInfo.hotelName && hostInfo.hotelName) {
    const rawHost = String(hostInfo.rawDomainLabel || '').toLowerCase();
    const isPluralChain = /(?:^|-)(?:hotels|resorts|inns|suites)$/.test(rawHost) || (!HOTEL_DOMAIN_WORDS.test(rawHost) && !rawHost.includes('collection'));
    const brandStem = hostInfo.hotelName.replace(/\b(?:hotels|resorts|inns|suites|group|hospitality)\b/gi, '').replace(/\s+/g, ' ').trim();
    const stemWords = brandStem.split(' ').filter(Boolean);
    if (isPluralChain && stemWords.length === 1 && brandStem.length >= 5 && !/^(?:hotel|resort|travel|booking|state|parks|luxury|grand)$/i.test(brandStem)
        && !h.normKey(pathInfo.hotelName).includes(h.normKey(brandStem))
        && HOTEL_DOMAIN_WORDS.test(pathInfo.hotelName)) {
      chosenHotel = `${brandStem} ${pathInfo.hotelName}`;
    }
  }
  return {
    hotelName: chosenHotel,
    cityName: chosenCity,
    countryCode: chosenCc,
    hotelId: '',
    rawDomainLabel: hostInfo.rawDomainLabel
  };
}

export function parseSiteSpecific(parsed, qs, source, h) {
  if (source === 'expedia' || source === 'hotels' || source === 'orbitz' || source === 'travelocity'
      || source === 'cheaptickets' || source === 'ebookers' || source === 'wotif' || source === 'vrbo') {
    return parseExpediaGroup(parsed, qs, source, h);
  }
  if (source === 'booking') return parseBooking(parsed, qs, h);
  if (source === 'agoda') return parseAgoda(parsed, qs, h);
  if (source === 'trip') return parseTripCom(parsed, qs, h);
  if (source === 'kayak' || source === 'momondo' || source === 'hotelscombined'
      || source === 'cheapflights' || source === 'swoodoo' || source === 'checkfelix') {
    return parseKayakFamily(parsed, h);
  }
  if (source === 'tripadvisor') return parseTripadvisor(parsed, h);
  if (source === 'google') return parseGoogle(parsed, qs, h);
  if (source === 'priceline') return parsePriceline(parsed, qs, h);
  if (source === 'trivago') return parseTrivago(parsed, qs, h);
  if (source === 'skyscanner') return parseSkyscanner(parsed, qs, h);
  if (source === 'airbnb') return parseAirbnb(parsed, qs, h);

  const otherOtas = new Set([
    'hotwire', 'vio', 'super', 'hostelworld', 'lastminute', 'hrs', 'logitravel',
    'destinia', 'edreams', 'opodo', 'cheapoair', 'hopper', 'klook', 'makemytrip',
    'goibibo', 'cleartrip', 'despegar', 'traveloka', 'tiket', 'zenhotels',
    'ostrovok', 'jalan', 'rakuten'
  ]);
  if (otherOtas.has(source)) return parseOtherOta(parsed, qs, source, h);

  const luxury = new Set([
    'tablethotels', 'mrandmrssmith', 'luxuryescapes', 'secretescapes', 'virtuoso',
    'slh', 'lhw', 'preferredhotels', 'relaischateaux', 'splendia', 'kiwicollection'
  ]);
  if (luxury.has(source)) return parseLuxuryCollection(parsed, source, h);

  const brands = new Set([
    'marriott', 'ritzcarlton', 'hilton', 'hyatt', 'ihg', 'accor', 'fourseasons',
    'wyndham', 'choicehotels', 'bestwestern', 'radisson', 'melia', 'nh-hotels',
    'barcelo', 'riu', 'iberostar', 'kempinski', 'rosewood', 'mandarinoriental',
    'peninsula', 'shangri-la', 'langham', 'belmond', 'aman', 'sixsenses', 'omni',
    'loews', 'sonesta', 'citizenm', 'edition', '1hotels', 'acehotel', 'thehoxton',
    'sonder', 'brand'
  ]);
  if (brands.has(source)) return parseHotelBrand(parsed, qs, source, h);

  if (source === 'booking-engine') return parseBookingEngine(parsed, qs, h);

  return parseGenericHotel(parsed, h);
}
