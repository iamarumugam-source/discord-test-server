import { Redis } from 'ioredis';
import pg from 'pg';

import { readConfig } from './config.js';
import { createIngester } from './discord/ingester.js';
import { errorCode } from './errors.js';
import { createApp } from './http/app.js';
import { createDatabase } from './postgres/database.js';
import { postgresHistory } from './postgres/history.js';
import { redisNotifications } from './redis/notifications.js';

const config = readConfig(process.env);
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  max: 8,
});
const database = createDatabase(pool);
const history = postgresHistory(database);
const redis = new Redis(config.redisUrl, {
  lazyConnect: true,
  commandTimeout: 8000,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
});
const notifications = redisNotifications(redis, {
  warn: (bindings, message) => app.log.warn(bindings, message),
});
const app = createApp({ history, notifications, origins: config.origins, logger: true });

const publisher = config.discord ? new Redis(config.redisUrl, {
  commandTimeout: 5000,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
}) : null;
const ingester = config.discord && publisher ? createIngester({
  config: config.discord,
  database,
  publisher,
  logger: app.log,
  onFatal: () => void shutdown(1),
}) : null;

pool.on('error', error => app.log.warn({ code: errorCode(error) }, 'PostgreSQL connection error'));
redis.on('error', error => app.log.warn({ code: errorCode(error) }, 'Redis listener connection failed'));
publisher?.on('error', error => app.log.warn({ code: errorCode(error) }, 'Redis publisher connection failed'));
redis.once('ready', () => notifications.start());
void redis.connect().catch(() => {});

app.addHook('onClose', async () => {
  try {
    await ingester?.close();
  } finally {
    await Promise.all([notifications.close(), pool.end()]);
  }
});

let closing: Promise<void> | undefined;
function shutdown(exitCode = 0) {
  if (exitCode) process.exitCode = exitCode;
  return closing ??= app.close().catch(error => {
    app.log.error({ code: errorCode(error) }, 'API shutdown failed');
    process.exitCode = 1;
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void shutdown());
}

try {
  await history.ready();
  await app.listen({ host: '0.0.0.0', port: config.port });
  if (ingester && !closing) {
    void ingester.start().catch(error => {
      if (closing) return;
      app.log.error({ code: errorCode(error) }, 'Discord sign-in failed');
      void shutdown(1);
    });
  } else if (!ingester) {
    app.log.warn('Discord ingestion disabled. Set DISCORD_TOKEN and DISCORD_PARENT_CHANNEL_IDS to enable it.');
  }
} catch (error) {
  const code = errorCode(error);
  app.log.error({ code }, code === '42P01'
    ? 'API startup failed because a table is missing. Run npm run migrate.'
    : 'API startup failed');
  await shutdown(1);
}
