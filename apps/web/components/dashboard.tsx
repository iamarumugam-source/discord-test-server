"use client";

import { Card } from "@/components/ui/card";
import { ChannelList } from "@/components/dashboard/channel-list";
import { ConversationList } from "@/components/dashboard/conversation-list";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { MessagePanel } from "@/components/dashboard/message-panel";
import { useDashboardFeed } from "@/hooks/use-dashboard-feed";

export function Dashboard({ apiUrl }: { apiUrl: string }) {
  const feed = useDashboardFeed(apiUrl);

  return (
    <main className="mx-auto max-w-[1520px] px-4 py-6 sm:px-8 sm:py-9">
      <DashboardHeader status={feed.status} />
      <Card className="grid gap-0 overflow-hidden p-0 md:min-h-[75vh] md:grid-cols-[200px_240px_minmax(0,1fr)] xl:grid-cols-[230px_310px_minmax(0,1fr)]">
        <ChannelList channels={feed.channels} channelId={feed.channelId} onSelect={feed.chooseChannel} />
        <ConversationList
          channels={feed.channels}
          channelId={feed.channelId}
          activeChannel={feed.activeChannel}
          threads={feed.visibleThreads}
          selected={feed.selected}
          canShowChannelMessages={feed.hasChannelMessages || !feed.channelId}
          loading={feed.loadingThreads}
          error={feed.threadError}
          paging={feed.paging !== null}
          hasOlder={feed.threadCursor !== null}
          onSelect={id => { if (feed.selected !== id || feed.messageError) feed.select(id); }}
          onLoadOlder={() => void feed.loadOlder("threads")}
        />
        <MessagePanel
          channels={feed.channels}
          channel={feed.hasChannelMessages ? feed.activeChannel : undefined}
          thread={feed.activeThread}
          open={feed.messagePath !== null}
          showChannelLabels={feed.allChannelMessages}
          messages={feed.displayedMessages}
          loading={feed.loadingMessages}
          error={feed.messageError}
          status={feed.status}
          paging={feed.paging !== null}
          hasOlder={feed.messageCursor !== null}
          onRetry={() => feed.select(feed.selected)}
          onLoadOlder={() => void feed.loadOlder("messages")}
        />
      </Card>
    </main>
  );
}
