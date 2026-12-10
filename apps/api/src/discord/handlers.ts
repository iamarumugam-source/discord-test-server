import { ChannelType, Events, type Channel, type Client, type Message, type ThreadChannel } from 'discord.js';

import type { ChannelDto, DiscordEventDto, ThreadDto } from '../dto/feed.js';

export function channelRecord(channel: Channel | null | undefined): ChannelDto | null {
  if (!channel || !('guildId' in channel) || !('name' in channel) || !channel.name) return null;
  return { id: channel.id, guildId: channel.guildId, name: channel.name, type: channel.type };
}

export function supportsDirectMessages(type: number) {
  return type === ChannelType.GuildText || type === ChannelType.GuildAnnouncement;
}

function threadRecord(thread: ThreadChannel, parentChannelId: string): ThreadDto {
  return {
    id: thread.id,
    guildId: thread.guildId,
    parentChannelId,
    parentChannel: channelRecord(thread.parent),
    ownerId: thread.ownerId,
    name: thread.name,
    type: thread.type,
    createdAt: thread.createdAt?.toISOString() ?? null,
    archived: thread.archived,
    locked: thread.locked,
  };
}

function messageRecord(message: Message) {
  return {
    id: message.id,
    authorId: message.author.id,
    authorUsername: message.author.username,
    authorIsBot: message.author.bot,
    webhookId: message.webhookId,
    type: message.type,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    reference: message.reference ? {
      messageId: message.reference.messageId ?? null,
      channelId: message.reference.channelId,
    } : null,
    attachments: message.attachments.map(attachment => ({
      id: attachment.id,
      name: attachment.name,
      contentType: attachment.contentType ?? null,
      size: attachment.size,
      url: attachment.url,
    })),
  };
}

export function registerDiscordHandlers(
  client: Client, parentIds: ReadonlySet<string>, emit: (event: DiscordEventDto) => void,
) {
  function watchedParent(thread: ThreadChannel): string | null {
    return thread.parentId && parentIds.has(thread.parentId) && thread.type !== ChannelType.PrivateThread
      ? thread.parentId : null;
  }

  client.on(Events.ThreadCreate, (thread, newlyCreated) => {
    const parentId = watchedParent(thread);
    if (!newlyCreated || !parentId) return;
    emit({
      schemaVersion: 1,
      type: 'thread.created',
      observedAt: new Date().toISOString(),
      thread: threadRecord(thread, parentId),
    });
  });

  client.on(Events.MessageCreate, message => {
    const { channel } = message;
    if (channel?.isThread()) {
      const parentId = watchedParent(channel);
      if (!parentId) return;
      emit({
        schemaVersion: 1,
        type: 'message.created',
        observedAt: new Date().toISOString(),
        thread: threadRecord(channel, parentId),
        message: { ...messageRecord(message), threadId: message.channelId },
      });
      return;
    }
    if (!channel || !parentIds.has(channel.id) || !supportsDirectMessages(channel.type)) return;
    const parent = channelRecord(channel);
    if (!parent) return;
    emit({
      schemaVersion: 1,
      type: 'channel.message.created',
      observedAt: new Date().toISOString(),
      channel: parent,
      message: { ...messageRecord(message), channelId: message.channelId },
    });
  });
}
