import { mappingStore } from './store.js';

export const WIX_CONTACT_FIELDS = [
  { id: 'info.name.first', label: 'First name' },
  { id: 'info.name.last', label: 'Last name' },
  { id: 'info.emails.primary', label: 'Primary email' },
  { id: 'info.phones.primary', label: 'Primary phone' },
  { id: 'info.addresses.primary', label: 'Primary address' },
  { id: 'info.company', label: 'Company' },
  { id: 'info.jobTitle', label: 'Job title' },
  { id: 'labels', label: 'Labels' },
];

export const SYNC_DIRECTIONS = [
  { id: 'wix_to_hubspot', label: 'Wix → HubSpot' },
  { id: 'hubspot_to_wix', label: 'HubSpot → Wix' },
  { id: 'bidirectional', label: 'Bi-directional' },
];

export async function getMapping(instanceId) {
  return await mappingStore.get(instanceId);
}

export async function saveMapping(instanceId, rules) {
  if (!Array.isArray(rules)) throw new Error('Mapping must be an array');
  const validRules = rules.filter((r) => r.wixField && r.hubSpotProperty);
  const validated = validRules.map((r) => ({
    wixField: String(r.wixField).trim(),
    hubSpotProperty: String(r.hubSpotProperty).trim(),
    direction: SYNC_DIRECTIONS.some((d) => d.id === r.direction) ? r.direction : 'bidirectional',
    transform: r.transform || null,
  }));
  const hubSpotProps = validated.map((r) => r.hubSpotProperty).filter(Boolean);
  const seen = new Set();
  for (const p of hubSpotProps) {
    if (seen.has(p)) throw new Error(`Duplicate HubSpot property mapping: ${p}`);
    seen.add(p);
  }
  await mappingStore.set(instanceId, validated);
  return validated;
}

export function wixToHubSpotProperties(wixContact, mappingRules, directionFilter = 'wix_to_hubspot') {
  const props = {};
  const wixFlat = flattenWixContact(wixContact);
  for (const rule of mappingRules) {
    const allow = rule.direction === 'bidirectional' || rule.direction === directionFilter;
    if (!allow) continue;
    const value = wixFlat[rule.wixField];
    if (value === undefined) continue;
    const transformed = applyTransform(value, rule.transform);
    if (transformed !== undefined && transformed !== '') props[rule.hubSpotProperty] = String(transformed);
  }
  return props;
}

export function hubSpotToWixInfo(hubSpotProperties, mappingRules, directionFilter = 'hubspot_to_wix') {
  const info = { name: {}, emails: [], phones: [], addresses: [] };
  for (const rule of mappingRules) {
    const allow = rule.direction === 'bidirectional' || rule.direction === directionFilter;
    if (!allow) continue;
    const value = hubSpotProperties[rule.hubSpotProperty];
    if (value === undefined || value === null) continue;
    const transformed = applyTransform(value, rule.transform);
    if (transformed === undefined || transformed === '') continue;
    setWixInfoField(info, rule.wixField, transformed);
  }
  return info;
}

function flattenWixContact(c) {
  const out = {};
  if (c.info?.name?.first != null) out['info.name.first'] = c.info.name.first;
  if (c.info?.name?.last != null) out['info.name.last'] = c.info.name.last;
  if (c.info?.emails?.[0]?.email != null) out['info.emails.primary'] = c.info.emails[0].email;
  if (c.info?.phones?.[0]?.phone != null) out['info.phones.primary'] = c.info.phones[0].phone;
  if (c.info?.addresses?.[0]) out['info.addresses.primary'] = [c.info.addresses[0]].map(a => `${a.addressLine1 || ''} ${a.city || ''} ${a.region || ''} ${a.postalCode || ''}`.trim()).filter(Boolean)[0] || '';
  if (c.info?.company != null) out['info.company'] = c.info.company;
  if (c.info?.jobTitle != null) out['info.jobTitle'] = c.info.jobTitle;
  if (c.labels && c.labels.length) out['labels'] = c.labels.join(',');
  return out;
}

function setWixInfoField(info, wixField, value) {
  if (wixField === 'info.name.first') info.name.first = value;
  else if (wixField === 'info.name.last') info.name.last = value;
  else if (wixField === 'info.emails.primary') info.emails = [{ email: value, tag: 'WORK' }];
  else if (wixField === 'info.phones.primary') info.phones = [{ phone: value, tag: 'WORK' }];
  else if (wixField === 'info.company') info.company = value;
  else if (wixField === 'info.jobTitle') info.jobTitle = value;
  else if (wixField === 'info.addresses.primary') info.addresses = [{ addressLine1: value }];
  else if (wixField === 'labels') info.labels = value ? value.split(',').map(s => s.trim()) : [];
}

function applyTransform(value, transform) {
  if (!transform || value == null) return value;
  const v = String(value).trim();
  if (transform === 'lowercase') return v.toLowerCase();
  if (transform === 'trim') return v;
  if (transform === 'uppercase') return v.toUpperCase();
  return v;
}
