import axios from 'axios';
import config from './config.js';
import { tokenStore } from './store.js';

const { baseUrl, hubspot } = config;

export function getRedirectUri() {
  return `${baseUrl}/api/hubspot/oauth/callback`;
}

export function getAuthorizationUrl(instanceId, state = '') {
  const params = new URLSearchParams({
    client_id: hubspot.clientId,
    redirect_uri: getRedirectUri(),
    state: state || instanceId || 'default',
  });
  if (hubspot.scopes && hubspot.scopes.trim()) {
    params.set('scope', hubspot.scopes.trim());
  }
  return `${hubspot.authUrl}?${params.toString()}`;
}

export async function exchangeCodeForTokens(instanceId, code) {
  const response = await axios.post(
    hubspot.tokenUrl,
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: hubspot.clientId,
      client_secret: hubspot.clientSecret,
      redirect_uri: getRedirectUri(),
      code,
    }),
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      validateStatus: () => true,
    }
  );
  if (response.status !== 200) {
    const err = new Error(response.data?.error_description || response.data?.error || 'Token exchange failed');
    err.status = response.status;
    throw err;
  }
  const data = response.data;
  const tokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  await tokenStore.set(instanceId, tokens);
  return tokens;
}

export async function refreshAccessToken(instanceId) {
  const current = await tokenStore.get(instanceId);
  if (!current?.refreshToken) return null;
  const response = await axios.post(
    hubspot.tokenUrl,
    new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: hubspot.clientId,
      client_secret: hubspot.clientSecret,
      refresh_token: current.refreshToken,
    }),
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      validateStatus: () => true,
    }
  );
  if (response.status !== 200) {
    await tokenStore.delete(instanceId);
    return null;
  }
  const data = response.data;
  const tokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || current.refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  await tokenStore.set(instanceId, tokens);
  return tokens;
}

export async function getValidAccessToken(instanceId) {
  let data = await tokenStore.get(instanceId);
  if (!data) return null;
  const bufferMs = 60 * 1000;
  if (data.expiresAt && data.expiresAt < Date.now() + bufferMs) {
    data = await refreshAccessToken(instanceId);
  }
  return data?.accessToken || null;
}

export async function disconnect(instanceId) {
  await tokenStore.delete(instanceId);
}
