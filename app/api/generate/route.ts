import { NextResponse } from 'next/server';
import { generateLimiter } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Images come from Cloudflare Workers AI only, with no fallback provider.
const MODEL = '@cf/black-forest-labs/flux-1-schnell';

const MAX_BODY_BYTES = 120_000;
const MAX_PROMPT_CHARS = 300;

// The free daily AI allocation is shared by every player, and there is no
// API to ask Cloudflare how much is left — so the home screen cannot show
// a live counter. What it CAN show is whether the limit has already been
// hit today: the first 429/4006 stamps the UTC date in memory, and GET
// answers from that stamp. Best-effort only (serverless instances do not
// share memory), but it is honest: it never claims the AI is out when it
// has not been seen to run out.
const utcDay = () => new Date().toISOString().slice(0, 10);
let limitHitDay = '';

export async function GET() {
  return NextResponse.json({ aiOut: limitHitDay !== '' && limitHitDay === utcDay() });
}

// Test hook: clear the limit-hit stamp. Not used by the route itself.
export function __resetLimitFlag(): void {
  limitHitDay = '';
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

// Test hook: clear all rate-limit state. Not used by the route itself.
export function __resetRateLimits(): void {
  generateLimiter.reset();
}

export async function POST(req: Request) {
  let prompt = '';
  let sketch = '';
  try {
    const body = await req.json();
    prompt = String(body?.prompt ?? '').trim();
    if (body?.sketch !== undefined) {
      if (typeof body.sketch !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.sketch)) {
        return NextResponse.json({ error: 'Invalid sketch.', message: 'Invalid sketch image format.' }, { status: 400 });
      }
      sketch = body.sketch;
    }
  } catch {
    // handled below
  }
  if (!prompt) {
    return NextResponse.json({ error: 'A prompt is required.', message: 'A prompt is required.' }, { status: 400 });
  }

  // Per-IP limit (lib/rate-limit.ts): a round fires up to 8 images at once.
  const retryAfter = generateLimiter.check(getClientIp(req));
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

  if (prompt.length > MAX_PROMPT_CHARS) {
    return NextResponse.json({ error: 'Prompt must be 300 characters or fewer.' }, { status: 400 });
  }
  if (sketch && sketch.length > 90000) {
    return NextResponse.json({ error: 'Invalid sketch.' }, { status: 400 });
  }

  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) {
    return NextResponse.json({ error: 'ai-unavailable' }, { status: 503 });
  }

  // No fallbacks: Workers AI is the only image provider. When it fails, the
  // route answers with an error and the client shows an honest message instead
  // of a fake picture. The daily free allocation of 10,000 neurons running out
  // surfaces as HTTP 429, error 4006.
  try {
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
      // Daily free allocation used up: answer 429 so the client can say the
      // limit is reached for today instead of showing a fake picture.
      // Remember the day, so the home screen can warn players before they
      // start a game that needs pictures.
      const code = json?.errors?.[0]?.code;
      if (res.status === 429 || code === 4006 || String(code) === '4006') {
        limitHitDay = utcDay();
        return NextResponse.json({ error: 'limit-reached' }, { status: 429 });
      }
      throw new Error(json?.errors?.[0]?.message || `Workers AI returned ${res.status}`);
    }
    return NextResponse.json({ image: `data:image/jpeg;base64,${b64}`, demo: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[generate] Workers AI error:', message);
    return NextResponse.json({ error: 'ai-unavailable' }, { status: 503 });
  }
}
