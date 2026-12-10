import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardDescription } from "@/components/ui/card";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import type { Message } from "@/lib/feed";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function MessageRow({ message, channelLabel }: { message: Message; channelLabel: string | undefined }) {
  return (
    <Item asChild className="py-4">
      <li>
        <Badge aria-hidden className="grid size-8 shrink-0 place-items-center border-0 bg-muted p-0 text-accent">
          {message.authorUsername.slice(0, 2).toUpperCase()}
        </Badge>
        <ItemContent>
          <Item className="flex-wrap items-center gap-x-2 gap-y-1">
            <ItemTitle className="break-all">{message.authorUsername}</ItemTitle>
            {message.authorIsBot && <Badge>Bot</Badge>}
            {channelLabel && <ItemDescription className="break-all text-accent">#{channelLabel}</ItemDescription>}
            <CardDescription asChild className="text-xs">
              <time dateTime={message.createdAt}>{dateFormat.format(new Date(message.createdAt))}</time>
            </CardDescription>
          </Item>
          {message.content && (
            <CardDescription asChild className="whitespace-pre-wrap break-words text-foreground">
              <p>{message.content}</p>
            </CardDescription>
          )}
          {message.attachments.length > 0 && (
            <ItemGroup asChild className="mt-1 items-start">
              <ul>
                {message.attachments.map(attachment => (
                  <li key={attachment.id}>
                    <Button asChild variant="link" className="break-all p-0 text-left">
                      <a href={attachment.url} target="_blank" rel="noreferrer">{attachment.name}</a>
                    </Button>
                  </li>
                ))}
              </ul>
            </ItemGroup>
          )}
        </ItemContent>
      </li>
    </Item>
  );
}
