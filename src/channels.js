export function channelRecord(channel) {
  if (!channel?.guildId || !channel.name) return null;
  return { id: channel.id, guildId: channel.guildId, name: channel.name, type: channel.type };
}

export async function saveChannel(pool, channel) {
  await pool.query(
    `INSERT INTO discord_channels (id, guild_id, name, type) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type`,
    [channel.id, channel.guildId, channel.name, channel.type],
  );
}

export function supportsDirectMessages(type) {
  // Discord GuildText and GuildAnnouncement.
  return type === 0 || type === 5;
}
