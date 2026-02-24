import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import config from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

import { getAuthorizationUrl, exchangeCodeForTokens, getValidAccessToken, disconnect } from './oauth.js';
import { getMapping, saveMapping, WIX_CONTACT_FIELDS, SYNC_DIRECTIONS } from './fieldMapping.js';
import { createHubSpotClient, getHubSpotContactProperties } from './hubspot.js';
import { syncWixToHubSpot } from './sync.js';
import { handleHubSpotWebhook, parseWebhookBody, verifyHubSpotSignature } from './webhooks.js';
import { handleFormSubmit } from './formHandler.js';

const app = express();
app.use(cors({ origin: true }));

// Capture raw body for webhook signature verification before JSON parsing
app.use((req, res, next) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    req.rawBody = raw;
    try {
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      req.body = {};
    }
    next();
  });
});

// ---------------------------------------------------------------------------
// Auth middleware — protects internal API routes.
// API key guard — only enforced in production (NODE_ENV=production) when API_SECRET is set.
// In development the Vite dashboard runs on a separate port without the secret in its env,
// so enforcement is skipped to avoid blocking the dashboard UI.
// ---------------------------------------------------------------------------
function requireApiKey(req, res, next) {
  const isProd = process.env.NODE_ENV === 'production';
  const apiSecret = process.env.API_SECRET;
  if (!isProd || !apiSecret) return next();
  const provided = req.headers['x-api-key'] || req.query.apiKey;
  if (!provided || provided !== apiSecret) {
    return res.status(401).json({ error: 'Unauthorized — missing or invalid API key' });
  }
  next();
}

function getInstanceId(req) {
  return req.query.instanceId || req.body?.instanceId || req.headers['x-instance-id'] || 'default';
}

// ---------------------------------------------------------------------------
// OAuth — public (browser redirect flows; no API key needed)
// ---------------------------------------------------------------------------
app.get('/api/hubspot/oauth/start', (req, res) => {
  const instanceId = getInstanceId(req);
  const url = getAuthorizationUrl(instanceId);
  res.redirect(url);
});

app.get('/api/hubspot/oauth/callback', async (req, res) => {
  const instanceId = req.query.instanceId || req.query.state || 'default';
  const code = req.query.code;
  const error = req.query.error;
  if (error) {
    return res.redirect(`/?error=${encodeURIComponent(error)}&instanceId=${encodeURIComponent(instanceId)}`);
  }
  if (!code) {
    return res.redirect(`/?error=no_code&instanceId=${encodeURIComponent(instanceId)}`);
  }
  try {
    await exchangeCodeForTokens(instanceId, code);
    res.redirect(`/?connected=1&instanceId=${encodeURIComponent(instanceId)}`);
  } catch (e) {
    res.redirect(`/?error=${encodeURIComponent(e.message || 'token_exchange_failed')}&instanceId=${encodeURIComponent(instanceId)}`);
  }
});

app.get('/api/hubspot/status', async (req, res) => {
  const instanceId = getInstanceId(req);
  const token = await getValidAccessToken(instanceId);
  res.json({ connected: !!token });
});

// ---------------------------------------------------------------------------
// Webhooks — public (comes from HubSpot, verified by signature)
// ---------------------------------------------------------------------------
app.post('/api/webhooks/hubspot', async (req, res) => {
  if (!verifyHubSpotSignature(req)) {
    console.warn('[webhook] Signature verification failed — request rejected');
    return res.status(401).send('Invalid signature');
  }
  const instanceId = req.query.instanceId || req.body?.instanceId || 'default';
  const events = parseWebhookBody(req.body);
  const results = [];
  for (const ev of events) {
    const r = await handleHubSpotWebhook(instanceId, ev);
    results.push(r);
  }
  res.status(200).send('OK');
});

// Form submissions — public (called from Wix site-side JS)
app.post('/api/form-submit', async (req, res) => {
  const instanceId = getInstanceId(req);
  try {
    const result = await handleFormSubmit(instanceId, req.body);
    res.json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ---------------------------------------------------------------------------
// Read-only informational routes — public (each checks its own HubSpot token)
// ---------------------------------------------------------------------------

// Self-protecting: returns 401 if HubSpot not connected; no sensitive data exposed
app.get('/api/hubspot/properties', async (req, res) => {
  const instanceId = getInstanceId(req);
  const token = await getValidAccessToken(instanceId);
  if (!token) return res.status(401).json({ error: 'Not connected to HubSpot' });
  const client = createHubSpotClient(token);
  const properties = await getHubSpotContactProperties(client);
  res.json({ properties: properties.map((p) => ({ id: p.name, label: p.label })) });
});

// Read saved mapping — public (returns non-sensitive config data)
app.get('/api/mapping', async (req, res) => {
  const instanceId = getInstanceId(req);
  const rules = await getMapping(instanceId);
  res.json({ mapping: rules, wixFields: WIX_CONTACT_FIELDS, directions: SYNC_DIRECTIONS });
});

// ---------------------------------------------------------------------------
// Protected mutation routes — require API key when API_SECRET is set
// ---------------------------------------------------------------------------
app.post('/api/hubspot/disconnect', requireApiKey, async (req, res) => {
  const instanceId = getInstanceId(req);
  await disconnect(instanceId);
  res.json({ ok: true });
});

app.post('/api/mapping', requireApiKey, async (req, res) => {
  const instanceId = getInstanceId(req);
  try {
    const rules = await saveMapping(instanceId, req.body.mapping || req.body);
    res.json({ ok: true, mapping: rules });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

app.post('/api/sync/wix-to-hubspot', requireApiKey, async (req, res) => {
  const instanceId = getInstanceId(req);
  const wixContact = req.body.contact || req.body;
  try {
    const result = await syncWixToHubSpot(instanceId, wixContact);
    res.json(result);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Health check — public
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Dashboard static files
// ---------------------------------------------------------------------------
const distDashboard = path.join(process.cwd(), 'dist', 'dashboard');
const dashboardIndex = path.join(distDashboard, 'index.html');
const hasBuiltDashboard = () => fs.existsSync(dashboardIndex);

app.use(express.static(distDashboard, { index: false }));

app.get('/dashboard', (req, res) => res.redirect('/dashboard/'));
app.get('/dashboard/', (req, res) => {
  if (hasBuiltDashboard()) return res.sendFile(dashboardIndex);
  res.redirect('/');
});

app.get('/', (req, res) => {
  if (hasBuiltDashboard()) return res.sendFile(dashboardIndex);
  res.send(`
    <!DOCTYPE html>
    <html>
      <head><title>Wix HubSpot Sync</title></head>
      <body>
        <h1>Wix ↔ HubSpot Sync</h1>
        <p>Run the dashboard: <code>npm run dashboard</code> then open <a href="http://localhost:5173">http://localhost:5173</a></p>
        <p>Connect: <a href="http://localhost:5173/#/connect">http://localhost:5173/#/connect</a></p>
        <p>Mapping: <a href="http://localhost:5173/#/mapping">http://localhost:5173/#/mapping</a></p>
        <p>Health: <a href="/api/health">/api/health</a></p>
      </body>
    </html>
  `);
});

app.listen(config.port, () => {
  console.log(`Server running at ${config.baseUrl} (port ${config.port})`);
  if (!process.env.API_SECRET) {
    console.warn('[security] API_SECRET not set — protected endpoints are open. Set it in .env for production.');
  }
});
