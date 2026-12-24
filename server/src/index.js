import app from './app.js';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { startSyncTimer } from './sync.js';

await connectDb();
const server = app.listen(config.port, () => {
  console.log(`Server ready on http://localhost:${config.port}`);
  console.log(`AI matching: ${config.ai.enabled ? config.ai.model : 'off (no ANTHROPIC_API_KEY), using keyword matching'}`);
});
startSyncTimer();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close();
    server.closeAllConnections();
    disconnectDb().finally(() => process.exit(0));
  });
}
