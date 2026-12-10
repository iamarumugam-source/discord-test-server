# Discord thread dashboard

Read [the architecture and implementation plan](docs/architecture.md) before changing service boundaries, storage, access, or the live event protocol. Follow [the Discord event pipeline workflow](skills/discord-event-pipeline/SKILL.md) when implementing or testing those paths.

## Project conventions

- The TypeScript backend and Discord ingester live in `apps/api/src/`. Run `npm test` from the repository root after changing backend behavior.
- Keep Discord IDs as strings across JavaScript, PostgreSQL, and JSON. Preserve the configured parent-channel filter and derive server IDs from Discord events.
- Keep transport handlers thin. Put persistence and delivery rules in application handlers. Add adapters at boundaries where a framework or external service is involved.
- Treat database migrations and the event envelope as shared contracts. Update the contract and its compatibility checks together.
- Use synthetic event fixtures in tests. Keep credentials and captured Discord message content out of source control and operational logs.
- Preserve the public, read-only first-release contract. Treat changes to access or retention as product decisions.
