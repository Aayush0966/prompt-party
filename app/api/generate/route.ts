import { NextResponse } from 'next/server';
import { demoImage, demoSketch } from '@/lib/demo';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MODEL = '@cf/black-forest-labs/flux-1-schnell';

export async function POST(req: Request) {
  let prompt = '';
  let sketch = '';
  try {
    const body = await req.json();
    prompt = String(body?.prompt ?? '').trim().slice(0, 300);
    if (body?.sketch !== undefined) {
      if (typeof body.sketch !== 'string' || body.sketch.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.sketch)) return NextResponse.json({ error: 'Invalid sketch.' }, { status: 400 });
      sketch = body.sketch;
    }
  } catch {
    // handled below
  }
  if (!prompt) return NextResponse.json({ error: 'A prompt is required.' }, { status: 400 });

  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) {
    return NextResponse.json({ image: sketch ? demoSketch(sketch) : demoImage(prompt), demo: true });
  }

  try {
    let body: string | FormData = JSON.stringify({ prompt, steps: 4 });
    if (sketch) {
      body = new FormData();
      body.append('prompt', prompt);
      body.append('width', '512');
      body.append('height', '512');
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
    return NextResponse.json({ image: `data:image/jpeg;base64,${b64}`, demo: false });
  } catch (err) {
    console.warn('[generate] Workers AI unavailable; using demo art.');
    return NextResponse.json({ image: sketch ? demoSketch(sketch) : demoImage(prompt), demo: true });
  }
}
