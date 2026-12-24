import crypto from 'node:crypto';
import { config } from './config.js';

/** AES-256-GCM. Google refresh tokens are never stored in plain text. */
export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.encryptionKey, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decrypt(value) {
  const buf = Buffer.from(value, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', config.encryptionKey, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}
