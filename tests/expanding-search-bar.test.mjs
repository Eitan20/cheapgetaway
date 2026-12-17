import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const searchResultsHtml = readFileSync(new URL('../search-results.html', import.meta.url), 'utf8');
const hotelDetailHtml = readFileSync(new URL('../hotel-detail.html', import.meta.url), 'utf8');
const ratesCode = readFileSync(new URL('../cg-rates.js', import.meta.url), 'utf8');

function extractDcComponent(html, extraCtx = {}) {
  const m = html.match(/<script[^>]*data-dc-script[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'HTML must contain data-dc-script block');
  const listeners = {};
  const elements = {};
  const makeEl = (id, initVal = '') => {
    const el = {
      id,
      value: initVal,
      focused: false,
      blurred: false,
      focus() { this.focused = true; this.blurred = false; },
      blur() { this.blurred = true; this.focused = false; },
      style: {}
    };
    elements[id] = el;
    return el;
  };
  const doc = {
    body: { style: {} },
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
    addEventListener: (ev, fn) => {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
    },
    removeEventListener: (ev, fn) => {
      if (listeners[ev]) listeners[ev] = listeners[ev].filter((f) => f !== fn);
    }
  };
  const ctx = {
    URL, URLSearchParams, Intl, Date, Number, Math, String, Object, Array, Boolean, JSON, Set, Map,
    Infinity, NaN, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout,
    document: doc,
    location: { href: 'https://www.cheapgetaway.com/', search: '' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    React: { createElement: (...args) => args },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    cgApiFetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }), text: async () => '{}' }),
    DCLogic: class {
      setState(patch, cb) {
        const next = typeof patch === 'function' ? patch(this.state) : patch;
        this.state = { ...this.state, ...next };
        if (typeof cb === 'function') cb();
      }
      forceUpdate() {}
    },
    ...extraCtx
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.runInNewContext(ratesCode, ctx);
  const Comp = vm.runInNewContext(m[1] + '\nComponent;', ctx);
  return { Comp, ctx, doc, listeners, makeEl };
}

test('all 3 pages include Booking.com-style expanding search bar CSS and markup hooks', () => {
  for (const [name, html, inputId] of [
    ['index.html', indexHtml, 'id="cg-dest"'],
    ['search-results.html', searchResultsHtml, 'id="cg-nav-q"'],
    ['hotel-detail.html', hotelDetailHtml, 'id="cg-hd-nav-q"']
  ]) {
    assert.ok(html.includes('data-cg-search-bar'), `${name} must tag search bar with data-cg-search-bar`);
    assert.ok(html.includes('cg-dest-expanded'), `${name} must define cg-dest-expanded styles`);
    assert.ok(html.includes('{{ destExpandedClass }}'), `${name} must bind destExpandedClass`);
    assert.ok(html.includes(inputId), `${name} must render editable search input ${inputId}`);
    assert.ok(html.includes('max-width:0!important;opacity:0!important'), `${name} must collapse dates/guests text smoothly when expanded`);
    assert.ok(html.includes('/api/places?textQuery='), `${name} must wire Google Places autocomplete`);
  }
});

test('home page (index.html) expands location bar on click/focus, clears cleanly, and collapses on Dates/Guests/Escape/outside click', () => {
  const { Comp, listeners, makeEl } = extractDcComponent(indexHtml);
  const input = makeEl('cg-dest', '');
  const inst = new Comp();
  inst.componentDidMount();

  // Resting state
  let v = inst.renderVals();
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.hasDestText, false);

  // Clicking destination field focuses input and expands bar
  v.focusDest({ target: {} });
  assert.equal(input.focused, true);
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');

  // Typing hotel name keeps bar expanded and reveals clear button
  input.value = 'Cambria Hotel New York - Chelsea';
  v.onDestInput({ currentTarget: input });
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');
  assert.equal(v.hasDestText, true);

  // Clicking Clear clears input and keeps bar expanded + focused
  v.clearDest({ stopPropagation() {} });
  assert.equal(input.value, '');
  assert.equal(input.focused, true);
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');
  assert.equal(v.hasDestText, false);

  // Clicking Dates icon collapses bar and opens Dates popover
  v.toggleDates();
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.datesOpen, true);

  // Re-expanding closes Dates popover
  v.openDestExpand();
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');
  assert.equal(v.datesOpen, false);

  // Clicking Guests icon collapses bar and opens Guests popover
  v.toggleGuests();
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.guestsOpen, true);

  // Escape collapses bar and blurs input
  v.openDestExpand();
  v.onDestKeyDown({ key: 'Escape', currentTarget: input });
  assert.equal(input.blurred, true);
  assert.equal(inst.renderVals().destExpandedClass, '');

  // Clicking outside [data-cg-search-bar] collapses expanded bar
  inst.renderVals().openDestExpand();
  assert.equal(inst.renderVals().destExpandedClass, 'cg-dest-expanded');
  listeners.click.forEach((fn) => fn({ target: { closest: () => null } }));
  assert.equal(inst.renderVals().destExpandedClass, '');

  inst.componentWillUnmount();
});

test('search-results.html expands nav search bar on click/focus and collapses dates/guests into icons', () => {
  const { Comp, listeners, makeEl } = extractDcComponent(searchResultsHtml, {
    location: {
      href: 'https://www.cheapgetaway.com/search-results?q=Cambria+Hotel+New+York+-+Chelsea&checkin=2027-02-12&checkout=2027-02-15&adults=2',
      search: '?q=Cambria+Hotel+New+York+-+Chelsea&checkin=2027-02-12&checkout=2027-02-15&adults=2'
    }
  });
  const input = makeEl('cg-nav-q', 'Cambria Hotel New York - Chelsea');
  const inst = new Comp();
  inst.refetch = async () => {};
  inst.componentDidMount();

  let v = inst.renderVals();
  assert.equal(v.queryVal, 'Cambria Hotel New York - Chelsea');
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.hasNavText, true);

  // Click / focus expands bar
  v.focusNavDest({ target: {} });
  assert.equal(input.focused, true);
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');

  // Clear empties text and stays expanded
  v.clearNavDest({ stopPropagation() {} });
  assert.equal(input.value, '');
  v = inst.renderVals();
  assert.equal(v.hasNavText, false);
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');

  // Clicking Guests icon collapses expanded search bar and opens Guests popover
  v.toggleGuests({ preventDefault() {}, stopPropagation() {} });
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.guestsOpen, true);

  // Clicking outside collapses
  v.openNavExpand();
  assert.equal(inst.renderVals().destExpandedClass, 'cg-dest-expanded');
  listeners.click.forEach((fn) => fn({ target: { closest: () => null } }));
  assert.equal(inst.renderVals().destExpandedClass, '');

  inst.componentWillUnmount();
});

test('hotel-detail.html pre-fills hotel name in nav bar and expands/collapses like Booking.com', async () => {
  const { Comp, listeners, makeEl } = extractDcComponent(hotelDetailHtml, {
    location: {
      href: 'https://www.cheapgetaway.com/hotel-detail?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2',
      search: '?hotelId=lp1f59a&checkin=2027-02-12&checkout=2027-02-15&adults=2'
    },
    cgApiFetch: async (path) => {
      if (path.startsWith('/data/hotel?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { id: 'lp1f59a', name: 'Hotel Sacher Wien', city: 'Vienna', stars: 5, rating: 9.5 }
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    }
  });
  const input = makeEl('cg-hd-nav-q', '');
  const inst = new Comp();
  await inst.componentDidMount();

  // Hotel name pre-filled in nav bar after load
  assert.equal(input.value, 'Hotel Sacher Wien');
  let v = inst.renderVals();
  assert.equal(v.navQueryDefault, 'Hotel Sacher Wien');
  assert.equal(v.hasNavText, true);
  assert.equal(v.destExpandedClass, '');

  // Click hotel name -> expands nav bar
  v.focusNavDest({ target: {} });
  assert.equal(input.focused, true);
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');

  // Clear button works while staying expanded
  v.clearNavDest({ stopPropagation() {} });
  assert.equal(input.value, '');
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, 'cg-dest-expanded');
  assert.equal(v.hasNavText, false);

  // Clicking Dates collapses input and opens dates popover
  v.toggleNavDates({ preventDefault() {}, stopPropagation() {} });
  v = inst.renderVals();
  assert.equal(v.destExpandedClass, '');
  assert.equal(v.datesOpen, true);

  // Focus leaving search bar collapses expanded bar
  v.openNavExpand();
  assert.equal(inst.renderVals().destExpandedClass, 'cg-dest-expanded');
  listeners.focusin.forEach((fn) => fn({ target: { closest: () => null } }));
  assert.equal(inst.renderVals().destExpandedClass, '');

  inst.componentWillUnmount();
});
