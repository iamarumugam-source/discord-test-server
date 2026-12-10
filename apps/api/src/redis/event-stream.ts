import type { Redis } from 'ioredis';
import type { OutboxEventDto } from '../dto/feed.js';

export const eventStream = 'discord:events:v1';

export function publishEvents(redis: Redis) {
  return ({ cursor, previousCursor, payload }: OutboxEventDto) => redis.xadd(
    eventStream, 'MAXLEN', '~', 10000, '*',
    'cursor', cursor, 'previousCursor', previousCursor, 'payload', JSON.stringify(payload),
  );
}
