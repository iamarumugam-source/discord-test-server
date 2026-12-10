import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';

import { createDatabase } from '../dist/postgres/database.js';

import { postgresEvents } from '../dist/postgres/events.js';
import { publishEvents } from '../dist/redis/event-stream.js';
import { createIngestionHandler, createRelayWakeup, relayEvents } from '../dist/outbox/relay.js';

const event = {
  type: 'message.created',
  observedAt: '2026-12-10T11:00:00Z',
  thread: { id: '100000000000000001', guildId: '100000000000000002', parentChannelId: '100000000000000003' },
  message: { id: '100000000000000001', createdAt: '2026-12-10T11:00:00Z' },
};

function database({ duplicate = false, failMessage = false } = {}) {
  const statements = [];
  const pool = new pg.Pool();
  pool.connect = async () => ({
    release: () => statements.push('release'),
    async query(query) {
      const sql = typeof query === 'string' ? query : query.text;
      const table = /^insert into "([^"]+)"/i.exec(sql)?.[1];
      const action = table ?? sql.split(' ')[0].toUpperCase();
      statements.push(action);
      if (failMessage && action === 'messages') throw new Error('storage unavailable');
      return { rows: table === 'discord_events' && !duplicate ? [['1']] : [] };
    },
  });
  return { statements, database: createDatabase(pool) };
}

test('a reply can create the thread and duplicate events skip projections', async () => {
  const first = database();
  assert.equal(await postgresEvents(first.database).save(event), true);
  assert.deepEqual(first.statements, ['BEGIN', 'SELECT', 'discord_events', 'threads', 'messages', 'COMMIT', 'release']);

  const duplicate = database({ duplicate: true });
  assert.equal(await postgresEvents(duplicate.database).save(event), false);
  assert.deepEqual(duplicate.statements, ['BEGIN', 'SELECT', 'discord_events', 'COMMIT', 'release']);
});

test('a projection failure rolls back the event before releasing the connection', async () => {
  const pool = database({ failMessage: true });
  await assert.rejects(postgresEvents(pool.database).save(event), error => error.cause?.message === 'storage unavailable');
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
  const row = { cursor: '9007199254740993', previousCursor: '9007199254740990', payload: event };
  await relayEvents({
    pending: async () => [row],
    async markPublished(cursor) {
      actions.push(['mark', cursor]);
      stop.abort();
    },
  }, async packet => {
    actions.push(['publish', packet]);
    if (actions.length === 1) throw new Error('temporary');
  }, stop.signal);
  assert.deepEqual(actions, [
    ['publish', row],
    ['publish', row],
    ['mark', '9007199254740993'],
  ]);
});

test('stores a direct channel message without creating a thread', async () => {
  const pool = database();
  await postgresEvents(pool.database).save({
    type: 'channel.message.created',
    observedAt: event.observedAt,
    channel: { id: event.thread.parentChannelId, guildId: event.thread.guildId, name: 'general', type: 0 },
    message: event.message,
  });
  assert.deepEqual(pool.statements, [
    'BEGIN', 'SELECT', 'discord_events', 'discord_channels', 'channel_messages', 'COMMIT', 'release',
  ]);
});

test('commit wake-up triggers another outbox read even if the first read is still in flight', { timeout: 1000 }, async () => {
  const stop = new AbortController();
  const wakeup = createRelayWakeup();
  const row = { cursor: '3', previousCursor: '0', payload: event };
  const firstRead = Promise.withResolvers();
  const allowReturn = Promise.withResolvers();
  let reads = 0;
  const delivered = [];
  const relay = relayEvents({
    async pending() {
      if (++reads > 1) return [row];
      firstRead.resolve();
      await allowReturn.promise;
      return [];
    },
    async markPublished() { stop.abort(); },
  }, async packet => { delivered.push(packet); }, stop.signal, wakeup);

  try {
    await firstRead.promise;
    wakeup.wake();
    allowReturn.resolve();
    await relay;
    assert.deepEqual(delivered, [row]);
  } finally {
    stop.abort();
  }
});

test('publishes the cursor, predecessor and payload to Redis', async () => {
  const redis = { xadd: async (...args) => args };
  assert.deepEqual(await publishEvents(redis)({ cursor: '3', previousCursor: '0', payload: event }), [
    'discord:events:v1', 'MAXLEN', '~', 10000, '*',
    'cursor', '3', 'previousCursor', '0', 'payload', JSON.stringify(event),
  ]);
});
