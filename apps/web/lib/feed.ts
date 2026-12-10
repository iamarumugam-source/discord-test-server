export type Channel = {
  id: string;
  guildId: string;
  name: string | null;
  type: number | null;
};

export type Thread = {
  id: string;
  guildId: string;
  parentChannelId: string;
  parentChannel?: Channel | null;
  name: string;
  createdAt: string | null;
};

export type Message = {
  id: string;
  channelId?: string;
  authorUsername: string;
  authorIsBot: boolean;
  content: string;
  createdAt: string;
  attachments: { id: string; name: string; url: string }[];
};

type FeedEvent =
  | { schemaVersion: 1; type: "thread.created"; thread: Thread }
  | { schemaVersion: 1; type: "message.created"; thread: Thread; message: Message & { threadId: string } }
  | { schemaVersion: 1; type: "channel.message.created"; channel: Channel; message: Message & { channelId: string } };

export type Page<T> = {
  items: T[];
  nextPageCursor: string | null;
  streamCursor: string;
};

export type FeedFrame =
  | { type: "reset" }
  | { type: "ready" }
  | {
      type: "event";
      cursor: string;
      event: FeedEvent;
    };

export async function readPage<T>(
  apiUrl: string, path: string, signal: AbortSignal, before?: string, channelId?: string,
): Promise<Page<T>> {
  const url = new URL(path, apiUrl);
  if (before) url.searchParams.set("before", before);
  if (channelId) url.searchParams.set("channelId", channelId);
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`History request failed (${response.status})`);
  return response.json();
}

export function mergeRows<T extends { id: string; createdAt: string | null }>(
  rows: T[], updates: T[],
): T[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const row of updates) byId.set(row.id, row);
  return [...byId.values()].sort((left, right) =>
    (right.createdAt ?? "").localeCompare(left.createdAt ?? "") || right.id.localeCompare(left.id),
  );
}
