CREATE TABLE threads (
  id text PRIMARY KEY,
  guild_id text NOT NULL,
  parent_channel_id text NOT NULL,
  created_at timestamptz NOT NULL,
  snapshot jsonb NOT NULL
);
CREATE INDEX threads_history ON threads (created_at DESC, id DESC);

CREATE TABLE messages (
  id text PRIMARY KEY,
  thread_id text NOT NULL REFERENCES threads (id),
  created_at timestamptz NOT NULL,
  snapshot jsonb NOT NULL
);
CREATE INDEX messages_history ON messages (thread_id, created_at DESC, id DESC);

CREATE TABLE discord_events (
  cursor bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_key text UNIQUE NOT NULL,
  observed_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  published_at timestamptz
);
CREATE INDEX discord_events_pending ON discord_events (cursor) WHERE published_at IS NULL;
