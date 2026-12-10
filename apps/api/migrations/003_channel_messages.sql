CREATE TABLE channel_messages (
  id text PRIMARY KEY,
  channel_id text NOT NULL REFERENCES discord_channels (id),
  created_at timestamptz NOT NULL,
  snapshot jsonb NOT NULL
);
CREATE INDEX channel_messages_history ON channel_messages (channel_id, created_at DESC, id DESC);
