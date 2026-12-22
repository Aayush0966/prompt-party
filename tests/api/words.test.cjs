require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { POST } = require('../../app/api/words/route.ts');
const { CF, withProviders } = require('../support/providers.cjs');

const POLL = 'https://text.pollinations.ai';
const req = (body) => new Request('http://localhost/api/words', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const cfSays = (text) => async () => Response.json({ result: { response: text } });

test('Words route returns validated AI themes from Cloudflare, dropping dupes and avoided words', async () => {
  const themes = ['Neon Jungle', 'Breakfast World', 'neon jungle', 'Space', 'Tiny Olympics'];
  await withProviders({ [CF]: cfSays(JSON.stringify(themes)) }, async (calls) => {
    const res = await POST(req({ kind: 'themes', count: 4, avoid: ['Space'] }));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).items, ['Neon Jungle', 'Breakfast World', 'Tiny Olympics']);
    assert.equal(calls.length, 1, 'Cloudflare answered, no fallback needed');
    assert.ok(calls[0].url.includes('@cf/meta/llama'), 'a text model is used, not an image model');
  });
});

test('Words route falls back to Pollinations when Cloudflare cannot answer', async () => {
  await withProviders({
    [CF]: cfSays('no json here'),
    [POLL]: async () => new Response(JSON.stringify([['volcano', 'earthquake'], ['piano', 'trumpet']])),
  }, async () => {
    const res = await POST(req({ kind: 'pairs', count: 2, avoid: [] }));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).items, [['volcano', 'earthquake'], ['piano', 'trumpet']]);
  });
});

test('Words route validates subject lookalikes, answers 503 when no provider delivers, and rejects bad kinds', async () => {
  const good = [{ s: 'teapot', like: ['kettle', 'watering can', 'coffee pot'] }, { s: 'broken', like: ['only-one'] }];
  await withProviders({ [CF]: cfSays(JSON.stringify(good)) }, async () => {
    const res = await POST(req({ kind: 'subjects', count: 2, avoid: [] }));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).items, [{ s: 'teapot', like: ['kettle', 'watering can', 'coffee pot'] }]);
  });
  await withProviders({ [CF]: cfSays('nope'), [POLL]: async () => new Response('still nope') }, async () => {
    const res = await POST(req({ kind: 'subjects', count: 2, avoid: [] }));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'words-unavailable');
  });
  const bad = await POST(req({ kind: 'bogus', count: 2, avoid: [] }));
  assert.equal(bad.status, 400);
});

test('Words route limits how often one address can spend the AI allowance', async () => {
  await withProviders({ [CF]: cfSays(JSON.stringify(['Neon Jungle', 'Breakfast World'])) }, async (calls) => {
    let last;
    for (let i = 0; i < 21; i++) last = await POST(req({ kind: 'themes', count: 2, avoid: [] }));
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
    assert.equal(calls.length, 20, 'a limited request never reaches a provider');
  });
});
