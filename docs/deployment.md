# Run the Discord Thread Feed

The REST API and WebSocket expose the captured data publicly. Start with a Discord parent channel whose threads are intended for public display.

## Local development

1. Install the bot and configure the token and parent channel IDs as described in [the README](../README.md).
2. Start PostgreSQL and Redis with `docker compose up -d`. Add these development URLs to the root `.env`.

   ```dotenv
   DATABASE_URL=postgresql://discord:discord@127.0.0.1:5432/discord
   REDIS_URL=redis://127.0.0.1:6379
   ```

3. From `apps/api`, install dependencies, run the migration, and start the API. The npm scripts read the root `.env`. Fastify defaults to port 8000.

   ```sh
   npm ci
   npm run migrate
   npm start
   ```

4. In separate terminals, run `npm ci && npm start` at the repository root and `npm ci && npm run dev` in `apps/web`. Open http://localhost:3000.
5. Create a thread and post a reply under a watched parent channel. Check that both appear in the dashboard, refresh to verify history, then disconnect and reconnect the browser while posting another reply to verify catch-up.

## Railway dashboard

Create a private GitHub repository and push this folder to it. The checked-in ignore rules exclude the local `.env` and captured `.ndjson` events. In the Railway dashboard, create one project and add PostgreSQL and Redis. For each application service, select **GitHub Repo** and choose the same repository. Set its **Root Directory** in the service settings to the path in the table below. [Import a local project into GitHub](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

Keep all five services in the same Railway project and environment. Each application uses the Dockerfile in its service root. [Railway monorepo deployment](https://docs.railway.com/deployments/monorepo) · [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles)

| Service | Root directory | Domain and startup |
| --- | --- | --- |
| PostgreSQL | Railway PostgreSQL template | Private |
| Redis | Railway Redis template | Private |
| Worker | `/` | Private. Deploy after the initial API migration completes. |
| API | `/apps/api` | Generate a public domain. Set the pre-deploy command to `npm run migrate` and health check to `/health`. |
| Web | `/apps/web` | Generate a public domain. Set the health check to `/`. |

Set private `DATABASE_URL` and `REDIS_URL` references on the API and worker, for example `${{Postgres.DATABASE_URL}}` and `${{Redis.REDIS_URL}}` when those are the actual datastore service names. The worker also needs `DISCORD_TOKEN` and `DISCORD_PARENT_CHANNEL_IDS`. Keep it running continuously to receive Discord events. [Railway PostgreSQL](https://docs.railway.com/databases/postgresql) · [Railway pre-deploy commands](https://docs.railway.com/deployments/pre-deploy-command)

On the API set `WEB_ORIGINS` to the dashboard origin, such as `https://web.example.com`. On the web service set `API_PUBLIC_URL` to the public HTTPS origin of the API. Next.js reads it at runtime, and the browser derives the WSS address. Check `/health` on the API before starting the worker. Open the deployed dashboard. In Discord, create a post and reply in a watched forum channel, then post a normal message and create a thread with a reply under a watched text channel. Confirm the regular message appears under **Channel messages**. Check both names in the channel list and switch between them while posting another reply. Refresh and verify stored history.

## Delivery and retention

PostgreSQL retains captured rows and replay events until you remove them. Redis retains approximately 10,000 recent event payloads for live delivery. During Redis downtime, the worker keeps writing PostgreSQL and the API catches up from PostgreSQL every three seconds. Discord events waiting in the worker's in-memory queue can be lost if it stops before committing them. The first release starts ingesting when the worker connects and has no Discord backfill, edit sync, or delete sync.


### Upload without a GitHub repository

Create or select a Railway project, add PostgreSQL and Redis, and create empty `api`, `worker`, and `web` services. Sign in with the Railway CLI and link the project. Configure the variables, public domains, and API pre-deploy command above. From the repository root, upload each application using its Docker build context as the archive root. For CLI uploads with `--path-as-root`, leave the Railway service root directory at `/`.

```sh
railway up apps/api --path-as-root --service api
railway up . --path-as-root --service worker
railway up apps/web --path-as-root --service web
```

Wait for the API migration and health check before uploading the worker. Keep `.env` out of the upload and configure secrets in Railway Variables. [Railway CLI upload](https://docs.railway.com/cli/up)
