require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST } = require('../../app/api/generate/route.ts');
const { generateLimiter } = require('../../lib/rate-limit.ts');
const { demoImage, demoSketch } = require('../../lib/demo.ts');
const { SAMPLE_SKETCH: sketch, offline } = require('../support/fakes.cjs');
const { clearProviderEnv } = require('../support/providers.cjs');

clearProviderEnv();

test('Generate API preserves Classic JSON, sends sketch multipart and answers 503 instead of demo art', async () => {
  const originalFetch = global.fetch;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  const request = body => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.CLOUDFLARE_API_TOKEN;
    global.fetch = offline;
    let res = await POST(request({ prompt: 'mystery', sketch }));
    let json = await res.json(); assert.equal(res.status, 503); assert.deepEqual(json, { error: 'ai-unavailable' });
    res = await POST(request({ prompt: 'mystery', sketch: 'https://bad' })); assert.equal(res.status, 400);
    res = await POST(request({})); assert.equal(res.status, 400);
    process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
    const calls = [];
    global.fetch = async (url, init) => { calls.push({ url, init }); return Response.json({ result: { image: 'encoded-image' } }); };
    res = await POST(request({ prompt: 'dragon' })); json = await res.json();
    assert.equal(json.demo, false); assert.equal(json.provider, 'workers-ai'); assert.ok(calls[0].url.endsWith('/@cf/black-forest-labs/flux-1-schnell'));
    assert.deepEqual(JSON.parse(calls[0].init.body), { prompt: 'dragon', steps: 4 });
    await POST(request({ prompt: 'finish this sketch', sketch }));
    const call = calls[1]; assert.ok(call.url.endsWith('/@cf/black-forest-labs/flux-2-klein-4b'));
    assert.ok(call.init.body instanceof FormData); assert.ok(call.init.body.get('input_image_0') instanceof Blob);
    assert.equal(call.init.body.get('prompt'), 'finish this sketch'); assert.equal(call.init.headers['Content-Type'], undefined);
    global.fetch = async () => { throw new Error('offline'); };
    res = await POST(request({ prompt: 'mystery', sketch })); assert.equal(res.status, 503);
  } finally {
    global.fetch = originalFetch;
    if (account === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = account;
    if (token === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = token;
  }
});

test('Generate API rate-limits per IP with 429 + Retry-After, spares other IPs, and resets after the window', async () => {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  const realNow = Date.now, realFetch = global.fetch;
  let clock = 200000;
  Date.now = () => clock;
  const request = (ip, body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });
  try {
    generateLimiter.reset();
    delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.CLOUDFLARE_API_TOKEN;
    global.fetch = offline;
    // With every provider down these answer 503, so "allowed" means "not 429".
    for (let i = 0; i < 20; i++) {
      const res = await POST(request('203.0.113.1', { prompt: 'mystery' }));
      assert.notEqual(res.status, 429, `request ${i + 1} from the same IP is allowed`);
    }
    const limited = await POST(request('203.0.113.1', { prompt: 'mystery' }));
    assert.equal(limited.status, 429);
    assert.ok((await limited.json()).error);
    const retryAfter = Number(limited.headers.get('Retry-After'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1 && retryAfter <= 60);
    // A different IP is unaffected.
    const other = await POST(request('203.0.113.2', { prompt: 'mystery' }));
    assert.notEqual(other.status, 429);
    // After the window passes, the limited IP is allowed again.
    clock += 61_000;
    const after = await POST(request('203.0.113.1', { prompt: 'mystery' }));
    assert.notEqual(after.status, 429);
  } finally {
    global.fetch = realFetch;
    Date.now = realNow;
    generateLimiter.reset();
    if (account === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = account;
    if (token === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = token;
  }
});

test('Generate API rejects prompts over 300 chars and oversized bodies', async () => {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  const realFetch = global.fetch;
  const request = (ip, body, extraHeaders = {}) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip, ...extraHeaders }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    generateLimiter.reset();
    delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.CLOUDFLARE_API_TOKEN;
    global.fetch = offline;
    // 301 chars is rejected; exactly 300 is accepted, then 503 because no provider answers.
    let res = await POST(request('203.0.113.10', { prompt: 'x'.repeat(301) }));
    assert.equal(res.status, 400);
    res = await POST(request('203.0.113.10', { prompt: 'x'.repeat(300) }));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'ai-unavailable');
    // A body over ~120KB is rejected before JSON parsing.
    const bigBody = JSON.stringify({ prompt: 'x'.repeat(130000) });
    res = await POST(request('203.0.113.11', bigBody, { 'Content-Length': String(Buffer.byteLength(bigBody)) }));
    assert.equal(res.status, 413);
  } finally {
    global.fetch = realFetch;
    generateLimiter.reset();
    if (account === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = account;
    if (token === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = token;
  }
});

test('Client demo art never reveals the prompt or twist, and the API never returns demo art', async () => {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  const originalFetch = global.fetch;
  const request = (ip, body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });
  const secret = 'purple dragon eats moon cheese';
  const twist = 'made of spiders';
  const sabotaged = `${secret}, ${twist}`;
  try {
    generateLimiter.reset();
    // Direct unit check: neither the prompt nor the twist appears in the art.
    const svg = decodeURIComponent(demoImage(sabotaged));
    assert.ok(!svg.includes(secret));
    assert.ok(!svg.includes(twist));
    assert.ok(!svg.includes('purple dragon'));
    assert.ok(svg.includes('Mystery image'));
    assert.ok(!decodeURIComponent(demoSketch(sketch)).includes(secret));
    // Via the route, no keys and no GPU: 503, and no image at all.
    delete process.env.CLOUDFLARE_ACCOUNT_ID; delete process.env.CLOUDFLARE_API_TOKEN;
    global.fetch = offline;
    let res = await POST(request('203.0.113.20', { prompt: sabotaged }));
    let json = await res.json();
    assert.equal(res.status, 503);
    assert.deepEqual(json, { error: 'ai-unavailable' });
    // Via the route, provider-error: Workers AI and Pollinations both fail.
    process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
    global.fetch = async () => { throw new Error('boom'); };
    res = await POST(request('203.0.113.21', { prompt: sabotaged }));
    json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.image, undefined);
    // Sketch branch still sends steps=4 with the verified input_image_0 field.
    const calls = [];
    global.fetch = async (url, init) => { calls.push({ url, init }); return Response.json({ result: { image: 'encoded-image' } }); };
    res = await POST(request('203.0.113.22', { prompt: 'finish this sketch', sketch }));
    assert.equal((await res.json()).demo, false);
    assert.equal(calls[0].init.body.get('steps'), '4');
    assert.ok(calls[0].init.body.get('input_image_0') instanceof Blob);
  } finally {
    global.fetch = originalFetch;
    generateLimiter.reset();
    if (account === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = account;
    if (token === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = token;
  }
});

test('Generate API falls back to Pollinations for text prompts when Workers AI fails, never for sketches', async () => {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  const originalFetch = global.fetch;
  const request = (ip, body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });
  try {
    generateLimiter.reset();
    process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account'; process.env.CLOUDFLARE_API_TOKEN = 'test-token';
    const calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      if (String(url).includes('pollinations')) {
        return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => Buffer.from('fake-jpeg-bytes') };
      }
      throw new Error('Workers AI returned 429');
    };
    // Text prompt: Cloudflare fails, Pollinations answers with a real image.
    let res = await POST(request('203.0.113.30', { prompt: 'a red apple' }));
    let json = await res.json();
    assert.equal(json.demo, false);
    assert.equal(json.provider, 'pollinations');
    assert.equal(json.image, `data:image/jpeg;base64,${Buffer.from('fake-jpeg-bytes').toString('base64')}`);
    assert.ok(calls.some((u) => u.includes('pollinations.ai/prompt/a%20red%20apple')));
    // Sketch prompt: the fallback must never run — a fresh picture of the
    // subject would give the draw-mode answer away. Nothing answers: 503.
    calls.length = 0;
    res = await POST(request('203.0.113.31', { prompt: 'finish this sketch', sketch }));
    json = await res.json();
    assert.equal(res.status, 503);
    assert.deepEqual(json, { error: 'ai-unavailable' });
    assert.ok(!calls.some((u) => u.includes('pollinations')));
    // Both providers down for a text prompt: 503 as well.
    global.fetch = async (url) => {
      if (String(url).includes('pollinations')) return { ok: false, status: 500, headers: new Headers(), arrayBuffer: async () => Buffer.from('') };
      throw new Error('Workers AI returned 429');
    };
    res = await POST(request('203.0.113.32', { prompt: 'a red apple' }));
    json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'ai-unavailable');
  } finally {
    global.fetch = originalFetch;
    generateLimiter.reset();
    if (account === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = account;
    if (token === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = token;
  }
});
