import { setTimeout as delay } from 'node:timers/promises';
import type { EventCursor, OutboxEventDto } from '../dto/feed.js';
import { errorCode } from '../errors.js';

interface OutboxStore {
  pending(): Promise<OutboxEventDto[]>;
  markPublished(cursor: EventCursor): Promise<void>;
}

const queueLimit = 10000;

export function createIngestionHandler<T>(store: { save(event: T): Promise<void> }, onOverflow: () => void) {
  const queue: T[] = [];
  const stop = new AbortController();
  let draining: Promise<void> | undefined;

  async function drain() {
    let backoff = 250;
    for (let event = queue[0]; event !== undefined && !stop.signal.aborted; event = queue[0]) {
      try {
        await store.save(event);
        queue.shift();
        backoff = 250;
      } catch (error) {
        if (stop.signal.aborted) return;
        console.error('Discord event persistence failed; retrying.', errorCode(error));
        await delay(backoff, null, { signal: stop.signal }).catch(() => {});
        backoff = Math.min(backoff * 2, 5000);
      }
    }
  }

  return {
    handle(event: T) {
      if (stop.signal.aborted) return;
      if (queue.length >= queueLimit) {
        onOverflow();
        return;
      }
      queue.push(event);
      draining ??= drain().finally(() => { draining = undefined; });
    },
    abort() { stop.abort(); },
    async flush() {
      await draining;
    },
  };
}

export function createRelayWakeup() {
  let wakeup = new AbortController();
  return {
    get signal() { return wakeup.signal; },
    wake() {
      wakeup.abort();
      wakeup = new AbortController();
    },
  };
}

export async function relayEvents(
  store: OutboxStore,
  publish: (event: OutboxEventDto) => Promise<unknown>,
  signal: AbortSignal,
  wakeup = createRelayWakeup(),
) {
  let backoff = 250;
  while (!signal.aborted) {
    try {
      const wakeSignal = wakeup.signal;
      const rows = await store.pending();
      for (const row of rows) {
        if (signal.aborted) return;
        await publish(row);
        await store.markPublished(row.cursor);
      }
      backoff = 250;
      if (!rows.length) {
        const idle = AbortSignal.any([signal, wakeSignal]);
        await delay(3000, null, { signal: idle }).catch(error => {
          if (!idle.aborted) throw error;
        });
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error('Redis outbox delivery failed; retrying.', errorCode(error));
      await delay(backoff, null, { signal }).catch(() => {});
      backoff = Math.min(backoff * 2, 5000);
    }
  }
}
