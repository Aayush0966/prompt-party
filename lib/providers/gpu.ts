// Server-side only. Every failure resolves to null so the chain moves on.

const DEFAULT_WAIT_MS = 25_000;
const STATUS_TIMEOUT_MS = 3_000;
const IMAGE_SIZE = 512;

export interface GpuConfig {
  relay: string;
  room: string;
}

export function gpuConfig(): GpuConfig | null {
  const relay = process.env.RELAY_URL?.trim().replace(/\/+$/, '');
  const room = process.env.PARTY_ROOM_CODE?.trim();
  return relay && room ? { relay, room } : null;
}

// GPU_WAIT_MS lets tests shorten the wait; production uses the default.
function waitMs(): number {
  const n = Number(process.env.GPU_WAIT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WAIT_MS;
}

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
        width: IMAGE_SIZE,
        height: IMAGE_SIZE,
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

export async function workerStatus(): Promise<{ configured: boolean; online: number }> {
  const config = gpuConfig();
  if (!config) return { configured: false, online: 0 };
  try {
    const res = await fetch(`${config.relay}/status?roomCode=${encodeURIComponent(config.room)}`, {
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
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
