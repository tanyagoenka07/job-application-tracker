import { config } from './config.js';
import { connectDb } from './db.js';
import { User } from './models.js';
import { googleClient, googleConfigured, ReconnectNeeded } from './google.js';
import { syncEmail } from './emailSync.js';
import { syncSheet } from './sheetSync.js';

const LOCK_MS = 5 * 60_000;

/** Runs email, then sheet, for one user. A lock in the database stops two syncs overlapping. */
export async function syncUser(userId, { email = true, sheet = true } = {}) {
  const user = await User.findOneAndUpdate(
    { _id: userId, $or: [{ syncLockUntil: null }, { syncLockUntil: { $lt: new Date() } }] },
    { syncLockUntil: new Date(Date.now() + LOCK_MS) },
    { returnDocument: 'after' },
  );
  if (!user) return { busy: true };
  const result = {};
  try {
    const call = await googleClient(user);
    // One part failing must not stop the other.
    for (const [name, run, wanted] of [['email', syncEmail, email], ['sheet', syncSheet, sheet]]) {
      if (!wanted) continue;
      try {
        result[name] = await run(user, call);
      } catch (err) {
        if (err instanceof ReconnectNeeded) throw err;
        console.error(`${name} sync failed:`, err.message);
        result[name] = { error: err.message };
        user.set(name === 'email' ? 'emailSync.error' : 'sheet.error', err.message);
      }
    }
  } catch (err) {
    if (err instanceof ReconnectNeeded) user.set('google.needsReconnect', true);
    result.error = err.message;
  } finally {
    user.syncLockUntil = undefined;
    await user.save();
  }
  return result;
}

export async function syncEveryone() {
  await connectDb();
  const users = await User.find({ 'google.refreshToken': { $exists: true }, 'google.needsReconnect': false }, '_id');
  for (const u of users) await syncUser(u._id).catch((err) => console.error('Sync failed:', err.message));
  return users.length;
}

export function startSyncTimer() {
  if (!googleConfigured() || !config.syncMinutes) return;
  setInterval(() => syncEveryone().catch((err) => console.error('Sync failed:', err.message)), config.syncMinutes * 60_000).unref();
}
