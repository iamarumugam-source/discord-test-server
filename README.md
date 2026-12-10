# Discord Thread Feed

A TypeScript backend that runs Fastify and the discord.js bot in one service. It captures new threads, replies, and messages posted directly in watched text or announcement channels. A Next.js dashboard displays forum posts, threads, and channel messages live.

## Run locally

Use Node.js 22.12 or newer and Docker Compose. See [the setup guide](docs/deployment.md) for local startup and Railway deployment. Use the Discord Developer Portal to install the bot in your server, enable **Message Content Intent**, and grant the bot **View Channel** on each watched parent. Set the bot token and comma-separated parent channel IDs in the root `.env`.

Run `npm test` from the repository root after installing the API dependencies with `npm --prefix apps/api ci`.

## Verify capture

| Discord action | Expected dashboard behavior |
| --- | --- |
| Post directly in a watched text or announcement channel | The message appears under **Channel messages**. |
| Open a public thread in a watched text channel | The thread appears in the channel’s conversation list. Replies appear when you select it. |
| Create a forum post | The post appears under its forum parent. The opening message and replies appear in the post. |
| Reply in a watched thread created before startup | The reply and its thread appear once the bot captures the new event. |

PostgreSQL stores history. Redis carries recent events to Fastify for WebSocket delivery. See [the architecture](docs/architecture.md) for the DTOs, modules, and replay path.
