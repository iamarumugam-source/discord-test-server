export function postgresHistory(pool) {
  async function head(database) {
    const { rows } = await database.query(
      'SELECT COALESCE(MAX(cursor), 0)::text AS cursor FROM discord_events',
    );
    return rows[0].cursor;
  }

  async function readPage(limit, query, params) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { rows } = await client.query(query, params);
      const streamCursor = await head(client);
      await client.query('COMMIT');
      return {
        items: rows.slice(0, limit).map(row => row.snapshot),
        nextPageCursor: rows.length > limit ? rows[limit - 1].id : null,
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
      const { rows } = await pool.query(
        `SELECT id, guild_id AS "guildId", name, type FROM discord_channels
         UNION ALL
         SELECT DISTINCT t.parent_channel_id, t.guild_id, NULL::text, NULL::smallint FROM threads t
         WHERE NOT EXISTS (SELECT 1 FROM discord_channels c WHERE c.id = t.parent_channel_id)
         ORDER BY name NULLS LAST, id`,
      );
      return rows;
    },

    page(limit, before, threadId, channelId = null) {
      if (threadId !== undefined) {
        return readPage(limit,
          `SELECT id, snapshot FROM messages WHERE thread_id = $1
           AND ($2::text IS NULL OR (created_at, id) <
               (SELECT created_at, id FROM messages WHERE id = $2 AND thread_id = $1))
           ORDER BY created_at DESC, id DESC LIMIT $3`,
          [threadId, before, limit + 1]);
      }
      return readPage(limit,
        `SELECT id, snapshot FROM threads
         WHERE ($3::text IS NULL OR parent_channel_id = $3)
         AND ($1::text IS NULL OR (created_at, id) <
             (SELECT created_at, id FROM threads WHERE id = $1
              AND ($3::text IS NULL OR parent_channel_id = $3)))
         ORDER BY created_at DESC, id DESC LIMIT $2`,
        [before, limit + 1, channelId]);
    },

    channelMessages(limit, before, channelId = null) {
      return readPage(limit,
        `SELECT id, snapshot FROM channel_messages WHERE ($1::text IS NULL OR channel_id = $1)
         AND ($2::text IS NULL OR (created_at, id) <
             (SELECT created_at, id FROM channel_messages WHERE id = $2
              AND ($1::text IS NULL OR channel_id = $1)))
         ORDER BY created_at DESC, id DESC LIMIT $3`,
        [channelId, before, limit + 1]);
    },

    currentCursor: () => head(pool),

    async eventsAfter(cursor) {
      const { rows } = await pool.query(
        'SELECT cursor::text, payload FROM discord_events WHERE cursor > $1 ORDER BY cursor LIMIT 100',
        [cursor],
      );
      return rows;
    },
  };
}
