import { setTimeout as delay } from 'node:timers/promises';

export function redisNotifications(redis, logger) {
  const stop = new AbortController();
  const waiters = new Set();
  let generation = 0;
  let listener;

  async function listen() {
    let cursor = '0-0';
    while (!stop.signal.aborted) {
      try {
        const streams = await redis.xread(
          'COUNT', 100, 'BLOCK', 5000, 'STREAMS', 'discord:events:v1', cursor,
        );
        if (streams?.length) {
          cursor = streams[0][1].at(-1)[0];
          generation++;
          for (const wake of waiters) wake();
        }
      } catch (error) {
        if (stop.signal.aborted) return;
        logger.warn({ code: error.code ?? error.name }, 'Redis Stream unavailable');
        cursor = '0-0';
        await delay(2000, null, { signal: stop.signal }).catch(() => {});
      }
    }
  }

  return {
    get generation() { return generation; },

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
