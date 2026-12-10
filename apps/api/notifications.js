import { setTimeout as delay } from 'node:timers/promises';

const stream = 'discord:events:v1';
const cacheLimit = 256;
const cursorPattern = /^(0|[1-9][0-9]{0,18})$/;

function streamEvent(fields) {
  const values = new Map();
  for (let index = 0; index < fields.length; index += 2) {
    values.set(fields[index], fields[index + 1]);
  }
  const cursor = values.get('cursor');
  const previousCursor = values.get('previousCursor');
  if (!cursorPattern.test(cursor) || !cursorPattern.test(previousCursor)
      || BigInt(cursor) <= BigInt(previousCursor)) return;
  try {
    const payload = JSON.parse(values.get('payload'));
    if (payload?.schemaVersion === 1 && typeof payload.type === 'string') {
      return { cursor, previousCursor, payload };
    }
  } catch {
    // PostgreSQL replay covers malformed or older cursor-only entries.
  }
}

export function redisNotifications(redis, logger) {
  const stop = new AbortController();
  const waiters = new Set();
  const events = new Map();
  let generation = 0;
  let listener;

  async function listen() {
    let cursor;
    while (!stop.signal.aborted) {
      try {
        if (cursor === undefined) {
          // PostgreSQL handles replay. Start at the current Redis tail for live delivery.
          const [last] = await redis.xrevrange(stream, '+', '-', 'COUNT', 1);
          cursor = last?.[0] ?? '0-0';
        }
        if (stop.signal.aborted) return;
        const streams = await redis.xread(
          'COUNT', 100, 'BLOCK', 5000, 'STREAMS', stream, cursor,
        );
        if (streams?.length) {
          const entries = streams[0][1];
          cursor = entries.at(-1)[0];
          for (const [, fields] of entries) {
            const event = streamEvent(fields);
            if (!event) continue;
            events.delete(event.previousCursor);
            events.set(event.previousCursor, event);
            if (events.size > cacheLimit) events.delete(events.keys().next().value);
          }
          generation++;
          for (const wake of waiters) wake();
        }
      } catch (error) {
        if (stop.signal.aborted) return;
        logger.warn({ code: error.code ?? error.name }, 'Redis Stream unavailable');
        cursor = undefined;
        await delay(2000, null, { signal: stop.signal }).catch(() => {});
      }
    }
  }

  return {
    get generation() { return generation; },

    eventsAfter(after) {
      const rows = [];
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

    wait(after, signal) {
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
