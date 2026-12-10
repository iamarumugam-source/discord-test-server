export function readConfig(env) {
  const token = env.DISCORD_TOKEN?.trim();
  const parentIds = env.DISCORD_PARENT_CHANNEL_IDS?.split(',').map(id => id.trim()) ?? [];
  const isSnowflake = id => /^\d{17,20}$/.test(id ?? '');

  if (!token) throw new Error('Set DISCORD_TOKEN.');
  if (!parentIds.length || !parentIds.every(isSnowflake)) {
    throw new Error('Set DISCORD_PARENT_CHANNEL_IDS to comma-separated parent channel IDs.');
  }

  return { token, parentIds: new Set(parentIds) };
}
