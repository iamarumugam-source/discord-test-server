---
name: discord-event-pipeline
description: Implement or verify changes to Discord event ingestion, PostgreSQL storage, Redis notifications, Fastify delivery, and Next.js consumption in this repository.
---

# Discord event pipeline

1. Read [the architecture plan](../../docs/architecture.md) and inspect the current event shape in `apps/api/src/dto/feed.ts`. Use synthetic fixtures that preserve Discord IDs as strings.
2. Trace the event across the Gateway handler, PostgreSQL transaction, outbox relay, Fastify replay, and browser merge. Keep Discord, database, Redis, and HTTP/WebSocket code in their respective adapters or transport handlers.
3. For a model or event change, check thread-before-message and message-before-thread cases, duplicate delivery, forum starters sharing a thread ID, and existing threads receiving new messages. Update both producers and consumers when the contract changes.
4. For a delivery change, verify rollback, retry after Redis failure, duplicate notification, reconnect, snapshot handoff, and recovery from a cursor ahead of the database when applicable.
5. For an API or UI change, verify capture boundaries and cross-origin browser behavior. Use synthetic or designated test channels for live smoke tests.
6. Report which checks ran against fixtures, local services, and Railway. Record any live checks still pending.
