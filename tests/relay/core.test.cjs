require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RelayCore } = require('../../relay/src/relay-core.ts');
const { WORKER_STALE_MS } = require('../../relay/src/config.ts');
const { fakeClock, fakeSink } = require('../support/fakes.cjs');

const jobsSent = (sink) => sink.messages.filter((m) => m.type === 'job');
const relayJob = (extra = {}) => ({ roomCode: 'room-secret', prompt: 'a dragon', mode: 'text', width: 512, height: 512, seed: 7, ...extra });

test('Relay rejects wrong or missing room codes at every entry point', async () => {
  const relay = new RelayCore('room-secret', fakeClock());
  const sink = fakeSink();
  const denied = { ok: false, status: 403, error: 'bad-room-code' };
  assert.equal(relay.connect('wrong', 'w1', sink), false);
  assert.equal(relay.connect(undefined, 'w1', sink), false);
  assert.deepEqual(relay.status('nope'), denied);
  assert.deepEqual(await relay.generate(relayJob({ roomCode: 'wrong' })), denied);
  const { roomCode, ...noCode } = relayJob();
  assert.deepEqual(await relay.generate(noCode), denied);
  assert.ok(relay.connect('room-secret', 'w1', sink));
  assert.deepEqual(await relay.generate(noCode), denied);
  assert.equal(jobsSent(sink).length, 0, 'no job reaches a worker without the room code');
});

test('Relay hands jobs to idle workers round-robin and returns their images', async () => {
  const relay = new RelayCore('room-secret', fakeClock());
  const a = fakeSink(), b = fakeSink();
  relay.connect('room-secret', 'a', a);
  relay.connect('room-secret', 'b', b);
  const first = relay.generate(relayJob({ prompt: 'one' }));
  const second = relay.generate(relayJob({ prompt: 'two' }));
  assert.equal(jobsSent(a).length, 1); assert.equal(jobsSent(b).length, 1);
  assert.equal(jobsSent(a)[0].prompt, 'one'); assert.equal(jobsSent(b)[0].prompt, 'two');
  relay.receive('a', JSON.stringify({ type: 'result', jobId: jobsSent(a)[0].jobId, image: 'img-a' }));
  relay.receive('b', JSON.stringify({ type: 'error', jobId: jobsSent(b)[0].jobId, error: 'comfy down' }));
  assert.deepEqual(await first, { ok: true, image: 'img-a' });
  assert.deepEqual(await second, { ok: false, status: 503, error: 'worker-failed' });

  relay.receive('a', JSON.stringify({ type: 'ping' }));
  assert.equal(a.messages.at(-1).type, 'pong');

  const third = relay.generate(relayJob({ prompt: 'sketchy', mode: 'sketch', image: 'c2tldGNo' }));
  const sent = [...jobsSent(a), ...jobsSent(b)].find((m) => m.prompt === 'sketchy');
  assert.equal(sent.mode, 'sketch'); assert.equal(sent.image, 'c2tldGNo');
  const owner = jobsSent(a).includes(sent) ? 'a' : 'b';
  const other = owner === 'a' ? 'b' : 'a';
  relay.receive(other, JSON.stringify({ type: 'result', jobId: sent.jobId, image: 'forged' }));
  relay.receive(owner, JSON.stringify({ type: 'result', jobId: sent.jobId, image: 'img-3' }));
  assert.deepEqual(await third, { ok: true, image: 'img-3' });
});

test('Relay prefers the named worker, and falls back to any worker when it is offline', async () => {
  const relay = new RelayCore('room-secret', fakeClock());
  const mine = fakeSink(), friend = fakeSink();
  relay.connect('room-secret', 'a', mine, undefined, 'my-pc');
  relay.connect('room-secret', 'b', friend, undefined, 'friend-pc');

  // Both idle: without a preference the jobs would split; with one,
  // every job goes to the friend's GPU.
  const first = relay.generate(relayJob({ prompt: 'one', worker: 'friend-pc' }));
  const second = relay.generate(relayJob({ prompt: 'two', worker: 'FRIEND-PC' }));
  assert.equal(jobsSent(friend).length, 2, 'named worker takes every job while online (case-insensitive)');
  assert.equal(jobsSent(mine).length, 0);
  relay.receive('b', JSON.stringify({ type: 'result', jobId: jobsSent(friend)[0].jobId, image: 'img-1' }));
  relay.receive('b', JSON.stringify({ type: 'result', jobId: jobsSent(friend)[1].jobId, image: 'img-2' }));
  assert.deepEqual(await first, { ok: true, image: 'img-1' });
  assert.deepEqual(await second, { ok: true, image: 'img-2' });

  // The preferred worker disconnects: the next job falls back instead
  // of failing, so the game keeps running on the other GPU.
  relay.disconnect('b');
  const third = relay.generate(relayJob({ prompt: 'three', worker: 'friend-pc' }));
  assert.equal(jobsSent(mine).length, 1, 'offline preference falls back to any live worker');
  relay.receive('a', JSON.stringify({ type: 'result', jobId: jobsSent(mine)[0].jobId, image: 'img-3' }));
  assert.deepEqual(await third, { ok: true, image: 'img-3' });
  // The preference itself is never forwarded to the worker.
  assert.equal(jobsSent(mine)[0].worker, undefined);
});

test('Relay fails fast with no-worker, and fails a dropped worker’s job immediately with worker-failed', async () => {
  const clock = fakeClock();
  const relay = new RelayCore('room-secret', clock);
  assert.deepEqual(await relay.generate(relayJob()), { ok: false, status: 503, error: 'no-worker' });
  assert.equal(clock.pending(), 0);

  const dropped = fakeSink();
  relay.connect('room-secret', 'd', dropped);
  const lost = relay.generate(relayJob());
  relay.disconnect('d');
  assert.deepEqual(await lost, { ok: false, status: 503, error: 'worker-failed' });
});

test('Relay has no artificial room rate limit or prompt/image size caps, and drops silent workers', async () => {
  const clock = fakeClock();
  const relay = new RelayCore('room-secret', clock);
  const sink = fakeSink();
  relay.connect('room-secret', 'w', sink);
  for (let i = 0; i < 60; i++) {
    const pending = relay.generate(relayJob({ prompt: `${'p'.repeat(500)}-${i}` }));
    relay.receive('w', JSON.stringify({ type: 'result', jobId: jobsSent(sink).at(-1).jobId, image: `img${i}` }));
    assert.deepEqual(await pending, { ok: true, image: `img${i}` });
  }

  const quiet = fakeSink();
  relay.connect('room-secret', 'q', quiet);
  clock.advance(WORKER_STALE_MS + 1);
  relay.receive('w', JSON.stringify({ type: 'ping' }));
  assert.deepEqual(relay.status('room-secret'), { ok: true, online: 1 });
  assert.equal(quiet.closed, true, 'a silent worker is closed and dropped');
});
