import { Client } from '@hubspot/api-client';
import config from './config.js';

export function createHubSpotClient(accessToken) {
  return new Client({ accessToken });
}

export async function getHubSpotContact(client, contactId, properties = []) {
  const props = properties.length ? properties : ['email', 'firstname', 'lastname', 'phone', 'lastmodifieddate', config.syncSourceProperty, config.syncIdProperty];
  const res = await client.crm.contacts.basicApi.getById(contactId, props);
  return res;
}

export async function createHubSpotContact(client, properties, options = {}) {
  const props = { ...properties };
  if (options.markAsFromWix) {
    props[config.syncSourceProperty] = config.syncSourceValueWix;
    if (options.syncId) props[config.syncIdProperty] = options.syncId;
  }
  const res = await client.crm.contacts.basicApi.create({ properties: props });
  return res;
}

export async function updateHubSpotContact(client, contactId, properties, options = {}) {
  const props = { ...properties };
  if (options.markAsFromWix) {
    props[config.syncSourceProperty] = config.syncSourceValueWix;
    if (options.syncId) props[config.syncIdProperty] = options.syncId;
  }
  await client.crm.contacts.basicApi.patch(contactId, { properties: props });
  return { id: contactId };
}

export async function getHubSpotContactByEmail(client, email) {
  const search = {
    filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
    properties: ['email', 'firstname', 'lastname', 'phone', 'hs_object_id', config.syncSourceProperty],
    limit: 1,
  };
  const res = await client.crm.contacts.searchApi.doSearch(search);
  const contact = res.results?.[0];
  return contact || null;
}

export async function upsertHubSpotContactByEmail(client, properties, options = {}) {
  const email = properties.email;
  if (!email) throw new Error('email required for upsert');
  const existing = await getHubSpotContactByEmail(client, email);
  if (existing) {
    await updateHubSpotContact(client, existing.id, properties, options);
    return { id: existing.id, created: false };
  }
  const created = await createHubSpotContact(client, properties, options);
  return { id: created.id, created: true };
}

export async function getHubSpotContactProperties(client) {
  const res = await client.crm.properties.coreApi.getAll('contacts');
  return res.results || [];
}
