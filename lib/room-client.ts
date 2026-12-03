import type { Credentials, Snapshot } from './room-protocol';

export class RoomRequestError extends Error {
  constructor(readonly status: number, error: string) { super(error); }
}

export function roomHeaders(c: Credentials) {
  return { authorization: `Bearer ${c.token}`, 'x-party-player': c.id };
}

export async function roomRequest<T>(c: Credentials, action?: object, params = '', signal?: AbortSignal): Promise<T> {
  const response = await fetch(action ? '/api/room' : `/api/room?code=${c.code}${params}`, {
    method: action ? 'POST' : 'GET',
    headers: { ...roomHeaders(c), ...(action ? { 'content-type': 'application/json' } : {}) },
    body: action ? JSON.stringify({ ...action, code: c.code }) : undefined,
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000),
  });
  const result = await response.json();
  if (!response.ok) throw new RoomRequestError(response.status, result.error || 'Could not reach the game server.');
  return result;
}

export const readRoom = (c: Credentials, after: number, signal: AbortSignal) => roomRequest<Snapshot>(c, undefined, `&after=${after}`, signal);

export async function waitForReplay(c: Credentials, rev: number, signal: AbortSignal) {
  const response = await fetch(`/api/room?code=${c.code}&wake=1&rev=${rev}`, {
    headers: roomHeaders(c), cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(57_000)]),
  });
  if (!response.ok || !response.body) throw new RoomRequestError(response.status, 'Could not wait for the next game.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let data = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return false;
      data = (data + decoder.decode(chunk.value, { stream: true })).slice(-256);
      if (data.includes('data: changed')) return true;
    }
  } finally { void reader.cancel().catch(() => {}); }
}
