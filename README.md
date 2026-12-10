# Discord Thread Feed

A Node.js and discord.js process that emits one JSON record per observed event. It watches public and announcement threads, including forum posts, under explicitly configured parent channels. It captures new threads, replies, and messages posted directly in watched text or announcement channels, including bot and webhook messages. The dashboard lists parent channels by name and shows forum posts and text-channel threads in separate channel views. Discord supplies the server ID on each thread.

## Dashboard and deployment

Run the public, read-only dashboard with Fastify, Next.js, PostgreSQL, and Redis. See [local and Railway setup](docs/deployment.md) and [the architecture](docs/architecture.md). The NDJSON observer is also available for inspecting Gateway events.

## Run the NDJSON observer locally

1. In your existing Discord application, enable **Guild Install** under **Installation**, add the `bot` scope for that install, and use Discord’s install link to add the bot to a server. For a fresh install using the direct link, turn off **Requires OAuth2 Code Grant** on the **Bot** page. If you have no server yet, create a test server in Discord first. Grant **View Channel** on the parents you want to watch and enable **Message Content Intent** under **Bot**.
2. Enable **Developer Mode** in Discord and copy the parent text, announcement, or forum channel IDs.
3. Install dependencies and copy the configuration template.

   ```sh
   npm install
   cp .env.example .env
   ```

4. Fill in the bot token from the **Bot** tab and the comma-separated parent channel IDs in `.env`. The bot token connects the observer to the Discord Gateway. Run the observer. Status messages go to stderr.

   ```sh
   node --env-file-if-exists=.env src/index.js | tee events.ndjson
   ```

## Observe live patterns

| Action | Check the emitted records |
| --- | --- |
| Create a thread from a pre-existing text-channel message | Look for `thread.created`. Check whether Discord emits a starter reference. The original message was posted in the parent channel. |
| Reply inside the new thread, with an attachment | Expect `message.created` with the thread ID, text, and attachment metadata. |
| Open a forum post | Look for both events and compare their order and the thread and message IDs. |
| Post inside a watched thread created before startup | Expect `message.created` with its thread snapshot. |
| Post directly in the watched parent text channel | Expect `channel.message.created` with the parent channel and message. |
| Post in a private thread | Expect no event. |

Run `npm test` for fixture-based checks of filtering and record shape.

## Storage model

| Record | Key | Fields and access patterns |
| --- | --- | --- |
| Thread | Discord thread ID | Server ID, parent channel ID, owner ID, name, Discord channel type, creation time, archive and lock flags. Index by server, parent and creation time for a thread list. |
| Message | Discord message ID | Thread ID, author snapshot, webhook ID, Discord message type, content, creation time, optional message reference, attachment metadata. Index by thread, creation time and message ID for paginated reads. |
| Observed event | PostgreSQL event cursor | Schema version, event type, observed timestamp, thread snapshot, and a message snapshot for message events. |

Keep Discord IDs as strings. Upsert threads and messages by their IDs in their respective collections. For a message event, upsert its thread snapshot and its message together if the storage engine supports transactions. This supports message events arriving before a thread creation event or in already-existing threads. A forum opening message can share the thread's ID. Attachment URLs can expire.

The worker persists these events when both datastore URLs are set. Fastify exposes paginated history and WebSocket replay. Capture starts with the running worker. Historical backfill, edits, and deletions are outside the first release.
