// Vercel serverless function — forwards webinar registrants to GoHighLevel.
// Primary path is a direct GHL Contacts API upsert (avoids the per-execution
// "premium action" cost of the inbound webhook workflow trigger). Falls back
// to the GHL inbound webhook, then to Resend, if earlier steps are
// unconfigured or fail.
// POST /api/subscribe { name, email, source } -> GHL contacts/upsert API, or
// GHL inbound webhook, or Resend audience contact + immediate welcome email.

import { welcomeHtml } from './_welcome-email.js';

const RESEND_API_BASE = 'https://api.resend.com';
const DEFAULT_FROM = 'CheapGetaway Travel Club <travel@cheapgetaway.com>';
const DEFAULT_GHL_WEBHOOK_URL = 'https://services.leadconnectorhq.com/hooks/AYSVZL0QEQajXAY0Cejh/webhook-trigger/e630b6ca-0fa5-4082-8276-d0fba830256c';
const GHL_CONTACTS_API_URL = 'https://services.leadconnectorhq.com/contacts/upsert';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();

  if (method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const source = typeof body.source === 'string' ? body.source.trim() : '';

  if (!name) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  if (!EMAIL_RE.test(email)) {
    res.status(400).json({ error: 'A valid email is required' });
    return;
  }

  const deadline = Date.now() + SUBSCRIBE_TOTAL_BUDGET_MS;
  const ghlApiToken = process.env.GHL_API_TOKEN;
  const ghlLocationId = process.env.GHL_LOCATION_ID;
  let hintFields = {};
  if (!ghlApiToken || !ghlLocationId) {
    const missing = [];
    if (!ghlApiToken) missing.push('GHL_API_TOKEN');
    if (!ghlLocationId) missing.push('GHL_LOCATION_ID');
    hintFields = { hint: 'ghl-api-not-configured', missing };
  } else if ((deadline - Date.now()) >= SUBSCRIBE_MIN_STEP_MS) {
    const stepBudget = Math.min(GHL_API_TIMEOUT_MS, deadline - Date.now());
    const ghlApiResult = await postToGhlContactsApi(name, email, source, ghlApiToken, ghlLocationId, stepBudget);
    if (ghlApiResult.ok) {
      res.status(200).json({ ok: true, via: 'ghl-api' });
      return;
    }
    hintFields = { hint: 'ghl-api-failed', apiStatus: ghlApiResult.status };
  }

  if ((deadline - Date.now()) >= SUBSCRIBE_MIN_STEP_MS) {
    const webhookBudget = Math.min(GHL_WEBHOOK_TIMEOUT_MS, deadline - Date.now());
    const ghlOk = await postToGhl(name, email, source, webhookBudget);
    if (ghlOk) {
      res.status(200).json({ ok: true, via: 'ghl-webhook', ...hintFields });
      return;
    }
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || (deadline - Date.now()) < SUBSCRIBE_MIN_STEP_MS) {
    res.status(200).json({ ok: false, ...hintFields });
    return;
  }

  const resendOk = await runResendFallback(name, email, apiKey, deadline);
  if (resendOk) {
    res.status(200).json({ ok: true, via: 'resend-fallback', ...hintFields });
    return;
  }

  res.status(200).json({ ok: false, ...hintFields });
}

const SUBSCRIBE_TOTAL_BUDGET_MS = 8500; // safe under Vercel Hobby 10s limit across all 3 tiers
const SUBSCRIBE_MIN_STEP_MS = 1000;
const GHL_API_TIMEOUT_MS = 2800;
const GHL_WEBHOOK_TIMEOUT_MS = 2800;
const RESEND_CONTACT_TIMEOUT_MS = 2500;
const RESEND_EMAIL_TIMEOUT_MS = 2900;

async function fetchWithTimeout(url, init, timeoutMs) {
  const ctl = new AbortController();
  const budget = Math.max(250, Number(timeoutMs) || 2800);
  const timer = setTimeout(() => ctl.abort(), budget);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const text = res.ok ? '' : await res.text().catch(() => '');
    return { ok: Boolean(res.ok), status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

async function postToGhlContactsApi(name, email, source, apiToken, locationId, timeoutMs = GHL_API_TIMEOUT_MS) {
  try {
    const apiRes = await fetchWithTimeout(GHL_CONTACTS_API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiToken}`,
        'Version': '2021-07-28',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        locationId: locationId,
        email: email,
        name: name,
        tags: ['webinar-registrant', source].filter(Boolean),
        source: 'cheapgetaway.com'
      })
    }, timeoutMs);

    if (!apiRes.ok) {
      console.error('GHL contacts API upsert error', apiRes.status, apiRes.text);
      return { ok: false, status: apiRes.status };
    }

    return { ok: true };
  } catch (err) {
    console.error('GHL contacts API upsert fetch failed', err);
    return { ok: false, status: 'network-error' };
  }
}

async function postToGhl(name, email, source, timeoutMs = GHL_WEBHOOK_TIMEOUT_MS) {
  const webhookUrl = process.env.GHL_WEBHOOK_URL || DEFAULT_GHL_WEBHOOK_URL;

  try {
    const ghlRes = await fetchWithTimeout(webhookUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify({ name, email, source })
    }, timeoutMs);

    if (!ghlRes.ok) {
      console.error('GHL webhook error', ghlRes.status, ghlRes.text);
      return false;
    }

    return true;
  } catch (err) {
    console.error('GHL webhook fetch failed', err);
    return false;
  }
}

async function runResendFallback(name, email, apiKey, deadline = Date.now() + RESEND_EMAIL_TIMEOUT_MS) {
  const audienceId = process.env.RESEND_AUDIENCE_ID;
  const from = process.env.RESEND_FROM || DEFAULT_FROM;
  const remaining = deadline - Date.now();
  if (remaining < SUBSCRIBE_MIN_STEP_MS) return false;

  const contactBudget = Math.min(RESEND_CONTACT_TIMEOUT_MS, remaining);
  const emailBudget = Math.min(RESEND_EMAIL_TIMEOUT_MS, remaining);

  const contactTask = audienceId
    ? fetchWithTimeout(`${RESEND_API_BASE}/audiences/${audienceId}/contacts`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          email: email,
          first_name: name,
          unsubscribed: false
        })
      }, contactBudget).then((contactRes) => {
        if (!contactRes.ok) {
          console.error('Resend add-contact error', contactRes.status, contactRes.text);
        }
      }).catch((err) => {
        // Non-fatal — the welcome email is what actually matters to the visitor.
        console.error('Resend add-contact fetch failed', err);
      })
    : Promise.resolve();

  const emailTask = fetchWithTimeout(`${RESEND_API_BASE}/emails`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      from: from,
      to: [email],
      subject: `you're in, ${name}`,
      html: welcomeHtml(name, email)
    })
  }, emailBudget).then((emailRes) => {
    if (!emailRes.ok) {
      console.error('Resend send-email error', emailRes.status, emailRes.text);
      return false;
    }
    return true;
  }).catch((err) => {
    console.error('Resend send-email fetch failed', err);
    return false;
  });

  const [, emailOk] = await Promise.all([contactTask, emailTask]);
  return emailOk;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
      resolve(req.body);
      return;
    }
    if (typeof req.body === 'string' && req.body) {
      try {
        resolve(JSON.parse(req.body));
      } catch (err) {
        reject(err);
      }
      return;
    }
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      if (!data) { resolve({}); return; }
      try {
        resolve(JSON.parse(data));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}
