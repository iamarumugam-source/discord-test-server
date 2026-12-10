export type DiscordId = string;
export type EventCursor = string;

export interface ChannelDto {
  id: DiscordId;
  guildId: DiscordId;
  name: string;
  type: number;
}

export interface ChannelSummaryDto {
  id: DiscordId;
  guildId: DiscordId;
  name: string | null;
  type: number | null;
}

export interface ThreadDto {
  id: DiscordId;
  guildId: DiscordId;
  parentChannelId: DiscordId;
  parentChannel?: ChannelDto | null;
  ownerId: DiscordId | null;
  name: string;
  type: number;
  createdAt: string | null;
  archived: boolean | null;
  locked: boolean | null;
}

export interface AttachmentDto {
  id: DiscordId;
  name: string;
  contentType: string | null;
  size: number;
  url: string;
}

interface MessageDto {
  id: DiscordId;
  authorId: DiscordId;
  authorUsername: string;
  authorIsBot: boolean;
  webhookId: DiscordId | null;
  type: number;
  content: string;
  createdAt: string;
  reference: { messageId: DiscordId | null; channelId: DiscordId } | null;
  attachments: AttachmentDto[];
}

export interface ThreadMessageDto extends MessageDto {
  threadId: DiscordId;
}

export interface ChannelMessageDto extends MessageDto {
  channelId: DiscordId;
}

interface EventMetadata {
  schemaVersion: 1;
  observedAt: string;
}

export type DiscordEventDto = EventMetadata & (
  | { type: 'thread.created'; thread: ThreadDto }
  | { type: 'message.created'; thread: ThreadDto; message: ThreadMessageDto }
  | { type: 'channel.message.created'; channel: ChannelDto; message: ChannelMessageDto }
);

export interface StoredEventDto {
  cursor: EventCursor;
  payload: DiscordEventDto;
}

export interface OutboxEventDto extends StoredEventDto {
  previousCursor: EventCursor;
}

export type FeedFrameDto =
  | { type: 'ready' }
  | { type: 'reset' }
  | { type: 'event'; cursor: EventCursor; event: DiscordEventDto };

export interface PageDto<T> {
  items: T[];
  nextPageCursor: DiscordId | null;
  streamCursor: EventCursor;
}

export interface PageQueryDto {
  limit: number;
  before?: DiscordId;
  channelId?: DiscordId;
}
