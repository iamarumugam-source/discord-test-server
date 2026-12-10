import { channelRecord, supportsDirectMessages } from './channels.js';

function threadRecord(thread) {
  return {
    id: thread.id,
    guildId: thread.guildId,
    parentChannelId: thread.parentId,
    parentChannel: channelRecord(thread.parent),
    ownerId: thread.ownerId,
    name: thread.name,
    type: thread.type,
    createdAt: thread.createdAt?.toISOString() ?? null,
    archived: thread.archived,
    locked: thread.locked,
  };
}

function messageRecord(message, channelField = 'threadId') {
  return {
    id: message.id,
    [channelField]: message.channelId,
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

export function observeThreads(client, { parentIds }, { events, privateThreadType, emit }) {
  const watched = thread => parentIds.has(thread.parentId)
    && thread.type !== privateThreadType;

  const publish = (type, thread, message) => {
    emit({
      schemaVersion: 1,
      type,
      observedAt: new Date().toISOString(),
      thread: threadRecord(thread),
      ...(message && { message: messageRecord(message) }),
    });
  };

  client.on(events.ThreadCreate, (thread, newlyCreated) => {
    if (newlyCreated && watched(thread)) publish('thread.created', thread);
  });

  client.on(events.MessageCreate, message => {
    const channel = message.channel;
    if (channel?.isThread()) {
      if (watched(channel)) publish('message.created', channel, message);
      return;
    }
    if (!parentIds.has(channel?.id) || !supportsDirectMessages(channel.type)) return;
    const parent = channelRecord(channel);
    if (!parent) return;
    emit({
      schemaVersion: 1,
      type: 'channel.message.created',
      observedAt: new Date().toISOString(),
      channel: parent,
      message: messageRecord(message, 'channelId'),
    });
  });
}
