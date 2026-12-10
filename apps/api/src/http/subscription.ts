import type { FastifyInstance } from 'fastify';
import type { WebSocket } from '@fastify/websocket';
import type { EventCursor, FeedFrameDto } from '../dto/feed.js';
import { errorCode } from '../errors.js';
import type { HistoryStore } from '../postgres/history.js';
import type { EventNotifications } from '../redis/notifications.js';

export interface Subscriptions {
  history: Pick<HistoryStore, 'currentCursor' | 'eventsAfter'>;
  notifications: Pick<EventNotifications, 'generation' | 'eventsAfter' | 'wait'>;
}

interface StreamOptions extends Subscriptions {
  sendFrame: (frame: FeedFrameDto) => Promise<void>;
  signal: AbortSignal;
}

const maxCursor = 9223372036854775807n;

function send(socket: WebSocket, frame: FeedFrameDto): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.terminate();
      reject(new Error('WebSocket send timed out'));
    }, 5000);
    socket.send(JSON.stringify(frame), error => {
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    });
  });
}

export async function streamEvents({ history, notifications, sendFrame, signal }: StreamOptions, after: EventCursor) {
  if (BigInt(after) > BigInt(await history.currentCursor())) {
    if (!signal.aborted) await sendFrame({ type: 'reset' });
    return;
  }
  if (signal.aborted) return;
  await sendFrame({ type: 'ready' });

  let cursor = BigInt(after).toString();
  while (!signal.aborted) {
    const generation = notifications.generation;
    const liveRows = notifications.eventsAfter(cursor);
    const rows = liveRows.length ? liveRows : await history.eventsAfter(cursor);
    for (const row of rows) {
      if (signal.aborted) return;
      await sendFrame({ type: 'event', cursor: row.cursor, event: row.payload });
      cursor = row.cursor;
    }
    if (rows.length < 100) await notifications.wait(generation, signal);
  }
}

interface SubscriptionQuery {
  after?: string | string[];
}

export function registerSubscription(
  app: FastifyInstance,
  { history, notifications, origins }: Subscriptions & { origins: ReadonlySet<string> },
) {
  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const socket of app.websocketServer.clients) {
      if (socket.readyState !== socket.OPEN) continue;
      if (!alive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, 30000);
  heartbeat.unref();

  app.addHook('onClose', async () => clearInterval(heartbeat));
  app.get<{ Querystring: SubscriptionQuery }>('/v1/events', {
    websocket: true,
    preValidation: async (request, reply) => {
      const { origin } = request.headers;
      const after = request.query.after ?? '0';
      if ((origin !== undefined && !origins.has(origin)) || typeof after !== 'string'
          || !/^[0-9]{1,19}$/.test(after) || BigInt(after) > maxCursor) {
        return reply.code(403).send({ detail: 'Invalid WebSocket origin or cursor.' });
      }
    },
  }, (socket, request) => {
    const after = request.query.after;
    const stop = new AbortController();
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.once('close', () => stop.abort());
    socket.on('error', () => socket.terminate());

    void streamEvents({
      history,
      notifications,
      sendFrame: frame => send(socket, frame),
      signal: stop.signal,
    }, typeof after === 'string' ? after : '0').then(() => {
      if (socket.readyState === socket.OPEN) socket.close();
    }).catch(error => {
      if (stop.signal.aborted || socket.readyState !== socket.OPEN) return;
      request.log.warn({ code: errorCode(error) }, 'WebSocket feed interrupted');
      socket.close(1013);
    });
  });
}
