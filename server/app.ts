import { createServer } from 'node:http';
import { type RawData, type WebSocket, WebSocketServer } from 'ws';
import { type ClientMessage, CLOSE_REPLACED } from '../shared/protocol.ts';
import { type Connection, Lobby } from './lobby.ts';
import { staticFiles } from './static.ts';

const HEARTBEAT_MS = 25_000;
const SWEEP_MS = 5_000;

export function createApp(options: { webDir?: string; maxRooms?: number }) {
  const lobby = new Lobby(options.maxRooms);
  const serveStatic = options.webDir ? staticFiles(options.webDir) : null;

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true }));
    } else if ((req.method === 'GET' || req.method === 'HEAD') && serveStatic) {
      serveStatic(req, res);
    } else {
      res.writeHead(serveStatic ? 405 : 404).end();
    }
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 1024 });
  const alive = new WeakSet<WebSocket>();

  wss.on('connection', (ws) => {
    alive.add(ws);
    const conn: Connection = {
      send: (msg) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
      },
      replaced: () => ws.close(CLOSE_REPLACED, 'replaced'),
    };

    // Token bucket per connection. Entering a room costs more, so codes cannot be guessed in bulk.
    let budget = 40;
    let last = Date.now();
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => lobby.closed(conn));
    ws.on('message', (data: RawData, isBinary) => {
      alive.add(ws);
      const now = Date.now();
      budget = Math.min(40, budget + ((now - last) / 1000) * 15);
      last = now;
      if (isBinary) return;
      const msg = parse(data);
      if (!msg) return;
      const cost = msg.t === 'create' || msg.t === 'join' || msg.t === 'resume' ? 8 : 1;
      if (budget < cost) return conn.send({ t: 'error', code: 'slow-down' });
      budget -= cost;
      lobby.receive(conn, msg);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  const sweeper = setInterval(() => lobby.sweep(), SWEEP_MS);

  const close = () =>
    new Promise<void>((resolve) => {
      clearInterval(heartbeat);
      clearInterval(sweeper);
      for (const room of lobby.rooms.values()) room.dispose();
      for (const ws of wss.clients) ws.close(1012, 'restarting');
      wss.close();
      http.close(() => resolve());
      setTimeout(() => {
        for (const ws of wss.clients) ws.terminate();
        http.closeAllConnections();
      }, 1_000).unref();
    });

  return { http, lobby, close };
}

function parse(data: RawData): ClientMessage | null {
  try {
    const msg: unknown = JSON.parse(data.toString());
    return msg && typeof msg === 'object' && 't' in msg && typeof msg.t === 'string' ? (msg as ClientMessage) : null;
  } catch {
    return null;
  }
}
