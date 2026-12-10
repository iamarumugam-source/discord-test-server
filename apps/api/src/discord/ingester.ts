import { setTimeout as delay } from 'node:timers/promises';
import { ChannelType, Client, Events, GatewayIntentBits, type Channel } from 'discord.js';
import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import type { Database } from '../postgres/database.js';

import type { DiscordConfig } from '../config.js';
import type { DiscordEventDto } from '../dto/feed.js';
import { errorCode } from '../errors.js';
import { createIngestionHandler, createRelayWakeup, relayEvents } from '../outbox/relay.js';
import { postgresEvents, saveChannel } from '../postgres/events.js';
import { publishEvents } from '../redis/event-stream.js';
import { channelRecord, registerDiscordHandlers, supportsDirectMessages } from './handlers.js';

interface IngesterOptions {
  config: DiscordConfig;
  database: Database;
  publisher: Redis;
  logger: FastifyBaseLogger;
  onFatal: () => void;
}

export function createIngester({ config, database, publisher, logger, onFatal }: IngesterOptions) {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  });
  const stopRelay = new AbortController();
  const wakeup = createRelayWakeup();
  const store = postgresEvents(database);
  const reportedChannels = new Set<string>();
  let relay: Promise<void> | undefined;

  const ingestion = createIngestionHandler({
    async save(event: DiscordEventDto) {
      if (await store.save(event)) wakeup.wake();
      if (event.type === 'channel.message.created' && !reportedChannels.has(event.channel.id)) {
        reportedChannels.add(event.channel.id);
        logger.info({ channelId: event.channel.id }, `Stored a channel message in #${event.channel.name}.`);
      }
    },
  }, () => {
    logger.error('Discord ingestion buffer full');
    onFatal();
  });

  function recordParent(channel: Channel) {
    if (!config.parentIds.has(channel.id) || !('viewable' in channel) || !channel.viewable) return;
    const record = channelRecord(channel);
    if (record) void saveChannel(database, record).catch(error => {
      logger.warn({ code: errorCode(error) }, 'Channel metadata write failed');
    });
  }

  registerDiscordHandlers(client, config.parentIds, ingestion.handle);
  client.on(Events.ClientReady, readyClient => {
    logger.info(`Connected to Discord as ${readyClient.user.tag}. Checking ${config.parentIds.size} configured parent channels.`);
    for (const id of config.parentIds) {
      const channel = readyClient.channels.cache.get(id);
      if (!channel || !('viewable' in channel) || !channel.viewable) {
        logger.warn({ channelId: id }, 'The bot cannot see configured parent channel');
        continue;
      }
      if (channel.isThread()) {
        logger.warn({ channelId: id }, 'Configured ID is a thread. Use its parent channel ID.');
        continue;
      }
      const kind = channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia
        ? 'forum posts and replies'
        : supportsDirectMessages(channel.type) ? 'channel messages, threads, and replies' : 'threads and their replies';
      logger.info(
        { channelId: id, type: channel.type },
        `Watching ${kind} in #${channelRecord(channel)?.name ?? id}.`,
      );
      recordParent(channel);
    }
  });
  client.on(Events.ChannelUpdate, (_previous, channel) => recordParent(channel));
  client.on(Events.Error, error => logger.warn({ code: errorCode(error) }, 'Discord client error'));
  client.on(Events.ShardError, error => logger.warn({ code: errorCode(error) }, 'Discord gateway error'));

  return {
    async start() {
      relay = relayEvents(store, publishEvents(publisher), stopRelay.signal, wakeup);
      await client.login(config.token);
    },
    async close() {
      const deadline = new AbortController();
      try {
        await client.destroy();
        const flushed = await Promise.race([
          ingestion.flush().then(() => true),
          delay(8000, false, { signal: deadline.signal }),
        ]);
        if (!flushed) logger.warn('Timed out flushing Discord ingestion');
      } finally {
        deadline.abort();
        ingestion.abort();
        stopRelay.abort();
        publisher.disconnect();
        await Promise.all([ingestion.flush(), relay]);
      }
    },
  };
}
