export interface DiscordConfig {
  token: string;
  parentIds: ReadonlySet<string>;
}

export function readDiscordConfig(env: NodeJS.ProcessEnv): DiscordConfig {
  const token = env.DISCORD_TOKEN?.trim();
  const ids = env.DISCORD_PARENT_CHANNEL_IDS?.split(',').map(id => id.trim()) ?? [];
  if (!token) throw new Error('Set DISCORD_TOKEN.');
  if (!ids.length || !ids.every(id => /^\d{17,20}$/.test(id))) {
    throw new Error('Set DISCORD_PARENT_CHANNEL_IDS to comma-separated parent channel IDs.');
  }

  return { token, parentIds: new Set(ids) };
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl } = env;
  if (!databaseUrl || !redisUrl) throw new Error('Set both DATABASE_URL and REDIS_URL.');

  return {
    databaseUrl,
    redisUrl,
    port: Number(env.PORT ?? 8000),
    origins: new Set(
      (env.WEB_ORIGINS ?? 'http://localhost:3000').split(',')
        .map(origin => origin.trim().replace(/\/$/, ''))
        .filter(Boolean),
    ),
    discord: env.DISCORD_TOKEN || env.DISCORD_PARENT_CHANNEL_IDS ? readDiscordConfig(env) : null,
  };
}
