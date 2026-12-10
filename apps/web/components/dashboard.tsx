"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Hash, Layers3, MessagesSquare, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { mergeRows, readPage, type Channel, type FeedFrame, type Message, type Thread } from "@/lib/feed";
import { cn } from "@/lib/utils";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const threadsPath = "/v1/threads";
type Status = "Connecting" | "Live" | "Reconnecting";

export function Dashboard({ apiUrl }: { apiUrl: string }) {
  const [catalog, setCatalog] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<Status>("Connecting");
  const [threadCursor, setThreadCursor] = useState<string | null>(null);
  const [messageCursor, setMessageCursor] = useState<string | null>(null);
  const [threadError, setThreadError] = useState("");
  const [messageError, setMessageError] = useState("");
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [paging, setPaging] = useState<"threads" | "messages" | null>(null);
  const [revision, reset] = useState(0);
  const [messageRevision, setMessageRevision] = useState(0);
  const selection = useRef<string | null>(null);
  const channelSelection = useRef<string | null>(null);
  const pageRequest = useRef<AbortController | null>(null);
  const channels = new Map(catalog.map(channel => [channel.id, channel]));
  for (const thread of threads) {
    if (!channels.get(thread.parentChannelId)?.name) {
      channels.set(thread.parentChannelId, thread.parentChannel ?? {
        id: thread.parentChannelId, guildId: thread.guildId, name: null, type: null,
      });
    }
  }
  const activeChannel = channelId ? channels.get(channelId) : undefined;
  const visibleThreads = channelId ? threads.filter(thread => thread.parentChannelId === channelId) : threads;
  const activeThread = visibleThreads.find(thread => thread.id === selected);
  const hasChannelMessages = activeChannel?.type === 0 || activeChannel?.type === 5;
  const allChannelMessages = !channelId && !selected;
  const messagePath = selected
    ? `${threadsPath}/${selected}/messages`
    : allChannelMessages ? "/v1/channels/messages"
    : hasChannelMessages ? `/v1/channels/${channelId}/messages` : null;
  const conversation = activeThread ?? (hasChannelMessages ? activeChannel : undefined);
  const displayedMessages = selected ? [...messages].reverse() : messages;

  function chooseChannel(id: string | null) {
    if (id === channelId && !threadError) return;
    channelSelection.current = id;
    select(null);
    setThreadCursor(null);
    setThreadError("");
    setLoadingThreads(true);
    setChannelId(id);
    reset(value => value + 1);
  }

  function select(id: string | null) {
    pageRequest.current?.abort();
    setPaging(null);
    selection.current = id;
    setMessages([]);
    setMessageError("");
    setMessageCursor(null);
    setLoadingMessages(true);
    setSelected(id);
    setMessageRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let cursor = "0";
    let delay = 500;

    function reconnect(callback: () => void) {
      setStatus("Reconnecting");
      retry = setTimeout(callback, delay);
      delay = Math.min(delay * 2, 8000);
    }

    function connect() {
      const url = new URL("/v1/events", apiUrl);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("after", cursor);
      socket = new WebSocket(url);
      socket.onmessage = ({ data }) => {
        const frame: FeedFrame = JSON.parse(data);
        if (frame.type === "reset") {
          select(null);
          pageRequest.current?.abort();
          setThreads([]);
          setLoadingThreads(true);
          setThreadCursor(null);
          reset(value => value + 1);
          return;
        }
        setStatus("Live");
        delay = 500;
        if (frame.type === "ready") return;
        if (BigInt(frame.cursor) <= BigInt(cursor)) return;
        cursor = frame.cursor;
        const event = frame.event;
        if (event.type === "channel.message.created") {
          setCatalog(current => current.some(channel => channel.id === event.channel.id && channel.name)
            ? current
            : [...current.filter(channel => channel.id !== event.channel.id), event.channel]);
          if (selection.current === null && (!channelSelection.current || channelSelection.current === event.message.channelId)) {
            setMessages(current => mergeRows(current, [event.message]));
          }
          return;
        }
        if (event.type === "thread.created" || event.type === "message.created") {
          setThreads(current => mergeRows(current, [event.thread]));
          if (event.type === "message.created" && selection.current === event.message.threadId) {
            setMessages(current => mergeRows(current, [event.message]));
          }
        }
      };
      socket.onclose = () => {
        if (!controller.signal.aborted) reconnect(connect);
      };
    }

    async function initialize() {
      try {
        const page = await readPage<Thread>(apiUrl, threadsPath, controller.signal, undefined, channelId ?? undefined);
        if (controller.signal.aborted) return;
        setThreads(current => mergeRows(current, page.items));
        setLoadingThreads(false);
        setThreadCursor(page.nextPageCursor);
        setThreadError("");
        cursor = page.streamCursor;
        connect();
      } catch {
        if (!controller.signal.aborted) {
          setThreadError("Thread history is unavailable. Retrying…");
          reconnect(initialize);
        }
      }
    }

    async function refreshChannels() {
      try {
        const response = await fetch(new URL("/v1/channels", apiUrl), {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) return;
        const { items }: { items: Channel[] } = await response.json();
        if (!controller.signal.aborted) setCatalog(items);
      } catch {
        // A later refresh or live event can supply channel metadata.
      }
    }

    setStatus("Connecting");
    void initialize();
    void refreshChannels();
    const refresh = setInterval(() => void refreshChannels(), 15000);
    return () => {
      controller.abort();
      pageRequest.current?.abort();
      clearTimeout(retry);
      clearInterval(refresh);
      if (socket) {
        socket.onmessage = null;
        socket.onclose = null;
        socket.close();
      }
    };
  }, [apiUrl, channelId, revision]);

  useEffect(() => {
    if (!messagePath || loadingThreads) return;
    const controller = new AbortController();
    const stillSelected = () => !controller.signal.aborted
      && selection.current === selected && channelSelection.current === channelId;
    readPage<Message>(apiUrl, messagePath, controller.signal)
      .then(page => {
        if (!stillSelected()) return;
        setMessages(current => mergeRows(page.items, current));
        setMessageCursor(page.nextPageCursor);
        setLoadingMessages(false);
      })
      .catch(() => {
        if (!stillSelected()) return;
        setMessageError("Message history is unavailable.");
        setLoadingMessages(false);
      });
    return () => controller.abort();
  }, [apiUrl, channelId, selected, messagePath, loadingThreads, messageRevision]);

  async function loadOlder(kind: "threads" | "messages") {
    if (paging) return;
    const before = kind === "threads" ? threadCursor : messageCursor;
    if (!before || (kind === "messages" && !messagePath)) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setPaging(kind);
    try {
      if (kind === "threads") {
        const page = await readPage<Thread>(apiUrl, threadsPath, controller.signal, before, channelId ?? undefined);
        if (controller.signal.aborted) return;
        setThreads(current => mergeRows(page.items, current));
        setThreadCursor(page.nextPageCursor);
        setThreadError("");
      } else if (messagePath) {
        const page = await readPage<Message>(apiUrl, messagePath, controller.signal, before);
        if (controller.signal.aborted) return;
        setMessages(current => mergeRows(page.items, current));
        setMessageCursor(page.nextPageCursor);
        setMessageError("");
      }
    } catch {
      if (!controller.signal.aborted) {
        (kind === "threads" ? setThreadError : setMessageError)("Could not load older history.");
      }
    } finally {
      if (!controller.signal.aborted) setPaging(null);
    }
  }

  return (
    <main className="mx-auto max-w-[1520px] px-4 py-6 sm:px-8 sm:py-9">
      <header className="mb-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent"><Radio size={20} aria-hidden /></span>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Discord Thread Feed</h1>
        </div>
        <Badge aria-live="polite" className={status === "Live" ? "text-emerald-300" : "text-muted-foreground"}>
          <span className="h-1.5 w-1.5 rounded-full bg-current" />{status}
        </Badge>
      </header>
      <div className="grid overflow-hidden rounded-2xl border border-border bg-[#17171f] md:min-h-[75vh] md:grid-cols-[200px_240px_minmax(0,1fr)] xl:grid-cols-[230px_310px_minmax(0,1fr)]">
        <nav aria-label="Channels" className="border-b border-border bg-background/70 md:border-b-0 md:border-r">
          <h2 className="px-4 pb-2 pt-5 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Channels</h2>
          <ul className="grid max-h-52 gap-1 overflow-auto p-2 md:max-h-[72vh]">
            <li>
              <Button onClick={() => chooseChannel(null)} aria-current={channelId === null}
                className={cn("w-full justify-start border-transparent", channelId === null && "bg-accent/15 text-accent")}>
                <Layers3 size={16} aria-hidden /> All channels
              </Button>
            </li>
            {[...channels.values()].map(channel => {
              const forum = channel.type === 15 || channel.type === 16;
              const Icon = forum ? BookOpen : Hash;
              return (
                <li key={channel.id}>
                  <Button onClick={() => chooseChannel(channel.id)} aria-current={channelId === channel.id}
                    className={cn("h-auto w-full justify-start border-transparent py-2 text-left", channelId === channel.id && "bg-accent/15 text-accent")}>
                    <Icon size={16} className="shrink-0" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate">{channel.name ?? channel.id}</span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {channel.type === 15 ? "Forum" : channel.type === 16 ? "Media" : channel.type === 0 ? "Text channel" : channel.type === 5 ? "Announcement" : "Channel"}
                      </span>
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </nav>
        <aside className="border-b border-border md:border-b-0 md:border-r">
          <header className="border-b border-border px-4 py-3.5">
            <h2 className="truncate text-sm font-semibold">{activeChannel?.name ?? (channelId || "All channels")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {activeChannel?.type === 15 || activeChannel?.type === 16 ? "Posts" : "Threads"}
            </p>
          </header>
          {threadError && <p role="status" className="px-4 py-4 text-sm text-muted-foreground">{threadError}</p>}
          {!visibleThreads.length && !threadError && (
            <p className="px-4 py-4 text-sm text-muted-foreground">
              {loadingThreads ? "Loading conversations…" : "No captured conversations yet."}
            </p>
          )}
          {(hasChannelMessages || !channelId) && (
            <Button aria-current={selected === null} onClick={() => {
              if (selected !== null || messageError) select(null);
            }} className={cn("mx-2 mt-2 justify-start border-transparent", selected === null && "bg-accent/15 text-accent")}>
              <Hash size={16} aria-hidden /> Channel messages
            </Button>
          )}
          <ul className="max-h-64 space-y-1 overflow-auto p-2 md:max-h-[66vh]">
            {visibleThreads.map(thread => (
              <li key={thread.id}>
                <Button aria-current={selected === thread.id}
                  className={cn("h-auto w-full justify-start border-transparent px-3 py-2.5 text-left", selected === thread.id && "bg-accent/15 text-accent")}
                  onClick={() => { if (selected !== thread.id || messageError) select(thread.id); }}>
                  <MessagesSquare size={16} className="shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate">{thread.name}</span>
                    {!channelId && <span className="block truncate text-xs font-normal text-muted-foreground">{channels.get(thread.parentChannelId)?.name ?? thread.parentChannelId}</span>}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
          {!loadingThreads && threadCursor && <Button className="m-3" disabled={paging !== null} onClick={() => void loadOlder("threads")}>Load older</Button>}
        </aside>
        <section aria-label="Thread messages" className="min-w-0">
          {messagePath ? (
            <>
              <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  {activeThread && <p className="truncate text-xs text-muted-foreground">{channels.get(activeThread.parentChannelId)?.name ?? activeThread.parentChannelId}</p>}
                  <h2 className="truncate font-semibold">{activeThread?.name ?? (conversation ? `#${conversation.name ?? conversation.id}` : "Channel messages")}</h2>
                </div>
                {conversation && <a className="shrink-0 text-sm text-accent hover:underline" href={`https://discord.com/channels/${conversation.guildId}/${conversation.id}`} target="_blank" rel="noreferrer"><span className="inline-flex items-center gap-1">Open in Discord <ArrowUpRight size={14} aria-hidden /></span></a>}
              </header>
              {loadingMessages && <p className="p-5 text-sm text-muted-foreground">Loading messages…</p>}
              {messageError && (
                <div className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
                  <p role="status">{messageError}</p>
                  <Button onClick={() => select(selected)}>Retry</Button>
                </div>
              )}
              {selected && messageCursor && <Button className="m-5 mb-0" disabled={paging !== null} onClick={() => void loadOlder("messages")}>Load older messages</Button>}
              {!messages.length && !loadingMessages && !messageError && (
                <p role="status" className="p-5 text-sm text-muted-foreground">
                  {status !== "Live" ? "Waiting for the live feed…"
                    : activeThread ? "No replies captured in this conversation yet."
                    : conversation ? `No messages posted directly in #${conversation.name ?? conversation.id} have been captured yet.`
                    : "No messages posted directly in watched channels have been captured yet."}
                </p>
              )}
              <ol className="divide-y divide-border px-5">
                {displayedMessages.map(message => (
                  <MessageRow key={message.id} message={message}
                    channelLabel={allChannelMessages && message.channelId
                      ? channels.get(message.channelId)?.name ?? message.channelId
                      : undefined} />
                ))}
              </ol>
              {!selected && messageCursor && <Button className="m-5 mt-0" disabled={paging !== null} onClick={() => void loadOlder("messages")}>Load older messages</Button>}
            </>
          ) : (
            <div className="flex min-h-72 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
              <MessagesSquare size={28} aria-hidden />
              <p className="text-sm">Select a channel, thread, or forum post to read its messages.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function MessageRow({ message, channelLabel }: { message: Message; channelLabel?: string }) {
  return (
    <li className="flex gap-3 py-4">
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-accent">{message.authorUsername.slice(0, 2).toUpperCase()}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="break-all text-sm font-semibold">{message.authorUsername}</span>
          {message.authorIsBot && <Badge>Bot</Badge>}
          {channelLabel && <span className="break-all text-xs text-accent">#{channelLabel}</span>}
          <time className="text-xs text-muted-foreground" dateTime={message.createdAt}>{dateFormat.format(new Date(message.createdAt))}</time>
        </div>
        {message.content && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.content}</p>}
        {message.attachments.length > 0 && (
          <ul className="mt-2 space-y-1">
            {message.attachments.map(attachment => (
              <li key={attachment.id}><a className="break-all text-sm text-accent hover:underline" href={attachment.url} target="_blank" rel="noreferrer">{attachment.name}</a></li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
