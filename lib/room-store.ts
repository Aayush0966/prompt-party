import { randomUUID } from 'node:crypto';
import type { GameState } from './types';
import type { ActionRecord, HostMessage } from './room-protocol';

export const ROOM_TTL = 3 * 60 * 60;
export const roomKey = (code: string) => `pp:room:${code}`;
export const imageKey = (code: string, nonce: string, id: string) => `pp:image:${code}:${nonce}:${id}`;
export const topic = (code: string) => `pp:replay:${code}`;
export function redisConfig() {
  for (const [url, token] of [
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
  ]) {
    if (url?.trim() && token?.trim()) return { url: url.trim().replace(/\/+$/, ''), token: token.trim() };
  }
  return null;
}
export async function redis<T>(...command: (string | number)[]): Promise<T> {
  const conf = redisConfig();
  if (!conf) throw new Error('Redis credentials are missing.');
  const res = await fetch(conf.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${conf.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const { error, result } = await res.json();
  if (error) throw new Error('Redis command failed.');
  return result;
}

export interface Member {
  token: string;
  name: string;
  joinedAt: number;
  left?: boolean;
}
export interface Room {
  code: string;
  nonce: string;
  host: string;
  members: Record<string, Member>;
  state: GameState | null;
  deadline: number;
  next: number;
  actions: ActionRecord[];
  recent: string[];
  notes: Record<string, HostMessage[]>;
}
export async function createRoom(code: string, host: string, token: string, name: string) {
  const room: Room = {
    code, nonce: randomUUID(), host, members: { [host]: { token, name, joinedAt: Date.now() } },
    state: null, deadline: 0, next: 0, actions: [], recent: [], notes: {},
  };
  return (await redis('SET', roomKey(code), JSON.stringify(room), 'NX', 'EX', ROOM_TTL)) === 'OK';
}
const reads = new Map<string, Promise<Room | null>>();
export async function getRoom(code: string, fresh = false): Promise<Room | null> {
  const load = async () => {
    const raw = await redis<string | null>('GET', roomKey(code));
    return raw ? JSON.parse(raw) as Room : null;
  };
  if (fresh) return load();
  const prior = reads.get(code);
  if (prior) return prior;
  const pending = load();
  reads.set(code, pending);
  try { return await pending; }
  finally { if (reads.get(code) === pending) reads.delete(code); }
}

const UNLOCK = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0";
const COMMIT = `
if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==0 then return 0 end
if ARGV[2]=='' then redis.call('DEL',KEYS[2])
else redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[3]) end
if ARGV[4]~='' then redis.call('PUBLISH',KEYS[3],ARGV[4]) end
redis.call('DEL',KEYS[1])
return 1`;

export class RoomError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

// Every read-modify-write loads fresh state under its room lease. Commit and
// unlock each check ownership in Redis; an expired lease cannot overwrite a
// newer writer or release a newer lease.
export async function changeRoom<T>(code: string, fn: (room: Room) => { value: T; changed?: boolean; remove?: boolean; wake?: boolean }) {
  const lock = `pp:lock:${code}`;
  const owner = randomUUID();
  let acquired = false;
  for (let attempt = 0; attempt < 9 && !acquired; attempt++) {
    acquired = (await redis('SET', lock, owner, 'NX', 'PX', 9000)) === 'OK';
    if (!acquired) await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 90));
  }
  if (!acquired) throw new RoomError(503, 'Room is busy. Try again.');
  let written = false;
  try {
    const room = await getRoom(code, true);
    if (!room) throw new RoomError(404, `No room "${code}" found. Check the code and try again.`);
    const { value, changed = true, remove, wake } = fn(room);
    if (!changed) return value;
    written = (await redis('EVAL', COMMIT, 3, lock, roomKey(code), topic(code), owner,
      remove ? '' : JSON.stringify(room), ROOM_TTL, wake ? 'changed' : '')) === 1;
    reads.delete(code);
    if (!written) throw new RoomError(503, 'Room is busy. Try again.');
    return value;
  } finally {
    if (!written) await redis('EVAL', UNLOCK, 1, lock, owner).catch(() => {});
  }
}
