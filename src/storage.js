import { saveChannel } from './channels.js';

const stream = 'discord:events:v1';

export function postgresEvents(pool) {
  return {
    async save(event) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Serialize cursor assignment through commit, including rolling deploy overlap.
        await client.query('SELECT pg_advisory_xact_lock(48310001)');
        const entity = event.message ?? event.thread;
        const inserted = await client.query(
          `INSERT INTO discord_events (event_key, observed_at, payload)
           VALUES ($1, $2, $3) ON CONFLICT (event_key) DO NOTHING RETURNING cursor`,
          [`${event.type}:${entity.id}`, event.observedAt, event],
        );
        if (inserted.rowCount && event.type === 'channel.message.created') {
          const { channel, message } = event;
          await saveChannel(client, channel);
          await client.query(
            `INSERT INTO channel_messages (id, channel_id, created_at, snapshot)
             VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`,
            [message.id, channel.id, message.createdAt, message],
          );
        } else if (inserted.rowCount) {
          const { thread, message } = event;
          if (thread.parentChannel) await saveChannel(client, thread.parentChannel);
          await client.query(
            `INSERT INTO threads (id, guild_id, parent_channel_id, created_at, snapshot)
             VALUES ($1, $2, $3, COALESCE($4::timestamptz, $5), $6)
             ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot`,
            [thread.id, thread.guildId, thread.parentChannelId, thread.createdAt, event.observedAt, thread],
          );
          if (message) {
            await client.query(
              `INSERT INTO messages (id, thread_id, created_at, snapshot)
               VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`,
              [message.id, thread.id, message.createdAt, message],
            );
          }
        }
        await client.query('COMMIT');
        return inserted.rowCount > 0;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    async pending() {
      const { rows } = await pool.query(
        `SELECT event.cursor::text, event.payload,
                COALESCE((SELECT previous.cursor FROM discord_events previous
                          WHERE previous.cursor < event.cursor ORDER BY previous.cursor DESC LIMIT 1), 0)::text
                  AS "previousCursor"
         FROM discord_events event WHERE event.published_at IS NULL
         ORDER BY event.cursor LIMIT 100`,
      );
      return rows;
    },
    async markPublished(cursor) {
      await pool.query('UPDATE discord_events SET published_at = now() WHERE cursor = $1', [cursor]);
    },
  };
}

export function redisNotifications(redis) {
  return ({ cursor, previousCursor, payload }) => redis.xadd(
    stream, 'MAXLEN', '~', 10000, '*',
    'cursor', cursor, 'previousCursor', previousCursor, 'payload', JSON.stringify(payload),
  );
}
