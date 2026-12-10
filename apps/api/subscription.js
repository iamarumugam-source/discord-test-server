import WebSocket, { WebSocketServer } from 'ws';

const maxCursor = 9223372036854775807n;

function send(socket, frame) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.terminate();
      reject(new Error('WebSocket send timed out'));
    }, 5000);
    socket.send(JSON.stringify(frame), error => {
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    });
  });
}

export async function streamEvents({ history, notifications, sendFrame, signal }, after) {
  if (BigInt(after) > BigInt(await history.currentCursor())) {
    if (!signal.aborted) await sendFrame({ type: 'reset' });
    return;
  }
  if (signal.aborted) return;
  await sendFrame({ type: 'ready' });

  let cursor = BigInt(after).toString();
  while (!signal.aborted) {
    const generation = notifications.generation;
    const liveRows = notifications.eventsAfter(cursor);
    const rows = liveRows.length ? liveRows : await history.eventsAfter(cursor);
    for (const row of rows) {
      if (signal.aborted) return;
      await sendFrame({ type: 'event', cursor: row.cursor, event: row.payload });
      cursor = row.cursor;
    }
    if (rows.length < 100) await notifications.wait(generation, signal);
  }
}

export function attachWebSockets(app, { history, notifications, origins }) {
  const server = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const alive = new WeakSet();

  const heartbeat = setInterval(() => {
    for (const socket of server.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (!alive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, 30000);
  heartbeat.unref();

  function upgrade(request, socket, head) {
    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    const after = url.searchParams.get('after') ?? '0';
    const origin = request.headers.origin;

    if (url.pathname !== '/v1/events') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    if ((origin !== undefined && !origins.has(origin))
        || !/^[0-9]{1,19}$/.test(after) || BigInt(after) > maxCursor) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }

    server.handleUpgrade(request, socket, head, connection => {
      const stop = new AbortController();
      alive.add(connection);
      connection.on('pong', () => alive.add(connection));
      connection.once('close', () => stop.abort());
      connection.on('error', () => connection.terminate());
      void streamEvents({
        history,
        notifications,
        sendFrame: frame => send(connection, frame),
        signal: stop.signal,
      }, after).then(() => {
        if (connection.readyState === WebSocket.OPEN) connection.close();
      }).catch(error => {
        if (stop.signal.aborted || connection.readyState !== WebSocket.OPEN) return;
        app.log.warn({ code: error.code ?? error.name }, 'WebSocket feed interrupted');
        connection.close(1013);
      });
    });
  }

  app.server.on('upgrade', upgrade);
  app.addHook('preClose', async () => {
    clearInterval(heartbeat);
    app.server.off('upgrade', upgrade);
    for (const socket of server.clients) socket.terminate();
    await new Promise(resolve => server.close(resolve));
  });
}
