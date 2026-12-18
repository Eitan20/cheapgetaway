// Lazy loader for the 55,672-entry world city -> ISO-2 country lookup table.
// Parsing api/_cities.json on demand via JSON.parse avoids paying a ~100-300ms
// JS object-literal parse cost on cold starts for requests that resolve via
// CITY_TO_COUNTRY or cache hits, while remaining 100% backwards-compatible
// with default-import property lookups and Object.keys().

import { readFileSync } from 'node:fs';

let _citiesCache = null;

export function getWorldCities() {
  if (!_citiesCache) {
    const raw = readFileSync(new URL('./_cities.json', import.meta.url), 'utf8');
    _citiesCache = JSON.parse(raw);
  }
  return _citiesCache;
}

const WORLD_CITIES = new Proxy(Object.create(null), {
  get(_target, prop) {
    return getWorldCities()[prop];
  },
  has(_target, prop) {
    return prop in getWorldCities();
  },
  ownKeys() {
    return Reflect.ownKeys(getWorldCities());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Object.getOwnPropertyDescriptor(getWorldCities(), prop);
  }
});

export default WORLD_CITIES;
