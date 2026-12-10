"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mergeRows, readPage, type Channel, type FeedFrame, type Message, type Thread } from "@/lib/feed";

const threadsPath = "/v1/threads";
export type FeedStatus = "Connecting" | "Live" | "Reconnecting";

export function useDashboardFeed(apiUrl: string) {
  const [catalog, setCatalog] = useState<Channel[]>([]);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<FeedStatus>("Connecting");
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

  const select = useCallback((id: string | null) => {
    pageRequest.current?.abort();
    setPaging(null);
    selection.current = id;
    setMessages([]);
    setMessageError("");
    setMessageCursor(null);
    setLoadingMessages(true);
    setSelected(id);
    setMessageRevision(value => value + 1);
  }, []);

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
  }, [apiUrl, channelId, revision, select]);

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

  return {
    channels, channelId, activeChannel, visibleThreads, activeThread, selected,
    hasChannelMessages, allChannelMessages, messagePath, displayedMessages, status,
    loadingThreads, loadingMessages, threadError, messageError, threadCursor, messageCursor,
    paging, chooseChannel, select, loadOlder,
  };
}
