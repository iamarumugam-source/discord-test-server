# Discord thread dashboard architecture

The TypeScript backend runs Fastify and the discord.js ingester in one Node.js process. Fastify serves stored history and public WebSocket updates. Next.js with TypeScript, App Router, and shadcn/ui renders the dashboard.

## Services

| Service | Responsibility |
| --- | --- |
| API | Run the Discord Gateway client, event handlers, and outbox relay. Serve paginated REST history and live WebSocket events. |
| Next.js | Display a thread list and messages with loading, empty, and reconnect states. Use REST for snapshots and a WebSocket for updates. |
| Railway PostgreSQL | Store thread and message projections, the durable event log, and publication status. |
| Railway Redis | Carry live event payloads using a bounded Redis Stream. |

The API lives in `apps/api/` and the dashboard in `apps/web/`. The same PostgreSQL pool serves history and ingestion. A dedicated Redis connection handles blocking stream reads so writes can proceed on a separate connection.

## Backend modules

| Module | Responsibility |
| --- | --- |
| `src/index.ts` | Configure connections, start Fastify and the Discord client, and coordinate shutdown. |
| `src/dto/feed.ts` | Define channel, thread, message, event, pagination, and WebSocket DTOs. |
| `src/discord/` | Handle Discord gateway events and manage bot lifecycle and channel metadata. |
| `src/http/` | Set up Fastify, history routes, and live delivery through the `@fastify/websocket` route. |
| `src/postgres/` | Define Drizzle table mappings, store events and projections, query history, and apply the existing SQL migrations. |
| `src/outbox/` and `src/redis/` | Queue ingestion, wake the outbox relay, and publish and read live payloads. |

## Persistence and delivery

| Record | Columns and access |
| --- | --- |
| `threads` | Text Discord thread ID as key, server and parent channel IDs, owner ID, name, type, creation time, archive and lock flags. Index creation time and thread ID for global history. |
| `messages` | Text Discord message ID as key, thread foreign key, author snapshot, webhook ID, type, content, creation time, reference and attachment metadata. Index thread plus creation time and message ID. |
| `discord_events` | Ordered cursor, unique event key, observed time, normalized JSON containing event type and schema version, and publication timestamp. Index cursor reads and unpublished rows. |

Use `thread.created` for a new thread, `message.created` for a thread reply or forum starter, and `channel.message.created` for a message in the parent text or announcement channel. Store direct messages in `channel_messages` with a foreign key to `discord_channels`. Deduplicate by event type and entity ID. Upsert thread and message projections and append the event in one transaction. A message carries its thread snapshot, so it can arrive first. Keep thread and message keys independent because a forum starter may share the thread ID. Serialize ingestion writes and take a PostgreSQL advisory transaction lock before assigning a cursor so cursor order matches commit order during overlapping deployments.

A committed insert wakes the outbox relay immediately. The relay also checks for unpublished events on startup and periodically. It publishes the cursor, preceding committed cursor, and full event to Redis with `XADD`, then marks the row published. Retries can publish the same cursor more than once.

Fastify uses one `XREAD` loop per instance and keeps recent stream entries in memory. It forwards a payload directly when the entry’s predecessor matches the client cursor. PostgreSQL supplies missing events during reconnects, gaps, and Redis outages. Older cursor-only Redis entries still wake the API and use PostgreSQL for their payloads. [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/)

## Client contract and access

- `GET /v1/channels` lists captured parent channels and channels registered by the bot at startup. `GET /v1/threads?channelId=…` pages conversations for a single channel.

- `GET /v1/threads`, `GET /v1/threads/{thread_id}/messages`, `GET /v1/channels/{channel_id}/messages`, and `GET /v1/channels/messages` return keyset pages. The initial snapshot returns a stream cursor taken in the same database snapshot. Page cursors and stream cursors have separate purposes.
- `WS /v1/events` resumes after the last applied stream cursor. Serialize cursors as strings on the wire. Read contiguous Redis events when available and use PostgreSQL for catch-up. Read events in batches and time out slow sends. If a browser cursor is ahead of the database, ask the client to reload its snapshot.
- The dashboard, REST history, and WebSocket are public in this release. The browser origin allowlist controls cross-origin browser requests. The bot's parent-channel allowlist determines which Discord data is collected. The API’s ingester uses the Discord bot token to connect to the Gateway.

## Verification

Test duplicated events, a reply arriving before its thread event, PostgreSQL rollback, relay retries, reconnect replay, the snapshot-to-stream handoff, and Redis interruptions. Verify on Railway by publishing a thread and reply in a designated test channel and checking the dashboard over HTTPS/WSS.

Both application services and both datastores run in one Railway project and environment. Capture begins when the Discord client connects. Historical backfill, edit/delete synchronization, and automated retention are outside the first release. [Local and Railway setup](deployment.md)
