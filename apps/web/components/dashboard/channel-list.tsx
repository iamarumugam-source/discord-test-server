import { BookOpen, Hash, Layers3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import type { Channel } from "@/lib/feed";
import { cn } from "@/lib/utils";

const labels: Readonly<Partial<Record<number, string>>> = {
  0: "Text channel",
  5: "Announcement",
  15: "Forum",
  16: "Media",
};

type ChannelListProps = {
  channels: ReadonlyMap<string, Channel>;
  channelId: string | null;
  onSelect: (id: string | null) => void;
};

export function ChannelList({ channels, channelId, onSelect }: ChannelListProps) {
  return (
    <Card asChild className="rounded-none border-0 border-b bg-background/70 md:border-b-0 md:border-r">
      <nav aria-label="Channels">
        <CardHeader className="px-4 pb-2 pt-5">
          <CardTitle asChild className="text-xs uppercase tracking-widest text-muted-foreground">
            <h2>Channels</h2>
          </CardTitle>
        </CardHeader>
        <ItemGroup asChild className="max-h-52 gap-1 overflow-auto p-2 md:max-h-[72vh]">
          <ul>
            <li>
              <Button variant="ghost" onClick={() => onSelect(null)} aria-current={channelId === null}
                className={cn("w-full justify-start", channelId === null && "bg-accent/15 text-accent")}>
                <Layers3 size={16} aria-hidden /> All channels
              </Button>
            </li>
            {[...channels.values()].map(channel => {
              const Icon = channel.type === 15 || channel.type === 16 ? BookOpen : Hash;
              const selected = channelId === channel.id;
              return (
                <li key={channel.id}>
                  <Button variant="ghost" onClick={() => onSelect(channel.id)} aria-current={selected}
                    className={cn("w-full justify-start py-2 text-left", selected && "bg-accent/15 text-accent")}>
                    <Icon size={16} className="shrink-0" aria-hidden />
                    <ItemTitle className="min-w-0">
                      <ItemTitle className="truncate">{channel.name ?? channel.id}</ItemTitle>
                      <ItemDescription>{channel.type === null ? "Channel" : labels[channel.type] ?? "Channel"}</ItemDescription>
                    </ItemTitle>
                  </Button>
                </li>
              );
            })}
          </ul>
        </ItemGroup>
      </nav>
    </Card>
  );
}
