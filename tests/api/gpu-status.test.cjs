require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RELAY, clearProviderEnv, ok, withProviders } = require('../support/providers.cjs');

clearProviderEnv();

test('GPU status reports connected friends, stays silent without a relay, and survives a dead relay', async () => {
  const { GET } = require('../../app/api/gpu-status/route.ts');
  await withProviders({ [RELAY]: ok({ online: 2 }) }, async (calls) => {
    assert.deepEqual(await (await GET()).json(), { configured: true, online: 2 });
    assert.equal(calls[0].url, `${RELAY}/status?roomCode=room-secret`);
  });
  await withProviders({ [RELAY]: () => { throw new Error('relay down'); } }, async () => {
    assert.deepEqual(await (await GET()).json(), { configured: true, online: 0 });
  });
  await withProviders({}, async (calls) => {
    assert.deepEqual(await (await GET()).json(), { configured: false, online: 0 });
    assert.equal(calls.length, 0);
  }, { RELAY_URL: '' });
});
