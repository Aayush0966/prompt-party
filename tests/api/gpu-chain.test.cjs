require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST } = require('../../app/api/generate/route.ts');
const { generateLimiter } = require('../../lib/rate-limit.ts');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { CF, POLL, RELAY, clearProviderEnv, gpuRequest, ok, fails, pollinationsJpeg, withProviders } = require('../support/providers.cjs');

clearProviderEnv();

test('A friend GPU answers a text prompt first, and the room code travels with the job', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-jpeg' }), [CF]: ok({ result: { image: 'cf' } }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.40', { prompt: 'a dragon' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { image: 'data:image/jpeg;base64,gpu-jpeg', demo: false, provider: 'gpu' });
    assert.equal(calls.length, 1, 'Workers AI is not called when a friend answers');
    assert.equal(calls[0].url, `${RELAY}/generate`);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.roomCode, 'room-secret');
    assert.equal(body.mode, 'text'); assert.equal(body.prompt, 'a dragon');
    assert.equal(body.width, 512); assert.equal(body.height, 512);
    assert.ok(Number.isInteger(body.seed) && body.seed >= 0);
    assert.equal(body.image, undefined);
  });
});

test('Sketches go to a friend GPU as img2img and never reach Pollinations', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-sketch' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.41', { prompt: 'finish this sketch', sketch }));
    assert.equal((await res.json()).provider, 'gpu');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.mode, 'sketch');
    assert.equal(body.image, sketch.split(',')[1]);
  });
  // Worker and Workers AI both down: 503, and the sketch never goes to Pollinations.
  await withProviders({ [RELAY]: fails(503, { error: 'worker-failed' }), [CF]: fails(500, { errors: [{ message: 'down' }] }), [POLL]: pollinationsJpeg }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.42', { prompt: 'finish this sketch', sketch }));
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'ai-unavailable' });
    assert.ok(calls.some((c) => c.url.startsWith(CF)), 'Workers AI gets the sketch');
    assert.ok(!calls.some((c) => c.url.startsWith(POLL)), 'Pollinations never sees a sketch');
  });
});

test('With no free worker the game falls straight through to Cloudflare', async () => {
  await withProviders({ [RELAY]: fails(503, { error: 'no-worker' }), [CF]: ok({ result: { image: 'cf-jpeg' } }) }, async (calls) => {
    const started = Date.now();
    const json = await (await POST(gpuRequest('203.0.113.43', { prompt: 'a dragon' }))).json();
    assert.equal(json.provider, 'workers-ai');
    assert.equal(json.image, 'data:image/jpeg;base64,cf-jpeg');
    assert.deepEqual(calls.map((c) => new URL(c.url).host), ['relay.test', 'api.cloudflare.com']);
    assert.ok(Date.now() - started < 5000, 'no worker means no wait');
  });
});

test('A worker that never answers is abandoned after the wait and the next provider answers', async () => {
  const hang = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  await withProviders({ [RELAY]: hang, [CF]: ok({ result: { image: 'cf-jpeg' } }) }, async (calls) => {
    const json = await (await POST(gpuRequest('203.0.113.44', { prompt: 'a dragon' }))).json();
    assert.equal(json.provider, 'workers-ai');
    assert.equal(calls.length, 2);
  }, { GPU_WAIT_MS: '50' });
});

test('A relay that rejects the room code counts as no worker', async () => {
  await withProviders({ [RELAY]: fails(403, { error: 'bad-room-code' }), [CF]: ok({ result: { image: 'cf-jpeg' } }) }, async (calls) => {
    const json = await (await POST(gpuRequest('203.0.113.45', { prompt: 'a dragon' }))).json();
    assert.equal(json.provider, 'workers-ai');
    assert.equal(JSON.parse(calls[0].init.body).roomCode, 'room-secret');
  });
});

test('Route tests leave the GPU environment variables as they found them', () => {
  for (const key of ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS']) assert.equal(process.env[key], undefined, `${key} leaked into later tests`);
});
