import type { GameMode } from './types';

export interface RoomSession {
  code: string;
  name: string;
  role: 'host' | 'player';
  mode: GameMode;
}
const ROOM_KEY = 'pp_room';
const ENGINE_KEY = 'pp_engine';

// Keep recovery scoped to this tab; another tab can still join as another player.
export function readRoomSession(): RoomSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(ROOM_KEY) || 'null');
    if (value && /^[A-Z]{4}$/.test(value.code) && typeof value.name === 'string' && ['host', 'player'].includes(value.role)) return value;
  } catch { /* Storage may be unavailable in private browsing. */ }
  return null;
}
export function saveRoomSession(room: RoomSession) {
  try { sessionStorage.setItem(ROOM_KEY, JSON.stringify(room)); } catch { /* Play without persistence if storage is unavailable. */ }
}
export function saveCheckpoint(checkpoint: string) {
  try { sessionStorage.setItem(ENGINE_KEY, checkpoint); } catch { /* Browsers can disable storage; keep the current game playable. */ }
}
export function readCheckpoint(): string | null {
  try { return sessionStorage.getItem(ENGINE_KEY); } catch { return null; }
}
export function clearRoomSession() {
  try {
    const room = readRoomSession();
    if (room) for (const key of Object.keys(sessionStorage)) if (key.startsWith(`pp_draft_${room.code}_`)) sessionStorage.removeItem(key);
    sessionStorage.removeItem(ROOM_KEY);
    sessionStorage.removeItem(ENGINE_KEY);
  } catch { /* Already cleared. */ }
}
