import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { observeThreads } from '../src/observer.js';

const guildId = '100000000000000001';
const parentId = '100000000000000002';
const thread = {
  id: '100000000000000003',
  guildId,
  parentId,
  ownerId: '100000000000000004',
  name: 'Example',
  type: 11,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  archived: false,
  locked: false,
  isThread: () => true,
};
const message = {
  id: '100000000000000005',
  channelId: thread.id,
  channel: thread,
  author: { id: thread.ownerId, username: 'example', bot: false },
  webhookId: null,
  type: 19,
  content: 'A reply',
  createdAt: thread.createdAt,
  reference: { channelId: thread.id, messageId: '100000000000000006' },
  attachments: [{ id: '100000000000000007', name: 'notes.txt', size: 5, url: 'https://example.com/notes.txt' }],
};

function setup(parentIds = [parentId]) {
  const client = new EventEmitter();
  const observed = [];
  observeThreads(client, { parentIds: new Set(parentIds) }, {
    events: { ThreadCreate: 'threadCreate', MessageCreate: 'messageCreate' },
    privateThreadType: 12,
    emit: event => observed.push(event),
  });
  return { client, observed };
}

test('emits a thread snapshot only for newly created watched threads', () => {
  const { client, observed } = setup();
  client.emit('threadCreate', thread, false);
  client.emit('threadCreate', { ...thread, type: 12 }, true);
  client.emit('threadCreate', { ...thread, parentId: 'another-channel' }, true);
  client.emit('threadCreate', thread, true);
  assert.equal(observed.length, 1);
  assert.equal(observed[0].type, 'thread.created');
  assert.equal(observed[0].thread.id, thread.id);
  assert.equal(observed[0].thread.guildId, guildId);
});

test('captures messages in watched threads without a prior thread event', () => {
  const { client, observed } = setup();
  client.emit('messageCreate', { ...message, channel: { isThread: () => false } });
  client.emit('messageCreate', { ...message, channel: { ...thread, type: 12 } });
  client.emit('messageCreate', { ...message, channel: { ...thread, parentId: 'another-channel' } });
  client.emit('messageCreate', message);
  assert.equal(observed.length, 1);
  const [event] = observed;
  assert.equal(event.type, 'message.created');
  assert.equal(event.thread.id, event.message.threadId);
  assert.equal(event.message.content, message.content);
  assert.deepEqual(event.message.reference, message.reference);
  assert.equal(event.message.attachments[0].name, 'notes.txt');
});

test('preserves a forum opening message whose ID equals the thread ID', () => {
  const { client, observed } = setup();
  client.emit('messageCreate', { ...message, id: thread.id, type: 0, reference: null });
  assert.equal(observed[0].message.id, observed[0].thread.id);
});

test('requires a token and explicit parent channel IDs', () => {
  assert.throws(() => readConfig({}), /DISCORD_TOKEN/);
  const env = { DISCORD_TOKEN: 'token' };
  assert.throws(() => readConfig(env), /DISCORD_PARENT_CHANNEL_IDS/);
  assert.deepEqual(readConfig({ ...env, DISCORD_PARENT_CHANNEL_IDS: ` ${parentId}, ${parentId}` }).parentIds, new Set([parentId]));
});

test('carries text and forum parent channel names on their live events', () => {
  const forumId = '100000000000000008';
  const { client, observed } = setup([parentId, forumId]);
  const text = { id: parentId, guildId, name: 'general', type: 0 };
  const forum = { id: forumId, guildId, name: 'questions', type: 15 };
  client.emit('threadCreate', { ...thread, parent: text }, true);
  client.emit('messageCreate', { ...message, channel: { ...thread, parentId: forumId, parent: forum } });
  assert.deepEqual(observed.map(event => event.thread.parentChannel), [text, forum]);
});

test('captures top-level text and announcement messages only under watched parents', () => {
  const announcementId = '100000000000000009';
  const forumId = '100000000000000010';
  const { client, observed } = setup([parentId, announcementId, forumId]);
  for (const [id, type] of [[parentId, 0], [announcementId, 5], [forumId, 15], ['unwatched', 0]]) {
    client.emit('messageCreate', {
      ...message,
      channelId: id,
      channel: { id, type, guildId, name: 'test', isThread: () => false },
    });
  }
  assert.deepEqual(observed.map(event => [event.type, event.channel.id, event.message.channelId]), [
    ['channel.message.created', parentId, parentId],
    ['channel.message.created', announcementId, announcementId],
  ]);
  assert.ok(observed.every(event => event.thread === undefined && event.message.threadId === undefined));
});
