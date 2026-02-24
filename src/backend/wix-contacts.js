import axios from 'axios';

function getWixApiBase(instanceId) {
  return process.env.WIX_API_BASE || 'https://www.wix.com';
}

function getWixAuth(instanceId) {
  const token = process.env.WIX_APP_INSTANCE_TOKEN || process.env.WIX_API_KEY;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getWixContact(instanceId, contactId) {
  const base = getWixApiBase(instanceId);
  const res = await axios.get(`${base}/contacts/v4/contacts/${contactId}`, {
    headers: getWixAuth(instanceId),
    validateStatus: () => true,
  }).catch(() => ({ data: null, status: 404 }));
  if (res.status !== 200 || !res.data) return null;
  return normalizeWixContact(res.data);
}

export async function createWixContact(instanceId, info) {
  const base = getWixApiBase(instanceId);
  const res = await axios.post(
    `${base}/contacts/v4/contacts`,
    { info: buildWixContactInfo(info) },
    { headers: { 'Content-Type': 'application/json', ...getWixAuth(instanceId) }, validateStatus: () => true }
  ).catch(() => ({ data: null, status: 500 }));
  if (res.status >= 400 || !res.data?.contact) return null;
  return normalizeWixContact(res.data.contact);
}

export async function updateWixContact(instanceId, contactId, info, revision) {
  const base = getWixApiBase(instanceId);
  const res = await axios.patch(
    `${base}/contacts/v4/contacts/${contactId}`,
    { info: buildWixContactInfo(info), revision: revision || '0' },
    { headers: { 'Content-Type': 'application/json', ...getWixAuth(instanceId) }, validateStatus: () => true }
  ).catch(() => ({ data: null, status: 500 }));
  if (res.status >= 400 || !res.data?.contact) return null;
  return normalizeWixContact(res.data.contact);
}

export async function getWixContactByEmail(instanceId, email) {
  const base = getWixApiBase(instanceId);
  const res = await axios.post(
    `${base}/contacts/v4/contacts/search`,
    { query: { filter: { 'info.emails.email': email } }, paging: { limit: 1 } },
    { headers: { 'Content-Type': 'application/json', ...getWixAuth(instanceId) }, validateStatus: () => true }
  ).catch(() => ({ data: null }));
  const contact = res.data?.contacts?.[0];
  return contact ? normalizeWixContact(contact) : null;
}

function buildWixContactInfo(info) {
  const out = {};
  if (info.name?.first) out.name = { ...(out.name || {}), first: info.name.first };
  if (info.name?.last) out.name = { ...(out.name || {}), last: info.name.last };
  if (info.emails?.length) out.emails = info.emails.map(e => (typeof e === 'string' ? { email: e, tag: 'WORK' } : e));
  if (info.phones?.length) out.phones = info.phones.map(p => (typeof p === 'string' ? { phone: p, tag: 'WORK' } : p));
  if (info.company) out.company = info.company;
  if (info.jobTitle) out.jobTitle = info.jobTitle;
  if (info.addresses?.length) out.addresses = info.addresses;
  if (info.labels) out.labels = info.labels;
  return out;
}

function normalizeWixContact(c) {
  return {
    id: c.id,
    revision: c.revision,
    info: c.info || {},
    labels: c.labels || [],
    lastUpdated: c.lastUpdated || c.updatedDate,
  };
}
