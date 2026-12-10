import { channelRecord, saveChannel, supportsDirectMessages } from './channels.js';
import { readConfig } from './config.js';
import { observeThreads } from './observer.js';
import { postgresEvents, redisNotifications } from './storage.js';
import { createIngestionHandler, createRelayWakeup, relayEvents } from './worker.js';

try {
  const config = readConfig(process.env);
  const { ChannelType, Client, Events, GatewayIntentBits } = await import('discord.js');
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });

  const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl } = process.env;
  const workerMode = process.argv.includes('--worker') || databaseUrl || redisUrl;
  if (workerMode && (!databaseUrl || !redisUrl)) {
    throw new Error('Set both DATABASE_URL and REDIS_URL for worker mode.');
  }
  let pool;
  let redis;
  let ingestion;
  let relay;
  const stop = new AbortController();
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    const { default: Redis } = await import('ioredis');
    pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
    pool.on('error', error => console.error('PostgreSQL connection error:', error.code ?? error.name));
    try {
      await pool.query('SELECT cursor FROM discord_events LIMIT 0');
      await pool.query('SELECT id FROM discord_channels LIMIT 0');
      await pool.query('SELECT id FROM channel_messages LIMIT 0');
    } catch (error) {
      await pool.end();
      throw error;
    }
    redis = new Redis(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 0, commandTimeout: 5000 });
    redis.on('error', () => {});
    const store = postgresEvents(pool);
    const wakeup = createRelayWakeup();
    const reportedChannels = new Set();
    const ingestStore = {
      async save(event) {
        if (await store.save(event)) wakeup.wake();
        if (event.type === 'channel.message.created' && !reportedChannels.has(event.channel.id)) {
          reportedChannels.add(event.channel.id);
          console.error(`Stored a channel message in #${event.channel.name} (${event.channel.id}).`);
        }
      },
    };
    ingestion = createIngestionHandler(ingestStore, () => {
      console.error('Ingestion buffer full. Restarting after a bounded flush.');
      void shutdown(1);
    });
    relay = relayEvents(store, redisNotifications(redis), stop.signal, wakeup);
  }

  async function shutdown(exitCode = 0) {
    if (stop.signal.aborted) return;
    stop.abort();
    const deadline = setTimeout(() => {
      console.error('Shutdown timed out while flushing ingestion.');
      process.exit(1);
    }, 10000);
    try {
      await client.destroy();
      redis?.disconnect();
      await Promise.all([ingestion?.flush(), relay]);
      await pool?.end();
      process.exitCode = exitCode;
    } finally {
      clearTimeout(deadline);
    }
  }

  observeThreads(client, config, {
    events: Events,
    privateThreadType: ChannelType.PrivateThread,
    emit: ingestion?.handle ?? (event => process.stdout.write(JSON.stringify(event) + '\n')),
  });

  function recordParent(channel) {
    if (!pool || !config.parentIds.has(channel?.id) || !channel.viewable) return;
    const record = channelRecord(channel);
    if (!record) return;
    void saveChannel(pool, record).catch(error => {
      console.error('Channel metadata write failed:', error.code ?? error.name);
    });
  }

  client.on(Events.ClientReady, readyClient => {
    console.error(`Connected to Discord as ${readyClient.user.tag}. Checking ${config.parentIds.size} configured parent channels.`);
    for (const id of config.parentIds) {
      const channel = readyClient.channels.cache.get(id);
      if (!channel?.viewable) {
        console.error(`The bot cannot see configured parent channel ${id}.`);
        continue;
      }
      if (channel.isThread()) {
        console.error(`Configured channel ${id} is a thread. Use its parent channel ID.`);
        continue;
      }
      const kind = channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia
        ? 'forum posts and replies'
        : supportsDirectMessages(channel.type) ? 'channel messages, threads, and replies' : 'threads and their replies';
      console.error(`Watching ${kind} in #${channel.name} (${id}, Discord type ${channel.type}).`);
      recordParent(channel);
    }
  });
  client.on(Events.ChannelUpdate, (_previous, channel) => recordParent(channel));
  client.on(Events.Error, error => console.error('Discord client error:', error.message));
  client.on(Events.ShardError, error => console.error('Discord gateway error:', error.message));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => void shutdown());
  }

  try {
    await client.login(config.token);
  } catch (error) {
    await shutdown(1);
    throw error;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
