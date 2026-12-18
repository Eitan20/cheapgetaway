// cg-rates.js — shared rate-math & rate-stabilization helpers for the static site drop.
//
// Loaded after cg-api.js on index.html, search-results.html, hotel-detail.html
// and checkout.html so every page computes nights/cheapest-rate/per-night
// price, exact taxes/SSP, and locked sessionStorage rate snapshots the same way.
//
// Exposes globals:
//   cgNights(checkin, checkout)  -> whole nights between two ISO dates, min 1
//   cgBestRate(rateRow)          -> { total, ssp, currency } | null
//   cgBestRateDetailed(rateRow)  -> { total, ssp, beforeTax, includedTaxes, excludedTaxes, excludedOther, currency, rate } | null
//   cgRateBreakdown(rate, nights)-> full pre-tax / tax / property-fee / SSP breakdown for a single rate
//   cgFormatTaxLines(bd, nights) -> { taxLine, propFeeLine, stayNote, fromTaxNote }
//   cgFormatCheckoutBreakdown(bd, nights) -> checkout summary rows (room subtotal, taxes & fees, total, due at property)
//   cgPerNight(total, nights)    -> number
//   CG_STRIKE                    -> 1.02 (strike shown only if ssp > total * CG_STRIKE)
//   cgMoney(amount, currency)    -> formatted display string, e.g. "US$1,234"
//   cgMoneyExact(amount, currency)-> exact 2-decimal display string, e.g. "US$1,234.56"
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

  function _extractRateTaxes(rr, totalRounded, curUpper) {
    let includedSum = 0;
    let excludedSum = 0;
    const includedItems = [];
    const excludedItems = [];
    const excludedOtherMap = {};
    const taxes = Array.isArray(rr && rr.taxesAndFees) ? rr.taxesAndFees : [];
    taxes.forEach(t => {
      if (!t) return;
      const ta = Number(t.amount);
      if (!isFinite(ta) || ta <= 0) return;
      const tCur = t.currency ? String(t.currency).toUpperCase() : curUpper;
      const desc = String(t.description || '').trim();
      if (t.included === true) {
        if (tCur !== curUpper) return;
        includedSum += ta;
        includedItems.push({ description: desc, amount: _round2(ta), currency: tCur });
      } else if (t.included === false) {
        if (tCur === curUpper) {
          excludedSum += ta;
        } else {
          excludedOtherMap[tCur] = (excludedOtherMap[tCur] || 0) + ta;
        }
        excludedItems.push({ description: desc, amount: _round2(ta), currency: tCur });
      }
    });
    let includedTaxes = _round2(includedSum);
    const excludedTaxes = _round2(excludedSum);
    let beforeTax = totalRounded;
    // Guard against malformed supplier feeds claiming included taxes >= total.
    if (includedTaxes > 0 && includedTaxes < totalRounded) {
      beforeTax = _round2(totalRounded - includedTaxes);
    } else if (includedTaxes >= totalRounded) {
      includedTaxes = 0;
      beforeTax = totalRounded;
    }
    const excludedOther = Object.keys(excludedOtherMap).map(c => ({
      currency: c,
      amount: _round2(excludedOtherMap[c])
    }));
    return {
      beforeTax: beforeTax,
      includedTaxes: includedTaxes,
      excludedTaxes: excludedTaxes,
      excludedOther: excludedOther,
      includedItems: includedItems,
      excludedItems: excludedItems
    };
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
          const totalRounded = _round2(amt);
          const tx = _extractRateTaxes(rr, totalRounded, curUpper);
          best = {
            total: totalRounded,
            ssp: (!isNaN(sspAmt) && isFinite(sspAmt) && sspAmt > 0) ? _round2(sspAmt) : null,
            beforeTax: tx.beforeTax,
            includedTaxes: tx.includedTaxes,
            excludedTaxes: tx.excludedTaxes,
            excludedOther: tx.excludedOther,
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

  function cgMoneyExact(amount, currency) {
    const num = _round2(Number(amount) || 0);
    const prefix = (!currency || currency === 'USD') ? 'US$' : (currency + ' ');
    return prefix + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function _taxMoney(amount, currency) {
    const num = Number(amount) || 0;
    const prefix = (!currency || currency === 'USD') ? 'US$' : (currency + ' ');
    if (num > 0 && Math.round(num) < 1) {
      return prefix + num.toFixed(2);
    }
    return cgMoney(num, currency);
  }

  function _classifyExcludedLabel(desc) {
    const d = String(desc || '').toLowerCase();
    if (!d) return '';
    if (/\bresort\b/.test(d)) return 'Resort fee';
    if (/\bdestination\b/.test(d)) return 'Destination fee';
    if (/\bamenity\b/.test(d)) return 'Amenity fee';
    if (/\bfacility\b/.test(d)) return 'Facility fee';
    if (/\bcity\s*tax\b|\btouris[tm]\s*tax\b|\bmunicipality\b|\blocal\s*council\b/.test(d)) return 'City tax';
    if (/\bservice\b/.test(d)) return 'Service fee';
    if (/\bmandatory\b/.test(d)) return 'Property fee';
    return '';
  }

  function _excludedSummaryLabel(excludedItems) {
    if (!Array.isArray(excludedItems) || !excludedItems.length) return '';
    const labels = [];
    for (let i = 0; i < excludedItems.length; i++) {
      const lbl = _classifyExcludedLabel(excludedItems[i] && excludedItems[i].description);
      if (!lbl) return '';
      if (labels.indexOf(lbl) === -1) labels.push(lbl);
    }
    return labels.length === 1 ? labels[0] : '';
  }

  // Computes the full separated-tax display breakdown for a single LiteAPI rate.
  // Headline nightly rate is beforeTax / nights; taxes & fees are broken out separately
  // into prepaid taxes (included: true) and pay-at-property fees (included: false).
  // Strikethrough & % off are always evaluated apples-to-apples (total vs SSP), and
  // scaled proportionally to pre-tax when includedTaxes > 0 so no false tax-gap discount appears.
  function cgRateBreakdown(rate, nights) {
    const rr = rate && rate.retailRate;
    const totalObj = rr && rr.total && rr.total[0];
    const rawTotal = totalObj ? Number(totalObj.amount) : NaN;
    if (!isFinite(rawTotal) || rawTotal <= 0) return null;
    const sspObj = rr.suggestedSellingPrice && rr.suggestedSellingPrice[0];
    const rawSsp = sspObj ? Number(sspObj.amount) : NaN;
    const currency = (totalObj && totalObj.currency) || (sspObj && sspObj.currency) || 'USD';
    const curUpper = String(currency).toUpperCase();
    const sspCur = (sspObj && sspObj.currency) ? String(sspObj.currency).toUpperCase() : '';
    const total = _round2(rawTotal);
    const ssp = (isFinite(rawSsp) && rawSsp > 0 && (!sspCur || sspCur === curUpper)) ? _round2(rawSsp) : null;
    const tx = _extractRateTaxes(rr, total, curUpper);
    const n = Number(nights) > 0 ? Number(nights) : 1;

    const hasIncludedTaxes = tx.includedTaxes > 0;
    const hasExcludedFees = tx.excludedTaxes > 0 || tx.excludedOther.length > 0;
    const hasStrike = Boolean(ssp && ssp > total * CG_STRIKE);
    const offPct = hasStrike ? Math.round((1 - total / ssp) * 100) : 0;
    const sspDisplay = hasStrike ? (hasIncludedTaxes ? _round2(ssp * (tx.beforeTax / total)) : ssp) : null;

    return {
      total: total,
      beforeTax: tx.beforeTax,
      includedTaxes: tx.includedTaxes,
      excludedTaxes: tx.excludedTaxes,
      excludedOther: tx.excludedOther,
      includedItems: tx.includedItems,
      excludedItems: tx.excludedItems,
      totalTaxes: _round2(tx.includedTaxes + tx.excludedTaxes),
      currency: currency,
      nights: n,
      displayPerNight: cgPerNight(tx.beforeTax, n),
      totalPerNight: cgPerNight(total, n),
      ssp: ssp,
      hasStrike: hasStrike,
      offPct: offPct,
      sspDisplay: sspDisplay,
      sspDisplayPerNight: sspDisplay ? cgPerNight(sspDisplay, n) : 0,
      hasIncludedTaxes: hasIncludedTaxes,
      hasExcludedFees: hasExcludedFees,
      hasSeparateTaxes: hasIncludedTaxes || hasExcludedFees
    };
  }

  // Formats human-readable separated tax/fee/stay lines for search-results and hotel-detail.
  function cgFormatTaxLines(bd, nights) {
    const n = Number(nights || (bd && bd.nights)) > 0 ? Number(nights || (bd && bd.nights)) : 1;
    const stayPrefix = n + (n === 1 ? ' night' : ' nights') + ', 1 room';
    if (!bd || !(bd.total > 0)) {
      return { taxLine: '', propFeeLine: '', stayNote: stayPrefix, fromTaxNote: '' };
    }
    const cur = bd.currency || 'USD';
    const taxLine = bd.hasIncludedTaxes
      ? ('+ ' + _taxMoney(bd.includedTaxes, cur) + ' taxes & fees')
      : '';

    let propFeeLine = '';
    if (bd.hasExcludedFees) {
      const parts = [];
      if (bd.excludedTaxes > 0) parts.push(_taxMoney(bd.excludedTaxes, cur));
      (bd.excludedOther || []).forEach(o => {
        if (o && o.amount > 0) parts.push(_taxMoney(o.amount, o.currency));
      });
      const amtText = parts.join(' + ');
      const singleLabel = _excludedSummaryLabel(bd.excludedItems);
      if (singleLabel) {
        propFeeLine = '+ ' + amtText + ' ' + singleLabel + ' due at property';
      } else {
        propFeeLine = '+ ' + amtText + (bd.hasIncludedTaxes ? ' due at property' : ' taxes & fees due at property');
      }
    }

    let stayNote;
    if (bd.hasExcludedFees) {
      stayNote = stayPrefix + ' \u00b7 ' + cgMoney(bd.total, cur) + ' due now';
    } else if (bd.hasIncludedTaxes) {
      stayNote = stayPrefix + ' \u00b7 ' + cgMoney(bd.total, cur) + ' total';
    } else {
      stayNote = stayPrefix + ' \u00b7 ' + cgMoney(bd.total, cur) + ' total (incl. taxes & fees)';
    }

    let fromTaxNote = '';
    if (bd.hasSeparateTaxes) {
      const hasOtherCur = Array.isArray(bd.excludedOther) && bd.excludedOther.length > 0;
      if (!hasOtherCur && bd.totalTaxes > 0) {
        fromTaxNote = '+ ' + _taxMoney(bd.totalTaxes, cur) + (bd.hasIncludedTaxes ? ' taxes & fees' : ' due at property');
      } else {
        fromTaxNote = '+ taxes & fees';
      }
    }

    return {
      taxLine: taxLine,
      propFeeLine: propFeeLine,
      stayNote: stayNote,
      fromTaxNote: fromTaxNote
    };
  }

  // Formats exact penny-accurate room subtotal, taxes & fees, online total, and
  // pay-at-property fees strictly for checkout.html.
  function cgFormatCheckoutBreakdown(bd, nights) {
    if (!bd || !(bd.total > 0)) return null;
    const n = Number(nights || bd.nights) > 0 ? Number(nights || bd.nights) : 1;
    const cur = bd.currency || 'USD';
    const roomLabel = 'Room (' + n + (n === 1 ? ' night' : ' nights') + ')';
    const roomAmount = cgMoneyExact(bd.beforeTax, cur);
    const taxesLabel = (!bd.hasIncludedTaxes && bd.hasExcludedFees) ? 'Prepaid taxes & fees' : 'Taxes & fees';
    const taxesAmount = bd.hasIncludedTaxes ? cgMoneyExact(bd.includedTaxes, cur) : 'Included';

    let propFeeLabel = '';
    let propFeeAmount = '';
    let propFeeNote = '';
    if (bd.hasExcludedFees) {
      const parts = [];
      if (bd.excludedTaxes > 0) parts.push(cgMoneyExact(bd.excludedTaxes, cur));
      (bd.excludedOther || []).forEach(o => {
        if (o && o.amount > 0) parts.push(cgMoneyExact(o.amount, o.currency));
      });
      propFeeAmount = parts.join(' + ');
      const singleLabel = _excludedSummaryLabel(bd.excludedItems);
      propFeeLabel = singleLabel || 'Taxes & fees';
      propFeeNote = 'Due at property \u00b7 paid directly to the hotel at check-in';
    }

    const hasSameCurExcluded = Boolean(bd.excludedTaxes > 0 && (!bd.excludedOther || !bd.excludedOther.length));

    return {
      hasBreakdown: true,
      roomLabel: roomLabel,
      roomAmount: roomAmount,
      taxesLabel: taxesLabel,
      taxesAmount: taxesAmount,
      totalLabel: bd.hasExcludedFees ? 'Total due now' : 'Total',
      totalSubLabel: bd.hasExcludedFees ? 'incl. prepaid taxes' : 'incl. taxes & fees',
      totalAmount: cgMoneyExact(bd.total, cur),
      hasPropFees: Boolean(bd.hasExcludedFees && propFeeAmount),
      propFeeLabel: propFeeLabel,
      propFeeAmount: propFeeAmount,
      propFeeNote: propFeeNote,
      hasGrandTotal: hasSameCurExcluded,
      grandTotalLabel: hasSameCurExcluded ? 'Est. total stay cost' : '',
      grandTotalAmount: hasSameCurExcluded ? cgMoneyExact(_round2(bd.total + bd.excludedTaxes), cur) : ''
    };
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

  function _extractSnapshotTs(rawText) {
    if (typeof rawText === 'string') {
      const m = rawText.match(/^\s*\{\s*"ts"\s*:\s*(\d+)/);
      if (m) return Number(m[1]) || 0;
    }
    try {
      const parsed = JSON.parse(rawText || '{}');
      return Number(parsed.ts) || 0;
    } catch (e) {
      return 0;
    }
  }

  function _evictOldSnapshots(storage) {
    try {
      const entries = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k || k.indexOf(CG_RATE_SNAP_PREFIX) !== 0) continue;
        const ts = _extractSnapshotTs(storage.getItem(k));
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

  const _inFlightStableRates = Object.create(null);

  async function _postHotelRates(body) {
    const init = {
      method: 'POST',
      headers: { 'accept': 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body)
    };
    let ctl = null;
    let timer = null;
    const useCgApi = typeof global.cgApiFetch === 'function';
    if (!useCgApi && typeof AbortController === 'function' && typeof setTimeout === 'function') {
      ctl = new AbortController();
      const budgetMs = Math.max(12000, ((Number(body && body.timeout) || 10) + 4) * 1000);
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, budgetMs);
      init.signal = ctl.signal;
    }
    try {
      const res = useCgApi
        ? await global.cgApiFetch('/hotels/rates', init)
        : await fetch('/api/liteapi/hotels/rates', init);
      if (!res) return { ok: false, json: null, fallbackTried: false };
      const fallbackTried = Boolean(
        res.headers &&
        typeof res.headers.get === 'function' &&
        res.headers.get('x-cg-rates-fallback-tried') === '1'
      );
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
      return { ok: Boolean(res.ok), json: json, fallbackTried: fallbackTried };
    } finally {
      if (timer && typeof clearTimeout === 'function') clearTimeout(timer);
    }
  }

  async function _runFetchStableHotelRates(hotelId, checkin, checkout, adultCount, cur, nat, timeoutSec, o) {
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
      resp = { ok: false, json: null, fallbackTried: false };
    }

    let finalJson = resp && resp.ok ? resp.json : null;
    let valid = Boolean(finalJson && _extractValidHotelRow(finalJson, hotelId));

    // Skip redundant client fallback when the proxy already ran the unmapped fallback.
    if (!valid && o.roomMapping && !(resp && resp.fallbackTried)) {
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

    const flightKey = cgRateCacheKey(hotelId, checkin, checkout, adultCount, cur) +
      ':' + nat + ':' + (o.roomMapping ? '1' : '0') + ':' + (o.includeHotelData ? '1' : '0');

    if (!o.bypassCache && _inFlightStableRates[flightKey]) {
      return _inFlightStableRates[flightKey];
    }

    const promise = _runFetchStableHotelRates(hotelId, checkin, checkout, adultCount, cur, nat, timeoutSec, o);
    if (!o.bypassCache) {
      _inFlightStableRates[flightKey] = promise;
      promise.finally(function () {
        if (_inFlightStableRates[flightKey] === promise) delete _inFlightStableRates[flightKey];
      });
    }
    return promise;
  }

  global.cgNights = cgNights;
  global.cgBestRate = cgBestRate;
  global.cgBestRateDetailed = cgBestRateDetailed;
  global.cgRateBreakdown = cgRateBreakdown;
  global.cgFormatTaxLines = cgFormatTaxLines;
  global.cgFormatCheckoutBreakdown = cgFormatCheckoutBreakdown;
  global.cgPerNight = cgPerNight;
  global.CG_STRIKE = CG_STRIKE;
  global.cgMoney = cgMoney;
  global.cgMoneyExact = cgMoneyExact;
  global.cgImg = cgImg;
  global.cgRateCacheKey = cgRateCacheKey;
  global.cgSaveRateSnapshot = cgSaveRateSnapshot;
  global.cgLoadRateSnapshot = cgLoadRateSnapshot;
  global.cgFetchStableHotelRates = cgFetchStableHotelRates;
})(typeof window !== 'undefined' ? window : this);
