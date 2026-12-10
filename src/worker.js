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

export async function relayEvents(store, publish, signal, wakeup = createRelayWakeup()) {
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
        await delay(3000, null, { signal: AbortSignal.any([signal, wakeSignal]) }).catch(error => {
          if (error.name !== 'AbortError') throw error;
        });
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error('Redis outbox delivery failed; retrying.', error.code ?? error.name);
      await delay(backoff, null, { signal }).catch(() => {});
      backoff = Math.min(backoff * 2, 5000);
    }
  }
}
