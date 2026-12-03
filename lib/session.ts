import type { GameMode } from './types';

export interface RoomSession {
  code: string;
  name: string;
  role: 'host' | 'player';
  mode: GameMode;
  // When this session was saved (ms since epoch). Sessions without a
  // timestamp are treated as stale: their age cannot be verified.
  savedAt?: number;
}
const ROOM_KEY = 'pp_room';
const ENGINE_KEY = 'pp_engine';
const MODES: GameMode[] = ['copy', 'draw', 'sabotage', 'impostor', 'guest'];
// Auto-recovery is only for a recent accidental refresh, not a return hours
// later to a room that has long since closed.
const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

// Keep recovery scoped to this tab; another tab can still join as another player.
export function readRoomSession(): RoomSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(ROOM_KEY) || 'null');
    if (!value || !/^[A-Z]{4}$/.test(value.code) || typeof value.name !== 'string') return null;
    if (!['host', 'player'].includes(value.role)) return null;
    if (!MODES.includes(value.mode)) return null;
    if (typeof value.savedAt !== 'number' || Date.now() - value.savedAt > SESSION_MAX_AGE_MS) return null;
    return value;
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  return null;
}
export function saveRoomSession(room: RoomSession) {
  try {
    // Callers only save after join/create has succeeded: saving a failed
    // join would make the next load auto-retry a room that refused us.
    sessionStorage.setItem(ROOM_KEY, JSON.stringify({ ...room, savedAt: room.savedAt ?? Date.now() }));
  } catch {
    /* Play without persistence if storage is unavailable. */
  }
}
export function saveCheckpoint(checkpoint: string): boolean {
  try {
    sessionStorage.setItem(ENGINE_KEY, checkpoint);
    return true;
  } catch {
    /* Browsers can disable storage; keep the current game playable. */
    return false;
  }
}
export function readCheckpoint(): string | null {
  try {
    return sessionStorage.getItem(ENGINE_KEY);
  } catch {
    return null;
  }
}
export function clearRoomSession() {
  try {
    // Draft keys are now scoped by game epoch (pp_draft_<epoch>_<code>_...),
    // so sweep every pp_draft_ key instead of only the unscoped prefix.
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('pp_draft_') || key.startsWith('pp_game_')) sessionStorage.removeItem(key);
    }
    sessionStorage.removeItem(ROOM_KEY);
    sessionStorage.removeItem(ENGINE_KEY);
  } catch {
    /* Already cleared. */
  }
}
