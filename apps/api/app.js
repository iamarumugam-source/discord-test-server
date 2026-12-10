import Fastify, { LogController } from 'fastify';
import { attachWebSockets } from './subscription.js';

const id = { type: 'string', pattern: '^[0-9]{17,20}$' };

function pageQuery(defaultLimit, extraProperties = {}) {
  return {
    type: 'object',
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: 100, default: defaultLimit },
      before: id,
      ...extraProperties,
    },
  };
}

export function createApp({ history, notifications, origins, logger = false }) {
  const app = Fastify({ logger, logController: new LogController({ disableRequestLogging: true }) });

  app.addHook('onRequest', async (request, reply) => {
    if (origins.has(request.headers.origin)) {
      reply.header('Access-Control-Allow-Origin', request.headers.origin);
    }
    reply.header('Vary', 'Origin');
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error.validation) return reply.code(422).send({ detail: error.message });
    return reply.send(error);
  });

  async function read(reply, operation) {
    try {
      return await operation();
    } catch (error) {
      const code = error.code ?? error.name;
      if (code === '42P01') {
        app.log.warn({ code }, 'PostgreSQL table missing. Run npm run migrate from apps/api against this DATABASE_URL.');
      } else {
        app.log.warn({ code }, 'PostgreSQL history unavailable');
      }
      return reply.code(503).send({ detail: 'History is temporarily unavailable.' });
    }
  }

  app.get('/health', async (_request, reply) => read(reply, async () => {
    await history.ready();
    return { status: 'ok' };
  }));

  app.get('/v1/channels', async (_request, reply) =>
    read(reply, async () => ({ items: await history.channels() })));

  app.get('/v1/channels/messages', { schema: { querystring: pageQuery(50) } }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.channelMessages(limit, before ?? null));
  });

  app.get('/v1/channels/:channelId/messages', {
    schema: {
      querystring: pageQuery(50),
      params: { type: 'object', required: ['channelId'], properties: { channelId: id } },
    },
  }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.channelMessages(limit, before ?? null, request.params.channelId));
  });

  app.get('/v1/threads', {
    schema: { querystring: pageQuery(30, { channelId: id }) },
  }, async (request, reply) => {
    const { limit, before, channelId } = request.query;
    return read(reply, () => history.page(limit, before ?? null, undefined, channelId ?? null));
  });

  app.get('/v1/threads/:threadId/messages', {
    schema: {
      querystring: pageQuery(50),
      params: { type: 'object', required: ['threadId'], properties: { threadId: id } },
    },
  }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.page(limit, before ?? null, request.params.threadId));
  });

  attachWebSockets(app, { history, notifications, origins });
  return app;
}
