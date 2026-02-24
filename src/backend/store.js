import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', 'data');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function dataFile(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

function readFile(name) {
  const file = dataFile(name);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function writeFile(name, data) {
  const file = dataFile(name);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

// AES-256-GCM encryption for token storage
const RAW_KEY = process.env.API_SECRET || 'default-dev-secret-change-me';
const ENCRYPTION_KEY = crypto.scryptSync(RAW_KEY, 'wix-hubspot-salt-v1', 32);

function encrypt(data) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('hex'), tag.toString('hex'), encrypted.toString('hex')].join(':');
}

function decrypt(ciphertext) {
  try {
    const [ivHex, tagHex, dataHex] = ciphertext.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      ENCRYPTION_KEY,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}

// Token store — tokens are encrypted at rest
export const tokenStore = {
  async get(instanceId) {
    const all = readFile('tokens');
    const blob = all[instanceId];
    if (!blob) return null;
    return decrypt(blob);
  },
  async set(instanceId, data) {
    const all = readFile('tokens');
    all[instanceId] = encrypt(data);
    writeFile('tokens', all);
  },
  async delete(instanceId) {
    const all = readFile('tokens');
    delete all[instanceId];
    writeFile('tokens', all);
  },
};

// Mapping store — plain JSON
export const mappingStore = {
  async get(instanceId) {
    const all = readFile('mappings');
    return all[instanceId] || [];
  },
  async set(instanceId, rules) {
    const all = readFile('mappings');
    all[instanceId] = Array.isArray(rules) ? rules : [];
    writeFile('mappings', all);
  },
};

// Contact ID mapping store — bidirectional Wix ↔ HubSpot ID index
export const contactIdMappingStore = {
  async getByWix(instanceId, wixContactId) {
    const all = readFile('contact-ids');
    return all[instanceId]?.byWix?.[wixContactId] || null;
  },
  async getByHubSpot(instanceId, hubspotContactId) {
    const all = readFile('contact-ids');
    return all[instanceId]?.byHubSpot?.[String(hubspotContactId)] || null;
  },
  async set(instanceId, wixContactId, hubspotContactId) {
    const all = readFile('contact-ids');
    if (!all[instanceId]) all[instanceId] = { byWix: {}, byHubSpot: {} };
    if (wixContactId) all[instanceId].byWix[wixContactId] = String(hubspotContactId);
    if (hubspotContactId) all[instanceId].byHubSpot[String(hubspotContactId)] = wixContactId || null;
    writeFile('contact-ids', all);
  },
  async deleteByWix(instanceId, wixContactId) {
    const all = readFile('contact-ids');
    if (!all[instanceId]) return;
    const hsId = all[instanceId].byWix?.[wixContactId];
    if (hsId) {
      delete all[instanceId].byWix[wixContactId];
      delete all[instanceId].byHubSpot[hsId];
    }
    writeFile('contact-ids', all);
  },
};
