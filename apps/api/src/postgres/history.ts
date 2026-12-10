import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { ChannelSummaryDto, DiscordId, EventCursor, PageDto } from '../dto/feed.js';
import type { Database, Transaction } from './database.js';
import { channelMessages, channels, discordEvents, messages, threads } from './schema.js';

export function postgresHistory(database: Database) {
  async function head(db: Database | Transaction) {
    const [row] = await db.select({ cursor: sql<EventCursor>`COALESCE(MAX(${discordEvents.cursor}), 0)::text` })
      .from(discordEvents);
    return row?.cursor ?? '0';
  }

  function readPage<T>(limit: number, read: (tx: Transaction) => Promise<{ id: DiscordId; snapshot: T }[]>): Promise<PageDto<T>> {
    return database.transaction(async tx => {
      const rows = await read(tx);
      return {
        items: rows.slice(0, limit).map(row => row.snapshot),
        nextPageCursor: rows.length > limit ? rows[limit - 1]?.id ?? null : null,
        streamCursor: await head(tx),
      };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }

  return {
    async ready() {
      await database.select({ cursor: discordEvents.cursor }).from(discordEvents).limit(0);
      await database.select({ id: channels.id }).from(channels).limit(0);
      await database.select({ id: channelMessages.id }).from(channelMessages).limit(0);
    },

    async channels() {
      const { rows } = await database.execute<ChannelSummaryDto & Record<string, unknown>>(sql`
        SELECT id, guild_id AS "guildId", name, type FROM discord_channels
        UNION ALL
        SELECT DISTINCT t.parent_channel_id, t.guild_id, NULL::text, NULL::smallint FROM threads t
        WHERE NOT EXISTS (SELECT 1 FROM discord_channels c WHERE c.id = t.parent_channel_id)
        ORDER BY name NULLS LAST, id
      `);
      return rows;
    },

    threads(limit: number, before: DiscordId | null, channelId: DiscordId | null) {
      return readPage(limit, async tx => {
        const scope = channelId === null ? undefined : eq(threads.parentChannelId, channelId);
        const anchor = tx.select({ createdAt: threads.createdAt, id: threads.id }).from(threads)
          .where(and(eq(threads.id, before ?? ''), scope));
        return tx.select({ id: threads.id, snapshot: threads.snapshot }).from(threads)
          .where(and(scope, before === null ? undefined : sql`(${threads.createdAt}, ${threads.id}) < (${anchor})`))
          .orderBy(desc(threads.createdAt), desc(threads.id)).limit(limit + 1);
      });
    },

    threadMessages(limit: number, before: DiscordId | null, threadId: DiscordId) {
      return readPage(limit, async tx => {
        const scope = eq(messages.threadId, threadId);
        const anchor = tx.select({ createdAt: messages.createdAt, id: messages.id }).from(messages)
          .where(and(eq(messages.id, before ?? ''), scope));
        return tx.select({ id: messages.id, snapshot: messages.snapshot }).from(messages)
          .where(and(scope, before === null ? undefined : sql`(${messages.createdAt}, ${messages.id}) < (${anchor})`))
          .orderBy(desc(messages.createdAt), desc(messages.id)).limit(limit + 1);
      });
    },

    channelMessages(limit: number, before: DiscordId | null, channelId: DiscordId | null = null) {
      return readPage(limit, async tx => {
        const scope = channelId === null ? undefined : eq(channelMessages.channelId, channelId);
        const anchor = tx.select({ createdAt: channelMessages.createdAt, id: channelMessages.id }).from(channelMessages)
          .where(and(eq(channelMessages.id, before ?? ''), scope));
        return tx.select({ id: channelMessages.id, snapshot: channelMessages.snapshot }).from(channelMessages)
          .where(and(scope, before === null ? undefined : sql`(${channelMessages.createdAt}, ${channelMessages.id}) < (${anchor})`))
          .orderBy(desc(channelMessages.createdAt), desc(channelMessages.id)).limit(limit + 1);
      });
    },

    currentCursor: () => head(database),

    async eventsAfter(cursor: EventCursor) {
      return database.select({
        cursor: sql<EventCursor>`${discordEvents.cursor}::text`,
        payload: discordEvents.payload,
      }).from(discordEvents)
        .where(gt(discordEvents.cursor, BigInt(cursor)))
        .orderBy(asc(discordEvents.cursor)).limit(100);
    },
  };
}

export type HistoryStore = ReturnType<typeof postgresHistory>;
