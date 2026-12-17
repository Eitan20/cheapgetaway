// Source for the existing Cloudflare Worker of the same name (not a new service).
// Safe to attach to BOTH the existing specific wrap routes AND wildcard routes
// (`cheapgetaway.com/*` and `www.cheapgetaway.com/*`) without intercepting real
// site pages, API endpoints, or static assets.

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

export default {
  async fetch(request) {
    const url = new URL(request.url);
    // Canonicalize BEFORE rewriting: Vercel's domain redirect otherwise sees
    // /import, not the wrapped hotel URL, and loses the hotel path and dates.
    if (url.hostname === 'cheapgetaway.com') {
      url.hostname = 'www.cheapgetaway.com';
      return Response.redirect(url.toString(), 307);
    }

    // Native pages, APIs, and static assets pass straight through to the Vercel
    // origin untouched so the Worker can safely run on `www.cheapgetaway.com/*`.
    if (isSiteNativePath(url.pathname)) {
      return fetch(request);
    }

    // Any wrapped hotel URL (scheme-prefixed, slash-collapsed, URL-encoded,
    // host-only OTA/brand/boutique domain) or unknown path proxies invisibly to
    // /import so the browser retains the URL and never sees a 404.
    const dest = new URL('/import', url.origin);
    return fetch(new Request(dest, request));
  }
};
