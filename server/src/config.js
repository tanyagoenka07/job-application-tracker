import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(serverDir, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const production = env.NODE_ENV === 'production' || Boolean(env.VERCEL);
export const dataDir = env.DATA_DIR || path.join(serverDir, '.data');

/**
 * On a laptop, missing secrets are generated once and kept in .data/, so the
 * app runs without setup. In production they must be set explicitly.
 */
function secret(name) {
  if (env[name]) return env[name];
  if (production) throw new Error(`${name} must be set in production`);
  const file = path.join(dataDir, 'secrets.json');
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  if (!saved[name]) {
    saved[name] = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2), { mode: 0o600 });
  }
  return saved[name];
}

const port = Number(env.PORT || 4000);
const serverUrl = (env.APP_URL || `http://localhost:${port}`).replace(/\/$/, '');
// While developing, Vite serves the pages on its own port.
const appUrl = process.argv.includes('--dev') ? 'http://localhost:5173' : serverUrl;

export const config = {
  production,
  port,
  appUrl,
  mongoUri: env.MONGODB_URI || '',
  jwtSecret: secret('JWT_SECRET'),
  encryptionKey: crypto.createHash('sha256').update(secret('ENCRYPTION_KEY')).digest(),
  cronSecret: env.CRON_SECRET || '',
  allowedEmails: (env.ALLOWED_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  syncMinutes: Number(env.SYNC_MINUTES || 15),
  google: {
    clientId: env.GOOGLE_CLIENT_ID || '',
    clientSecret: env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: env.GOOGLE_REDIRECT_URI || `${serverUrl}/api/google/callback`,
    // Overridable so the tests can run against a fake Google.
    authUrl: env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
    revokeUrl: env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke',
    gmailUrl: env.GMAIL_API_URL || 'https://gmail.googleapis.com/gmail/v1',
    sheetsUrl: env.SHEETS_API_URL || 'https://sheets.googleapis.com/v4/spreadsheets',
  },
  ai: {
    enabled: Boolean(env.ANTHROPIC_API_KEY),
    model: env.ANTHROPIC_MODEL || 'claude-opus-5-6',
  },
};
if (production && !config.mongoUri) throw new Error('MONGODB_URI must be set in production');
