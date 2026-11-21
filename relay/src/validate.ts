export interface JobRequest {
  prompt: string;
  mode: 'text' | 'sketch';
  image?: string;
  width: number;
  height: number;
  seed: number;
}

const isDimension = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 64 && (n as number) <= 2048 && (n as number) % 16 === 0;

export function roomCodeOf(input: unknown): unknown {
  return (input as { roomCode?: unknown } | null)?.roomCode;
}

// The game's optional preferred worker (GPU_WORKER env): a worker name
// the relay should route to when it is online. Kept out of JobRequest
// so it is never forwarded to the worker itself.
export function workerOf(input: unknown): string | undefined {
  const raw = (input as { worker?: unknown } | null)?.worker;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function parseJob(input: unknown): JobRequest | null {
  const body = input as Partial<Record<keyof JobRequest, unknown>> | null;
  if (!body || typeof body.prompt !== 'string') return null;
  const prompt = body.prompt.trim();
  if (!prompt) return null;
  if (body.mode !== 'text' && body.mode !== 'sketch') return null;
  if (body.mode === 'sketch' && (typeof body.image !== 'string' || !body.image)) return null;
  if (!isDimension(body.width) || !isDimension(body.height)) return null;
  if (!Number.isSafeInteger(body.seed) || (body.seed as number) < 0) return null;
  return {
    prompt,
    mode: body.mode,
    image: body.mode === 'sketch' ? (body.image as string) : undefined,
    width: body.width as number,
    height: body.height as number,
    seed: body.seed as number,
  };
}
