import crypto from 'crypto';
import { syncHubSpotToWix, isOurOwnWrite } from './sync.js';
import { createHubSpotClient, getHubSpotContact } from './hubspot.js';
import { getValidAccessToken } from './oauth.js';
import config from './config.js';

const { syncSourceProperty } = config;

/**
 * Verify a HubSpot webhook request using HMAC-SHA256 signature.
 * HubSpot sends X-HubSpot-Signature: sha256=<hex> (v1) or X-HubSpot-Signature-V3.
 * We support v1 (clientSecret + rawBody) and the older bare-hex format.
 */
export function verifyHubSpotSignature(req) {
  const clientSecret = config.hubspot.clientSecret;
  if (!clientSecret) {
    console.warn('[webhook] No HUBSPOT_CLIENT_SECRET configured — skipping signature check');
    return true;
  }

  const sigHeader =
    req.headers['x-hubspot-signature-v3'] ||
    req.headers['x-hubspot-signature'];

  if (!sigHeader) {
    console.warn('[webhook] Missing HubSpot signature header');
    return false;
  }

  // Normalise: strip leading "sha256=" prefix if present
  const incoming = sigHeader.replace(/^sha256=/, '');

  // v1: HMAC-SHA256( clientSecret + requestBody )
  const rawBody = req.rawBody || JSON.stringify(req.body);
  const expected = crypto
    .createHmac('sha256', clientSecret)
    .update(rawBody)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(incoming, 'hex'),
      Buffer.from(expected, 'hex')
    );
  } catch {
    return false;
  }
}

export async function handleHubSpotWebhook(instanceId, payload) {
  if (!payload?.subscriptionType) return { processed: false, reason: 'invalid_payload' };
  const type = payload.subscriptionType;
  if (type !== 'contact.creation' && type !== 'contact.propertyChange') {
    return { processed: false, reason: 'ignored_type' };
  }
  const contactId = payload.objectId || payload.object?.id;
  if (!contactId) return { processed: false, reason: 'no_contact_id' };

  const token = await getValidAccessToken(instanceId);
  if (!token) return { processed: false, reason: 'not_connected' };

  const client = createHubSpotClient(token);
  const contact = await getHubSpotContact(client, contactId, [syncSourceProperty]).catch(() => null);
  if (!contact?.properties) return { processed: false, reason: 'contact_not_found' };

  if (isOurOwnWrite(contact.properties)) {
    return { processed: true, skipped: 'own_write' };
  }

  const result = await syncHubSpotToWix(instanceId, contactId);
  return { processed: true, sync: result };
}

export function parseWebhookBody(body) {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') {
    if (body.subscriptionType) return [body];
    if (body.events && Array.isArray(body.events)) return body.events;
  }
  return [];
}
