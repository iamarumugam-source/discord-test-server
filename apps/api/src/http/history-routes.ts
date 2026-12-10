import type { Server } from 'node:http';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { PageQueryDto } from '../dto/feed.js';
import { errorCode } from '../errors.js';
import type { HistoryStore } from '../postgres/history.js';

const id = { type: 'string', pattern: '^[0-9]{17,20}$' };

function pageQuery(defaultLimit: number, extraProperties: Record<string, typeof id> = {}) {
  return {
    type: 'object',
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: 100, default: defaultLimit },
      before: id,
      ...extraProperties,
    },
  };
}

export function registerHistoryRoutes(app: FastifyInstance<Server>, history: HistoryStore) {
  async function read<T>(reply: FastifyReply, operation: () => Promise<T>) {
    try {
      return await operation();
    } catch (error) {
      const code = errorCode(error);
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

  app.get<{ Querystring: PageQueryDto }>('/v1/channels/messages', { schema: { querystring: pageQuery(50) } }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.channelMessages(limit, before ?? null));
  });

  app.get<{ Querystring: PageQueryDto; Params: { channelId: string } }>('/v1/channels/:channelId/messages', {
    schema: {
      querystring: pageQuery(50),
      params: { type: 'object', required: ['channelId'], properties: { channelId: id } },
    },
  }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.channelMessages(limit, before ?? null, request.params.channelId));
  });

  app.get<{ Querystring: PageQueryDto }>('/v1/threads', {
    schema: { querystring: pageQuery(30, { channelId: id }) },
  }, async (request, reply) => {
    const { limit, before, channelId } = request.query;
    return read(reply, () => history.threads(limit, before ?? null, channelId ?? null));
  });

  app.get<{ Querystring: PageQueryDto; Params: { threadId: string } }>('/v1/threads/:threadId/messages', {
    schema: {
      querystring: pageQuery(50),
      params: { type: 'object', required: ['threadId'], properties: { threadId: id } },
    },
  }, async (request, reply) => {
    const { limit, before } = request.query;
    return read(reply, () => history.threadMessages(limit, before ?? null, request.params.threadId));
  });
}
