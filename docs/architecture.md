# Discord thread dashboard architecture

The application extends the existing Node.js and discord.js observer into an ingestion worker. Fastify serves stored history and public WebSocket updates. Next.js with TypeScript, App Router, and shadcn/ui renders the dashboard.

## Services

| Service | Responsibility |
| --- | --- |
| Discord worker | Keep the existing Gateway connection, channel filter, and event normalization. Pass normalized events to an ingestion handler. Run the PostgreSQL outbox relay as a separate loop in the same worker process initially. |
| Fastify | Serve keyset-paginated history over REST and live events over WebSocket. Manage the database pool and Redis listener through the app lifespan. |
| Next.js | Display a thread list and messages with loading, empty, and reconnect states. Use REST for snapshots and a WebSocket for updates. |
| Railway PostgreSQL | Store thread and message projections, the durable event log, and publication status. |
| Railway Redis | Carry live event payloads using a bounded Redis Stream. |

Keep the Node worker at the repository root initially. The Node.js API and versioned SQL migrations live in `apps/api/`. The Next.js app lives in `apps/web/`.

Deploy one worker and one Fastify replica initially. Place application services and both data stores in the same Railway environment. Pass private `DATABASE_URL` and `REDIS_URL` references only to the worker and API. Bind the API to Railway's assigned `PORT`. Expose HTTPS/WSS for the browser and HTTPS for the dashboard. Confirm the Railway plan has room for the chosen service count. [Railway private networking](https://docs.railway.com/networking/private-networking) · [Railway PostgreSQL](https://docs.railway.com/databases/postgresql) · [Fastify server reference](https://fastify.dev/docs/latest/Reference/Server/) · [ws WebSocket library](https://github.com/websockets/ws) · [shadcn/ui installation for Next.js](https://ui.shadcn.com/docs/installation/next)

## Handlers and adapters

The Discord Gateway handler passes normalized events to an ingestion handler. A PostgreSQL adapter owns the transaction. The outbox relay reads committed events and calls a Redis publisher adapter. In Fastify, REST and WebSocket handlers validate input before invoking history and subscription handlers. PostgreSQL and Redis adapters implement those handlers' data access. Use plain functions or small interfaces that can be substituted in tests.

## Persistence and delivery

| Record | Columns and access |
| --- | --- |
| `threads` | Text Discord thread ID as key, server and parent channel IDs, owner ID, name, type, creation time, archive and lock flags. Index creation time and thread ID for global history. |
| `messages` | Text Discord message ID as key, thread foreign key, author snapshot, webhook ID, type, content, creation time, reference and attachment metadata. Index thread plus creation time and message ID. |
| `discord_events` | Ordered cursor, unique event key, observed time, normalized JSON containing event type and schema version, and publication timestamp. Index cursor reads and unpublished rows. |

Use `thread.created` for a new thread, `message.created` for a thread reply or forum starter, and `channel.message.created` for a message in the parent text or announcement channel. Store direct messages in `channel_messages` with a foreign key to `discord_channels`. Deduplicate by event type and entity ID. Upsert thread and message projections and append the event in one transaction. A message carries its thread snapshot, so it can arrive first. Keep thread and message keys independent because a forum starter may share the thread ID. Serialize each worker’s writes and take a PostgreSQL advisory transaction lock before assigning a cursor so cursor order matches commit order during overlapping deployments.

A committed insert wakes the worker’s outbox relay immediately. The relay also checks for unpublished events on startup and periodically. It publishes the cursor, preceding committed cursor, and full event to Redis with `XADD`, then marks the row published. Retries can publish the same cursor more than once.

Fastify uses one `XREAD` loop per instance and keeps recent stream entries in memory. It forwards a payload directly when the entry’s predecessor matches the client cursor. PostgreSQL supplies missing events during reconnects, gaps, and Redis outages. Older cursor-only Redis entries still wake the API and use PostgreSQL for their payloads. [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/)

## Client contract and access

- `GET /v1/channels` lists captured parent channels and channels registered by the bot at startup. `GET /v1/threads?channelId=…` pages conversations for a single channel.

- `GET /v1/threads`, `GET /v1/threads/{thread_id}/messages`, `GET /v1/channels/{channel_id}/messages`, and `GET /v1/channels/messages` return keyset pages. The initial snapshot returns a stream cursor taken in the same database snapshot. Page cursors and stream cursors have separate purposes.
- `WS /v1/events` resumes after the last applied stream cursor. Serialize cursors as strings on the wire. Read contiguous Redis events when available and use PostgreSQL for catch-up. Read events in batches and time out slow sends. If a browser cursor is ahead of the database, ask the client to reload its snapshot.
- The dashboard, REST history, and WebSocket are public in this release. The browser origin allowlist controls cross-origin browser requests. The bot's parent-channel allowlist determines which Discord data is collected. The worker uses the Discord bot token to connect to the Gateway.

## Verification

Test duplicated events, a reply arriving before its thread event, PostgreSQL rollback, relay retries, reconnect replay, the snapshot-to-stream handoff, and Redis interruptions. Verify on Railway by publishing a thread and reply in a designated test channel and checking the dashboard over HTTPS/WSS.

All five services run in one Railway project and environment. Capture begins when the worker starts. Historical backfill, edit/delete synchronization, and automated retention are outside the first release. [Local and Railway setup](deployment.md)
