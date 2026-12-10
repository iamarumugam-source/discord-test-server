import { setTimeout as delay } from 'node:timers/promises';

const queueLimit = 10000;

export function createIngestionHandler(store, onOverflow) {
  const queue = [];
  let draining;

  async function drain() {
    let backoff = 250;
    while (queue.length) {
      try {
        await store.save(queue[0]);
        queue.shift();
        backoff = 250;
      } catch (error) {
        console.error('Discord event persistence failed; retrying.', error.code ?? error.name);
        await delay(backoff);
        backoff = Math.min(backoff * 2, 5000);
      }
    }
  }

  return {
    handle(event) {
      if (queue.length >= queueLimit) {
        onOverflow();
        return;
      }
      queue.push(event);
      draining ??= drain().finally(() => { draining = undefined; });
    },
    async flush() {
      await draining;
    },
  };
}

export async function relayEvents(store, publish, signal) {
  let backoff = 250;
  while (!signal.aborted) {
    try {
      const rows = await store.pending();
      for (const { cursor } of rows) {
        if (signal.aborted) return;
        await publish(cursor);
        await store.markPublished(cursor);
      }
      backoff = 250;
      if (!rows.length) await delay(backoff, null, { signal });
    } catch (error) {
      if (signal.aborted) return;
      console.error('Redis outbox delivery failed; retrying.', error.code ?? error.name);
      await delay(backoff, null, { signal }).catch(() => {});
      backoff = Math.min(backoff * 2, 5000);
    }
  }
}
