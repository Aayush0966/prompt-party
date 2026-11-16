require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST } = require('../../app/api/generate/route.ts');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { RELAY, clearProviderEnv, gpuRequest, ok, fails, withProviders } = require('../support/providers.cjs');

clearProviderEnv();

test('Generate API validates input and returns clear local-model errors when relay is unconfigured or unavailable', async () => {
  const originalFetch = global.fetch;
  const savedRelay = process.env.RELAY_URL;
  const savedRoom = process.env.PARTY_ROOM_CODE;
  const request = (body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    delete process.env.RELAY_URL;
    delete process.env.PARTY_ROOM_CODE;

    let res = await POST(request({}));
    assert.equal(res.status, 400);

    res = await POST(request({ prompt: 'mystery', sketch: 'https://bad' }));
    assert.equal(res.status, 400);

    res = await POST(request({ prompt: 'mystery', sketch }));
    let json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'relay-unconfigured');
    assert.ok(json.message.includes('RELAY_URL'));
    assert.equal(json.image, undefined);
  } finally {
    global.fetch = originalFetch;
    if (savedRelay === undefined) delete process.env.RELAY_URL; else process.env.RELAY_URL = savedRelay;
    if (savedRoom === undefined) delete process.env.PARTY_ROOM_CODE; else process.env.PARTY_ROOM_CODE = savedRoom;
  }
});

test('Generate API has no artificial rate limit, prompt length cap, or body size cap for local model usage', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-ok' }) }, async (calls) => {
    for (let i = 0; i < 30; i++) {
      const res = await POST(gpuRequest('203.0.113.1', { prompt: `prompt ${i}` }));
      assert.equal(res.status, 200);
    }
    const longPrompt = 'a'.repeat(1500);
    const bigSketch = `data:image/jpeg;base64,${Buffer.from('x'.repeat(130000)).toString('base64')}`;
    const res = await POST(gpuRequest('203.0.113.1', { prompt: longPrompt, sketch: bigSketch }));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 31);
    assert.equal(JSON.parse(calls[30].init.body).prompt, longPrompt);
  });
});

test('Generate API uses only the local GPU relay and never calls cloud providers or returns demo art', async () => {
  await withProviders({ [RELAY]: fails(503, { error: 'no-worker' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.20', { prompt: 'a red apple' }));
    const json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'no-worker');
    assert.ok(json.message.includes('No local GPU worker'));
    assert.equal(json.image, undefined);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.startsWith(RELAY));
  });
});
