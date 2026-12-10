import { eq, sql } from 'drizzle-orm';
import type { ChannelDto, DiscordEventDto, EventCursor, OutboxEventDto } from '../dto/feed.js';
import type { Database, Transaction } from './database.js';
import { channelMessages, channels, discordEvents, messages, threads } from './schema.js';

export async function saveChannel(database: Database | Transaction, channel: ChannelDto) {
  await database.insert(channels).values(channel).onConflictDoUpdate({
    target: channels.id,
    set: { name: channel.name, type: channel.type },
  });
}

export function postgresEvents(database: Database) {
  return {
    async save(event: DiscordEventDto) {
      return database.transaction(async tx => {
        // Serialize cursor assignment through commit, including rolling deploy overlap.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(48310001)`);
        const entity = event.type === 'thread.created' ? event.thread : event.message;
        const inserted = await tx.insert(discordEvents).values({
          eventKey: `${event.type}:${entity.id}`,
          observedAt: event.observedAt,
          payload: event,
        }).onConflictDoNothing({ target: discordEvents.eventKey }).returning({ cursor: discordEvents.cursor });
        if (!inserted.length) return false;

        if (event.type === 'channel.message.created') {
          const { channel, message } = event;
          await saveChannel(tx, channel);
          await tx.insert(channelMessages).values({
            id: message.id, channelId: channel.id, createdAt: message.createdAt, snapshot: message,
          }).onConflictDoNothing({ target: channelMessages.id });
          return true;
        }

        const { thread } = event;
        if (thread.parentChannel) await saveChannel(tx, thread.parentChannel);
        await tx.insert(threads).values({
          id: thread.id,
          guildId: thread.guildId,
          parentChannelId: thread.parentChannelId,
          createdAt: thread.createdAt ?? event.observedAt,
          snapshot: thread,
        }).onConflictDoUpdate({ target: threads.id, set: { snapshot: thread } });

        if (event.type === 'message.created') {
          const { message } = event;
          await tx.insert(messages).values({
            id: message.id, threadId: thread.id, createdAt: message.createdAt, snapshot: message,
          }).onConflictDoNothing({ target: messages.id });
        }
        return true;
      });
    },

    async pending() {
      const { rows } = await database.execute<OutboxEventDto & Record<string, unknown>>(sql`
        SELECT event.cursor::text, event.payload,
               COALESCE((SELECT previous.cursor FROM discord_events previous
                         WHERE previous.cursor < event.cursor ORDER BY previous.cursor DESC LIMIT 1), 0)::text
                 AS "previousCursor"
        FROM discord_events event WHERE event.published_at IS NULL
        ORDER BY event.cursor LIMIT 100
      `);
      return rows;
    },

    async markPublished(cursor: EventCursor) {
      await database.update(discordEvents)
        .set({ publishedAt: sql`now()` })
        .where(eq(discordEvents.cursor, BigInt(cursor)));
    },
  };
}
