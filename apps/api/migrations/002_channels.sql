CREATE TABLE discord_channels (
  id text PRIMARY KEY,
  guild_id text NOT NULL,
  name text NOT NULL,
  type smallint NOT NULL
);

CREATE INDEX threads_channel_history ON threads (parent_channel_id, created_at DESC, id DESC);
