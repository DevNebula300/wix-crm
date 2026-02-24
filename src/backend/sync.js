import config from './config.js';
import { getValidAccessToken } from './oauth.js';
import { createHubSpotClient, getHubSpotContact, createHubSpotContact, updateHubSpotContact, getHubSpotContactByEmail, upsertHubSpotContactByEmail } from './hubspot.js';
import { getWixContact, createWixContact, updateWixContact, getWixContactByEmail } from './wix-contacts.js';
import { getMapping, wixToHubSpotProperties, hubSpotToWixInfo } from './fieldMapping.js';
import { contactIdMappingStore } from './store.js';

const { syncSourceProperty, syncSourceValueWix, syncSourceValueHubspot } = config;

function generateSyncId() {
  return `sync_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export async function syncWixToHubSpot(instanceId, wixContact) {
  const token = await getValidAccessToken(instanceId);
  if (!token) return { ok: false, error: 'Not connected to HubSpot' };
  const mapping = await getMapping(instanceId);
  if (!mapping.length) return { ok: false, error: 'No field mapping configured' };

  const client = createHubSpotClient(token);
  const props = wixToHubSpotProperties(wixContact, mapping, 'wix_to_hubspot');
  if (!props.email && Object.keys(props).length === 0) return { ok: false, error: 'No mappable fields' };

  const syncId = generateSyncId();
  const options = { markAsFromWix: true, syncId };

  let hubspotId;
  const existingMapping = await contactIdMappingStore.getByWix(instanceId, wixContact.id);
  if (existingMapping) {
    const existing = await getHubSpotContact(client, existingMapping, [syncSourceProperty]).catch(() => null);
    if (existing?.properties?.[syncSourceProperty] === syncSourceValueWix) {
      return { ok: true, id: existingMapping, skipped: 'idempotent' };
    }
    await updateHubSpotContact(client, existingMapping, props, options);
    hubspotId = existingMapping;
  } else {
    const result = await upsertHubSpotContactByEmail(client, props, options);
    hubspotId = result.id;
    await contactIdMappingStore.set(instanceId, wixContact.id, hubspotId);
  }
  return { ok: true, id: hubspotId };
}

export async function syncHubSpotToWix(instanceId, hubspotContactId) {
  const token = await getValidAccessToken(instanceId);
  if (!token) return { ok: false, error: 'Not connected' };
  const mapping = await getMapping(instanceId);
  if (!mapping.length) return { ok: false, error: 'No field mapping' };

  const client = createHubSpotClient(token);
  const propsToFetch = ['email', 'firstname', 'lastname', 'phone', 'lastmodifieddate', syncSourceProperty];
  const contact = await getHubSpotContact(client, hubspotContactId, propsToFetch).catch(() => null);
  if (!contact?.properties) return { ok: false, error: 'Contact not found' };

  if (contact.properties[syncSourceProperty] === syncSourceValueWix) {
    return { ok: true, skipped: 'own_write' };
  }

  const wixInfo = hubSpotToWixInfo(contact.properties, mapping, 'hubspot_to_wix');
  const wixContactId = await contactIdMappingStore.getByHubSpot(instanceId, hubspotContactId);

  if (wixContactId) {
    const existing = await getWixContact(instanceId, wixContactId).catch(() => null);
    if (!existing) {
      await contactIdMappingStore.set(instanceId, null, hubspotContactId);
    } else {
      const updated = await updateWixContact(instanceId, wixContactId, wixInfo, existing.revision);
      return updated ? { ok: true, id: wixContactId } : { ok: false, error: 'Update failed' };
    }
  }

  const email = contact.properties.email;
  const existingByEmail = email ? await getWixContactByEmail(instanceId, email).catch(() => null) : null;
  if (existingByEmail) {
    await contactIdMappingStore.set(instanceId, existingByEmail.id, hubspotContactId);
    const updated = await updateWixContact(instanceId, existingByEmail.id, wixInfo, existingByEmail.revision);
    return updated ? { ok: true, id: existingByEmail.id } : { ok: false, error: 'Update failed' };
  }

  const created = await createWixContact(instanceId, wixInfo);
  if (created) await contactIdMappingStore.set(instanceId, created.id, hubspotContactId);
  return created ? { ok: true, id: created.id } : { ok: false, error: 'Create failed' };
}

export function isOurOwnWrite(hubSpotProperties) {
  return hubSpotProperties?.[syncSourceProperty] === syncSourceValueWix;
}
