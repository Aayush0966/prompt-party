import type { Album } from './types';
import { shuffle, uid } from './util';

const MAX_DEAL_ATTEMPTS = 50;

export function createAlbums(playerIds: string[]): Album[] {
  return playerIds.map((originId) => ({
    id: `a${uid()}${uid()}`,
    originId,
    steps: [],
    touchedBy: [originId],
    done: false,
  }));
}

export function dealAlbums(albums: Album[], onlineIds: string[]): Map<string, string> {
  for (const album of albums) {
    if (!album.done && !onlineIds.some((id) => !album.touchedBy.includes(id))) {
      album.done = true;
    }
  }

  const active = albums.filter((a) => !a.done);
  if (!active.length || !onlineIds.length) return new Map();

  let best = new Map<string, string>();
  for (let attempt = 0; attempt < MAX_DEAL_ATTEMPTS; attempt++) {
    const order = shuffle(active);
    const taken = new Set<string>();
    const assignment = new Map<string, string>();

    for (const album of order) {
      const candidates = shuffle(onlineIds.filter((pid) => !taken.has(pid) && !album.touchedBy.includes(pid)));
      if (!candidates.length) break;
      const picked = candidates[0];
      taken.add(picked);
      assignment.set(picked, album.id);
    }

    if (assignment.size === active.length) return assignment;
    if (assignment.size > best.size) best = assignment;
  }

  return best;
}

export function heldAlbumImage(albums: Album[] | undefined, heldAlbums: Record<string, string> | undefined, playerId: string): string | null {
  const albumId = heldAlbums?.[playerId];
  if (!albumId || !albums) return null;
  const album = albums.find((a) => a.id === albumId);
  if (!album) return null;
  for (let i = album.steps.length - 1; i >= 0; i--) {
    const step = album.steps[i];
    if (step.kind === 'image' && step.image) return step.image;
  }
  return null;
}

// Strip prompt/description text before reveal so players only see the image they are describing.
export function snapshotAlbums(albums: Album[], revealText: boolean): Album[] {
  return albums.map((album) => ({
    ...album,
    touchedBy: [...album.touchedBy],
    steps: album.steps.map((step) => ({
      kind: step.kind,
      playerId: step.playerId,
      ...(revealText && step.text !== undefined ? { text: step.text } : {}),
      ...(step.image !== undefined ? { image: step.image } : {}),
    })),
  }));
}

export function collectAlbumImageIds(albums: Album[]): string[] {
  const ids = new Set<string>();
  for (const album of albums) {
    for (const step of album.steps) {
      if (step.kind === 'image' && step.image) ids.add(step.image);
    }
  }
  return [...ids];
}
