// Friend-hosted GPU workers, reached through the relay (relay/). Server-side only.

const STATUS_TIMEOUT_MS = 3_000;

// GPU_WORKER optionally names the friend GPU the relay should prefer
// (the name the worker connects with — its --name, or its computer's
// name by default). Set it in Vercel to the friend who hosts games for
// the live site, and in .env.local to your own machine, so production
// and local play run on different GPUs. The relay falls back to any
// online worker when the named one is off.
export function gpuConfig(): { relay: string; room: string; worker?: string } | null {
  const relay = process.env.RELAY_URL?.trim().replace(/\/+$/, '');
  const room = process.env.PARTY_ROOM_CODE?.trim();
  const worker = process.env.GPU_WORKER?.trim() || undefined;
  return relay && room ? { relay, room, worker } : null;
}

// GPU_WAIT_MS exists only so tests can enforce a short abort wait; production
// has no artificial timeout so queued local GPU jobs can finish cleanly.
function waitSignal(): AbortSignal | undefined {
  const n = Number(process.env.GPU_WAIT_MS);
  return Number.isFinite(n) && n > 0 ? AbortSignal.timeout(n) : undefined;
}

export type WorkerImageResult =
  | { ok: true; image: string }
  | { ok: false; status: number; error: string; message: string };

function describeError(code: string | undefined, status: number): { error: string; message: string } {
  if (code === 'bad-room-code' || status === 403) {
    return {
      error: 'bad-room-code',
      message: 'Local GPU relay rejected the room code (check that PARTY_ROOM_CODE matches the relay ROOM_CODE).',
    };
  }
  if (code === 'no-worker') {
    return {
      error: 'no-worker',
      message: 'No local GPU worker is connected to the relay. Start prompt-party-worker.mjs and wait until it connects.',
    };
  }
  if (code === 'worker-failed') {
    return {
      error: 'worker-failed',
      message: 'Local GPU worker failed or disconnected while generating the image. Check ComfyUI and worker logs.',
    };
  }
  if (code === 'bad-request' || status === 400) {
    return {
      error: 'bad-request',
      message: 'Local GPU relay rejected the generation request.',
    };
  }
  return {
    error: code || 'model-unavailable',
    message: `Local GPU relay returned HTTP ${status}${code ? ` (${code})` : ''}.`,
  };
}

/**
 * Asks the local GPU (via relay) for an image. Text prompts run text-to-image;
 * a sketch runs img2img on the drawing. Returns a structured result with a clear
 * description on failure.
 */
export async function workerImageResult(prompt: string, sketch?: string): Promise<WorkerImageResult> {
  const config = gpuConfig();
  if (!config) {
    return {
      ok: false,
      status: 503,
      error: 'relay-unconfigured',
      message: 'Local GPU relay is not configured on the server (set RELAY_URL and PARTY_ROOM_CODE).',
    };
  }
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
        worker: config.worker,
      }),
      signal: waitSignal(),
      cache: 'no-store',
    });
    if (!res.ok) {
      const reason = await res.json().then((j) => j?.error, () => undefined);
      const described = describeError(typeof reason === 'string' ? reason : undefined, res.status);
      console.warn(`[generate] Local GPU unavailable: ${described.message}`);
      return { ok: false, status: res.status === 403 || res.status === 400 ? res.status : 503, ...described };
    }
    const json = await res.json();
    if (typeof json?.image !== 'string' || !json.image) {
      return {
        ok: false,
        status: 503,
        error: 'empty-image',
        message: 'Local GPU worker returned an empty image.',
      };
    }
    return { ok: true, image: `data:image/jpeg;base64,${json.image}` };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.warn('[generate] Local GPU error:', detail);
    return {
      ok: false,
      status: 503,
      error: 'relay-unreachable',
      message: `Could not reach the local GPU relay: ${detail}`,
    };
  }
}

export async function workerImage(prompt: string, sketch?: string): Promise<string | null> {
  const res = await workerImageResult(prompt, sketch);
  return res.ok ? res.image : null;
}

/** Number of friend GPUs connected to the relay for this room. */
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
