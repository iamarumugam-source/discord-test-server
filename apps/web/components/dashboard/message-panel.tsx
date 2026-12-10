import { ArrowUpRight, MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { ItemGroup } from "@/components/ui/item";
import { MessageRow } from "@/components/dashboard/message-row";
import type { FeedStatus } from "@/hooks/use-dashboard-feed";
import type { Channel, Message, Thread } from "@/lib/feed";

type MessagePanelProps = {
  channels: ReadonlyMap<string, Channel>;
  channel: Channel | undefined;
  thread: Thread | undefined;
  messages: readonly Message[];
  showChannelLabels: boolean;
  open: boolean;
  loading: boolean;
  error: string;
  status: FeedStatus;
  paging: boolean;
  hasOlder: boolean;
  onRetry: () => void;
  onLoadOlder: () => void;
};

export function MessagePanel({
  channels, channel, thread, messages, showChannelLabels, open,
  loading, error, status, paging, hasOlder, onRetry, onLoadOlder,
}: MessagePanelProps) {
  const conversation = thread ?? channel;
  const channelName = channel?.name ?? channel?.id;
  const heading = thread?.name ?? (channelName ? `#${channelName}` : "Channel messages");

  return (
    <Card asChild className="min-w-0 rounded-none border-0">
      <section aria-label="Messages">
        {!open ? (
          <Empty className="min-h-72">
            <MessagesSquare size={28} aria-hidden />
            <EmptyDescription>Select a channel, thread, or forum post to read its messages.</EmptyDescription>
          </Empty>
        ) : (
          <>
            <CardHeader asChild className="flex items-center justify-between gap-3 border-b border-border">
              <header>
                <ItemGroup className="min-w-0 gap-1">
                  {thread && (
                    <CardDescription className="truncate text-xs">
                      {channels.get(thread.parentChannelId)?.name ?? thread.parentChannelId}
                    </CardDescription>
                  )}
                  <CardTitle asChild className="truncate"><h2>{heading}</h2></CardTitle>
                </ItemGroup>
                {conversation && (
                  <Button asChild variant="link" className="shrink-0 p-0">
                    <a href={`https://discord.com/channels/${conversation.guildId}/${conversation.id}`} target="_blank" rel="noreferrer">
                      Open in Discord <ArrowUpRight size={14} aria-hidden />
                    </a>
                  </Button>
                )}
              </header>
            </CardHeader>
            <CardContent>
              {loading && <EmptyDescription role="status" className="py-5">Loading messages…</EmptyDescription>}
              {error && (
                <Empty className="items-start px-0">
                  <EmptyDescription role="status">{error}</EmptyDescription>
                  <Button onClick={onRetry}>Retry</Button>
                </Empty>
              )}
              {thread && hasOlder && <Button className="mt-5" disabled={paging} onClick={onLoadOlder}>Load older messages</Button>}
              {!messages.length && !loading && !error && (
                <EmptyDescription role="status" className="py-5">
                  {status !== "Live" ? "Waiting for the live feed…"
                    : thread ? "No replies captured in this conversation yet."
                    : channelName ? `No messages posted directly in #${channelName} have been captured yet.`
                    : "No messages posted directly in watched channels have been captured yet."}
                </EmptyDescription>
              )}
              <ItemGroup asChild className="divide-y divide-border">
                <ol>
                  {messages.map(message => (
                    <MessageRow key={message.id} message={message}
                      channelLabel={showChannelLabels && message.channelId
                        ? channels.get(message.channelId)?.name ?? message.channelId
                        : undefined} />
                  ))}
                </ol>
              </ItemGroup>
              {!thread && hasOlder && <Button className="mb-5" disabled={paging} onClick={onLoadOlder}>Load older messages</Button>}
            </CardContent>
          </>
        )}
      </section>
    </Card>
  );
}
