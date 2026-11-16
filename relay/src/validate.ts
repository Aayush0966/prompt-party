import { MAX_IMAGE_CHARS, MAX_PROMPT_CHARS } from './config';

export interface JobRequest {
  prompt: string;
  mode: 'text' | 'sketch';
  image?: string;
  width: number;
  height: number;
  seed: number;
}

const isDimension = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 256 && (n as number) <= 1024 && (n as number) % 16 === 0;

export function roomCodeOf(input: unknown): unknown {
  return (input as { roomCode?: unknown } | null)?.roomCode;
}

export function parseJob(input: unknown): JobRequest | null {
  const body = input as Partial<Record<keyof JobRequest, unknown>> | null;
  if (!body || typeof body.prompt !== 'string') return null;
  const prompt = body.prompt.trim();
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) return null;
  if (body.mode !== 'text' && body.mode !== 'sketch') return null;
  if (body.mode === 'sketch' && (typeof body.image !== 'string' || !body.image || body.image.length > MAX_IMAGE_CHARS)) return null;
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
