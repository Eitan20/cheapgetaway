// Vercel serverless function — destination & hotel search suggestions powered
// directly by our own Google Places API key (process.env.GOOGLE_MAPS_API_KEY).
// Replaces LiteAPI's /v3.0/data/places endpoint so the Google Places API key
// stays server-side and is billed directly to our Google Cloud project.
//
// GET /api/places?textQuery=London&language=en
//   - Defaults to Places API (New) Autocomplete (Essentials SKU, 10k free/mo).
//   - Pass &mode=text to run Places API (New) Text Search instead.
//   - Returns { data: [{ placeId, displayName, formattedAddress, types }] }.

import {
  autocompleteGooglePlaces,
  searchGooglePlaces
} from './_google-places.js';

function firstParam(val) {
  if (Array.isArray(val)) return String(val[0] || '');
  return val == null ? '' : String(val);
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    res.status(405).json({ data: [], error: 'Method not allowed' });
    return;
  }

  const query = req.query || {};
  const textQuery = (
    firstParam(query.textQuery) ||
    firstParam(query.q) ||
    firstParam(query.input)
  ).trim();

  if (!textQuery) {
    res.status(400).json({ data: [], error: 'missing-query' });
    return;
  }

  const language = firstParam(query.language || query.languageCode || 'en') || 'en';
  const mode = firstParam(query.mode || 'autocomplete').trim().toLowerCase();
  const sessionToken = firstParam(query.sessionToken || '').trim();
  const pageSize = firstParam(query.pageSize || query.limit || '');

  const result = mode === 'text'
    ? await searchGooglePlaces(textQuery, { language, pageSize })
    : await autocompleteGooglePlaces(textQuery, { language, sessionToken });

  if (result.cache) {
    res.setHeader('x-cg-places-cache', result.cache);
  }
  if (result.provider) {
    res.setHeader('x-cg-places-provider', result.provider);
  }

  if (!result.ok) {
    const status = result.status === 503 ? 503 : 502;
    res.status(status).json({
      data: [],
      error: result.error || 'google-places-error',
      ...(result.detail ? { detail: result.detail } : {})
    });
    return;
  }

  if (!sessionToken) {
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300, stale-while-revalidate=600');
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.status(200).json({ data: result.data });
}
