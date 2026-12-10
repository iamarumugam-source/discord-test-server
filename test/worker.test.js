import assert from 'node:assert/strict';
import { test } from 'node:test';

import { postgresEvents } from '../src/storage.js';
import { createIngestionHandler, relayEvents } from '../src/worker.js';

const event = {
  type: 'message.created',
  observedAt: '2026-12-10T11:00:00Z',
  thread: { id: '100000000000000001', guildId: '100000000000000002', parentChannelId: '100000000000000003' },
  message: { id: '100000000000000001', createdAt: '2026-12-10T11:00:00Z' },
};

function database({ duplicate = false, failMessage = false } = {}) {
  const statements = [];
  return {
    statements,
    async connect() {
      return {
        release: () => statements.push('release'),
        async query(sql) {
          const action = sql.startsWith('INSERT') ? sql.split(' ')[2] : sql.split(' ')[0];
          statements.push(action);
          if (failMessage && action === 'messages') throw new Error('storage unavailable');
          return { rowCount: Number(!duplicate) };
        },
      };
    },
  };
}

test('a reply can create the thread and duplicate events skip projections', async () => {
  const first = database();
  await postgresEvents(first).save(event);
  assert.deepEqual(first.statements, ['BEGIN', 'SELECT', 'discord_events', 'threads', 'messages', 'COMMIT', 'release']);

  const duplicate = database({ duplicate: true });
  await postgresEvents(duplicate).save(event);
  assert.deepEqual(duplicate.statements, ['BEGIN', 'SELECT', 'discord_events', 'COMMIT', 'release']);
});

test('a projection failure rolls back the event before releasing the connection', async () => {
  const pool = database({ failMessage: true });
  await assert.rejects(postgresEvents(pool).save(event), /storage unavailable/);
  assert.deepEqual(pool.statements.slice(-2), ['ROLLBACK', 'release']);
});

test('ingestion retries the head of the queue before saving the next event', async () => {
  const attempts = [];
  const handler = createIngestionHandler({
    async save(row) {
      attempts.push(row);
      if (attempts.length === 1) throw new Error('temporary');
    },
  }, () => assert.fail('unexpected overflow'));

  handler.handle('first');
  handler.handle('second');
  await handler.flush();
  assert.deepEqual(attempts, ['first', 'first', 'second']);
});

test('outbox does not mark a cursor published until Redis accepts it', async () => {
  const stop = new AbortController();
  const actions = [];
  await relayEvents({
    pending: async () => [{ cursor: '9007199254740993' }],
    async markPublished(cursor) {
      actions.push(['mark', cursor]);
      stop.abort();
    },
  }, async cursor => {
    actions.push(['publish', cursor]);
    if (actions.length === 1) throw new Error('temporary');
  }, stop.signal);
  assert.deepEqual(actions, [
    ['publish', '9007199254740993'],
    ['publish', '9007199254740993'],
    ['mark', '9007199254740993'],
  ]);
});

test('stores a direct channel message without creating a thread', async () => {
  const pool = database();
  await postgresEvents(pool).save({
    type: 'channel.message.created',
    observedAt: event.observedAt,
    channel: { id: event.thread.parentChannelId, guildId: event.thread.guildId, name: 'general', type: 0 },
    message: event.message,
  });
  assert.deepEqual(pool.statements, [
    'BEGIN', 'SELECT', 'discord_events', 'discord_channels', 'channel_messages', 'COMMIT', 'release',
  ]);
});
