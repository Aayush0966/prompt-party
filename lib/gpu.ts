// Friend-hosted GPU workers, reached through the relay (relay/). Server-side only.
// Every function here fails soft: a missing, slow or broken worker returns null
// so the caller falls through to the next provider.

const DEFAULT_WAIT_MS = 25_000;

export function gpuConfig(): { relay: string; room: string } | null {
  const relay = process.env.RELAY_URL?.trim().replace(/\/+$/, '');
  const room = process.env.PARTY_ROOM_CODE?.trim();
  return relay && room ? { relay, room } : null;
}

// How long the game waits for a friend's GPU before trying the next provider.
// GPU_WAIT_MS exists so tests can shorten it; production uses the default.
function waitMs(): number {
  const n = Number(process.env.GPU_WAIT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WAIT_MS;
}

/**
 * Asks a friend's GPU for an image. Text prompts run text-to-image; a sketch
 * runs img2img on the drawing. Returns a JPEG data URI, or null.
 */
export async function workerImage(prompt: string, sketch?: string): Promise<string | null> {
  const config = gpuConfig();
  if (!config) return null;
  try {
    const res = await fetch(`${config.relay}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        mode: sketch ? 'sketch' : 'text',
        image: sketch ? sketch.split(',')[1] : undefined,
        width: 512,
        height: 512,
        seed: Math.floor(Math.random() * 2 ** 31),
        roomCode: config.room,
      }),
      signal: AbortSignal.timeout(waitMs()),
      cache: 'no-store',
    });
    if (!res.ok) {
      const reason = await res.json().then((j) => j?.error, () => undefined);
      console.warn(`[generate] GPU worker unavailable: ${reason || res.status}`);
      return null;
    }
    const json = await res.json();
    if (typeof json?.image !== 'string' || !json.image) return null;
    return `data:image/jpeg;base64,${json.image}`;
  } catch (err) {
    console.warn('[generate] GPU worker error:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Number of friend GPUs connected to the relay for this room. */
export async function workerStatus(): Promise<{ configured: boolean; online: number }> {
  const config = gpuConfig();
  if (!config) return { configured: false, online: 0 };
  try {
    const res = await fetch(`${config.relay}/status?roomCode=${encodeURIComponent(config.room)}`, {
      signal: AbortSignal.timeout(3000),
      cache: 'no-store',
    });
    if (!res.ok) return { configured: true, online: 0 };
    const json = await res.json();
    const online = Number(json?.online);
    return { configured: true, online: Number.isFinite(online) && online > 0 ? online : 0 };
  } catch {
    return { configured: true, online: 0 };
  }
}
