// Server-side only. Returns null on any failure so the chain moves on.

const TEXT_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const SKETCH_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const TIMEOUT_MS = 45_000;
const STEPS = '4';
const IMAGE_SIZE = '512';

export async function workersAiImage(prompt: string, sketch?: string): Promise<string | null> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) return null;
  try {
    return await run(account, token, prompt, sketch);
  } catch (err) {
    console.warn('[generate] Workers AI error:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function run(account: string, token: string, prompt: string, sketch?: string): Promise<string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: string | FormData;
  if (sketch) {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('steps', STEPS);
    form.append('width', IMAGE_SIZE);
    form.append('height', IMAGE_SIZE);
    form.append('input_image_0', new Blob([Buffer.from(sketch.split(',')[1], 'base64')], { type: 'image/jpeg' }), 'sketch.jpg');
    body = form;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ prompt, steps: Number(STEPS) });
  }

  const model = sketch ? SKETCH_MODEL : TEXT_MODEL;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await res.json();
  const b64: string | undefined = json?.result?.image;
  if (!res.ok || !b64) {
    throw new Error(json?.errors?.[0]?.message || `Workers AI returned ${res.status}`);
  }
  return `data:image/jpeg;base64,${b64}`;
}
