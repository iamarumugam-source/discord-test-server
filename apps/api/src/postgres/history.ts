import type { Pool, PoolClient } from 'pg';
import type {
  ChannelMessageDto, ChannelSummaryDto, DiscordId, EventCursor, PageDto, StoredEventDto,
  ThreadDto, ThreadMessageDto,
} from '../dto/feed.js';

export function postgresHistory(pool: Pool) {
  async function head(database: Pool | PoolClient) {
    const { rows } = await database.query<{ cursor: EventCursor }>(
      'SELECT COALESCE(MAX(cursor), 0)::text AS cursor FROM discord_events',
    );
    return rows[0]?.cursor ?? '0';
  }

  async function readPage<T>(limit: number, query: string, params: (string | number | null)[]): Promise<PageDto<T>> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { rows } = await client.query<{ id: DiscordId; snapshot: T }>(query, params);
      const streamCursor = await head(client);
      await client.query('COMMIT');
      return {
        items: rows.slice(0, limit).map(row => row.snapshot),
        nextPageCursor: rows.length > limit ? rows[limit - 1]?.id ?? null : null,
        streamCursor,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async ready() {
      await pool.query('SELECT cursor FROM discord_events LIMIT 0');
      await pool.query('SELECT id FROM discord_channels LIMIT 0');
      await pool.query('SELECT id FROM channel_messages LIMIT 0');
    },

    async channels() {
      const { rows } = await pool.query<ChannelSummaryDto>(
        `SELECT id, guild_id AS "guildId", name, type FROM discord_channels
         UNION ALL
         SELECT DISTINCT t.parent_channel_id, t.guild_id, NULL::text, NULL::smallint FROM threads t
         WHERE NOT EXISTS (SELECT 1 FROM discord_channels c WHERE c.id = t.parent_channel_id)
         ORDER BY name NULLS LAST, id`,
      );
      return rows;
    },

    threads(limit: number, before: DiscordId | null, channelId: DiscordId | null) {
      return readPage<ThreadDto>(limit,
        `SELECT id, snapshot FROM threads
         WHERE ($3::text IS NULL OR parent_channel_id = $3)
         AND ($1::text IS NULL OR (created_at, id) <
             (SELECT created_at, id FROM threads WHERE id = $1
              AND ($3::text IS NULL OR parent_channel_id = $3)))
         ORDER BY created_at DESC, id DESC LIMIT $2`,
        [before, limit + 1, channelId]);
    },

    threadMessages(limit: number, before: DiscordId | null, threadId: DiscordId) {
      return readPage<ThreadMessageDto>(limit,
        `SELECT id, snapshot FROM messages WHERE thread_id = $1
         AND ($2::text IS NULL OR (created_at, id) <
             (SELECT created_at, id FROM messages WHERE id = $2 AND thread_id = $1))
         ORDER BY created_at DESC, id DESC LIMIT $3`,
        [threadId, before, limit + 1]);
    },

    channelMessages(limit: number, before: DiscordId | null, channelId: DiscordId | null = null) {
      return readPage<ChannelMessageDto>(limit,
        `SELECT id, snapshot FROM channel_messages WHERE ($1::text IS NULL OR channel_id = $1)
         AND ($2::text IS NULL OR (created_at, id) <
             (SELECT created_at, id FROM channel_messages WHERE id = $2
              AND ($1::text IS NULL OR channel_id = $1)))
         ORDER BY created_at DESC, id DESC LIMIT $3`,
        [channelId, before, limit + 1]);
    },

    currentCursor: () => head(pool),

    async eventsAfter(cursor: EventCursor) {
      const { rows } = await pool.query<StoredEventDto>(
        'SELECT cursor::text, payload FROM discord_events WHERE cursor > $1 ORDER BY cursor LIMIT 100',
        [cursor],
      );
      return rows;
    },
  };
}

export type HistoryStore = ReturnType<typeof postgresHistory>;
