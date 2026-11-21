import type { Failure } from './errors';

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface WorkerSink {
  send(data: string): void;
  close(): void;
}

export interface Socket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export interface DurableState {
  acceptWebSocket(socket: Socket): void;
  getWebSockets(): Socket[];
}

export interface RoomStub {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  RELAY_ROOM: { idFromName(name: string): unknown; get(id: unknown): RoomStub };
  ROOM_CODE?: string;
}

export type GenerateOutcome = { ok: true; image: string } | Failure;
export type StatusOutcome = { ok: true; online: number } | Failure;
