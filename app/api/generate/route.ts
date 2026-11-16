import { NextResponse } from 'next/server';
import { workerImage } from '@/lib/gpu';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MODEL = '@cf/black-forest-labs/flux-1-schnell';

// B2: per-IP sliding-window rate limit, in-memory per instance.
// A round generates up to 8 images near-simultaneously, so the window
// allows bursts: 20 requests per IP per 60 seconds.
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_BODY_BYTES = 120_000;
const MAX_PROMPT_CHARS = 300;

const rateLimitHits = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

// Returns the Retry-After delay in seconds when the IP is over the limit,
// or null when the request is allowed (and recorded).
function checkRateLimit(ip: string): number | null {
  const now = Date.now();
  const hits = (rateLimitHits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    rateLimitHits.set(ip, hits);
    return Math.max(1, Math.ceil((hits[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
  }
  hits.push(now);
  rateLimitHits.set(ip, hits);
  // Bound memory: drop fully-stale buckets when the map grows large.
  if (rateLimitHits.size > 5000) {
    for (const [key, times] of rateLimitHits) {
      if (times.length === 0 || now - times[times.length - 1] >= RATE_LIMIT_WINDOW_MS) rateLimitHits.delete(key);
    }
  }
  return null;
}

// Test hook: clear all rate-limit state. Not used by the route itself.
export function __resetRateLimits(): void {
  rateLimitHits.clear();
}

// Second-chance image provider when Workers AI fails — most often the daily
// free allocation of 10,000 neurons running out (HTTP 429, error 4006).
// Pollinations is free with no key and returns a real FLUX image in ~1s.
// Text-to-image only: a sketch must never go here, because generating a fresh
// picture of the subject would give the answer away in draw mode. Returns a
// data URI, or null when the fallback also fails.
async function pollinationsImage(prompt: string): Promise<string | null> {
  try {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&model=flux&nologo=true&seed=${Math.floor(Math.random() * 1e9)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// Workers AI. Sketches use img2img (input_image_0); text uses flux-1-schnell.
// Throws on any failure so the caller can move to the next provider.
async function workersAiImage(prompt: string, sketch: string, account: string, token: string): Promise<string> {
  let body: string | FormData = JSON.stringify({ prompt, steps: 4 });
  if (sketch) {
    body = new FormData();
    body.append('prompt', prompt);
    body.append('steps', '4');
    body.append('width', '512');
    body.append('height', '512');
    // B8 verified live 2026-11-16: flux-2-klein-4b honours input_image_0
    // (sketch composition and embedded text preserved in the output).
    body.append('input_image_0', new Blob([Buffer.from(sketch.split(',')[1], 'base64')], { type: 'image/jpeg' }), 'sketch.jpg');
  }
  const model = sketch ? '@cf/black-forest-labs/flux-2-klein-4b' : MODEL;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: 'POST',
    headers: sketch ? { Authorization: `Bearer ${token}` } : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(45000),
  });
  const json = await res.json();
  const b64: string | undefined = json?.result?.image;
  if (!res.ok || !b64) {
    throw new Error(json?.errors?.[0]?.message || `Workers AI returned ${res.status}`);
  }
  return `data:image/jpeg;base64,${b64}`;
}

export async function POST(req: Request) {
  const retryAfter = checkRateLimit(getClientIp(req));
  if (retryAfter !== null) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    );
  }

  const contentLength = Number(req.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Request body too large.' }, { status: 413 });
  }

  let prompt = '';
  let sketch = '';
  try {
    const body = await req.json();
    prompt = String(body?.prompt ?? '').trim();
    if (prompt.length > MAX_PROMPT_CHARS) {
      return NextResponse.json({ error: 'Prompt must be 300 characters or fewer.' }, { status: 400 });
    }
    if (body?.sketch !== undefined) {
      if (typeof body.sketch !== 'string' || body.sketch.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.sketch)) return NextResponse.json({ error: 'Invalid sketch.' }, { status: 400 });
      sketch = body.sketch;
    }
  } catch {
    // handled below
  }
  if (!prompt) return NextResponse.json({ error: 'A prompt is required.' }, { status: 400 });

  // 1. A friend's GPU through the relay (silently skipped when unconfigured).
  const gpu = await workerImage(prompt, sketch || undefined);
  if (gpu) return NextResponse.json({ image: gpu, demo: false, provider: 'gpu' });

  // 2. Workers AI.
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (account && token) {
    try {
      const image = await workersAiImage(prompt, sketch, account, token);
      return NextResponse.json({ image, demo: false, provider: 'workers-ai' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[generate] Workers AI error:', message);
    }
  }

  // 3. Pollinations, text prompts only (see pollinationsImage).
  if (!sketch) {
    const image = await pollinationsImage(prompt);
    if (image) return NextResponse.json({ image, demo: false, provider: 'pollinations' });
  }

  // 4. Nothing answered. Never demo art: the client shows a Retry instead.
  return NextResponse.json({ error: 'ai-unavailable' }, { status: 503 });
}
