// Prompt Party relay: a Cloudflare Worker plus one Durable Object.
// Friend GPU workers connect outbound over WebSocket; the game calls POST /generate.
// All logic lives in core.ts; this file only wires sockets and HTTP to it.
import { RelayCore } from './core';

declare const WebSocketPair: new () => { 0: any; 1: any };

interface Env {
  RELAY: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  // Shared secret. Must equal PARTY_ROOM_CODE in the game's environment.
  ROOM_CODE?: string;
}

const ROUTES = new Set(['/worker', '/generate', '/status']);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!ROUTES.has(url.pathname)) return json({ error: 'not-found' }, 404);
    // Every route is served by the single relay instance, so all workers see all jobs.
    return env.RELAY.get(env.RELAY.idFromName('main')).fetch(request);
  },
};

export class Relay {
  private core: RelayCore;
  private nextId = 0;

  constructor(_state: unknown, env: Env) {
    this.core = new RelayCore(env.ROOM_CODE || '', {
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/worker') return this.acceptWorker(request, url);

    if (url.pathname === '/generate' && request.method === 'POST') {
      let body: unknown = null;
      try {
        body = await request.json();
      } catch {
        // core rejects a null body as bad-request
      }
      const result = await this.core.generate(body);
      if (result.ok === true) return json({ image: result.image });
      return json({ error: result.error }, result.status);
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      const status = this.core.status(url.searchParams.get('roomCode'));
      if (status.ok === true) return json({ online: status.online });
      return json({ error: status.error }, status.status);
    }

    return json({ error: 'not-found' }, 404);
  }

  private acceptWorker(request: Request, url: URL): Response {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected-websocket' }, 426);
    const room = url.searchParams.get('room');
    if (!this.core.checkRoom(room)) return json({ error: 'bad-room-code' }, 403);

    const id = `w${++this.nextId}`;
    const name = url.searchParams.get('name') ?? undefined;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.core.connect(room, id, {
      // A send on a socket that just died fails its job now, not at the 45 s timeout.
      send: (data: string) => {
        try {
          server.send(data);
        } catch {
          this.core.disconnect(id);
        }
      },
      close: () => {
        try {
          server.close(1000, 'stale');
        } catch {
          // already closed
        }
      },
    }, name);
    server.addEventListener('message', (event: { data: unknown }) => this.core.receive(id, String(event.data)));
    server.addEventListener('close', () => this.core.disconnect(id));
    server.addEventListener('error', () => this.core.disconnect(id));
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
}
