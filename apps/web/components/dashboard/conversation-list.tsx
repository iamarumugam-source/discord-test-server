import { Hash, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyDescription } from "@/components/ui/empty";
import { ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import type { Channel, Thread } from "@/lib/feed";
import { cn } from "@/lib/utils";

type ConversationListProps = {
  channels: ReadonlyMap<string, Channel>;
  channelId: string | null;
  activeChannel: Channel | undefined;
  threads: readonly Thread[];
  selected: string | null;
  canShowChannelMessages: boolean;
  loading: boolean;
  error: string;
  paging: boolean;
  hasOlder: boolean;
  onSelect: (id: string | null) => void;
  onLoadOlder: () => void;
};

export function ConversationList({
  channels, channelId, activeChannel, threads, selected, canShowChannelMessages,
  loading, error, paging, hasOlder, onSelect, onLoadOlder,
}: ConversationListProps) {
  return (
    <Card asChild className="rounded-none border-0 border-b md:border-b-0 md:border-r">
      <aside aria-label="Conversations">
        <CardHeader asChild className="border-b border-border px-4 py-3.5">
          <header>
            <CardTitle asChild className="truncate text-sm">
              <h2>{activeChannel?.name ?? channelId ?? "All channels"}</h2>
            </CardTitle>
            <CardDescription className="text-xs">
              {activeChannel?.type === 15 || activeChannel?.type === 16 ? "Posts" : "Threads"}
            </CardDescription>
          </header>
        </CardHeader>
        {error && <EmptyDescription role="status" className="p-4">{error}</EmptyDescription>}
        {!threads.length && !error && (
          <EmptyDescription className="p-4">
            {loading ? "Loading conversations…" : "No captured conversations yet."}
          </EmptyDescription>
        )}
        {canShowChannelMessages && (
          <Button variant="ghost" aria-current={selected === null} onClick={() => onSelect(null)}
            className={cn("mx-2 mt-2 self-start", selected === null && "bg-accent/15 text-accent")}>
            <Hash size={16} aria-hidden /> Channel messages
          </Button>
        )}
        <ItemGroup asChild className="max-h-64 gap-1 overflow-auto p-2 md:max-h-[66vh]">
          <ul>
            {threads.map(thread => (
              <li key={thread.id}>
                <Button variant="ghost" aria-current={selected === thread.id} onClick={() => onSelect(thread.id)}
                  className={cn("w-full justify-start px-3 py-2.5 text-left", selected === thread.id && "bg-accent/15 text-accent")}>
                  <MessagesSquare size={16} className="shrink-0" aria-hidden />
                  <ItemTitle className="min-w-0">
                    <ItemTitle className="truncate">{thread.name}</ItemTitle>
                    {!channelId && (
                      <ItemDescription className="truncate">
                        {channels.get(thread.parentChannelId)?.name ?? thread.parentChannelId}
                      </ItemDescription>
                    )}
                  </ItemTitle>
                </Button>
              </li>
            ))}
          </ul>
        </ItemGroup>
        {!loading && hasOlder && <Button className="m-3 self-start" disabled={paging} onClick={onLoadOlder}>Load older</Button>}
      </aside>
    </Card>
  );
}
