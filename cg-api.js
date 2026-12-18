// cg-api.js — shared liteAPI fetch helper for the static site drop.
//
// Usage: window.cgApiFetch(path, options) -> Promise<Response>
//   path: e.g. 'data/hotel?hotelId=lp1a278' or 'hotels/rates' (leading slash optional)
//   options: standard fetch RequestInit (method, headers, body, ...)
//
// All traffic goes through the same-origin serverless proxy
// (/api/liteapi/<path>), which injects the API key server-side. There is no
// client-side direct-to-liteAPI fallback — no key is embedded here.

(function (global) {
  const CACHE_PREFIX = 'cg_api_cache:v1:';
  const MEM_MAX_ENTRIES = 120;
  const memCache = Object.create(null);
  const memOrder = [];
  const inFlight = Object.create(null);

  function normalizePath(path) {
    return String(path || '').replace(/^\/+/, '');
  }

  function proxyHeaders(callerHeaders) {
    // The proxy injects X-API-Key itself; forward caller headers minus any key.
    const h = Object.assign({ 'accept': 'application/json' }, callerHeaders || {});
    delete h['X-API-Key'];
    delete h['x-api-key'];
    return h;
  }

  function getSessionStorage() {
    try {
      if (global && global.sessionStorage) return global.sessionStorage;
      if (typeof sessionStorage !== 'undefined') return sessionStorage;
    } catch (e) { /* private mode / blocked storage */ }
    return null;
  }

  function getCachePolicy(method, normPath) {
    if (method !== 'GET') return null;
    if (/^(rates\/prebook|rates\/book|bookings)/i.test(normPath)) return null;
    const base = normPath.split('?')[0];
    if (base === 'data/facilities' || base === 'data/hotelTypes') {
      return { ttlMs: 24 * 60 * 60 * 1000, persist: true };
    }
    if (base === '__env') {
      return { ttlMs: 60 * 60 * 1000, persist: true };
    }
    if (base === 'data/hotel') {
      return { ttlMs: 15 * 60 * 1000, persist: true };
    }
    if (base === 'data/reviews' || base === 'data/hotels' || base === 'data/hotel/ask') {
      return { ttlMs: 10 * 60 * 1000, persist: false };
    }
    return null;
  }

  function getDefaultTimeoutMs(normPath) {
    if (/^(rates\/prebook|rates\/book|bookings)/i.test(normPath)) return 26000;
    if (/^hotels\/rates(?:\?|$)/i.test(normPath)) return 14000;
    return 10000;
  }

  function makeJsonResponse(text, status, cacheHeader) {
    const hdrs = { 'content-type': 'application/json' };
    if (cacheHeader) hdrs['x-cg-client-cache'] = cacheHeader;
    if (typeof Response === 'function') {
      return new Response(text, { status: status || 200, headers: hdrs });
    }
    return {
      ok: status >= 200 && status < 300,
      status: status || 200,
      headers: {
        get: function (k) { return hdrs[String(k || '').toLowerCase()] || null; }
      },
      text: function () { return Promise.resolve(text); },
      json: function () { return Promise.resolve(text ? JSON.parse(text) : null); },
      clone: function () { return makeJsonResponse(text, status, cacheHeader); }
    };
  }

  function readMem(key, now) {
    const entry = memCache[key];
    if (!entry) return null;
    if (now - entry.ts >= entry.ttlMs) {
      delete memCache[key];
      return null;
    }
    return entry;
  }

  function writeMem(key, entry) {
    if (!memCache[key]) {
      memOrder.push(key);
      while (memOrder.length > MEM_MAX_ENTRIES) {
        const oldest = memOrder.shift();
        if (oldest && oldest !== key) delete memCache[oldest];
      }
    }
    memCache[key] = entry;
  }

  function evictSessionCache(storage) {
    try {
      const keys = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0) keys.push(k);
      }
      const removeCount = Math.max(1, Math.ceil(keys.length / 2));
      for (let j = 0; j < removeCount && j < keys.length; j++) {
        storage.removeItem(keys[j]);
      }
    } catch (e) { /* ignore */ }
  }

  function readSession(key, ttlMs, now) {
    const storage = getSessionStorage();
    if (!storage) return null;
    let raw;
    try { raw = storage.getItem(CACHE_PREFIX + key); } catch (e) { return null; }
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.text !== 'string' || !parsed.text) return null;
      const age = now - Number(parsed.ts || 0);
      if (!isFinite(age) || age < 0 || age >= ttlMs) {
        try { storage.removeItem(CACHE_PREFIX + key); } catch (e) {}
        return null;
      }
      return { ts: parsed.ts, ttlMs: ttlMs, status: 200, text: parsed.text };
    } catch (e) {
      try { storage.removeItem(CACHE_PREFIX + key); } catch (e2) {}
      return null;
    }
  }

  function writeSession(key, text, ts) {
    const storage = getSessionStorage();
    if (!storage) return;
    // Skip very large payloads to keep sessionStorage headroom for rate snapshots
    if (text.length > 260000) return;
    const payload = JSON.stringify({ ts: ts, text: text });
    try {
      storage.setItem(CACHE_PREFIX + key, payload);
    } catch (e) {
      evictSessionCache(storage);
      try { storage.setItem(CACHE_PREFIX + key, payload); } catch (e2) {}
    }
  }

  function isCacheableJsonText(text) {
    if (typeof text !== 'string' || !text) return false;
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') return false;
      if (parsed.error) return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  function fetchWithTimeout(url, opts, timeoutMs) {
    if (opts.signal || typeof AbortController !== 'function' || typeof setTimeout !== 'function' || !(timeoutMs > 0)) {
      return fetch(url, opts);
    }
    const ctl = new AbortController();
    const timer = setTimeout(function () {
      try { ctl.abort(); } catch (e) {}
    }, timeoutMs);
    const reqOpts = Object.assign({}, opts, { signal: ctl.signal });
    return fetch(url, reqOpts).finally(function () {
      clearTimeout(timer);
    });
  }

  async function cgApiFetch(path, options) {
    const normPath = normalizePath(path);
    const url = '/api/liteapi/' + normPath;
    const opts = Object.assign({}, options);
    const method = String(opts.method || 'GET').toUpperCase();
    const bypassCache = Boolean(opts.bypassCache);
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : getDefaultTimeoutMs(normPath);
    delete opts.bypassCache;
    delete opts.timeoutMs;
    opts.headers = proxyHeaders(options && options.headers);

    const policy = !bypassCache ? getCachePolicy(method, normPath) : null;
    if (policy) {
      const now = Date.now();
      const memHit = readMem(normPath, now);
      if (memHit) {
        return makeJsonResponse(memHit.text, memHit.status, 'HIT');
      }
      if (policy.persist) {
        const sessHit = readSession(normPath, policy.ttlMs, now);
        if (sessHit) {
          writeMem(normPath, sessHit);
          return makeJsonResponse(sessHit.text, sessHit.status, 'HIT');
        }
      }

      if (!opts.signal) {
        let flight = inFlight[normPath];
        if (!flight) {
          flight = (async function () {
            const ctl = (typeof AbortController === 'function' && typeof setTimeout === 'function') ? new AbortController() : null;
            const timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, timeoutMs) : null;
            try {
              const reqOpts = ctl ? Object.assign({}, opts, { signal: ctl.signal }) : opts;
              const res = await fetch(url, reqOpts);
              const text = await res.text();
              const ok = Boolean(res.ok);
              const status = res.status || (ok ? 200 : 500);
              if (ok && status === 200 && isCacheableJsonText(text)) {
                const ts = Date.now();
                const entry = { ts: ts, ttlMs: policy.ttlMs, status: status, text: text };
                writeMem(normPath, entry);
                if (policy.persist) writeSession(normPath, text, ts);
              }
              return { status: status, text: text };
            } finally {
              if (timer) clearTimeout(timer);
            }
          })();
          inFlight[normPath] = flight;
          flight.finally(function () {
            if (inFlight[normPath] === flight) delete inFlight[normPath];
          });
        }
        const shared = await flight;
        return makeJsonResponse(shared.text, shared.status, 'MISS');
      }
    }

    return fetchWithTimeout(url, opts, timeoutMs);
  }

  global.cgApiFetch = cgApiFetch;
})(typeof window !== 'undefined' ? window : this);
