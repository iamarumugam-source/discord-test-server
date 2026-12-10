import websocket from '@fastify/websocket';
import Fastify, { LogController } from 'fastify';
import type { HistoryStore } from '../postgres/history.js';
import { registerHistoryRoutes } from './history-routes.js';
import { registerSubscription, type Subscriptions } from './subscription.js';

interface AppOptions {
  history: HistoryStore;
  notifications: Subscriptions['notifications'];
  origins: ReadonlySet<string>;
  logger?: boolean;
}


export function createApp({ history, notifications, origins, logger = false }: AppOptions) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }) });

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && origins.has(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
    }
    reply.header('Vary', 'Origin');
  });

  app.setErrorHandler((error, _request, reply) => {
    if (typeof error === 'object' && error !== null && 'validation' in error && error.validation && error instanceof Error) return reply.code(422).send({ detail: error.message });
    return reply.send(error);
  });

  app.register(websocket, { options: { maxPayload: 4096 } });
  app.register(async instance => {
    registerHistoryRoutes(instance, history);
    registerSubscription(instance, { history, notifications, origins });
  });
  return app;
}
