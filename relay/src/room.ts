import { json } from './http';
import { RelayCore } from './relay-core';
import type { Clock, DurableState, Env, Socket, WorkerSink } from './types';

declare const WebSocketPair: new () => Record<0 | 1, Socket>;

interface Attachment {
  id: string;
  lastSeen: number;
  name?: string;
}

const clock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const sinkFor = (socket: Socket): WorkerSink => ({
  send: (data) => socket.send(data),
  close: () => socket.close(1000, 'stale'),
});

export class RelayRoom {
  private readonly core: RelayCore;

  // Hibernation drops in-memory state, but sockets and their attachments survive it,
  // so the worker registry is rebuilt from them on every wake-up.
  constructor(
    private readonly state: DurableState,
    env: Env,
  ) {
    this.core = new RelayCore(env.ROOM_CODE ?? '', clock);
    for (const socket of state.getWebSockets()) {
      const attachment = this.attachmentOf(socket);
      if (attachment) this.core.register(attachment.id, sinkFor(socket), attachment.lastSeen, attachment.name);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/worker') return this.acceptWorker(request, url);
    if (request.method === 'POST' && url.pathname === '/generate') return this.generate(request);
    if (request.method === 'GET' && url.pathname === '/status') return this.status(url);
    return json({ error: 'not-found' }, 404);
  }

  webSocketMessage(socket: Socket, message: string | ArrayBuffer): void {
    const attachment = this.attachmentOf(socket);
    if (!attachment) return;
    socket.serializeAttachment({ ...attachment, lastSeen: Date.now() } satisfies Attachment);
    this.core.receive(attachment.id, typeof message === 'string' ? message : '');
  }

  webSocketClose(socket: Socket): void {
    this.drop(socket);
  }

  webSocketError(socket: Socket): void {
    this.drop(socket);
  }

  private acceptWorker(request: Request, url: URL): Response {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected-websocket' }, 426);
    const room = url.searchParams.get('room');
    if (!this.core.checkRoom(room)) return json({ error: 'bad-room-code' }, 403);

    const id = crypto.randomUUID();
    const now = Date.now();
    const name = url.searchParams.get('name') ?? undefined;
    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id, lastSeen: now, name } satisfies Attachment);
    this.core.register(id, sinkFor(server), now, name);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  private async generate(request: Request): Promise<Response> {
    const body: unknown = await request.json().catch(() => null);
    const outcome = await this.core.generate(body);
    if (outcome.ok === true) return json({ image: outcome.image });
    return json({ error: outcome.error }, outcome.status);
  }

  private status(url: URL): Response {
    const outcome = this.core.status(url.searchParams.get('roomCode'));
    if (outcome.ok === true) return json({ online: outcome.online });
    return json({ error: outcome.error }, outcome.status);
  }

  // Closing from our side completes the close handshake the runtime started.
  private drop(socket: Socket): void {
    const attachment = this.attachmentOf(socket);
    if (attachment) this.core.disconnect(attachment.id);
    try {
      socket.close();
    } catch {
      // Already closed: the registry entry was dropped above.
    }
  }

  private attachmentOf(socket: Socket): Attachment | null {
    return (socket.deserializeAttachment() as Attachment | null) ?? null;
  }
}
