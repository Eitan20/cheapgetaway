// cg-rates.js — shared rate-math & rate-stabilization helpers for the static site drop.
//
// Loaded after cg-api.js on index.html, search-results.html, hotel-detail.html
// and checkout.html so every page computes nights/cheapest-rate/per-night
// price, exact taxes/SSP, and locked sessionStorage rate snapshots the same way.
//
// Exposes globals:
//   cgNights(checkin, checkout)  -> whole nights between two ISO dates, min 1
//   cgBestRate(rateRow)          -> { total, ssp, currency } | null
//   cgBestRateDetailed(rateRow)  -> { total, ssp, beforeTax, includedTaxes, excludedTaxes, currency, rate } | null
//   cgPerNight(total, nights)    -> number
//   CG_STRIKE                    -> 1.02 (strike shown only if ssp > total * CG_STRIKE)
//   cgMoney(amount, currency)    -> formatted display string, e.g. "US$1,234"
//   cgImg(url, w)                -> Vercel Image Optimization proxy URL for
//                                    absolute http(s) URLs (dynamic hotel
//                                    photos); local asset paths pass through
//                                    unchanged. w must be one of vercel.json's
//                                    configured images.sizes (384/640/960).
//   cgRateCacheKey(hotelId, checkin, checkout, adults, currency)
//   cgSaveRateSnapshot(hotelId, checkin, checkout, adults, raw, currency)
//   cgLoadRateSnapshot(hotelId, checkin, checkout, adults, currency)
//   cgFetchStableHotelRates(hotelId, checkin, checkout, adults, opts)

(function (global) {
  const CG_RATE_SNAP_PREFIX = 'cg_rate_snap:v1:';
  const CG_RATE_SNAP_TTL_MS = 600000; // 10 minutes

  function _round2(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function cgNights(checkin, checkout) {
    try {
      const ci = new Date(checkin);
      const co = new Date(checkout);
      const ms = co - ci;
      if (!isFinite(ms)) return 1;
      const nights = Math.round(ms / 86400000);
      return nights > 0 ? nights : 1;
    } catch (e) {
      return 1;
    }
  }

  // rateRow: an entry of r.data[] from POST /hotels/rates, i.e. an object
  // with a roomTypes[] array, each with a rates[] array of individual rate
  // plans. Picks the cheapest rate by retailRate.total[0].amount and returns
  // its total/suggestedSellingPrice/currency.
  function cgBestRate(rateRow) {
    const roomTypes = (rateRow && rateRow.roomTypes) || [];
    let best = null;
    roomTypes.forEach(rt => {
      (rt && rt.rates || []).forEach(r => {
        const rr = r && r.retailRate;
        const totalObj = rr && rr.total && rr.total[0];
        const amt = totalObj ? Number(totalObj.amount) : NaN;
        if (!isNaN(amt) && (!best || amt < best.total)) {
          const sspObj = rr.suggestedSellingPrice && rr.suggestedSellingPrice[0];
          const sspAmt = sspObj ? Number(sspObj.amount) : NaN;
          best = {
            total: amt,
            ssp: !isNaN(sspAmt) ? sspAmt : null,
            currency: totalObj.currency || (sspObj && sspObj.currency) || 'USD'
          };
        }
      });
    });
    return best;
  }

  // Picks the cheapest positive rate plan and computes exact tax & SSP breakdown
  // from that exact same winning rate plan.
  function cgBestRateDetailed(rateRow) {
    const roomTypes = (rateRow && rateRow.roomTypes) || [];
    let best = null;
    let bestRawAmt = Infinity;
    roomTypes.forEach(rt => {
      (rt && rt.rates || []).forEach(r => {
        const rr = r && r.retailRate;
        const totalObj = rr && rr.total && rr.total[0];
        const amt = totalObj ? Number(totalObj.amount) : NaN;
        if (!isNaN(amt) && isFinite(amt) && amt > 0 && amt < bestRawAmt) {
          bestRawAmt = amt;
          const sspObj = rr.suggestedSellingPrice && rr.suggestedSellingPrice[0];
          const sspAmt = sspObj ? Number(sspObj.amount) : NaN;
          const currency = (totalObj && totalObj.currency) || (sspObj && sspObj.currency) || 'USD';
          const curUpper = String(currency).toUpperCase();
          let includedSum = 0;
          let excludedSum = 0;
          const taxes = Array.isArray(rr.taxesAndFees) ? rr.taxesAndFees : [];
          taxes.forEach(t => {
            if (!t) return;
            const ta = Number(t.amount);
            if (!isFinite(ta) || ta <= 0) return;
            if (t.currency && String(t.currency).toUpperCase() !== curUpper) return;
            if (t.included === true) includedSum += ta;
            else if (t.included === false) excludedSum += ta;
          });
          const totalRounded = _round2(amt);
          const includedTaxes = _round2(includedSum);
          const excludedTaxes = _round2(excludedSum);
          const beforeTax = totalRounded >= includedTaxes ? _round2(totalRounded - includedTaxes) : totalRounded;
          best = {
            total: totalRounded,
            ssp: (!isNaN(sspAmt) && isFinite(sspAmt) && sspAmt > 0) ? _round2(sspAmt) : null,
            beforeTax: beforeTax,
            includedTaxes: includedTaxes,
            excludedTaxes: excludedTaxes,
            currency: currency,
            rate: r
          };
        }
      });
    });
    return best;
  }

  function cgPerNight(total, nights) {
    const n = Number(nights) || 1;
    return Number(total) / (n > 0 ? n : 1);
  }

  const CG_STRIKE = 1.02;

  function cgMoney(amount, currency) {
    const n = Math.round(Number(amount) || 0);
    const prefix = (!currency || currency === 'USD') ? 'US$' : (currency + ' ');
    return prefix + n.toLocaleString();
  }

  function cgImg(url, w) {
    if (!url || typeof url !== 'string') return url;
    if (!/^https?:\/\//i.test(url)) return url;
    return '/_vercel/image?url=' + encodeURIComponent(url) + '&w=' + w + '&q=70';
  }

  function _getSessionStorage() {
    try {
      if (global && global.sessionStorage) return global.sessionStorage;
      if (typeof sessionStorage !== 'undefined') return sessionStorage;
    } catch (e) { /* private mode / blocked storage */ }
    return null;
  }

  function cgRateCacheKey(hotelId, checkin, checkout, adults, currency) {
    return (
      CG_RATE_SNAP_PREFIX +
      String(hotelId) + ':' +
      String(checkin) + ':' +
      String(checkout) + ':' +
      String(Number(adults) || 2) + ':' +
      String(currency || 'USD').toUpperCase()
    );
  }

  function _extractValidHotelRow(raw, hotelId) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.data) || !raw.data.length) return null;
    const targetId = hotelId != null && hotelId !== '' ? String(hotelId) : '';
    let row = null;
    if (targetId) {
      for (let i = 0; i < raw.data.length; i++) {
        const cand = raw.data[i];
        if (cand && cand.hotelId != null && String(cand.hotelId) === targetId) {
          row = cand;
          break;
        }
      }
      if (!row && raw.data.length === 1 && raw.data[0] && raw.data[0].hotelId == null) {
        row = raw.data[0];
      }
    } else {
      row = raw.data[0] || null;
    }
    if (!row) return null;
    const best = cgBestRateDetailed(row);
    if (!best || !(best.total > 0)) return null;
    return row;
  }

  function _evictOldSnapshots(storage) {
    try {
      const entries = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k || k.indexOf(CG_RATE_SNAP_PREFIX) !== 0) continue;
        let ts = 0;
        try {
          const parsed = JSON.parse(storage.getItem(k) || '{}');
          ts = Number(parsed.ts) || 0;
        } catch (e) { ts = 0; }
        entries.push({ k: k, ts: ts });
      }
      entries.sort(function (a, b) { return a.ts - b.ts; });
      const removeCount = Math.max(1, Math.ceil(entries.length / 2));
      for (let j = 0; j < removeCount && j < entries.length; j++) {
        storage.removeItem(entries[j].k);
      }
    } catch (e) { /* ignore eviction failures */ }
  }

  function cgSaveRateSnapshot(hotelId, checkin, checkout, adults, raw, currency) {
    if (!hotelId || !checkin || !checkout) return false;
    const row = _extractValidHotelRow(raw, hotelId);
    if (!row) return false;
    const storage = _getSessionStorage();
    if (!storage) return false;

    const cur = String(currency || 'USD').toUpperCase();
    const adultCount = Number(adults) || 2;
    const key = cgRateCacheKey(hotelId, checkin, checkout, adultCount, cur);
    const snapRaw = raw.data.length === 1 ? raw : Object.assign({}, raw, { data: [row] });
    const payload = JSON.stringify({
      ts: Date.now(),
      ttlMs: CG_RATE_SNAP_TTL_MS,
      hotelId: String(hotelId),
      checkin: String(checkin),
      checkout: String(checkout),
      adults: adultCount,
      currency: cur,
      raw: snapRaw
    });

    try {
      storage.setItem(key, payload);
      return true;
    } catch (e) {
      // Handle QuotaExceededError cleanly by pruning older snapshots and retrying once.
      _evictOldSnapshots(storage);
      try {
        storage.setItem(key, payload);
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  function cgLoadRateSnapshot(hotelId, checkin, checkout, adults, currency) {
    if (!hotelId || !checkin || !checkout) return null;
    const storage = _getSessionStorage();
    if (!storage) return null;

    const cur = String(currency || 'USD').toUpperCase();
    const adultCount = Number(adults) || 2;
    const key = cgRateCacheKey(hotelId, checkin, checkout, adultCount, cur);

    let text;
    try {
      text = storage.getItem(key);
    } catch (e) {
      return null;
    }
    if (!text) return null;

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      try { storage.removeItem(key); } catch (e2) {}
      return null;
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.raw) return null;
    const ttl = Number(parsed.ttlMs) > 0 ? Number(parsed.ttlMs) : CG_RATE_SNAP_TTL_MS;
    const ts = Number(parsed.ts);
    const age = Date.now() - ts;
    if (!isFinite(ts) || !isFinite(age) || age >= ttl) {
      try { storage.removeItem(key); } catch (e) {}
      return null;
    }

    const row = _extractValidHotelRow(parsed.raw, hotelId);
    if (!row) {
      try { storage.removeItem(key); } catch (e) {}
      return null;
    }
    return parsed.raw;
  }

  async function _postHotelRates(body) {
    const init = {
      method: 'POST',
      headers: { 'accept': 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body)
    };
    const res = typeof global.cgApiFetch === 'function'
      ? await global.cgApiFetch('/hotels/rates', init)
      : await fetch('/api/liteapi/hotels/rates', init);
    if (!res) return { ok: false, json: null };
    let json = null;
    try {
      if (typeof res.json === 'function') {
        json = await res.json();
      } else if (typeof res.text === 'function') {
        const text = await res.text();
        json = text ? JSON.parse(text) : null;
      }
    } catch (e) {
      json = null;
    }
    return { ok: Boolean(res.ok), json: json };
  }

  async function cgFetchStableHotelRates(hotelId, checkin, checkout, adults, opts) {
    const o = opts || {};
    const cur = String(o.currency || 'USD').toUpperCase();
    const nat = String(o.guestNationality || 'US').toUpperCase();
    const adultCount = Number(adults) || 2;
    const timeoutSec = Number(o.timeout) > 0 ? Number(o.timeout) : 10;

    if (!o.bypassCache) {
      const cached = cgLoadRateSnapshot(hotelId, checkin, checkout, adultCount, cur);
      if (cached) return cached;
    }

    const baseBody = {
      hotelIds: [String(hotelId)],
      checkin: String(checkin),
      checkout: String(checkout),
      occupancies: [{ adults: adultCount }],
      currency: cur,
      guestNationality: nat,
      timeout: timeoutSec
    };
    if (o.includeHotelData) baseBody.includeHotelData = true;
    if (o.bypassCache) baseBody.skipCache = true;

    const firstBody = o.roomMapping ? Object.assign({}, baseBody, { roomMapping: true }) : baseBody;

    let resp = null;
    try {
      resp = await _postHotelRates(firstBody);
    } catch (e) {
      resp = { ok: false, json: null };
    }

    let finalJson = resp && resp.ok ? resp.json : null;
    let valid = Boolean(finalJson && _extractValidHotelRow(finalJson, hotelId));

    if (!valid && o.roomMapping) {
      try {
        const fallbackBody = Object.assign({}, baseBody, { timeout: Math.max(10, timeoutSec) });
        const fbResp = await _postHotelRates(fallbackBody);
        if (fbResp && fbResp.ok && fbResp.json && _extractValidHotelRow(fbResp.json, hotelId)) {
          finalJson = fbResp.json;
          valid = true;
        } else if (!finalJson && fbResp && fbResp.ok && fbResp.json) {
          finalJson = fbResp.json;
        }
      } catch (e) { /* keep prior */ }
    }

    if (valid && finalJson) {
      cgSaveRateSnapshot(hotelId, checkin, checkout, adultCount, finalJson, cur);
      return finalJson;
    }
    return finalJson;
  }

  global.cgNights = cgNights;
  global.cgBestRate = cgBestRate;
  global.cgBestRateDetailed = cgBestRateDetailed;
  global.cgPerNight = cgPerNight;
  global.CG_STRIKE = CG_STRIKE;
  global.cgMoney = cgMoney;
  global.cgImg = cgImg;
  global.cgRateCacheKey = cgRateCacheKey;
  global.cgSaveRateSnapshot = cgSaveRateSnapshot;
  global.cgLoadRateSnapshot = cgLoadRateSnapshot;
  global.cgFetchStableHotelRates = cgFetchStableHotelRates;
})(typeof window !== 'undefined' ? window : this);
