import { setTimeout as delay } from 'node:timers/promises';

import type { Redis } from 'ioredis';
import type { DiscordEventDto, EventCursor, OutboxEventDto } from '../dto/feed.js';
import { errorCode } from '../errors.js';
import { eventStream } from './event-stream.js';

type StreamEntry = [id: string, fields: string[]];
type StreamRead = [stream: string, entries: StreamEntry[]][] | null;
const cacheLimit = 256;
const cursorPattern = /^(0|[1-9][0-9]{0,18})$/;

function streamEvent(fields: string[]): OutboxEventDto | undefined {
  const values = new Map<string, string>();
  for (let index = 0; index < fields.length; index += 2) {
    const key = fields[index];
    const value = fields[index + 1];
    if (key !== undefined && value !== undefined) values.set(key, value);
  }
  const cursor = values.get('cursor');
  const previousCursor = values.get('previousCursor');
  if (!cursor || !previousCursor || !cursorPattern.test(cursor) || !cursorPattern.test(previousCursor)
      || BigInt(cursor) <= BigInt(previousCursor)) return;
  try {
    const value = values.get('payload');
    if (!value) return;
    const payload: unknown = JSON.parse(value);
    if (typeof payload === 'object' && payload !== null && 'schemaVersion' in payload && payload.schemaVersion === 1
        && 'type' in payload && ['thread.created', 'message.created', 'channel.message.created'].includes(String(payload.type))) {
      return { cursor, previousCursor, payload: payload as DiscordEventDto };
    }
  } catch {
    // PostgreSQL replay covers malformed or older cursor-only entries.
  }
}

export function redisNotifications(redis: Redis, logger: { warn(bindings: { code: string }, message: string): void }) {
  const stop = new AbortController();
  const waiters = new Set<() => void>();
  const events = new Map<EventCursor, OutboxEventDto>();
  let generation = 0;
  let listener: Promise<void> | undefined;

  async function listen() {
    let cursor: string | undefined;
    while (!stop.signal.aborted) {
      try {
        if (cursor === undefined) {
          // PostgreSQL handles replay. Start at the current Redis tail for live delivery.
          const [last] = await redis.xrevrange(eventStream, '+', '-', 'COUNT', 1);
          cursor = last?.[0] ?? '0-0';
        }
        if (stop.signal.aborted) return;
        const streams = await redis.xread(
          'COUNT', 100, 'BLOCK', 5000, 'STREAMS', eventStream, cursor,
        ) as StreamRead;
        const entries = streams?.[0]?.[1];
        const lastEntry = entries?.at(-1);
        if (entries && lastEntry) {
          cursor = lastEntry[0];
          for (const [, fields] of entries) {
            const event = streamEvent(fields);
            if (!event) continue;
            events.delete(event.previousCursor);
            events.set(event.previousCursor, event);
            if (events.size > cacheLimit) {
              const oldest = events.keys().next();
              if (!oldest.done) events.delete(oldest.value);
            }
          }
          generation++;
          for (const wake of waiters) wake();
        }
      } catch (error) {
        if (stop.signal.aborted) return;
        logger.warn({ code: errorCode(error) }, 'Redis Stream unavailable');
        cursor = undefined;
        await delay(2000, null, { signal: stop.signal }).catch(() => {});
      }
    }
  }

  return {
    get generation() { return generation; },

    eventsAfter(after: EventCursor) {
      const rows: OutboxEventDto[] = [];
      while (rows.length < 100) {
        const event = events.get(after);
        if (!event) break;
        rows.push(event);
        after = event.cursor;
      }
      return rows;
    },

    start() {
      listener ??= listen();
    },

    wait(after: number, signal: AbortSignal): Promise<void> {
      if (after !== generation || signal.aborted || stop.signal.aborted) return Promise.resolve();
      return new Promise(resolve => {
        const timer = setTimeout(wake, 3000);

        function wake() {
          clearTimeout(timer);
          waiters.delete(wake);
          signal.removeEventListener('abort', wake);
          resolve();
        }

        waiters.add(wake);
        signal.addEventListener('abort', wake, { once: true });
      });
    },

    async close() {
      stop.abort();
      for (const wake of waiters) wake();
      redis.disconnect();
      await listener;
    },
  };
}

export type EventNotifications = ReturnType<typeof redisNotifications>;
