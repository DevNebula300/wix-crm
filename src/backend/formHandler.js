import { getValidAccessToken } from './oauth.js';
import { createHubSpotClient, upsertHubSpotContactByEmail } from './hubspot.js';
import { getMapping, wixToHubSpotProperties } from './fieldMapping.js';

const UTM_PROPERTIES = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
];

const HUBSPOT_UTM_MAP = {
  utm_source: 'hs_analytics_source',
  utm_medium: 'hs_analytics_medium',
  utm_campaign: 'hs_analytics_campaign',
  utm_term: 'hs_analytics_term',
  utm_content: 'hs_analytics_content',
};

/**
 * Map common form field names to Wix contact fields for mapping.
 */
function formFieldsToWixLike(formFields) {
  const byLabel = {};
  for (const f of formFields || []) {
    const key = (f.id || f.label || f.name || '').toLowerCase();
    byLabel[key] = f.value;
  }
  const email = byLabel['email'] ?? byLabel['e-mail'] ?? formFields?.find(f => /email/i.test(f.id || f.label))?.value;
  const first = byLabel['firstname'] ?? byLabel['first name'] ?? byLabel['first'] ?? formFields?.find(f => /first/i.test(f.id || f.label))?.value;
  const last = byLabel['lastname'] ?? byLabel['last name'] ?? byLabel['last'] ?? formFields?.find(f => /last/i.test(f.id || f.label))?.value;
  const phone = byLabel['phone'] ?? byLabel['tel'] ?? formFields?.find(f => /phone|tel/i.test(f.id || f.label))?.value;
  return {
    'info.emails.primary': email,
    'info.name.first': first,
    'info.name.last': last,
    'info.phones.primary': phone,
  };
}

export async function handleFormSubmit(instanceId, payload) {
  const token = await getValidAccessToken(instanceId);
  if (!token) return { ok: false, error: 'HubSpot not connected' };

  const formFields = payload.formFields || payload.fields || [];
  const utm = payload.utm || {};
  const pageUrl = payload.pageUrl || payload.page_url || '';
  const referrer = payload.referrer || '';
  const timestamp = payload.timestamp || new Date().toISOString();

  const wixLike = formFieldsToWixLike(formFields);
  const email = wixLike['info.emails.primary'];
  if (!email) return { ok: false, error: 'Email required' };

  const mapping = await getMapping(instanceId);
  const props = {};
  for (const [wixField, value] of Object.entries(wixLike)) {
    if (value === undefined || value === '') continue;
    const rule = mapping.find(r => r.wixField === wixField);
    if (rule) props[rule.hubSpotProperty] = value;
  }
  if (!props.email) props.email = email;

  for (const u of UTM_PROPERTIES) {
    const v = utm[u] ?? utm[u.replace('utm_', '')];
    if (v != null && v !== '') {
      const hsProp = HUBSPOT_UTM_MAP[u] || u;
      props[hsProp] = String(v);
    }
  }
  if (pageUrl) props.hs_analytics_source_url_1 = pageUrl;
  if (referrer) props.hs_analytics_referrer = referrer;

  const client = createHubSpotClient(token);
  await upsertHubSpotContactByEmail(client, props, { markAsFromWix: false });
  return { ok: true };
}
