'use client';
import { useEffect, useState } from 'react';

const PREFIX = 'pp_draft_';
const EPOCH_PREFIX = 'pp_game_';

// A per-tab "game epoch" scoped to a room code. It starts at 1 and is bumped
// on Play Again (Final) and on entering the lobby, so drafts from a previous
// game in the same room code are never read back as if they belonged to the
// new game. Drafts live in sessionStorage, which is per-tab, so a per-tab
// epoch stays consistent with the drafts it scopes.
// When no explicit gameId is passed, the epoch is derived from the room code
// at the front of the draft key (`<CODE>_<round>_...`), so call sites only
// ever import useRoomDraft itself. Call sites that have the game state pass
// `s.gameId` (the engine's per-game id, regenerated on reset) explicitly,
// which is the preferred scoping; the epoch fallback covers any key used
// without one.
export function gameEpoch(code: string): string {
  try {
    return sessionStorage.getItem(`${EPOCH_PREFIX}${code}`) || '1';
  } catch {
    return '1';
  }
}

export function bumpGameEpoch(code: string): string {
  try {
    const next = String((Number(sessionStorage.getItem(`${EPOCH_PREFIX}${code}`) || '1') || 1) + 1);
    sessionStorage.setItem(`${EPOCH_PREFIX}${code}`, next);
    return next;
  } catch {
    return '1';
  }
}

export function draftStorageKey(key: string, gameId?: string): string {
  return `${PREFIX}${gameId ? `${gameId}_` : ''}${key}`;
}

// Full storage key for a draft key, with the same auto-derived epoch the
// hook itself uses. Needed by Draw, which writes the sketch to storage
// synchronously on pagehide (a setState there might never flush).
export function draftKeyFor(key: string): string {
  const code = key.split('_')[0];
  return draftStorageKey(key, /^[A-Z]{4}$/.test(code) ? gameEpoch(code) : undefined);
}

// Remove every stored draft (all scopes/epochs). Drafts are per-tab and a tab
// is in one room at a time, so sweeping all of them on Play Again / lobby
// entry / leave cannot drop another game's live draft.
export function clearDraftsForRoom(_code?: string) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    /* The game remains usable without draft storage. */
  }
}

export function useRoomDraft(key: string, gameId?: string) {
  // No explicit game id: scope by the per-tab epoch for the room code at the
  // front of the key (all draft keys start with `<CODE>_<round>_...`).
  const code = key.split('_')[0];
  const epoch = gameId ?? (/^[A-Z]{4}$/.test(code) ? gameEpoch(code) : undefined);
  const storageKey = draftStorageKey(key, epoch);
  const [value, setValue] = useState(() => {
    try {
      return typeof window === 'undefined' ? '' : sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, value);
    } catch {
      /* The game remains usable without draft storage. */
    }
  }, [storageKey, value]);
  const clear = () => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Already cleared. */
    }
    setValue('');
  };
  return [value, setValue, clear] as const;
}
