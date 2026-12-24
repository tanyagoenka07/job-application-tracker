import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { config, dataDir } from './config.js';

let connecting;
let embedded;

/** With no MONGODB_URI, runs a real MongoDB whose files live in .data/db, so data survives restarts. */
async function embeddedUri() {
  const { MongoMemoryServer } = await import('mongodb-memory-server-core');
  const dbPath = path.join(dataDir, 'db');
  fs.mkdirSync(dbPath, { recursive: true });
  console.log('Starting the local database (the first run downloads MongoDB, which can take a few minutes)…');
  embedded = await MongoMemoryServer.create({
    instance: { dbPath, storageEngine: 'wiredTiger', dbName: 'job-tracker' },
  });
  return embedded.getUri('job-tracker');
}

export function connectDb() {
  connecting ??= (async () => {
    const uri = config.mongoUri || (await embeddedUri());
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  })().catch((err) => {
    connecting = undefined;
    throw err;
  });
  return connecting;
}

export async function disconnectDb() {
  await mongoose.disconnect();
  await embedded?.stop({ doCleanup: false });
  connecting = undefined;
}
