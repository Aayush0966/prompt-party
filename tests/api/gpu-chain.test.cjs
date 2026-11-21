require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST } = require('../../app/api/generate/route.ts');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { RELAY, clearProviderEnv, gpuRequest, ok, fails, withProviders } = require('../support/providers.cjs');

clearProviderEnv();

test('Local GPU answers a text prompt, and the room code travels with the job', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-jpeg' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.40', { prompt: 'a dragon' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { image: 'data:image/jpeg;base64,gpu-jpeg', demo: false, provider: 'gpu' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${RELAY}/generate`);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.roomCode, 'room-secret');
    assert.equal(body.mode, 'text');
    assert.equal(body.prompt, 'a dragon');
    assert.equal(body.width, 512);
    assert.equal(body.height, 512);
    assert.ok(Number.isInteger(body.seed) && body.seed >= 0);
    assert.equal(body.image, undefined);
    assert.equal(body.worker, undefined, 'no GPU_WORKER set, no preference sent');
  });
});

test('GPU_WORKER names the preferred friend GPU and travels with the job', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-jpeg' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.45', { prompt: 'a dragon' }));
    assert.equal(res.status, 200);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.worker, 'friend-pc', 'the relay is told which GPU to prefer');
  }, { GPU_WORKER: 'friend-pc' });
});

test('Sketches go to the local GPU as img2img and fail clearly when the worker fails', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-sketch' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.41', { prompt: 'enhance sketch', sketch }));
    assert.equal((await res.json()).provider, 'gpu');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.mode, 'sketch');
    assert.equal(body.image, sketch.split(',')[1]);
  });

  await withProviders({ [RELAY]: fails(503, { error: 'worker-failed' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.42', { prompt: 'enhance sketch', sketch }));
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.error, 'worker-failed');
    assert.ok(json.message.includes('Local GPU worker failed'));
    assert.equal(calls.length, 1);
  });
});

test('GPU_WAIT_MS aborts a hung relay call with a clear error', async () => {
  const hang = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  await withProviders({ [RELAY]: hang }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.44', { prompt: 'a dragon' }));
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.error, 'relay-unreachable');
    assert.ok(json.message.includes('Could not reach the local GPU relay'));
    assert.equal(calls.length, 1);
  }, { GPU_WAIT_MS: '50' });
});

test('Relay room-code rejection returns 403 with clear explanation', async () => {
  await withProviders({ [RELAY]: fails(403, { error: 'bad-room-code' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.45', { prompt: 'a dragon' }));
    assert.equal(res.status, 403);
    const json = await res.json();
    assert.equal(json.error, 'bad-room-code');
    assert.ok(json.message.includes('rejected the room code'));
    assert.equal(JSON.parse(calls[0].init.body).roomCode, 'room-secret');
  });
});

test('Route tests leave the GPU environment variables as they found them', () => {
  for (const key of ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV']) assert.equal(process.env[key], undefined, `${key} leaked into later tests`);
});
