# Run the Discord Thread Feed

The REST API and WebSocket expose captured data publicly. Use Discord parent channels whose messages are intended for public display.

## Local development

1. Install the bot and configure its token and parent channel IDs as described in [the README](../README.md).
2. Run `docker compose up -d` from the repository root. Set the datastore URLs in the root `.env`.

   ```dotenv
   DATABASE_URL=postgresql://discord:discord@127.0.0.1:5432/discord
   REDIS_URL=redis://127.0.0.1:6379
   ```

3. Build, migrate, and start the combined API and Discord ingester from the project root.

   ```sh
   npm --prefix apps/api ci
   npm --prefix apps/api run build
   npm --prefix apps/api run migrate
   npm --prefix apps/api start
   ```

   Fastify defaults to port 8000. Both Discord variables enable ingestion. Leaving both unset runs the history and WebSocket API on its own.

4. In another terminal, run `npm ci && npm run dev` from `apps/web`. Open http://localhost:3000.
5. Post a direct message and a thread reply in a watched text channel. Check that they appear in their corresponding dashboard views, then refresh to verify storage.

## Railway dashboard

Use one Railway project and environment for the API, web, PostgreSQL, and Redis. Connect the same private GitHub repository to the two application services and set the service root directories. [Railway monorepo deployment](https://docs.railway.com/deployments/monorepo)

| Service | Root directory | Domain and startup |
| --- | --- | --- |
| API and Discord ingester | `/apps/api` | Public domain. Set pre-deploy command to `npm run migrate` and health check to `/health`. |
| Web | `/apps/web` | Public domain. Set health check to `/`. |
| PostgreSQL | Railway PostgreSQL template | Private |
| Redis | Railway Redis template | Private |

Set `DATABASE_URL` and `REDIS_URL` on the API service using the private references, for example `${{Postgres.DATABASE_URL}}` and `${{Redis.REDIS_URL}}` when those are the actual service names. Set `DISCORD_TOKEN` and `DISCORD_PARENT_CHANNEL_IDS` on that same service. Keep one API replica and keep it running continuously to receive Discord events. [Railway private networking](https://docs.railway.com/networking/private-networking) · [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)

Set `WEB_ORIGINS` on the API to the dashboard's HTTPS origin. Set `API_PUBLIC_URL` on the web service to the API's public HTTPS origin. Check the API's `/health` endpoint and check its logs for `Connected to Discord` and each configured channel.

### Cut over from the standalone worker

1. Disable automatic deployments on the existing worker service before updating the source branch.
2. Copy `DISCORD_TOKEN` and `DISCORD_PARENT_CHANNEL_IDS` to the API service and deploy this version. Keep the existing datastore references, domains, and migration command.
3. Wait for the new API to connect to Discord. Once both watched channels are listed in its logs, stop the old worker. The event key deduplicates captures during the brief overlap.
4. Verify the hosted dashboard shows a fresh direct message, a new forum post, and a reply. Refresh to verify persistence. The database schema and WebSocket contract are compatible with the previous deployment.

## Delivery and retention

PostgreSQL retains captured rows and replay events until you remove them. Redis retains approximately 10,000 recent event payloads. If Redis is unavailable, Fastify catches up from PostgreSQL. Events waiting in the ingestion queue can be lost if the process stops before committing them. Capture starts when the bot connects.
