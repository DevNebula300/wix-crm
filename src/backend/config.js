import dotenv from 'dotenv';
dotenv.config();

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const PORT = Number(process.env.PORT) || 3000;

export default {
  baseUrl: BASE_URL,
  port: PORT,
  apiSecret: process.env.API_SECRET || '',
  hubspot: {
    clientId: process.env.HUBSPOT_CLIENT_ID || '',
    clientSecret: process.env.HUBSPOT_CLIENT_SECRET || '',
    authUrl: 'https://app.hubspot.com/oauth/authorize',
    tokenUrl: 'https://api.hubapi.com/oauth/v1/token',
    scopes: (process.env.HUBSPOT_SCOPES || 'crm.objects.contacts.read crm.objects.contacts.write oauth').trim(),
  },
  syncSourceProperty: 'last_sync_source',
  syncIdProperty: 'last_sync_id',
  syncSourceValueWix: 'wix',
  syncSourceValueHubspot: 'hubspot',
};
