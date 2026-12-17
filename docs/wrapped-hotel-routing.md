# Wrapped Hotel URL Routing & Zero-404 Architecture

Production routes wrapped hotel URLs (`cheapgetaway.com/<any hotel URL>`) through **two coordinated layers** so that every valid travel link works seamlessly, every real site route/API/asset stays untouched, and **no wrapped or unknown path ever returns HTTP 404**:

1. **Cloudflare Worker (`workers/cheapgetaway-expedia-import.mjs`)** — the existing `cheapgetaway-expedia-import` Worker running at Cloudflare's edge before Vercel.
2. **Vercel (`vercel.json`)** — static hosting, serverless functions (`/api/*`), apex canonicalization fallback, explicit scheme/OTA/brand rewrites, and a zero-404 universal catch-all rewrite to `/import.html`.

---

## Layer 1: Cloudflare Worker (`workers/cheapgetaway-expedia-import.mjs`)

Historically, the Worker always fetched `/import` on the incoming hostname. On apex (`cheapgetaway.com`), Vercel then redirected `/import` to `www.cheapgetaway.com/import`, dropping both the wrapped hotel path and its date query parameters.

The upgraded Worker solves both apex preservation and wildcard-route safety in three steps:

1. **Apex canonicalization FIRST (307)**: Any request to `cheapgetaway.com` immediately returns `307 Temporary Redirect` to `https://www.cheapgetaway.com<pathname><search>`, preserving literal `//`, trailing slashes, percent-encoded schemes, query params (including hotel `u`/`url`), and HTTP method.
2. **Site-native passthrough on `www.cheapgetaway.com`**: `isSiteNativePath(url.pathname)` passes all real site routes directly through `fetch(request)` to Vercel untouched:
   - Homepage: `/`
   - Reserved prefixes: `/api`, `/api/*`, `/assets`, `/assets/*`, `/_vercel`, `/_vercel/*` (used by `/_vercel/image`), `/.well-known`, `/.well-known/*`
   - All 18 HTML pages (both clean URL and `.html` form) plus `/travorium-landing`: `index`, `search-results`, `hotel-detail`, `checkout`, `booking-confirmed`, `my-trips`, `sign-in`, `import`, `about`, `contact`, `help`, `privacy`, `terms`, `join-the-club`, `webinar-optin`, `webinar-optin-creator`, `registration-confirmed`, `travorium-landing`, `404`
   - Root static files & assets: `/favicon.ico`, `/robots.txt`, `/sitemap.xml`, `/support.js`, `/cg-*.js`, and single-segment root static files (`*.png`, `*.webp`, `*.svg`, `*.css`, `*.woff2`, `*.ico`, `*.json`, `*.jpg`, `*.jpeg`, `*.webmanifest`). Note that single-segment matching prevents paths like `/www.hotel.com/photo.png` from being misclassified as site assets.
3. **Invisible zero-404 proxy**: Every other path on `www.cheapgetaway.com` (full `https://` wraps, slash-collapsed `https:/` wraps, URL-encoded `https%3A` wraps, host-only OTA/brand/boutique domains, or arbitrary unmatched paths) proxies invisibly to `new URL('/import', url.origin)` via `fetch(new Request(dest, request))` — preserving request headers, keeping the browser's address bar unchanged, returning HTTP 200, and avoiding Vercel's `cleanUrls` 308 `.html`-stripping redirect on `.html`-suffixed hotel URLs (such as Booking.com links).

Because `isSiteNativePath('/import')` is `true` and Cloudflare prevents same-zone Worker recursion, proxying to `/import` can never redirect-loop.

---

## Layer 2: Vercel (`vercel.json`)

`vercel.json` provides full zero-404 routing even when requests hit Vercel directly (preview deployments, `.vercel.app` URLs, or paths not intercepted by Cloudflare Worker routes):

### Redirects (run before filesystem & rewrites)
1. **Apex canonicalization** (`redirects[0]`): Host-restricted `cheapgetaway.com` → `https://www.cheapgetaway.com/:path` (`permanent: false`, status `307`) using `/:path(.*)` — **never** `/:path*`, which rejects embedded empty segments (`//`) and trailing slashes.
2. **Legacy club landing** (`redirects[1]`): `/travorium-landing` → `/join-the-club` (`permanent: true`, status `308`).

### Rewrites (run after Vercel's `filesystem` stage, in first-match order)
1. **LiteAPI proxy (must stay first)**: `/api/liteapi/:path*` → `/api/liteapi?path=:path*`.
2. **Explicit scheme rewrites** → `/import.html`:
   - Canonical lowercase: `/https\://:wrapped(.*)`, `/https\:/:wrapped(.*)`, `/http\://:wrapped(.*)`, `/http\:/:wrapped(.*)`
   - URL-encoded schemes: `/https%3A:wrapped(.*)`, `/https%3a:wrapped(.*)`, `/http%3A:wrapped(.*)`, `/http%3a:wrapped(.*)`, `/HTTPS%3A:wrapped(.*)`, `/HTTP%3A:wrapped(.*)`
   - Uppercase schemes: `/HTTPS\://:wrapped(.*)`, `/HTTPS\:/:wrapped(.*)`, `/HTTP\://:wrapped(.*)`, `/HTTP\:/:wrapped(.*)`
3. **Explicit OTA & major hotel brand host rewrites** → `/import.html`:
   - Preserves the legacy `.com` / `www.*.com` rules for the original 10 OTAs (`expedia`, `hotels`, `booking`, `kayak`, `priceline`, `agoda`, `tripadvisor`, `orbitz`, `travelocity`, `google`).
   - Adds universal subdomain + multi-TLD + optional trailing-slash host rules (`/((?:[a-zA-Z0-9-]+\.)*<brand>\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})*)(/.*)?`) for **46 travel & hotel brands**: `expedia`, `hotels`, `hoteles`, `booking`, `kayak`, `priceline`, `agoda`, `tripadvisor`, `orbitz`, `travelocity`, `cheaptickets`, `google`, `trip`, `trivago`, `skyscanner`, `momondo`, `hotwire`, `hotelscombined`, `hostelworld`, `vio`, `super`, `lastminute`, `ebookers`, `wotif`, `marriott`, `hilton`, `hyatt`, `ihg`, `accor`, `fourseasons`, `ritzcarlton`, `wyndhamhotels`, `choicehotels`, `bestwestern`, `radissonhotels`, `melia`, `nh-hotels`, `tablethotels`, `mrandmrssmith`, `airbnb`, `vrbo`, `hrs`, `klook`, `makemytrip`, `despegar`, `zenhotels`.
4. **Universal zero-404 catch-all rewrite (last rule)** → `/import.html`:
   - Matches every non-root path (`/.+`) except a strict negative lookahead excluding:
     - Reserved prefixes: `(?:api|assets|_vercel|\.well-known)(?:/|$)` (note that `/api.hotels.com/room` and `/assets.hotel.com/stay` are **not** excluded and correctly rewrite to `/import.html`)
     - Root static files: `(?:favicon\.ico|robots\.txt|sitemap\.xml|support\.js|cg-[a-z0-9-]+\.js)$`
     - All 18 HTML pages + `travorium-landing` (clean or `.html`, end-anchored so `/about.com/hotels` and `/help.booking.com/en` still rewrite to `/import.html`)

### `vercel.json` `path-to-regexp` Invariants
`@vercel/routing-utils` compiles every `source` with `path-to-regexp` v6 (`strict: true, sensitive: true, delimiter: '/'`) and also validates `new RegExp(source)`:
- Escape literal colons as `\\:` in JSON (`\:` in string value).
- Never begin a top-level `(...)` group with `?` — wrap negative lookaheads inside an outer group like `/((?!...).+)`.
- Use `.+` (not `.*`) on the catch-all so `/` is never matched.
- When adding a new root HTML page or root static file to the repository, add it to **both** the `vercel.json` catch-all exclusion and `workers/cheapgetaway-expedia-import.mjs`'s `isSiteNativePath`. `tests/wrap-routing.test.mjs` and `tests/wrap-worker.test.mjs` automatically scan the repo root and fail if any real file is left unexcluded.

> **Note on `cleanUrls: true` + `.html` wrapped URLs**: When a `.html`-suffixed wrap (e.g. Booking.com) bypasses the Cloudflare Worker and hits Vercel directly, Vercel's `cleanUrls` stage runs first and returns a `308` stripping `.html`; following the `308` hits the rewrite and serves `/import.html` (`200`). When the Cloudflare Worker intercepts it at the edge, it returns `200` immediately without a redirect.

---

## Safe Production Rollout

Do **not** create a second Cloudflare Worker or alter DNS records. Roll out in two steps:

### Step 1: Deploy Vercel (`vercel.json` + site changes)
Merge to `main` so Vercel builds and promotes the production deployment. Even before touching Cloudflare, every path that reaches Vercel (including `/trip.com/hotels/...`, `/theritzlondon.com/rooms`, and unknown paths) immediately stops returning `404` and serves `/import.html` (`200`).

### Step 2: Update the Existing `cheapgetaway-expedia-import` Cloudflare Worker

Upload the updated `workers/cheapgetaway-expedia-import.mjs` to the existing Worker script (retaining existing settings/bindings):

```bash
# Required env vars: CLOUDFLARE_API_TOKEN, CF_ACCOUNT_ID, CF_ZONE_ID
# 1. Inspect current Worker routes (read-only) before making any changes:
curl -sS "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/workers/routes" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" | jq '.result[] | {id, pattern, script}'

# 2. Deploy updated ES-module Worker code to the EXISTING script name:
curl -sS -X PUT \
  "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/workers/scripts/cheapgetaway-expedia-import" \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  -F 'metadata={"main_module":"cheapgetaway-expedia-import.mjs","compatibility_date":"2026-12-17"};type=application/json' \
  -F 'cheapgetaway-expedia-import.mjs=@workers/cheapgetaway-expedia-import.mjs;type=application/javascript+module' | jq '{success, errors}'
```

#### Choosing the Cloudflare Route Strategy

- **Option A — Wildcard Route Migration (Recommended once Step 2 is verified on existing routes)**:
  Because `isSiteNativePath()` passes all native pages, `/api/*`, `/assets/*`, `/_vercel/*`, and root static files directly to Vercel, you can replace the long list of per-OTA Worker routes with just two wildcard routes:
  ```bash
  # Add the two wildcard routes pointing to the existing Worker:
  for pattern in "cheapgetaway.com/*" "www.cheapgetaway.com/*"; do
    curl -sS -X POST \
      "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/workers/routes" \
      -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
      -H "Content-Type: application/json" \
      --data "{\"pattern\":\"${pattern}\",\"script\":\"cheapgetaway-expedia-import\"}" | jq '{success, result, errors}'
  done
  ```
  Verify the full curl checklist below (especially `/`, `/api/import-url`, `/api/liteapi/data/hotels`, `/_vercel/image`, `/assets/cg-logo.png`, `/cg-api.js`, `/travorium-landing`), then delete the now-redundant specific per-OTA route IDs:
  ```bash
  # Delete an old redundant route by ID (only AFTER wildcard verification passes):
  # curl -sS -X DELETE "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/workers/routes/${OLD_ROUTE_ID}" \
  #   -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" | jq '{success, errors}'
  ```
  **Rollback**: Re-add the previous specific route patterns (saved from Step 2.1) and delete the two wildcard route IDs.

- **Option B — Conservative (Keep Existing Specific Worker Routes)**:
  Leave the existing Cloudflare Worker route list untouched after updating the Worker script. Existing OTA + `/https:*`/`/http:*` routes continue running at the Cloudflare edge, while `vercel.json`'s 46 brand rewrites + universal zero-404 catch-all guarantee HTTP 200 for every other domain and unmatched path on Vercel.

---

## Verification

### Automated Tests (Local)
Run the full Node test suite (Node 22+):

```bash
node --test tests/*.test.mjs
```

Or run the routing & Worker suites directly:

```bash
node --test tests/wrap-worker.test.mjs tests/wrap-routing.test.mjs
```

### Post-Deploy Live `curl` Checklist

```bash
# 1. Apex canonicalization — MUST return 307 preserving full path + query (never /import):
for path in \
  "/" \
  "/https://www.booking.com/hotel/us/the-plaza-new-york.html?checkin=2027-01-10&checkout=2027-01-12" \
  "/https:/www.hotels.com/ho105375/hotel-valley-ho-scottsdale-united-states-of-america/?chkin=2027-01-10&chkout=2027-01-12" \
  "/trip.com/hotels/london-hotel-detail-123?checkIn=2027-01-10&checkOut=2027-01-12" \
  "/theritzlondon.com/rooms?checkin=2027-01-10"; do
  echo "=== APEX ${path} ==="
  curl -sI "https://cheapgetaway.com${path}" | grep -iE '^(http/|location:)'
done

# 2. WWW wrapped & arbitrary paths — MUST return HTTP 200 text/html (ZERO 404s):
for path in \
  "/https://www.booking.com/hotel/us/the-plaza-new-york.html?checkin=2027-01-10&checkout=2027-01-12" \
  "/https:/www.theritzlondon.com/?checkin=2027-01-10" \
  "/https%3A%2F%2Fwww.trip.com%2Fhotels%2Fdetail" \
  "/HTTPS://www.expedia.com/New-York-Hotels.h12345.Hotel-Information" \
  "/trip.com/hotels/london-hotel-detail-123" \
  "/www.marriott.com/en-us/hotels/nycmq/overview/" \
  "/theritzlondon.com/rooms" \
  "/www.claridges.co.uk/" \
  "/some-hotel.com/stay" \
  "/nonexistent-page"; do
  code=$(curl -sL -o /dev/null -w '%{http_code} %{content_type}' "https://www.cheapgetaway.com${path}")
  echo "WWW WRAP ${path} -> ${code}"
done

# 3. WWW native site routes & assets — MUST serve real site responses (NEVER import.html):
for path in \
  "/" \
  "/search-results" \
  "/hotel-detail" \
  "/about" \
  "/import" \
  "/assets/cg-logo.png" \
  "/cg-api.js" \
  "/favicon.ico"; do
  code=$(curl -sI "https://www.cheapgetaway.com${path}" | head -n 1)
  ctype=$(curl -sI "https://www.cheapgetaway.com${path}" | grep -i '^content-type:' | tr -d '\r')
  echo "NATIVE ${path} -> ${code} (${ctype})"
done

# 4. Legacy redirect & API endpoints:
curl -sI "https://www.cheapgetaway.com/travorium-landing" | grep -iE '^(http/|location:)'
curl -sS -X POST "https://www.cheapgetaway.com/api/import-url" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://www.booking.com/hotel/us/the-plaza-new-york.html?checkin=2027-01-10&checkout=2027-01-12"}' | jq '{ok, hotelName, checkin, checkout, liteHotelId, searchResultsPath}'
```

