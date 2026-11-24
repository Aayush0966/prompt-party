require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST, __resetRateLimits } = require('../../app/api/generate/route.ts');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');

const CLOUDFLARE_URL = 'https://api.cloudflare.com/client/v4/accounts/test-acct/ai/run/';

let ipSeq = 0;
function request(body) {
  return new Request('http://localhost/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `203.0.113.${++ipSeq}` },
    body: JSON.stringify(body),
  });
}

const cfOk = (image = 'aGVsbG8=') => async () => ({ ok: true, status: 200, json: async () => ({ result: { image }, success: true }) });
const cfFail = (status, code) => async () => ({ ok: false, status, json: async () => ({ success: false, errors: [{ code, message: `provider ${status}` }] }) });

// Runs fn with the Cloudflare credentials set and fetch stubbed to record
// every call. Restores fetch and env afterwards.
async function withCloudflare(stub, fn) {
  const calls = [];
  const savedAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const savedToken = process.env.CLOUDFLARE_API_TOKEN;
  const originalFetch = global.fetch;
  process.env.CLOUDFLARE_ACCOUNT_ID = 'test-acct';
  process.env.CLOUDFLARE_API_TOKEN = 'test-token';
  global.fetch = async (url, init) => { calls.push({ url: String(url), init }); return stub(url, init); };
  try {
    __resetRateLimits();
    await fn(calls);
  } finally {
    global.fetch = originalFetch;
    if (savedAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = savedAccount;
    if (savedToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = savedToken;
  }
}

function assertNoPollinations(calls) {
  assert.ok(calls.length >= 1, 'expected at least one provider call');
  assert.ok(calls.every((c) => c.url.startsWith(CLOUDFLARE_URL)), 'every call must go to Workers AI');
  assert.ok(calls.every((c) => !c.url.includes('pollinations')), 'Pollinations must never be called');
}

test('Generate API validates input', async () => {
  __resetRateLimits();
  let res = await POST(request({}));
  assert.equal(res.status, 400);
  res = await POST(request({ prompt: 'x'.repeat(301) }));
  assert.equal(res.status, 400);
  res = await POST(request({ prompt: 'mystery', sketch: 'https://bad' }));
  assert.equal(res.status, 400);
});

test('Generate API returns a real Workers AI image and never calls Pollinations', async () => {
  await withCloudflare(cfOk(), async (calls) => {
    const res = await POST(request({ prompt: 'a red apple' }));
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.image, 'data:image/jpeg;base64,aGVsbG8=');
    assert.equal(json.demo, false);
    assertNoPollinations(calls);

    const sketchRes = await POST(request({ prompt: 'a cat', sketch }));
    const sketchJson = await sketchRes.json();
    assert.equal(sketchRes.status, 200);
    assert.equal(sketchJson.image, 'data:image/jpeg;base64,aGVsbG8=');
    assert.equal(sketchJson.demo, false);
    assertNoPollinations(calls);
  });
});

test('Daily limit returns 429 limit-reached with no image and no fallback', async () => {
  await withCloudflare(cfFail(429, 4006), async (calls) => {
    const res = await POST(request({ prompt: 'a red apple' }));
    const json = await res.json();
    assert.equal(res.status, 429);
    assert.equal(json.error, 'limit-reached');
    assert.equal(json.image, undefined);
    assertNoPollinations(calls);
  });
});

test('Other provider failures return 503 ai-unavailable with no image and no fallback', async () => {
  await withCloudflare(cfFail(500, 1000), async (calls) => {
    const res = await POST(request({ prompt: 'a red apple' }));
    const json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'ai-unavailable');
    assert.equal(json.image, undefined);
    assertNoPollinations(calls);
  });
});

test('Missing Cloudflare credentials return 503 ai-unavailable with no image', async () => {
  const savedAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const savedToken = process.env.CLOUDFLARE_API_TOKEN;
  const originalFetch = global.fetch;
  let called = 0;
  global.fetch = async () => { called++; throw new Error('must not fetch without credentials'); };
  try {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    __resetRateLimits();
    const res = await POST(request({ prompt: 'a red apple' }));
    const json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'ai-unavailable');
    assert.equal(json.image, undefined);
    assert.equal(called, 0);
  } finally {
    global.fetch = originalFetch;
    if (savedAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = savedAccount;
    if (savedToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = savedToken;
  }
});

test('Sketch limit failure returns 429 limit-reached with no fallback', async () => {
  await withCloudflare(cfFail(429, 4006), async (calls) => {
    const res = await POST(request({ prompt: 'a cat', sketch }));
    const json = await res.json();
    assert.equal(res.status, 429);
    assert.equal(json.error, 'limit-reached');
    assert.equal(json.image, undefined);
    assertNoPollinations(calls);
  });
});

test('GET reports the limit as out only after a limit failure, and only for today', async () => {
  const { GET, __resetLimitFlag } = require('../../app/api/generate/route.ts');
  __resetLimitFlag();
  let res = await GET();
  assert.equal((await res.json()).aiOut, false, 'a fresh day reports the AI as available');
  await withCloudflare(cfFail(429, 4006), async () => {
    const fail = await POST(request({ prompt: 'a red apple' }));
    assert.equal(fail.status, 429);
    assert.equal((await fail.json()).error, 'limit-reached');
  });
  res = await GET();
  assert.equal((await res.json()).aiOut, true, 'after a limit failure the home screen can warn players');
  __resetLimitFlag();
  res = await GET();
  assert.equal((await res.json()).aiOut, false);
});
