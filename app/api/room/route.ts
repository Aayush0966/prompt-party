import { changeRoom, createRoom, getRoom, imageKey, redis, redisConfig, RoomError, ROOM_TTL, topic, type Room } from '@/lib/room-store';
import type { ActionRecord, GuestAction, HostMessage, Snapshot } from '@/lib/room-protocol';
import type { GameState } from '@/lib/types';
import { MAX_NAME_LENGTH } from '@/lib/util';

export const runtime = 'nodejs';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
const respond = (value: unknown, status = 200) => Response.json(value, { status, headers });
const roomCode = /^[A-Z]{4}$/;
const playerId = /^[A-Za-z0-9_-]{5,64}$/;
const secret = /^[0-9a-f]{64}$/;
const assetId = /^[A-Za-z0-9_-]{1,80}$/;
const phases = new Set(['lobby','write','generating','discuss','vote','guess','reveal','scores','final']);
const MAX_ACTIONS = 72;
const MAX_PLAYERS = 8;
const SKETCH = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const IMAGE = /^data:image\/(?:jpeg|png|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

function actor(request: Request, code: string) {
  const id = request.headers.get('x-party-player') || '';
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  if (!roomCode.test(code) || !playerId.test(id) || !secret.test(token) || ['__proto__','constructor','prototype'].includes(id)) throw new RoomError(400, 'Invalid room or player.');
  return { id, token };
}

function memberOf(room: Room, id: string, token: string) {
  const member = Object.hasOwn(room.members,id) ? room.members[id] : undefined;
  if (!member || member.left || member.token !== token) throw new RoomError(403, 'That room session is no longer valid.');
  return member;
}
function snapshot(room: Room, id: string, after = 0): Snapshot {
  return {
    state: room.state,
    deadline: room.deadline,
    notes: Object.hasOwn(room.notes,id) ? room.notes[id] : [],
    actions: id === room.host ? room.actions.filter(a => a.n > after) : undefined,
  };
}
function failure(error: unknown) {
  if (error instanceof RoomError) return respond({ error: error.message }, error.status);
  return respond({ error: 'Could not reach the game server. Try again.' }, 503);
}

async function wakeStream(request: Request, code: string, room: Room, id: string, token: string, rev: number): Promise<Response> {
  // Final screens never poll. Subscribe only here; subscribe first, then
  // recheck the revision once so a replay cannot fall in the connection gap.
  const conf = redisConfig()!;
  const timeout = AbortSignal.timeout(50_000);
  const signal = AbortSignal.any([request.signal, timeout]);
  const subscribed = await fetch(`${conf.url}/subscribe/${encodeURIComponent(topic(code))}`, {
    method: 'POST', headers: { authorization: `Bearer ${conf.token}`, accept: 'text/event-stream' },
    signal, cache: 'no-store',
  });
  if (!subscribed.ok || !subscribed.body) throw new RoomError(503, 'Could not wait for the next game.');
  const latest = await getRoom(code, true);
  const sameRoom = latest?.nonce === room.nonce && latest.members[id]?.token === token;
  const streamHeaders = { ...headers, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' };
  if (!sameRoom || !latest.state || latest.state.rev !== rev) {
    await subscribed.body.cancel().catch(() => {});
    return new Response('data: changed\n\n', { headers: streamHeaders });
  }
  const reader = subscribed.body.getReader();
  const decoder = new TextDecoder();
  const encode = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        let pending = '';
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            pending = (pending + decoder.decode(value, { stream: true })).slice(-1024);
            if (/data:\s*message,[^\r\n]+,changed\b/.test(pending) || /"message"[^\r\n]+\bchanged\b/.test(pending)) {
              controller.enqueue(encode.encode('data: changed\n\n'));
              break;
            }
          }
        } catch { /* Timeout or tab closed. */ }
        finally {
          void reader.cancel().catch(() => {});
          try { controller.close(); } catch { /* Already closed. */ }
        }
      })();
    },
    cancel() { return reader.cancel(); },
  });
  return new Response(stream, { headers: streamHeaders });
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get('code') || '';
    if (!code) return respond({ configured: !!redisConfig() });
    const { id, token } = actor(request, code);
    const room = await getRoom(code);
    if (!room) throw new RoomError(404, `No room "${code}" found. Check the code and try again.`);
    memberOf(room, id, token);
    if (url.searchParams.has('wake')) return await wakeStream(request,code,room,id,token,Number(url.searchParams.get('rev')));
    const ids = url.searchParams.get('images');
    if (ids) {
      const list = [...new Set(ids.split(','))].slice(0, 8);
      if (list.some(value => !assetId.test(value))) throw new RoomError(400, 'Invalid image.');
      // Image keys are random engine IDs and accessible only to, and written
      // only by, members of this room. Redis gets a single batched read.
      const values = await redis<(string|null)[]>('MGET', ...list.map(value => imageKey(code,room.nonce,value)));
      return respond({ images: Object.fromEntries(list.flatMap((item, i) => values[i] ? [[item, values[i]]] : [])) });
    }
    return respond(snapshot(room, id, Math.max(0, Number(url.searchParams.get('after')) || 0)));
  } catch (error) { return failure(error); }
}

const safeText = (value: unknown, length: number) => typeof value === 'string' ? value.slice(0, length) : '';
function guestAction(input: Record<string, unknown>, id: string): GuestAction {
  const t = input?.t;
  switch (t) {
    case 'prompt': case 'draft': case 'chat': case 'guess-text':
      return { t, id, text: safeText(input.text, t === 'chat' ? 200 : 500), at: typeof input.at === 'number' ? input.at : undefined };
    case 'pick': return { t, id, term: safeText(input.term, 150) };
    case 'vote': return { t, id, target: safeText(input.target, 100) };
    case 'guess':
      return { t, id, imgId: safeText(input.imgId, 100), target: safeText(input.target, 100), at: typeof input.at === 'number' ? input.at : undefined };
    case 'sketch': {
      const image = safeText(input.image, 150_001);
      if (image.length > 150_000 || !SKETCH.test(image)) throw new RoomError(400, 'Invalid sketch.');
      return { t, id, image };
    }
    default: throw new RoomError(400, 'Invalid room action.');
  }
}
function append(room: Room, key: string, action: GuestAction, clock?: ActionRecord['clock']) {
  if (room.recent.includes(key)) return false;
  if (room.actions.length >= MAX_ACTIONS) throw new RoomError(503, 'Room is busy. Try again.');
  if (action.t === 'draft') {
    room.actions = room.actions.filter(item => item.action.t !== 'draft' || item.action.id !== action.id);
  }
  room.actions.push({ n: ++room.next, key, action, clock });
  room.recent.push(key);
  if (room.recent.length > 192) room.recent.shift();
  return true;
}

export async function POST(request: Request) {
  try {
    if (!redisConfig()) throw new RoomError(503, 'This party is offline right now — try again in a bit.');
    if (Number(request.headers.get('content-length')) > 420_000) throw new RoomError(413, 'Request is too large.');
    const raw = await request.text();
    if (raw.length > 420_000) throw new RoomError(413, 'Request is too large.');
    let b;
    try { b = JSON.parse(raw); } catch { throw new RoomError(400, 'Invalid room request.'); }
    if (!b || typeof b.code !== 'string') throw new RoomError(400, 'Invalid room request.');
    const code = b.code;
    const { id, token } = actor(request, code);
    if (b.op === 'create') {
      const ok = await createRoom(code,id,token,safeText(b.name,MAX_NAME_LENGTH));
      if (!ok) throw new RoomError(409, 'Room code is already in use.');
      return respond({ ok });
    }
    if (b.op === 'image') {
      const room = await getRoom(code);
      if (!room) throw new RoomError(404, 'Room closed.');
      memberOf(room,id,token);
      if (id !== room.host) throw new RoomError(403, 'Host only.');
      if (typeof b.imgId !== 'string' || !assetId.test(b.imgId) || typeof b.data !== 'string' || b.data.length > 350_000 || !IMAGE.test(b.data)) throw new RoomError(400, 'Invalid image.');
      await redis('SET', imageKey(code,room.nonce,b.imgId), b.data, 'EX', ROOM_TTL, 'NX');
      return respond({ ok: true });
    }
    // A returning player does not write if their seat still exists. This is
    // safe even during a phase transition; fresh registration uses the lock.
    if (b.op === 'join') {
      const room = await getRoom(code);
      if (!room) throw new RoomError(404, `No room "${code}" found. Check the code and try again.`);
      const old = Object.hasOwn(room.members,id) ? room.members[id] : undefined;
      if (old && !old.left) {
        memberOf(room,id,token);
        return respond(snapshot(room,id));
      }
    }
    return respond(await changeRoom<Snapshot | { ok: boolean }>(code, room => {
      const ok = { ok: true };
      if (b.op === 'join') {
        const old = Object.hasOwn(room.members,id) ? room.members[id] : undefined;
        if (old && old.token !== token) throw new RoomError(403, 'That room session is no longer valid.');
        if (old && !old.left) return { value: snapshot(room,id), changed:false };
        const wasPlayer = room.state?.players.some(p => p.id === id);
        if (!wasPlayer && room.state && room.state.phase !== 'lobby') throw new RoomError(409, 'That game already started. Ask for a new room.');
        if (!wasPlayer && Object.values(room.members).filter(member => !member.left && (member === room.members[room.host] || Date.now() - member.joinedAt < 30_000 || room.state?.players.some(p => room.members[p.id] === member))).length >= MAX_PLAYERS) throw new RoomError(409, 'That room is full (8 players).');
        // Prune users whose join timed out before the host saw it.
        for (const [pid,m] of Object.entries(room.members)) {
          if (pid !== room.host && !room.state?.players.some(p => p.id === pid) && (m.left || Date.now() - m.joinedAt > 30_000)) {
            delete room.members[pid]; delete room.notes[pid];
            room.actions = room.actions.filter(item => item.action.id !== pid);
          }
        }
        const name = safeText(b.name,MAX_NAME_LENGTH);
        room.members[id] = { token, name, joinedAt: Date.now() };
        delete room.notes[id];
        append(room,`join:${id}:${room.next}`,{ t: 'hello', id, name });
        return { value: snapshot(room,id) };
      }
      const member = memberOf(room,id,token);
      const isHost = id === room.host;
      if (b.op === 'leave') {
        if (isHost) return { value: ok, remove: true, wake: true };
        member.left = true;
        room.actions = room.actions.filter(item => item.action.id !== id);
        append(room,`leave:${id}:${room.next}`,{ t: 'leave', id });
        return { value: ok };
      }
      if (b.op === 'publish') {
        if (!isHost) throw new RoomError(403, 'Host only.');
        const state = b.state as GameState | null | undefined;
        if (state && (state.code !== code || state.hostId !== id || !phases.has(state.phase) || !Number.isSafeInteger(state.rev) ||
            !Array.isArray(state.players) || state.players.length > MAX_PLAYERS || JSON.stringify(state).length > 175_000)) throw new RoomError(400, 'Invalid room state.');
        if (state && room.state && state.rev < room.state.rev) return { value: ok, changed:false };
        if (state && room.state && state.rev === room.state.rev) {
          if (JSON.stringify(state) !== JSON.stringify(room.state)) throw new RoomError(409, 'A newer host state already exists.');
          // The first attempt already published and acknowledged the batch.
          return { value: ok, changed:false };
        }
        const previousPhase = room.state?.phase;
        if (state) {
          if (room.state?.gameId !== state.gameId || room.state?.round !== state.round) room.notes = {};
          room.state = state;
          room.deadline = typeof b.deadline === 'number' && Number.isFinite(b.deadline) ? b.deadline : 0;
        }
        if (Number.isSafeInteger(b.ack) && b.ack >= 0 && b.ack <= room.next) room.actions = room.actions.filter(a => a.n > b.ack);
        if (Array.isArray(b.notes)) for (const msg of b.notes.slice(0,40) as HostMessage[]) {
          if (!msg || !Object.hasOwn(room.members,msg.to) || !['private','mine','close','reject'].includes(msg.t) || JSON.stringify(msg).length > 4_000) continue;
          const old = room.notes[msg.to] ?? [];
          const next = old.filter(note => note.t !== msg.t || (note.t === 'mine' && msg.t === 'mine' && note.id !== msg.id));
          room.notes[msg.to] = [...next.slice(-15), msg];
        }
        return { value: ok, wake: !!state && previousPhase === 'final' };
      }
      if (b.op === 'action') {
        if (isHost || room.state?.phase === 'final') throw new RoomError(409, 'This game is over.');
        if (typeof b.key !== 'string' || !assetId.test(b.key)) throw new RoomError(400, 'Invalid action ID.');
        const action = guestAction(b.action,id);
        const clock = b.clock as ActionRecord['clock'];
        if (!clock || !room.state || clock.gameId !== room.state.gameId || clock.round !== room.state.round ||
          clock.phase !== room.state.phase || clock.current !== room.state.current) return { value: ok, changed:false };
        return { value: ok, changed: append(room,`${id}:${b.key}`,action,clock) };
      }
      throw new RoomError(400, 'Invalid room action.');
    }));
  } catch (error) { return failure(error); }
}
