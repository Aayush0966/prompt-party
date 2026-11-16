require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RelayCore } = require('../../relay/src/relay-core.ts');
const { JOB_TIMEOUT_MS, ROOM_LIMIT, WORKER_STALE_MS } = require('../../relay/src/config.ts');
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

test('Relay fails fast with no-worker, and fails a dropped or silent worker’s job with worker-failed', async () => {
  const clock = fakeClock();
  const relay = new RelayCore('room-secret', clock);
  assert.deepEqual(await relay.generate(relayJob()), { ok: false, status: 503, error: 'no-worker' });
  assert.equal(clock.pending(), 0, 'no worker means no timer is armed');

  const dropped = fakeSink();
  relay.connect('room-secret', 'd', dropped);
  const lost = relay.generate(relayJob());
  relay.disconnect('d');
  assert.deepEqual(await lost, { ok: false, status: 503, error: 'worker-failed' });

  const silent = fakeSink();
  relay.connect('room-secret', 's', silent);
  let settled = false;
  const stuck = relay.generate(relayJob()).then((result) => { settled = true; return result; });
  clock.advance(JOB_TIMEOUT_MS - 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false, 'still waiting just before the timeout');
  clock.advance(1);
  assert.deepEqual(await stuck, { ok: false, status: 503, error: 'worker-failed' });
});

test('Relay rate-limits each room and drops workers that stop heartbeating', async () => {
  const clock = fakeClock();
  const relay = new RelayCore('room-secret', clock);
  const sink = fakeSink();
  relay.connect('room-secret', 'w', sink);
  for (let i = 0; i < ROOM_LIMIT.max; i++) {
    const pending = relay.generate(relayJob({ prompt: `p${i}` }));
    relay.receive('w', JSON.stringify({ type: 'result', jobId: jobsSent(sink).at(-1).jobId, image: `img${i}` }));
    assert.deepEqual(await pending, { ok: true, image: `img${i}` });
  }
  assert.deepEqual(await relay.generate(relayJob()), { ok: false, status: 429, error: 'rate-limited' });

  clock.advance(ROOM_LIMIT.windowMs);
  relay.receive('w', JSON.stringify({ type: 'ping' }));
  const again = relay.generate(relayJob({ prompt: 'after the window' }));
  relay.receive('w', JSON.stringify({ type: 'result', jobId: jobsSent(sink).at(-1).jobId, image: 'late' }));
  assert.deepEqual(await again, { ok: true, image: 'late' });

  const quiet = fakeSink();
  relay.connect('room-secret', 'q', quiet);
  clock.advance(WORKER_STALE_MS + 1);
  relay.receive('w', JSON.stringify({ type: 'ping' }));
  assert.deepEqual(relay.status('room-secret'), { ok: true, online: 1 });
  assert.equal(quiet.closed, true, 'a silent worker is closed and dropped');
});
