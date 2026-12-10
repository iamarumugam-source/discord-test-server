import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createApp } from '../dist/http/app.js';
import { streamEvents } from '../dist/http/subscription.js';
import { redisNotifications } from '../dist/redis/notifications.js';

test('history routes preserve pagination, string cursors, and browser origin handling', async t => {
  const page = { items: [], nextPageCursor: null, streamCursor: '9007199254740993' };
  const calls = [];
  const app = createApp({
    history: {
      ready: async () => {},
      channels: async () => [{ id: "100000000000000003", name: "questions", type: 15 }],
      threads: async (...args) => { calls.push(args); return page; },
      threadMessages: async (...args) => { calls.push(args); return page; },
      channelMessages: async (...args) => { calls.push(args); return page; },
    },
    notifications: {},
    origins: new Set(['http://localhost:3000']),
  });
  t.after(() => app.close());

  assert.deepEqual((await app.inject('/health')).json(), { status: 'ok' });
  const response = await app.inject({
    url: '/v1/threads?limit=2&before=100000000000000001',
    headers: { origin: 'http://localhost:3000' },
  });
  assert.equal(response.headers['access-control-allow-origin'], 'http://localhost:3000');
  assert.deepEqual(response.json(), page);
  assert.deepEqual((await app.inject('/v1/threads/100000000000000002/messages')).json(), page);
  assert.deepEqual((await app.inject('/v1/channels')).json(), {
    items: [{ id: '100000000000000003', name: 'questions', type: 15 }],
  });
  assert.equal((await app.inject('/v1/threads?channelId=100000000000000003')).statusCode, 200);
  assert.equal((await app.inject('/v1/threads?channelId=bad')).statusCode, 422);
  assert.deepEqual((await app.inject('/v1/channels/100000000000000003/messages?limit=5')).json(), page);
  assert.deepEqual((await app.inject('/v1/channels/messages')).json(), page);
  assert.deepEqual(calls, [
    [2, '100000000000000001', null],
    [50, null, '100000000000000002'],
    [30, null, '100000000000000003'],
    [5, null, '100000000000000003'],
    [50, null],
  ]);
  assert.equal((await app.inject('/v1/threads/bad/messages')).statusCode, 422);
  assert.equal((await app.inject('/v1/threads?limit=101')).statusCode, 422);
});

test('subscriptions replay from the snapshot cursor and reset a cursor ahead of storage', async () => {
  const frames = [];
  const stop = new AbortController();
  const history = {
    currentCursor: async () => '9007199254740995',
    eventsAfter: async cursor => {
      assert.equal(cursor, '9007199254740993');
      return [
        { cursor: '9007199254740994', payload: { type: 'thread.created' } },
        { cursor: '9007199254740995', payload: { type: 'channel.message.created' } },
      ];
    },
  };
  await streamEvents({
    history,
    notifications: { generation: 0, eventsAfter: () => [], wait: () => stop.abort() },
    sendFrame: async frame => frames.push(frame),
    signal: stop.signal,
  }, '9007199254740993');
  assert.deepEqual(frames, [
    { type: 'ready' },
    { type: 'event', cursor: '9007199254740994', event: { type: 'thread.created' } },
    { type: 'event', cursor: '9007199254740995', event: { type: 'channel.message.created' } },
  ]);

  frames.length = 0;
  await streamEvents({
    history,
    notifications: {},
    sendFrame: async frame => frames.push(frame),
    signal: new AbortController().signal,
  }, '9007199254740996');
  assert.deepEqual(frames, [{ type: 'reset' }]);
});

test('the upgrade handler accepts the web origin and rejects other browser origins', async t => {
  const app = createApp({
    history: { currentCursor: async () => '1' },
    notifications: {},
    origins: new Set(['http://localhost:3000']),
  });
  t.after(() => app.close());

  async function handshake(origin, expected) {
    const { Duplex } = await import('node:stream');
    let received = '';
    const output = Promise.withResolvers();
    const socket = new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        received += chunk.toString();
        if (received.includes(expected)) output.resolve(received);
        done();
      },
    });
    socket.on('error', output.reject);
    t.after(() => socket.destroy());
    app.server.emit('upgrade', {
      method: 'GET',
      url: '/v1/events?after=2',
      headers: {
        origin,
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      },
    }, socket, Buffer.alloc(0));
    const timer = setTimeout(() => output.reject(new Error('Upgrade response timed out')), 1000);
    try {
      return await output.promise;
    } finally {
      clearTimeout(timer);
      socket.destroy();
    }
  }

  assert.match(await handshake('http://localhost:3000', '{"type":"reset"}'), /^HTTP\/1\.1 101/);
  assert.match(await handshake('https://invalid.example', '403 Forbidden'), /^HTTP\/1\.1 403/);
});

test('Redis supplies a contiguous live event without a PostgreSQL event read', async t => {
  const payload = { schemaVersion: 1, type: 'channel.message.created', message: { content: 'fixture' } };
  const blockingRead = Promise.withResolvers();
  const redis = {
    xrevrange: async () => [['1-0', []]],
    xread: async (...args) => {
      if (args.at(-1) !== '1-0') return blockingRead.promise;
      return [['discord:events:v1', [
        ['1-1', ['cursor', '4']],
        ['2-0', ['cursor', '6', 'previousCursor', '5', 'payload', JSON.stringify(payload)]],
        ['3-0', ['cursor', '9', 'previousCursor', '8', 'payload', JSON.stringify(payload)]],
      ]]];
    },
    disconnect() { blockingRead.resolve(null); },
  };
  const notifications = redisNotifications(redis, { warn: () => assert.fail('unexpected Redis error') });
  t.after(() => notifications.close());
  notifications.start();
  const stop = new AbortController();
  await notifications.wait(0, stop.signal);
  assert.deepEqual(notifications.eventsAfter('4'), []);
  assert.deepEqual(notifications.eventsAfter('5').map(row => row.cursor), ['6']);

  const frames = [];
  await streamEvents({
    history: {
      currentCursor: async () => '9',
      eventsAfter: async () => assert.fail('a continuous Redis event should skip the PostgreSQL event read'),
    },
    notifications,
    sendFrame: async frame => {
      frames.push(frame);
      if (frame.type === 'event') stop.abort();
    },
    signal: stop.signal,
  }, '5');
  assert.deepEqual(frames, [{ type: 'ready' }, { type: 'event', cursor: '6', event: payload }]);
});
