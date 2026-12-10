import { bigint, jsonb, pgTable, smallint, text, timestamp } from 'drizzle-orm/pg-core';
import type { ChannelMessageDto, DiscordEventDto, ThreadDto, ThreadMessageDto } from '../dto/feed.js';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

export const channels = pgTable('discord_channels', {
  id: text('id').primaryKey(),
  guildId: text('guild_id').notNull(),
  name: text('name').notNull(),
  type: smallint('type').notNull(),
});

export const threads = pgTable('threads', {
  id: text('id').primaryKey(),
  guildId: text('guild_id').notNull(),
  parentChannelId: text('parent_channel_id').notNull(),
  createdAt: time('created_at').notNull(),
  snapshot: jsonb('snapshot').$type<ThreadDto>().notNull(),
});

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  threadId: text('thread_id').notNull().references(() => threads.id),
  createdAt: time('created_at').notNull(),
  snapshot: jsonb('snapshot').$type<ThreadMessageDto>().notNull(),
});

export const channelMessages = pgTable('channel_messages', {
  id: text('id').primaryKey(),
  channelId: text('channel_id').notNull().references(() => channels.id),
  createdAt: time('created_at').notNull(),
  snapshot: jsonb('snapshot').$type<ChannelMessageDto>().notNull(),
});

export const discordEvents = pgTable('discord_events', {
  cursor: bigint('cursor', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
  eventKey: text('event_key').notNull().unique(),
  observedAt: time('observed_at').notNull(),
  payload: jsonb('payload').$type<DiscordEventDto>().notNull(),
  publishedAt: time('published_at'),
});
