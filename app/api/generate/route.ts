import { NextResponse } from 'next/server';
import { workerImageResult } from '@/lib/gpu';

export const runtime = 'nodejs';
export const maxDuration = 300;

// Test hook retained as a no-op; no artificial rate limit is enforced on local GPU usage.
export function __resetRateLimits(): void {}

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

  // Always use the local GPU model through the relay — never cloud fallbacks or demo art.
  const result = await workerImageResult(prompt, sketch || undefined);
  if (result.ok === true) {
    return NextResponse.json({ image: result.image, demo: false, provider: 'gpu' });
  }

  return NextResponse.json({ error: result.error, message: result.message }, { status: result.status });
}
