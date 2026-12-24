import { config } from './config.js';
import { decrypt, encrypt } from './crypto.js';

export const SCOPES = [
  'openid', 'email',
  'https://www.googleapis.com/auth/gmail.readonly', // read only: the app can never send or delete mail
  'https://www.googleapis.com/auth/drive.file', // only files this app creates, not the rest of Drive
];
export const googleConfigured = () => Boolean(config.google.clientId && config.google.clientSecret);

export class ReconnectNeeded extends Error {
  constructor() { super('Google access has expired. Connect Google again to continue.'); }
}

export function authUrl(state) {
  return `${config.google.authUrl}?${new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
  })}`;
}

async function tokenRequest(params) {
  const res = await fetch(config.google.tokenUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ client_id: config.google.clientId, client_secret: config.google.clientSecret, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (data.error === 'invalid_grant') throw new ReconnectNeeded();
  if (!res.ok) throw new Error(`Google sign-in failed (${data.error || res.status})`);
  return data;
}

/** Finishes sign-in and saves the encrypted refresh token on the user. */
export async function connect(user, code) {
  const tokens = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: config.google.redirectUri });
  const granted = (tokens.scope || '').split(' ');
  if (!SCOPES.slice(2).every((s) => granted.includes(s))) {
    throw new Error('Both permissions are needed. Connect again and tick the Gmail and Drive boxes.');
  }
  if (!tokens.refresh_token) throw new Error('Google did not return long-term access. Try connecting again.');
  // The ID token comes straight from Google over HTTPS, so reading its payload is enough here.
  const claims = JSON.parse(Buffer.from((tokens.id_token || '..').split('.')[1] || 'e30', 'base64url').toString() || '{}');
  if (user.google?.email && claims.email && user.google.email !== claims.email) user.sheet = undefined;
  user.google = { email: claims.email || '', refreshToken: encrypt(tokens.refresh_token), connectedAt: new Date(), needsReconnect: false };
  user.set('emailSync.error', undefined);
  await user.save();
}

export async function disconnect(user) {
  if (user.google?.refreshToken) {
    await fetch(config.google.revokeUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ token: decrypt(user.google.refreshToken) }),
    }).catch(() => {});
  }
  user.google = undefined;
  await user.save();
}

/** Returns call(url, options) that adds a fresh access token and retries briefly when Google is busy. */
export async function googleClient(user) {
  if (!user.google?.refreshToken) throw new ReconnectNeeded();
  const { access_token: token } = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(user.google.refreshToken) });
  return async function call(url, { method = 'GET', body } = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        method,
        signal: AbortSignal.timeout(30_000),
        headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      if (res.ok) return res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        continue;
      }
      if (res.status === 401) throw new ReconnectNeeded();
      const detail = await res.json().catch(() => ({}));
      throw Object.assign(new Error(detail.error?.message || `Google returned an error (${res.status})`), { status: res.status });
    }
  };
}
