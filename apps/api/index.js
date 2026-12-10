import Redis from 'ioredis';
import pg from 'pg';

import { createApp } from './app.js';
import { redisNotifications } from './notifications.js';
import { postgresHistory } from './storage.js';

const { DATABASE_URL, REDIS_URL } = process.env;
if (!DATABASE_URL || !REDIS_URL) throw new Error('Set both DATABASE_URL and REDIS_URL.');

const origins = new Set(
  (process.env.WEB_ORIGINS ?? 'http://localhost:3000').split(',')
    .map(origin => origin.trim().replace(/\/$/, ''))
    .filter(Boolean),
);
const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  max: 8,
});
const redis = new Redis(REDIS_URL, {
  lazyConnect: true,
  commandTimeout: 8000,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
});
const logger = {
  warn: (...args) => app.log.warn(...args),
};
const notifications = redisNotifications(redis, logger);
const app = createApp({ history: postgresHistory(pool), notifications, origins, logger: true });
pool.on('error', error => app.log.warn({ code: error.code }, 'PostgreSQL connection error'));
redis.on('error', error => {
  app.log.warn({ code: error.code ?? error.name }, 'Redis connection failed');
});
redis.once('ready', () => notifications.start());
void redis.connect().catch(() => {});

app.addHook('onClose', async () => {
  await Promise.all([notifications.close(), pool.end()]);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await app.close();
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void shutdown().catch(() => { process.exitCode = 1; }));
}

try {
  await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8000) });
} catch (error) {
  app.log.error({ code: error.code ?? error.name }, 'API startup failed');
  await shutdown();
  process.exitCode = 1;
}
