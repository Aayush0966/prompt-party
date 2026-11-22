const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (id, ...args) { return resolve.call(this, id.startsWith('@/') ? path.join(__dirname, '..', id.slice(2)) : id, ...args); };
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const { HostEngine } = require('../lib/engine.ts');
const { SUBJECTS } = require('../lib/modes.ts');
const { SABOTAGE_THEMES } = require('../lib/challenges.ts');
const { POST } = require('../app/api/generate/route.ts');
const sketch = 'data:image/jpeg;base64,/9j/2Q==';
// Route tests must never reach a real GPU relay, Cloudflare or Pollinations.
for (const key of ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV']) delete process.env[key];

const offline = async () => { throw new Error('offline'); };

function fixture(mode = 'copy', count = 3) {
  const realSet = global.setTimeout, realClear = global.clearTimeout, realFetch = global.fetch, realNow = Date.now;
  let clock = 100000, seq = 0;
  const timers = new Map(), messages = [], requests = [];
  global.setTimeout = (fn, ms) => { timers.set(++seq, { fn, at: clock + ms }); return seq; };
  global.clearTimeout = id => timers.delete(id);
  Date.now = () => clock;
  global.fetch = async (_url, init) => { requests.push(JSON.parse(init.body)); return { json: async () => ({ image: 'data:image/svg+xml,test', demo: false }) }; };
  const options = { code: 'ABCD', hostId: 'p0', hostName: 'Host', mode, onState() {}, onImage() {}, sendImage: async () => {}, send: m => messages.push(m) };
  const engine = new HostEngine(options);
  const ids = Array.from({ length: count }, (_, i) => `p${i}`);
  ids.slice(1).forEach(id => engine.hello(id, id));
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const advance = async ms => {
    await flush();
    const end = clock + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); clock = next[1].at; next[1].fn(); await flush();
    }
    clock = end; await flush();
  };
  const own = id => messages.findLast(m => m.t === 'mine' && m.to === id)?.id;
  const owner = image => messages.findLast(m => m.t === 'mine' && m.id === image)?.to;
  const secret = id => messages.findLast(m => m.t === 'private' && m.to === id)?.data;
  return { engine, options, ids, messages, requests, advance, own, owner, secret, restore() { engine.destroy(); global.setTimeout = realSet; global.clearTimeout = realClear; global.fetch = realFetch; Date.now = realNow; } };
}

test('Copy the Picture: a secret target is dealt, everyone recreates it, the room votes and the best copy is paid', async () => {
  const f = fixture('copy', 3);
  try {
    f.engine.start();
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'generating');
    assert.equal(s.genTotal, 1);
    await f.advance(100);
    s = f.engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 1);
    assert.equal(s.totalRounds, 3);
    assert.ok(s.targetImage, 'the target picture is on screen while writing');
    assert.equal(s.copyResult, null);
    const { COPY_TARGETS } = require('../lib/challenges.ts');
    assert.ok(!COPY_TARGETS.some((tp) => JSON.stringify(s).includes(tp)), 'target prompt is not leaked');
    assert.ok(f.requests.some((r) => COPY_TARGETS.includes(r.prompt)), 'target generated from the bank');

    f.ids.forEach((id) => f.engine.prompt(id, `copy by ${id}`));
    await f.advance(900);
    s = f.engine.snapshot();
    assert.equal(s.phase, 'vote');
    assert.equal(s.gallery.length, 3);
    assert.equal(s.copyResult, null, 'nothing is revealed before the vote resolves');
    f.ids.forEach((id) => assert.ok(f.requests.some((r) => r.prompt === `copy by ${id}`)));

    f.engine.vote('p0', 'p1');
    assert.deepEqual(f.engine.snapshot().copyVotes, { p0: 'p1' }, 'copy votes are visible live while the vote is open');
    f.engine.vote('p1', 'p1');
    f.engine.vote('p2', 'p1');
    s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.copyResult.winner, 'p1');
    const win = s.copyResult.entries.find((e) => e.owner === 'p1');
    assert.equal(win.prompt, 'copy by p1');
    assert.equal(win.votes, 3);
    assert.ok(COPY_TARGETS.includes(s.copyResult.targetPrompt), 'the reveal publishes the target prompt');
    assert.equal(s.players.find((p) => p.id === 'p1').score, 250);
    f.engine.skip();
    s = f.engine.snapshot();
    assert.equal(s.phase, 'scores');
    assert.equal(s.roundDelta['p1'], 250);

    for (let round = 2; round <= 3; round++) {
      await f.advance(9000 + 100);
      s = f.engine.snapshot();
      assert.equal(s.phase, 'write');
      assert.equal(s.round, round);
      f.ids.forEach((id) => f.engine.prompt(id, `round ${round} copy by ${id}`));
      await f.advance(900);
      f.engine.vote('p0', 'p0'); f.engine.vote('p1', 'p0'); f.engine.vote('p2', 'p0');
      assert.equal(f.engine.snapshot().copyResult.winner, 'p0');
      f.engine.skip();
      assert.equal(f.engine.snapshot().phase, 'scores');
    }
    await f.advance(9000 + 100);
    assert.equal(f.engine.snapshot().phase, 'final');
    assert.ok(f.engine.snapshot().players.find((p) => p.id === 'p0').score > 0);
  } finally {
    f.restore();
  }
});

test('Copy the Picture: a timed-out round fills in fallbacks, and a tied vote pays votes only with no bonus', async () => {
  const f = fixture('copy', 2);
  try {
    f.engine.start();
    await f.advance(100);
    assert.equal(f.engine.snapshot().phase, 'write');
    await f.advance(62500 + 900);
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'vote');
    assert.equal(s.gallery.length, 2);
    f.engine.vote('p0', 'p1');
    f.engine.vote('p1', 'p0');
    s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.copyResult.winner, null);
    assert.equal(s.players.find((p) => p.id === 'p0').score, 50);
    assert.equal(s.players.find((p) => p.id === 'p1').score, 50);
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'scores');
  } finally {
    f.restore();
  }
});

test('Vote phases have no timer: they end only when every online player has voted', async () => {
  const s = fixture('sabotage');
  try {
    s.engine.start();
    s.ids.forEach((id) => s.engine.prompt(id, `${id} dragon`));
    await s.advance(900);
    s.engine.skip();
    assert.equal(s.engine.snapshot().phase, 'vote');
    assert.equal(s.engine.snapshot().endsIn, 0, 'the vote snapshot carries no deadline');
    assert.equal(s.engine.snapshot().duration, 0, 'the vote phase has no duration');
    // Everyone but the last player votes; a long wait changes nothing.
    s.ids.slice(0, -1).forEach((id) => s.engine.vote(id, s.ids[0]));
    await s.advance(120000);
    assert.equal(s.engine.snapshot().phase, 'vote', 'no timer can end the vote early');
    s.engine.vote(s.ids[s.ids.length - 1], s.ids[0]);
    assert.equal(s.engine.snapshot().phase, 'reveal', 'the last vote ends the phase at once');
  } finally { s.restore(); }

  const c = fixture('copy');
  try {
    c.engine.start();
    await c.advance(100);
    c.ids.forEach((id) => c.engine.prompt(id, `copy by ${id}`));
    await c.advance(900);
    assert.equal(c.engine.snapshot().phase, 'vote');
    assert.equal(c.engine.snapshot().endsIn, 0, 'copy votes carry no deadline either');
    c.ids.slice(0, -1).forEach((id) => c.engine.vote(id, c.ids[0]));
    await c.advance(120000);
    assert.equal(c.engine.snapshot().phase, 'vote');
    c.engine.vote(c.ids[c.ids.length - 1], c.ids[0]);
    assert.equal(c.engine.snapshot().phase, 'reveal');
  } finally { c.restore(); }
});

test('AI-invented words replace the banks when the words service answers', async () => {
  const themes = ['Neon jungle', 'Breakfast world', 'Tiny Olympics', 'Pirate school', 'Cloud fishing', 'Robot garden'];
  const f = fixture('sabotage');
  const stub = global.fetch;
  global.fetch = async (url, init) => (String(url).includes('/api/words') ? { json: async () => ({ items: themes }) } : stub(url, init));
  try {
    f.engine.refillWords();
    await f.advance(0);
    f.engine.start();
    assert.ok(themes.includes(f.engine.snapshot().challenge), 'the round theme is AI-invented, not from the bank');
    const first = f.engine.snapshot().challenge;
    f.ids.forEach((id) => f.engine.prompt(id, `${id} dragon`));
    await f.advance(900);
    f.engine.skip();
    f.ids.forEach((id) => f.engine.vote(id, f.ids[0]));
    assert.equal(f.engine.snapshot().phase, 'reveal');
    f.engine.skip(); f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'write');
    assert.equal(f.engine.snapshot().round, 2);
    assert.ok(themes.includes(f.engine.snapshot().challenge), 'round 2 also uses an AI theme');
    assert.notEqual(f.engine.snapshot().challenge, first, 'themes do not repeat inside a game');
  } finally { global.fetch = stub; f.restore(); }
});

test('AI-invented draw subjects arrive with their own lookalikes for the guess choices', async () => {
  const subjects = Array.from({ length: 24 }, (_, i) => ({ s: `gadget ${i}`, like: [`widget ${i}`, `gizmo ${i}`, `thingamajig ${i}`] }));
  const f = fixture('draw');
  const stub = global.fetch;
  global.fetch = async (url, init) => (String(url).includes('/api/words') ? { json: async () => ({ items: subjects }) } : stub(url, init));
  try {
    f.engine.refillWords();
    await f.advance(0);
    f.engine.start();
    const dealt = f.ids.map((id) => f.secret(id).word);
    assert.ok(dealt.every((w) => subjects.some((x) => x.s === w)), 'every sketch subject is AI-invented');
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'guess');
    const s = f.engine.snapshot();
    const ownerId = f.owner(s.gallery[s.current]);
    const entry = subjects.find((x) => x.s === f.secret(ownerId).word);
    const expected = new Set([entry.s, ...entry.like]);
    assert.equal(s.choices.length, 4);
    assert.ok(s.choices.every((c) => expected.has(c)), 'guess options are the AI lookalikes of the AI subject');
  } finally { global.fetch = stub; f.restore(); }
});

test('Sabotage deals a theme, the AI secretly recreates one random image, and the party votes Among Us-style', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.engine.setMode('draw');
    assert.equal(f.engine.snapshot().mode, 'sabotage');
    // A broad theme is dealt publicly; players prompt anything on it.
    const theme = f.engine.snapshot().challenge;
    assert.ok(SABOTAGE_THEMES.includes(theme), `theme ${theme} comes from the theme list`);
    f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'discuss');
    // Exactly one generation request differs from its maker's exact
    // prompt: that is the AI's own rewrite of the selected player.
    const odd = f.requests.filter(r => !f.ids.some(id => r.prompt === `${id} dragon`));
    assert.equal(odd.length, 1, 'exactly one image is recreated from an AI prompt');
    const owner = f.ids.find(id => odd[0].prompt.startsWith(`${id} dragon, `));
    assert.ok(owner, 'the recreated image belongs to a real player');
    const twist = odd[0].prompt.slice(`${owner} dragon, `.length);
    assert.ok(twist.length > 0);
    // The pick stays secret while discussing and voting: no result, and
    // the twist appears nowhere in the public snapshot.
    const during = f.engine.snapshot();
    assert.equal(during.sabotageResult, null);
    assert.ok(!JSON.stringify(during).includes(twist), 'the AI alteration must not leak before the reveal');
    assert.deepEqual(Object.values(during.imageOwners).sort(), [...f.ids].sort(), 'every image is labelled with its maker');
    // Discussion chat is open in the discuss phase.
    assert.equal(f.engine.chat('p0', 'picture 2 looks off-theme'), true);
    assert.equal(f.engine.snapshot().discussion.length, 1);
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'vote');
    // Among Us rules: anyone can vote for anyone, including themselves.
    assert.equal(f.engine.vote(owner, owner), true, 'self-votes are allowed');
    f.ids.filter(id => id !== owner).forEach(id => f.engine.vote(id, owner));
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.sabotageResult.owner, owner);
    assert.equal(s.sabotageResult.caught, true);
    assert.equal(s.sabotageResult.accused, owner);
    assert.equal(s.sabotageResult.prompt, `${owner} dragon`);
    assert.equal(s.sabotageResult.aiPrompt, odd[0].prompt);
    assert.deepEqual(s.sabotageResult.votes, Object.fromEntries(f.ids.map(id => [id, owner])));
    // Every correct voter earns 200.
    s.players.forEach(pl => assert.equal(pl.score, 200, `${pl.id} voted right`));
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'scores');
  } finally { f.restore(); }
});

test('Drawing uses real sketch input, private subjects, four choices and correct subject scoring', async () => {
  const f = fixture('draw');
  try {
    f.engine.start();
    assert.equal(f.engine.snapshot().duration, 30000);
    assert.equal(new Set(f.ids.map(id => f.secret(id).word)).size, 3);
    f.engine.sketch('p0', 'invalid');
    f.engine.prompt('p0', 'cheat');
    assert.equal(f.engine.snapshot().submitted.length, 0);
    f.ids.forEach(id => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.ok(f.requests.every(r => r.sketch === sketch));
    assert.ok(f.requests.every(r => !SUBJECTS.includes(r.prompt)));
    const s = f.engine.snapshot(), image = s.gallery[0], owner = f.owner(image);
    assert.equal(new Set(s.choices).size, 4);
    assert.ok(s.choices.includes(f.secret(owner).word));
    f.ids.filter(id => id !== owner).forEach(id => f.engine.guess(id, image, f.secret(owner).word));
    await f.advance(700);
    assert.equal(f.engine.snapshot().reveal.ownerPoints, 0);
    assert.equal(f.engine.snapshot().reveal.sketch, sketch);
    assert.ok(f.engine.snapshot().reveal.guesses.every(g => g.correct && g.points === 150));
    f.engine.skip(); await f.advance(15000);
    assert.equal(f.engine.snapshot().reveal.ownerPoints, 100);
  } finally { f.restore(); }
});

test('Impostor conceals roles until voting, scores teams, picks a random impostor and ends after three rounds', async () => {
  const f = fixture('impostor', 4), impostors = [];
  try {
    f.engine.start();
    for (let round = 1; round <= 3; round++) {
      const words = f.ids.map(id => f.secret(id).word);
      const impostor = f.ids.find(id => words.filter(w => w === f.secret(id).word).length === 1);
      impostors.push(impostor);
      f.ids.forEach(id => f.engine.prompt(id, `a picture of ${f.secret(id).word}`));
      await f.advance(900);
      const s = f.engine.snapshot();
      assert.equal(s.phase, 'discuss'); assert.equal(s.impostorResult, null);
      // Image owners are shown from discussion onward: the maker is part of
      // the discussion, and tapping a picture votes for its maker. Only the
      // secret words stay hidden.
      assert.equal(Object.keys(s.imageOwners).length, 4);
      assert.ok(s.gallery.every(id => f.ids.includes(s.imageOwners[id])));
      assert.ok(!JSON.stringify(s).includes('"word"'));
      f.engine.vote('p0', 'p1'); assert.equal(f.engine.snapshot().guessed.length, 0);
      await f.advance(30000);
      assert.equal(f.engine.snapshot().phase, 'vote');
      f.engine.vote(impostor, impostor); assert.equal(f.engine.snapshot().guessed.length, 0);
      f.ids.forEach(id => f.engine.vote(id, id === impostor ? f.ids.find(p => p !== id) : impostor));
      const result = f.engine.snapshot().impostorResult;
      assert.deepEqual(result.impostors, [impostor]); assert.equal(result.caught, true);
      assert.equal(Object.keys(f.engine.snapshot().imageOwners).length, 4);
      f.engine.skip();
      const delta = f.engine.snapshot().roundDelta;
      assert.equal(delta[impostor], 0); assert.ok(f.ids.filter(id => id !== impostor).every(id => delta[id] === 200));
      f.engine.skip();
    }
    // The impostor is a fresh random pick every round, so it may repeat:
    // the test only checks each round had a real participant as impostor.
    assert.ok(impostors.every(id => f.ids.includes(id)));
    assert.equal(f.engine.snapshot().phase, 'final');
    f.engine.reset(); assert.equal(f.engine.snapshot().impostorResult, null);
  } finally { f.restore(); }
});

test('Impostor plays with two players, ties mean survival, and the impostor is re-drawn every round', async () => {
  // Two players can play: if both vote, the vote ties 1-1, ties mean
  // survival, and the impostor escapes — harsh, but a complete game.
  const two = fixture('impostor', 2);
  try {
    two.engine.start();
    assert.equal(two.engine.snapshot().phase, 'write', 'impostor starts with two players');
    two.ids.forEach(id => two.engine.prompt(id, 'mystery'));
    await two.advance(900); two.engine.skip();
    assert.equal(two.engine.snapshot().phase, 'vote');
    two.engine.vote('p0', 'p1'); two.engine.vote('p1', 'p0');
    const r2 = two.engine.snapshot().impostorResult;
    assert.equal(r2.caught, false, 'a 1-1 tie lets the impostor survive');
    assert.equal(r2.eliminated, null);
    assert.equal(two.engine.snapshot().players.find(p => p.id === r2.impostors[0]).score, 300);
  } finally { two.restore(); }
  const f = fixture('impostor', 3);
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, 'mystery'));
    await f.advance(900); f.engine.skip();
    // A three-way tie: every player votes for a different target.
    f.engine.vote('p0', 'p1'); f.engine.vote('p1', 'p2'); f.engine.vote('p2', 'p0');
    const r = f.engine.snapshot().impostorResult;
    assert.equal(r.caught, false); assert.equal(r.eliminated, null);
    assert.equal(f.engine.snapshot().players.find(p => p.id === r.impostors[0]).score, 300);
    f.engine.skip(); f.engine.skip();
    // The next round draws a fresh impostor at random: it may be the same
    // player again, so the test only checks the round plays through with a
    // valid impostor.
    f.ids.forEach(id => f.engine.prompt(id, 'mystery'));
    await f.advance(900); f.engine.skip();
    // No vote timer anymore: the round only resolves once everyone voted.
    f.engine.vote('p0', 'p1'); f.engine.vote('p1', 'p0'); f.engine.vote('p2', 'p0');
    assert.ok(f.ids.includes(f.engine.snapshot().impostorResult.impostors[0]));

  } finally { f.restore(); }
});

test('Timeouts auto-complete submissions and reconnect replays private state', async () => {
  for (const mode of ['copy', 'sabotage', 'draw', 'impostor']) {
    const f = fixture(mode, mode === 'draw' ? 2 : 3);
    try {
      f.engine.start();
      if (mode === 'impostor' || mode === 'draw') {
        const before = f.messages.length;
        f.engine.leave('p1'); f.engine.hello('p1', 'again');
        assert.ok(f.messages.slice(before).some(m => m.t === 'private' && m.to === 'p1'));
      }
      await f.advance(mode === 'draw' ? 32500 : 62500);
      await f.advance(900);
      if (mode === 'copy') {
        assert.equal(f.engine.snapshot().phase, 'vote');
      } else {
        assert.equal(f.engine.snapshot().phase, mode === 'impostor' || mode === 'sabotage' ? 'discuss' : 'guess');
      }
    } finally { f.restore(); }
  }
});

test('Room limits reject a ninth player and require two before starting', () => {
  const f = fixture('copy', 1);
  try {
    f.engine.start(); assert.equal(f.engine.snapshot().phase, 'lobby');
    for (let i = 1; i <= 8; i++) f.engine.hello(`p${i}`, 'Player');
    assert.equal(f.engine.snapshot().players.length, 8);
    assert.ok(f.messages.some(m => m.t === 'reject' && m.to === 'p8'));
  } finally { f.restore(); }
});

test('Generate API uses local GPU relay only and returns clear errors instead of demo art', async () => {
  const originalFetch = global.fetch;
  const savedRelay = process.env.RELAY_URL, savedRoom = process.env.PARTY_ROOM_CODE, savedDeployEnv = process.env.DEPLOY_ENV;
  const request = body => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    delete process.env.RELAY_URL; delete process.env.PARTY_ROOM_CODE;
    process.env.DEPLOY_ENV = 'local';
    global.fetch = offline;
    let res = await POST(request({ prompt: 'mystery', sketch }));
    let json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error, 'relay-unconfigured');
    assert.ok(json.message.includes('RELAY_URL'));
    res = await POST(request({ prompt: 'mystery', sketch: 'https://bad' })); assert.equal(res.status, 400);
    res = await POST(request({})); assert.equal(res.status, 400);

    process.env.RELAY_URL = 'https://relay.test'; process.env.PARTY_ROOM_CODE = 'room-secret';
    const calls = [];
    global.fetch = async (url, init) => { calls.push({ url, init }); return Response.json({ image: 'gpu-encoded-image' }); };
    res = await POST(request({ prompt: 'dragon' })); json = await res.json();
    assert.equal(json.demo, false); assert.equal(json.provider, 'gpu');
    assert.equal(calls[0].url, 'https://relay.test/generate');
    assert.equal(JSON.parse(calls[0].init.body).mode, 'text');
    await POST(request({ prompt: 'enhance this sketch', sketch }));
    assert.equal(JSON.parse(calls[1].init.body).mode, 'sketch');
    assert.equal(JSON.parse(calls[1].init.body).image, sketch.split(',')[1]);
    global.fetch = async () => { throw new Error('offline'); };
    res = await POST(request({ prompt: 'mystery', sketch })); assert.equal(res.status, 503);
  } finally {
    global.fetch = originalFetch;
    if (savedRelay === undefined) delete process.env.RELAY_URL; else process.env.RELAY_URL = savedRelay;
    if (savedRoom === undefined) delete process.env.PARTY_ROOM_CODE; else process.env.PARTY_ROOM_CODE = savedRoom;
    if (savedDeployEnv === undefined) delete process.env.DEPLOY_ENV; else process.env.DEPLOY_ENV = savedDeployEnv;
  }
});

test('All new modes finish three rounds at their minimum and 8 players', async () => {
  // Every mode's minimum is now 2 players. Timed phases run on their
  // deadlines; vote phases have no timer, so the driver casts a vote
  // for every player whenever a vote is open.

  for (const mode of ['sabotage', 'draw', 'impostor']) for (const count of [2, 8]) {
    const f = fixture(mode, count);
    try {
      f.engine.start();
      for (let i = 0; i < 300 && f.engine.snapshot().phase !== 'final'; i++) {
        const s = f.engine.snapshot();
        if (s.phase === 'vote') {
          const owners = [...new Set(Object.values(s.imageOwners))];
          f.ids.forEach((id) => f.engine.vote(id, owners.find((o) => o !== id) ?? owners[0]));
        } else await f.advance(70000);
      }
      assert.equal(f.engine.snapshot().phase, 'final', `${mode}/${count} players`);
      assert.equal(f.engine.snapshot().round, 3);
      assert.ok(f.engine.snapshot().players.every(p => Number.isFinite(p.score)));
    } finally { f.restore(); }
  }
});

test('Impostor chat accepts participant discussion only and limits message length and frequency', async () => {
  const f = fixture('impostor');
  try {
    f.engine.start(); f.engine.chat('p0', 'too early');
    assert.equal(f.engine.snapshot().discussion.length, 0);
    f.ids.forEach(id => f.engine.prompt(id, 'secret picture')); await f.advance(900);
    f.engine.chat('outsider', 'spoiler'); f.engine.chat('p0', 'x'.repeat(300)); f.engine.chat('p0', 'too fast');
    assert.equal(f.engine.snapshot().discussion.length, 1);
    assert.equal(f.engine.snapshot().discussion[0].text.length, 200);
    await f.advance(1000); f.engine.chat('p0', 'now allowed');
    assert.equal(f.engine.snapshot().discussion.length, 2);
    f.engine.skip(); f.engine.skip(); f.engine.skip(); f.engine.skip();
    assert.equal(f.engine.snapshot().discussion.length, 0);
  } finally { f.restore(); }
});

test('A mode ends cleanly if fewer than its minimum players remain at the next round boundary', async () => {
  const f = fixture('sabotage', 3);
  try {
    // Minimum is 2 now, so two of the three must leave before the game ends early.
    f.engine.start(); f.engine.leave('p1'); f.engine.leave('p2'); await f.advance(200000);
    // The vote has no timer: it waits for the one player still online.
    assert.equal(f.engine.snapshot().phase, 'vote');
    f.engine.vote('p0', Object.values(f.engine.snapshot().imageOwners)[0]);
    await f.advance(60000);
    assert.equal(f.engine.snapshot().phase, 'final'); assert.equal(f.engine.snapshot().round, 1);
  } finally { f.restore(); }
});

require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, file);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

test('Home/lobby selectors and every new phase render meaningful controls and reveals', async () => {
  const render = (name, g) => renderToStaticMarkup(React.createElement(require(`../components/${name}.tsx`).default, { g }));
  const api = f => ({ view: { state: f.engine.snapshot(), deadline: Date.now() + f.engine.snapshot().endsIn }, privateRound: f.secret('p0'), images: {}, mine: [], meId: 'p0', isHost: true, configured: true, busy: false, error: '', setMode() {}, submitPrompt() {}, sendDraft() {}, submitSketch() {}, submitSabotage() {}, submitGuess() {}, submitVote() {}, sendChat() {}, clearError() {}, skip() {} });
  const c = fixture('copy');
  try {
    c.engine.start();
    assert.equal(c.engine.snapshot().phase, 'generating', 'the round opens by generating the target');
    await c.advance(100);
    assert.equal(c.engine.snapshot().phase, 'write');
    const copyWriteHtml = render('Copy', api(c));
    assert.ok(copyWriteHtml.includes('Recreate it with words'));
    assert.ok(copyWriteHtml.includes('Copy this picture'), 'the target is on screen while writing');
    assert.ok(copyWriteHtml.includes('press Enter to lock it in'), 'prompt box hints Enter locks in');
    c.ids.forEach((id) => c.engine.prompt(id, `copy by ${id}`));
    await c.advance(900);
    assert.equal(c.engine.snapshot().phase, 'vote');
    c.engine.vote('p2', 'p1');
    const copyVoteHtml = render('Copy', api(c));
    assert.ok(copyVoteHtml.includes('Which copy matches best?'));
    assert.ok(!copyVoteHtml.includes('copy by p0'), 'prompts stay hidden while voting');
    assert.ok(copyVoteHtml.includes('title="p2"'), 'a cast vote shows the voter avatar on the picked copy live');
    c.engine.vote('p0', 'p1'); c.engine.vote('p1', 'p1'); c.engine.vote('p2', 'p1');
    assert.equal(c.engine.snapshot().phase, 'reveal');
    const copyRevealHtml = render('Copy', api(c));
    assert.ok(copyRevealHtml.includes('copy wins!'), 'reveal names the winning copy');
    assert.ok(copyRevealHtml.includes('copy by p1'), 'reveal shows the prompt behind the winning copy');
    assert.ok(copyRevealHtml.includes('The target was made from:'), 'reveal publishes the target prompt');
    assert.ok(copyRevealHtml.includes('+250'), 'three votes plus the bonus pay 250');
  } finally { c.restore(); }
  const f = fixture('sabotage');
  try {
    assert.ok(render('Home', api(f)).includes('Pick your party'));
    assert.ok(render('Lobby', api(f)).includes('Sabotage Party'));
    f.engine.start();
    const writeHtml = render('Write', api(f));
    assert.ok(writeHtml.includes('This round’s theme'), 'sabotage write screen leads with the theme');
    assert.ok(writeHtml.includes(f.engine.snapshot().challenge), 'the dealt theme is named on the write screen');
    f.ids.forEach(id => f.engine.prompt(id, 'a dragon'));
    await f.advance(900);
    const discussHtml = render('Sabotage', api(f));
    assert.ok(discussHtml.includes('Spot the sabotaged image'));
    assert.ok(discussHtml.includes('Party chat'));
    assert.ok(discussHtml.includes('Theme:'), 'discuss screen repeats the theme');
    f.engine.skip();
    assert.ok(render('Sabotage', api(f)).includes('Vote out the sabotage'));
    f.ids.forEach(id => f.engine.vote(id, 'p0'));
    const sabRevealHtml = render('Sabotage', api(f));
    assert.ok(sabRevealHtml.includes('The AI sabotaged'), 'reveal names the sabotaged player');
    assert.ok(sabRevealHtml.includes('The AI secretly used its own prompt'), 'reveal shows the AI prompt');
    assert.ok(sabRevealHtml.includes('votes'), 'reveal shows the compact Among Us voter board');
  } finally { f.restore(); }
  const d = fixture('draw');
  try {
    d.engine.start();
    const drawHtml = render('Draw', api(d));
    assert.ok(drawHtml.includes('<canvas'));
    assert.ok(drawHtml.includes('30 seconds'));
    d.ids.forEach(id => d.engine.sketch(id, sketch)); await d.advance(900);
    const s = d.engine.snapshot();
    const guesserHtml = render('Guess', api(d));
    assert.ok(guesserHtml.includes('What were they trying to draw?'));
    s.choices.forEach((choice) => assert.ok(guesserHtml.includes(choice)));
    const drawerHtml = render('Guess', { ...api(d), mine: [s.gallery[s.current]] });
    assert.ok(drawerHtml.includes('What were they trying to draw?'));
    s.choices.forEach((choice) => assert.ok(drawerHtml.includes(choice)));
    d.engine.skip(); assert.ok(render('Reveal', api(d)).includes('Drawn by'));
  } finally { d.restore(); }
  const i = fixture('impostor');
  try {
    i.engine.start(); assert.ok(render('Write', api(i)).includes('Your secret word'));
    i.ids.forEach(id => i.engine.prompt(id, 'secret picture')); await i.advance(900);
    assert.ok(render('Impostor', api(i)).includes('Party chat'));
    i.engine.skip(); assert.ok(render('Impostor', api(i)).includes('Vote out the impostor'));
    i.engine.skip(); assert.ok(render('Impostor', api(i)).includes('was the impostor'));
  } finally { i.restore(); }
});

test('Host refresh restores every timed phase, images and secrets without resetting deadlines or scores', async () => {
  for (const mode of ['copy', 'sabotage', 'draw', 'impostor']) {
    const f = fixture(mode);
    let current = f.engine;
    const refresh = async () => {
      const before = current.snapshot();
      const checkpoint = current.checkpoint();
      current.destroy();
      current = new HostEngine(f.options, checkpoint);
      current.resume();
      const after = current.snapshot();
      assert.equal(after.phase, before.phase, `${mode} restores ${before.phase}`);
      assert.equal(after.endsIn, before.endsIn);
      assert.deepEqual(after.players, before.players);
      assert.deepEqual(after.submitted, before.submitted);
      assert.deepEqual(after.guessed, before.guessed);
      assert.deepEqual(after.gallery, before.gallery);
      assert.deepEqual(after.reveal, JSON.parse(JSON.stringify(before.reveal)));
    };
    try {
      current.start(); await f.advance(3000);
      if (mode === 'draw') current.sketch('p0', sketch); else current.prompt('p0', 'first prompt');
      await refresh();
      f.ids.slice(1).forEach(id => mode === 'draw' ? current.sketch(id, sketch) : current.prompt(id, `${id} prompt`));
      await f.advance(900);
      if (mode === 'copy') {
        assert.equal(current.snapshot().phase, 'vote');
        assert.ok(current.snapshot().targetImage, 'the target survives the refresh');
        await refresh();
        current.vote('p0', 'p1'); current.vote('p1', 'p1'); current.vote('p2', 'p0');
        assert.equal(current.snapshot().phase, 'reveal');
        assert.equal(current.snapshot().copyResult.winner, 'p1');
        await refresh();
        assert.equal(current.snapshot().players.find((pl) => pl.id === 'p1').score, 200, 'refresh does not pay the copy winner twice');
        current.skip();
        assert.equal(current.snapshot().phase, 'scores');
        await refresh();
        current.skip();
        assert.equal(current.snapshot().round, 2);
        continue;
      }
      if (mode === 'impostor' || mode === 'sabotage') {
        await refresh(); current.skip(); current.vote('p0', 'p1'); await refresh(); current.skip();
      } else {
        const s = current.snapshot(), image = s.gallery[s.current], owner = f.owner(image);
        const guesser = f.ids.find(id => id !== owner);
        current.guess(guesser, image, mode === 'draw' ? f.secret(owner).word : owner);
        await refresh(); current.skip();
      }
      await refresh();
      const scoreAtReveal = current.snapshot().players.map(p => p.score);
      await f.advance(8000);
      assert.deepEqual(current.snapshot().players.map(p => p.score), scoreAtReveal, 'refresh does not award reveal points twice');
      while (current.snapshot().phase !== 'scores') current.skip();
      await refresh(); current.skip();
      assert.equal(current.snapshot().round, 2);
    } finally { current.destroy(); f.restore(); }
  }
});

test('Refresh during generation restarts interrupted work and finishes the gallery', async () => {
  const f = fixture('draw'); let restored;
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.sketch(id, sketch));
    assert.equal(f.engine.snapshot().phase, 'generating');
    const checkpoint = f.engine.checkpoint(); f.engine.destroy();
    restored = new HostEngine(f.options, checkpoint); restored.resume();
    await f.advance(900);
    assert.equal(restored.snapshot().phase, 'guess'); assert.equal(restored.snapshot().gallery.length, 3);
  } finally { restored?.destroy(); f.restore(); }
});

test('Sabotage keeps the AI pick secret: no private packets and nothing leaks into the snapshot', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'discuss');
    // This mode has no private round data at all: nothing to request.
    f.messages.length = 0;
    f.engine.requestPrivate('outsider', 1); f.engine.requestPrivate('p0', 999); f.engine.requestPrivate('p0', 1);
    assert.ok(!f.messages.some(m => m.t === 'private'), 'sabotage sends no private packets');
    assert.equal(f.secret('p0'), undefined);
    const odd = f.requests.filter(r => !f.ids.some(id => r.prompt === `${id} dragon`));
    assert.equal(odd.length, 1);
    const twist = odd[0].prompt.split(', ').pop();
    assert.ok(!JSON.stringify(f.engine.snapshot()).includes(twist), 'the AI alteration stays hidden while discussing');
    f.engine.skip();
    assert.equal(f.engine.snapshot().sabotageResult, null);
    assert.ok(!JSON.stringify(f.engine.snapshot()).includes(twist), 'the AI alteration stays hidden while voting');
  } finally { f.restore(); }
});

test('Saved room metadata and host checkpoints survive reload and are cleared on explicit leave', () => {
  const oldStorage = global.sessionStorage;
  global.sessionStorage = Object.create({ getItem(key) { return this[key] ?? null; }, setItem(key, value) { this[key] = String(value); }, removeItem(key) { delete this[key]; } });
  const { readRoomSession, saveRoomSession, saveCheckpoint, readCheckpoint, clearRoomSession } = require('../lib/session.ts');
  try {
    const room = { code: 'ABCD', name: 'Noodle', role: 'host', mode: 'sabotage' };
    saveRoomSession(room); saveCheckpoint('saved-engine');
    sessionStorage.setItem('pp_draft_ABCD_1_twist', 'on fire');
    // Sessions carry a savedAt timestamp for the 2-hour expiry check.
    const saved = readRoomSession();
    assert.equal(saved.code, room.code); assert.equal(saved.name, room.name);
    assert.equal(saved.role, room.role); assert.equal(saved.mode, room.mode);
    assert.equal(typeof saved.savedAt, 'number');
    assert.equal(readCheckpoint(), 'saved-engine');
    clearRoomSession();
    assert.equal(readRoomSession(), null); assert.equal(readCheckpoint(), null);
    assert.equal(sessionStorage.getItem('pp_draft_ABCD_1_twist'), null);
  } finally { global.sessionStorage = oldStorage; }
});

test('Sabotage reveal board shows voter icons under the player they voted for', async () => {
  const render = (name, g) => renderToStaticMarkup(React.createElement(require(`../components/${name}.tsx`).default, { g }));
  const api = f => ({ view: { state: f.engine.snapshot(), deadline: Date.now() + f.engine.snapshot().endsIn }, privateRound: f.secret('p0'), images: {}, mine: [], meId: 'p0', isHost: true, configured: true, busy: false, error: '', setMode() {}, submitPrompt() {}, sendDraft() {}, submitSketch() {}, submitGuess() {}, submitVote() {}, sendChat() {}, clearError() {}, skip() {} });
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'discuss');
    f.engine.skip();
    // Among Us-style: p1 collects two votes (including a self-vote), p0 one.
    f.engine.vote('p0', 'p1'); f.engine.vote('p1', 'p1'); f.engine.vote('p2', 'p0');
    assert.equal(f.engine.snapshot().phase, 'reveal');
    const html = render('Sabotage', api(f));
    assert.ok(html.includes('title="'), 'voter icons are shown per player, names on the avatar stack');
    assert.ok(html.includes('2 votes'), 'the player with two votes shows the count');
    assert.ok(html.includes('1 vote'), 'the player with one vote shows the count');
    assert.ok(html.includes('sabotaged'), 'the sabotaged player is marked on the board');
    assert.ok(html.includes('The AI secretly used its own prompt'), 'the AI prompt is revealed');
  } finally { f.restore(); }
});

test('Realtime hook automatically rejoins player and host tabs after reload, preserving the sabotage round', async () => {
  const oldWindow = global.window, oldStorage = global.sessionStorage;
  const network = new Set();
  const storage = () => Object.create({ getItem(k) { return this[k] ?? null; }, setItem(k,v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } });
  const sb = {
    channel(name, options) {
      const handlers = [];
      const ch = { name, key: options.config.presence.key, tracked: null,
        on(type, filter, fn) { handlers.push({ type, event: filter.event, fn }); return ch; },
        emit(type, event, data) { handlers.filter(h => h.type === type && h.event === event).forEach(h => h.fn(data)); },
        subscribe(fn) { network.add(ch); queueMicrotask(() => { fn('SUBSCRIBED'); ch.emit('presence', 'sync', {}); }); },
        presenceState() { return Object.fromEntries([...network].filter(c => c.name === name && c.tracked).map(c => [c.key, [c.tracked]])); },
        async track(data) { ch.tracked = data; for (const c of network) if (c.name === name) c.emit('presence', 'join', { key: ch.key }); },
        async send(message) { for (const c of [...network]) if (c !== ch && c.name === name) c.emit('broadcast', 'msg', { payload: JSON.parse(JSON.stringify(message.payload)) }); return 'ok'; },
        async unsubscribe() { network.delete(ch); if (ch.tracked) for (const c of network) if (c.name === name) c.emit('presence', 'leave', { key: ch.key }); },
      };
      return ch;
    },
    async removeChannel(ch) { await ch.unsubscribe(); },
  };
  const session = require('../lib/session.ts');
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/useGame.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const equal = (a,b) => !!a && !!b && a.length === b.length && a.every((v,i) => Object.is(v,b[i]));
  const tick = async () => { for (let i=0; i<20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const tabs = [];
  function tab(store, { search = '', nickname = '' } = {}) {
    const nicknameStorage = storage();
    if (nickname) nicknameStorage.setItem('pp_name', nickname);
    let index = 0, disposed = false, scheduled = false, api;
    const slots = [], effects = [], listeners = new Map();
    const withStorage = fn => { const previous = global.sessionStorage, previousLocal = global.localStorage; global.sessionStorage = store; global.localStorage = nicknameStorage; try { return fn(); } finally { global.sessionStorage = previous; global.localStorage = previousLocal; } };
    const location = { search, href: `http://localhost/${search}` };
    const windowMock = { location, history: { state: null, replaceState(_state, _title, path) { const url = new URL(path, 'http://localhost'); location.href = url.href; location.search = url.search; } }, addEventListener(event, fn) { listeners.set(event, fn); }, removeEventListener(event) { listeners.delete(event); } };
    const schedule = () => { if (!scheduled && !disposed) { scheduled = true; queueMicrotask(() => { scheduled = false; if (!disposed) render(); }); } };
    const react = {
      useState(initial) { const i = index++; slots[i] ||= { value: typeof initial === 'function' ? initial() : initial }; return [slots[i].value, next => { const value = typeof next === 'function' ? next(slots[i].value) : next; if (!Object.is(value, slots[i].value)) { slots[i].value = value; schedule(); } }]; },
      useRef(value) { const i = index++; slots[i] ||= { current: value }; return slots[i]; },
      useCallback(fn, deps) { const i = index++; if (!slots[i] || !equal(slots[i].deps, deps)) slots[i] = { value: fn, deps }; return slots[i].value; },
      useEffect(fn, deps) { const i = index++; if (!slots[i] || !equal(slots[i].deps, deps)) { const cleanup = slots[i]?.cleanup; slots[i] = { deps }; effects.push(() => { cleanup?.(); slots[i].cleanup = fn(); }); } },
    };
    const scopedSession = Object.fromEntries(Object.entries(session).map(([key, fn]) => [key, (...args) => withStorage(() => fn(...args))]));
    const module = { exports: {} };
    const deps = { react, './supabase': { getSupabase: () => sb, supabaseConfigured: () => true }, './session': scopedSession, './engine': { HostEngine }, './navigation': require('../lib/navigation.ts'), './image': require('../lib/image.ts'), './util': { ...require('../lib/util.ts'), waitFor: async condition => { for (let i=0; i<50; i++) { if (condition()) return true; await new Promise(r => setImmediate(r)); } return false; } } };
    new Function('require', 'module', 'exports', source)(id => deps[id] || require(id), module, module.exports);
    function render() { withStorage(() => { const previous = global.window; global.window = windowMock; try { index = 0; api = module.exports.useGame(); while (effects.length) effects.shift()(); } finally { global.window = previous; } }); }
    const instance = { location, get api() { return api; }, run: fn => withStorage(() => { const previous = global.window; global.window = windowMock; try { return fn(); } finally { global.window = previous; } }), dispose() { if (disposed) return; listeners.get('pagehide')?.({ persisted: false }); disposed = true; const previousWindow = global.window; global.window = windowMock; try { slots.forEach(slot => slot.cleanup?.()); } finally { global.window = previousWindow; } for (const ch of [...network]) if (ch.key === store.getItem('pp_id')) void ch.unsubscribe(); } };
    tabs.push(instance); render(); return instance;
  }
  try {
    const hostStorage = storage(), playerStorage = storage(), thirdStorage = storage();
    let host = tab(hostStorage), player = tab(playerStorage); const third = tab(thirdStorage);
    await tick();
    assert.equal(host.api.restoring, false);
    await host.run(() => host.api.createRoom('Host', 'sabotage')); await tick();
    const code = host.api.view.state.code, hostId = host.api.meId;
    await player.run(() => player.api.joinRoom(code, 'Friend')); await tick();
    // Three tabs join before start (two would already be enough to start).
    await third.run(() => third.api.joinRoom(code, 'Third')); await tick();
    const playerId = player.api.meId;
    host.api.startGame(); await tick(); host.api.submitPrompt('dragon mansion'); player.api.submitPrompt('moon cafe'); third.api.submitPrompt('red boat'); await tick();
    assert.equal(host.api.view.state.phase, 'generating');
    assert.ok(host.api.view.state.submitted.includes(hostId));
    host.dispose(); await tick(); assert.equal(player.api.reconnecting, true);
    host = tab(hostStorage); await tick();
    assert.equal(host.api.restoring, false); assert.equal(host.api.view.state.code, code);
    assert.equal(host.api.view.state.phase, 'generating'); assert.ok(host.api.view.state.submitted.includes(hostId));
    assert.equal(player.api.closed, false); assert.equal(player.api.reconnecting, false);
    player.dispose(); player = tab(playerStorage); await tick();
    assert.equal(player.api.restoring, false); assert.equal(player.api.meId, playerId);
    assert.equal(player.api.view.state.code, code); assert.equal(player.api.view.state.phase, 'generating');
    assert.equal(player.api.privateRound, null, 'sabotage deals no private round data');
    assert.equal(host.api.view.state.players.length, 3);
    await host.api.leave(); await tick();
    assert.equal(player.api.closed, true); assert.equal(hostStorage.getItem('pp_room'), null);

    await host.run(() => host.api.createRoom('Host again')); await tick();
    const inviteCode = host.api.view.state.code;
    const invitedStorage = storage();
    // A new invitation takes priority over an older saved room.
    invitedStorage.setItem('pp_room', JSON.stringify({ code: 'ZZZZ', name: 'OldName', role: 'host', mode: 'copy' }));
    const invited = tab(invitedStorage, { search: `?join=${inviteCode.toLowerCase()}`, nickname: 'Invitee' }); await tick();
    assert.equal(invited.api.view.state.code, inviteCode); assert.equal(invited.api.view.state.phase, 'lobby');
    assert.equal(host.api.view.state.players.find(p => p.id === invited.api.meId).name, 'Invitee');
    const freshStorage = storage(), fresh = tab(freshStorage, { search: `?join=${inviteCode}` }); await tick();
    assert.equal(fresh.api.view, null); assert.equal(fresh.api.inviteCode, inviteCode); assert.equal(fresh.api.restoring, false);
    await fresh.run(() => fresh.api.joinRoom(inviteCode, 'FirstTimer')); await tick();
    assert.equal(fresh.api.view.state.phase, 'lobby');
    await fresh.run(() => fresh.api.leave()); await tick();
    assert.equal(fresh.api.view, null); assert.equal(fresh.api.inviteCode, null);
    assert.equal(fresh.location.search, ''); assert.equal(freshStorage.getItem('pp_room'), null);
    assert.equal(host.api.view.state.players.length, 2, 'a guest leaving keeps the host room open');
    // Even a failed close notification cannot trap the host in the game.
    for (const ch of network) if (ch.key === host.api.meId) ch.send = async () => { throw new Error('Disconnected'); };
    await host.run(() => host.api.leave()); await tick();
    assert.equal(host.api.view, null); assert.equal(host.api.busy, false); assert.equal(hostStorage.getItem('pp_room'), null);
  } finally { tabs.forEach(tab => tab.dispose()); global.window = oldWindow; global.sessionStorage = oldStorage; }
});

test('Invite codes validate and quitting removes only the invitation from the URL', () => {
  const { inviteCodeFromSearch, clearInviteUrl } = require('../lib/navigation.ts');
  assert.equal(inviteCodeFromSearch('?join=abcd'), 'ABCD');
  assert.equal(inviteCodeFromSearch('?join=ABC'), null);
  assert.equal(inviteCodeFromSearch('?join=A1CD'), null);
  assert.equal(inviteCodeFromSearch(''), null);
  const oldWindow = global.window;
  let replacement;
  global.window = { location: { href: 'https://party.example/?join=ABCD&theme=fun#top' }, history: { state: { test: true }, replaceState(state, _, url) { replacement = { state, url }; } } };
  try { clearInviteUrl(); assert.deepEqual(replacement, { state: { test: true }, url: '/?theme=fun#top' }); }
  finally { global.window = oldWindow; }
});

test('Every in-room screen includes Quit to menu and new invitations show a nickname-only entry', () => {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../components/Game.tsx'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const f = fixture();
  let g = { view: { state: f.engine.snapshot(), deadline: Date.now() + 60000 }, privateRound: null, images: {}, mine: [], meId: 'p0', isHost: true, configured: true, error: '', busy: false, restoring: false, reconnecting: false, closed: false, leave() {}, setMode() {}, clearError() {} };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', source)(id => id === '@/lib/useGame' ? { useGame: () => g } : require(id.startsWith('./') ? `../components/${id.slice(2)}.tsx` : id), module, module.exports);
  try {
    for (const phase of ['lobby', 'write', 'generating', 'guess', 'reveal', 'scores', 'final', 'discuss', 'vote']) {
      g.view.state = { ...f.engine.snapshot(), phase, mode: ['discuss', 'vote'].includes(phase) ? 'impostor' : 'copy' };
      const html = renderToStaticMarkup(React.createElement(module.exports.default));
      assert.ok(html.includes('Quit to menu'), `${phase} has an exit`);
      assert.ok(html.includes('Leaving closes the room for everyone.'));
    }
    g = { ...g, view: null, inviteCode: 'ABCD' };
    const html = renderToStaticMarkup(React.createElement(module.exports.default));
    assert.ok(html.includes('Join room ABCD')); assert.ok(html.includes('Your nickname'));
    assert.ok(!html.includes('Host a party')); assert.ok(html.includes('Back to main menu'));
  } finally { f.restore(); }
});

const RELAY = 'https://relay.test';
const GPU_KEYS = ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV'];
const ok = (body) => async () => Response.json(body);
const fails = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const gpuRequest = (ip, body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });

async function withProviders(handlers, fn, env = {}) {
  const realFetch = global.fetch;
  const saved = Object.fromEntries(GPU_KEYS.map((key) => [key, process.env[key]]));
  Object.assign(process, {});
  Object.assign(process.env, { RELAY_URL: RELAY, PARTY_ROOM_CODE: 'room-secret', DEPLOY_ENV: 'local' }, env);
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const match = Object.keys(handlers).find((prefix) => String(url).startsWith(prefix));
    if (!match) throw new Error(`no provider at ${url}`);
    return handlers[match](init);
  };
  try {
    return await fn(calls);
  } finally {
    global.fetch = realFetch;
    for (const key of GPU_KEYS) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
}

test('Generate API has no artificial rate limit, prompt length cap, or body size cap', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-ok' }) }, async (calls) => {
    for (let i = 0; i < 30; i++) {
      const res = await POST(gpuRequest('203.0.113.1', { prompt: `mystery ${i}` }));
      assert.equal(res.status, 200);
    }
    const longPrompt = 'x'.repeat(1500);
    const bigSketch = `data:image/jpeg;base64,${Buffer.from('x'.repeat(130000)).toString('base64')}`;
    const res = await POST(gpuRequest('203.0.113.1', { prompt: longPrompt, sketch: bigSketch }));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 31);
  });
});


test('Every mode starts with two players and none starts with one', async () => {
  for (const mode of ['copy', 'sabotage', 'draw', 'impostor']) {
    const two = fixture(mode, 2);
    try { two.engine.start(); assert.equal(two.engine.snapshot().phase, mode === 'copy' ? 'generating' : 'write', `${mode}/2 players must start`); } finally { two.restore(); }
    const one = fixture(mode, 1);
    try { one.engine.start(); assert.equal(one.engine.snapshot().phase, 'lobby', `${mode}/1 player must not start`); } finally { one.restore(); }
  }
  const copy = fixture('copy', 2);
  try {
    copy.engine.start();
    for (let i = 0; i < 300 && copy.engine.snapshot().phase !== 'final'; i++) {
      const s = copy.engine.snapshot();
      if (s.phase === 'vote') {
        const owners = [...new Set(Object.values(s.imageOwners))];
        copy.ids.forEach((id) => copy.engine.vote(id, owners.find((o) => o !== id) ?? owners[0]));
      } else await copy.advance(70000);
    }
    assert.equal(copy.engine.snapshot().phase, 'final', 'copy/2 players finishes');
    assert.equal(copy.engine.snapshot().round, 3);
  } finally { copy.restore(); }
});

test('Sabotage selection is mandatory and random: exactly one recreation every round, and the pick varies', async () => {
  const picks = new Set();
  for (let trial = 0; trial < 24; trial++) {
    const f = fixture('sabotage');
    try {
      f.engine.start();
      f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
      await f.advance(900);
      assert.equal(f.engine.snapshot().phase, 'discuss', 'the round always reaches discussion');
      const odd = f.requests.filter(r => !f.ids.some(id => r.prompt === `${id} dragon`));
      assert.equal(odd.length, 1, 'exactly one image is recreated every round — the pick cannot be skipped');
      const owner = f.ids.find(id => odd[0].prompt.startsWith(`${id} dragon, `));
      assert.ok(owner);
      picks.add(owner);
    } finally { f.restore(); }
  }
  assert.ok(picks.size > 1, `the AI pick must vary across rounds (saw ${[...picks].join(',')})`);
});

test('A missed or tied sabotage vote pays the sabotaged player 300', async () => {
  // Wrong unique accusation: the party accuses an innocent player.
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    await f.advance(900);
    const odd = f.requests.filter(r => !f.ids.some(id => r.prompt === `${id} dragon`));
    const owner = f.ids.find(id => odd[0].prompt.startsWith(`${id} dragon, `));
    const innocent = f.ids.find(id => id !== owner);
    f.engine.skip();
    f.ids.forEach(id => f.engine.vote(id, innocent));
    const s = f.engine.snapshot();
    assert.equal(s.sabotageResult.caught, false);
    assert.equal(s.sabotageResult.accused, innocent);
    assert.equal(s.players.find(p => p.id === owner).score, 300, 'undetected sabotage pays the sabotaged player');
    assert.ok(s.players.filter(p => p.id !== owner).every(p => p.score === 0));
  } finally { f.restore(); }
  // Three-way tie: nobody is accused, sabotage slips through.
  const g = fixture('sabotage');
  try {
    g.engine.start(); g.ids.forEach(id => g.engine.prompt(id, `${id} dragon`));
    await g.advance(900);
    const odd = g.requests.filter(r => !g.ids.some(id => r.prompt === `${id} dragon`));
    const owner = g.ids.find(id => odd[0].prompt.startsWith(`${id} dragon, `));
    g.engine.skip();
    g.ids.forEach((id, i) => g.engine.vote(id, g.ids[i]));
    const s = g.engine.snapshot();
    assert.equal(s.sabotageResult.accused, null, 'a tie accuses nobody');
    assert.equal(s.sabotageResult.caught, false);
    assert.equal(s.players.find(p => p.id === owner).score, 300);
  } finally { g.restore(); }
});

test('Reset during generation does not resurrect the game', async () => {
  const f = fixture('copy');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    // Generation is in flight (fetch not yet resolved); reset now.
    f.engine.reset();
    await f.advance(5000);
    assert.equal(f.engine.snapshot().phase, 'lobby');
    assert.equal(f.engine.snapshot().gallery.length, 0);
  } finally { f.restore(); }
});

test('Reset starts a new game id so old drafts cannot leak across games', () => {
  const f = fixture('copy');
  try {
    const before = f.engine.snapshot().gameId;
    assert.ok(typeof before === 'string' && before.length > 0);
    f.engine.reset();
    assert.notEqual(f.engine.snapshot().gameId, before);
  } finally { f.restore(); }
});

test('Draw mode has many unique subjects, similar MCQ distractors, and a clear enhance prompt unaware of the word', async () => {
  const { SUBJECTS, SUBJECT_GROUPS, SUBJECT_CLUSTERS, DRAW_ENHANCE_PROMPT, similarSubjects, clearSubjectImagePrompt } = require('../lib/modes.ts');
  assert.ok(SUBJECTS.length >= 80, `expected 80+ subjects, got ${SUBJECTS.length}`);
  assert.equal(new Set(SUBJECTS).size, SUBJECTS.length, 'subjects must be unique');
  for (const group of SUBJECT_GROUPS) {
    assert.ok(group.items.length >= 8, `group ${group.category} too small`);
  }
  for (const s of SUBJECTS) {
    assert.ok(SUBJECT_CLUSTERS.some((c) => c.includes(s)), `${s} must belong to a lookalike cluster`);
    for (let trial = 0; trial < 10; trial++) {
      const d = similarSubjects(s, 3);
      assert.equal(d.length, 3);
      assert.ok(!d.includes(s), 'distractors must not include the answer');
      assert.equal(new Set(d).size, 3, 'distractors must be distinct');
      assert.ok(d.every((x) => SUBJECTS.includes(x)));
      const options = [s, ...d];
      assert.ok(
        SUBJECT_CLUSTERS.some((c) => options.every((x) => c.includes(x))),
        `all 4 options for ${s} must share one lookalike cluster, got ${options.join(', ')}`,
      );
    }
  }
  for (const cluster of SUBJECT_CLUSTERS) {
    assert.ok(cluster.length >= 4, 'every lookalike cluster needs at least 4 subjects');
    assert.ok(cluster.every((x) => SUBJECTS.includes(x)), 'cluster members must be real subjects');
  }
  assert.equal(similarSubjects('not-a-subject', 3).length, 3, 'unknown subject still gets distractors');
  assert.ok(/clear/i.test(DRAW_ENHANCE_PROMPT), 'draw prompt must ask for a clear image');
  assert.ok(/sharp focus/i.test(DRAW_ENHANCE_PROMPT), 'draw prompt must ask for sharp focus');
  assert.ok(/highly detailed/i.test(DRAW_ENHANCE_PROMPT), 'draw prompt must ask for a highly detailed image');
  assert.ok(!/vague|soft-focus|hazy|indistinct|gentle blur/i.test(DRAW_ENHANCE_PROMPT), 'draw prompt must not ask for a vague / blurred image');
  assert.ok(SUBJECTS.every((word) => !DRAW_ENHANCE_PROMPT.toLowerCase().includes(word.toLowerCase())), 'draw prompt must never reveal any secret word');
  assert.ok(/clear/i.test(clearSubjectImagePrompt('cat')), 'no-sketch fallback prompt must also be clear');
  assert.ok(/sharp focus/i.test(clearSubjectImagePrompt('cat')), 'no-sketch fallback prompt must ask for sharp focus');
  assert.ok(!/vague|soft-focus|hazy|indistinct/i.test(clearSubjectImagePrompt('cat')), 'no-sketch fallback prompt must not ask for a vague image');
  const f = fixture('draw');
  try {
    f.engine.start();
    const secrets = f.ids.map((id) => f.secret(id).word);
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.ok(f.requests.length > 0);
    assert.ok(f.requests.every((r) => r.prompt === DRAW_ENHANCE_PROMPT));
    assert.ok(f.requests.every((r) => /realistic|photograph/i.test(r.prompt)));
    assert.ok(f.requests.every((r) => !/ruined|spaghetti|cursed|jelly/i.test(r.prompt)));
    assert.ok(f.requests.every((r) => secrets.every((word) => !r.prompt.toLowerCase().includes(word.toLowerCase()))));
    const s = f.engine.snapshot();
    assert.equal(new Set(s.choices).size, 4);
    assert.ok(
      SUBJECT_CLUSTERS.some((c) => s.choices.every((x) => c.includes(x))),
      `snapshot choices must all share one lookalike cluster, got ${s.choices.join(', ')}`,
    );
  } finally { f.restore(); }
});

test('Host can change mode after a round finishes (scores) and after the winner is declared (final), but not mid-round', async () => {
  const f = fixture('draw', 2);
  try {
    f.engine.start();
    f.engine.setMode('copy');
    assert.equal(f.engine.snapshot().mode, 'draw', 'mode is locked mid-round (write)');
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    f.engine.setMode('copy');
    assert.equal(f.engine.snapshot().mode, 'draw', 'mode is locked mid-round (guess)');
    for (let i = 0; i < 20 && f.engine.snapshot().phase !== 'scores'; i++) f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'scores', 'round finished into scores');
    f.engine.setMode('draw');
    assert.equal(f.engine.snapshot().phase, 'scores', 'picking the current mode in scores is a no-op');
    f.engine.setMode('copy');
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'lobby', 'changing mode in scores returns to the lobby');
    assert.equal(s.mode, 'copy', 'new mode is selected in the lobby');
    assert.ok(s.players.every((p) => p.score === 0), 'scores are reset when the game ends');
  } finally { f.restore(); }
  const g = fixture('draw', 2);
  try {
    g.engine.start();
    await g.advance(1000000);
    assert.equal(g.engine.snapshot().phase, 'final');
    g.engine.setMode('impostor');
    assert.equal(g.engine.snapshot().mode, 'draw', 'the finished game mode stays put on the winner screen');
    assert.equal(g.engine.snapshot().nextMode, 'impostor', 'the pick is recorded as the next game mode');
    assert.equal(g.engine.snapshot().phase, 'final', 'changing mode in final stays on the winner screen');
    g.engine.setMode('copy');
    assert.equal(g.engine.snapshot().mode, 'draw', 'picking Copy does not change the finished game mode');
    assert.equal(g.engine.snapshot().nextMode, 'copy');
    g.engine.setMode('impostor');
    g.engine.reset();
    assert.equal(g.engine.snapshot().mode, 'impostor', 'Play Again keeps the mode picked on the winner screen');
    assert.equal(g.engine.snapshot().nextMode, null, 'the pick is consumed by Play Again');
  } finally { g.restore(); }
});

test('Impostor word pairs are many, unique, and close cousins', () => {
  const { WORD_PAIRS } = require('../lib/modes.ts');
  assert.ok(WORD_PAIRS.length >= 16, `expected 16+ pairs, got ${WORD_PAIRS.length}`);
  WORD_PAIRS.forEach((pair) => assert.equal(pair.length, 2));
  const words = WORD_PAIRS.flat();
  assert.equal(new Set(words).size, words.length, 'no word may appear in two pairs');
  assert.ok(words.every((w) => typeof w === 'string' && w.length > 0));
});

test('Local GPU answers a text prompt, and the room code travels with the job', async () => {
  await withProviders({ [RELAY]: ok({ image: 'gpu-jpeg' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.40', { prompt: 'a dragon' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { image: 'data:image/jpeg;base64,gpu-jpeg', demo: false, provider: 'gpu' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${RELAY}/generate`);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.roomCode, 'room-secret');
    assert.equal(body.mode, 'text'); assert.equal(body.prompt, 'a dragon');
    assert.equal(body.width, 512); assert.equal(body.height, 512);
    assert.ok(Number.isInteger(body.seed) && body.seed >= 0);
    assert.equal(body.image, undefined);
  });
});

test('Sketches go to the local GPU as img2img and never reach cloud fallbacks', async () => {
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

test('With no free worker the API returns a clear error instead of cloud fallback', async () => {
  await withProviders({ [RELAY]: fails(503, { error: 'no-worker' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.43', { prompt: 'a dragon' }));
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.error, 'no-worker');
    assert.ok(json.message.includes('No local GPU worker'));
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
    assert.equal(calls.length, 1);
  }, { GPU_WAIT_MS: '50' });
});

test('Relay room-code rejection returns 403 with clear message', async () => {
  await withProviders({ [RELAY]: fails(403, { error: 'bad-room-code' }) }, async (calls) => {
    const res = await POST(gpuRequest('203.0.113.45', { prompt: 'a dragon' }));
    assert.equal(res.status, 403);
    const json = await res.json();
    assert.equal(json.error, 'bad-room-code');
    assert.equal(JSON.parse(calls[0].init.body).roomCode, 'room-secret');
  });
});

test('GPU status reports connected friends, stays silent without a relay, and survives a dead relay', async () => {
  const { GET } = require('../app/api/gpu-status/route.ts');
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

// ---------- relay core (relay/src/core.ts) ----------

function fakeClock() {
  let now = 0, seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    pending: () => timers.size,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

function fakeSink() {
  const sink = { messages: [], closed: false, send(data) { sink.messages.push(JSON.parse(data)); }, close() { sink.closed = true; } };
  return sink;
}

const jobsSent = (sink) => sink.messages.filter((m) => m.type === 'job');
const relayJob = (extra = {}) => ({ roomCode: 'room-secret', prompt: 'a dragon', mode: 'text', width: 512, height: 512, seed: 7, ...extra });

test('Relay rejects wrong or missing room codes at every entry point', async () => {
  const { RelayCore } = require('../relay/src/core.ts');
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
  const { RelayCore } = require('../relay/src/core.ts');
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
  const { RelayCore } = require('../relay/src/core.ts');
  const relay = new RelayCore('room-secret', fakeClock());
  const mine = fakeSink(), friend = fakeSink();
  relay.connect('room-secret', 'a', mine, 'my-pc');
  relay.connect('room-secret', 'b', friend, 'friend-pc');

  const first = relay.generate(relayJob({ prompt: 'one', worker: 'friend-pc' }));
  const second = relay.generate(relayJob({ prompt: 'two', worker: 'FRIEND-PC' }));
  assert.equal(jobsSent(friend).length, 2, 'named worker takes every job while online (case-insensitive)');
  assert.equal(jobsSent(mine).length, 0);
  relay.receive('b', JSON.stringify({ type: 'result', jobId: jobsSent(friend)[0].jobId, image: 'img-1' }));
  relay.receive('b', JSON.stringify({ type: 'result', jobId: jobsSent(friend)[1].jobId, image: 'img-2' }));
  assert.deepEqual(await first, { ok: true, image: 'img-1' });
  assert.deepEqual(await second, { ok: true, image: 'img-2' });

  relay.disconnect('b');
  const third = relay.generate(relayJob({ prompt: 'three', worker: 'friend-pc' }));
  assert.equal(jobsSent(mine).length, 1, 'offline preference falls back to any live worker');
  relay.receive('a', JSON.stringify({ type: 'result', jobId: jobsSent(mine)[0].jobId, image: 'img-3' }));
  assert.deepEqual(await third, { ok: true, image: 'img-3' });
  assert.equal(jobsSent(mine)[0].worker, undefined, 'the preference is never forwarded to the worker');
});

test('Relay fails fast with no-worker, and fails a dropped worker’s job immediately with worker-failed', async () => {
  const { RelayCore } = require('../relay/src/core.ts');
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
  const { RelayCore, WORKER_STALE_MS } = require('../relay/src/core.ts');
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

// ---------- worker graphs (worker/comfy.mjs) ----------

test('Worker graphs are complete FLUX.2 klein 4B workflows, and the model list matches them', async () => {
  const { textGraph, sketchGraph, OUTPUT_NODE, COMFY_REPO } = await import('../worker/comfy.mjs');
  const { MODELS } = await import('../worker/models.mjs');
  const dims = { prompt: 'a dragon', width: 512, height: 512, seed: 42 };
  const wired = (graph) => {
    for (const [id, node] of Object.entries(graph)) {
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value)) assert.ok(graph[value[0]], `node ${id} links to missing node ${value[0]}`);
      }
    }
  };
  const text = textGraph(dims);
  wired(text);
  assert.equal(text[OUTPUT_NODE].class_type, 'PreviewImage');
  assert.equal(text[2].inputs.type, 'flux2');
  assert.equal(text[7].inputs.sampler_name, 'euler');
  assert.equal(text[8].inputs.steps, 4);
  assert.equal(text[9].inputs.cfg, 1);
  assert.ok(Object.values(text).every((node) => node.class_type !== 'LoadImage'), 'text mode takes no input image');

  const sketch = sketchGraph({ ...dims, imageName: 'sketch-1.jpg' });
  wired(sketch);
  assert.equal(sketch[20].inputs.image, 'sketch-1.jpg');
  assert.equal(sketch[9].inputs.positive[0], '23');
  assert.equal(sketch[9].inputs.negative[0], '24');
  assert.equal(sketch[8].inputs.steps, 4);

  const used = [text[1].inputs.unet_name, text[2].inputs.clip_name, text[3].inputs.vae_name].sort();
  assert.deepEqual(MODELS.map((m) => m.name).sort(), used);
  assert.ok(MODELS.every((m) => Number.isInteger(m.bytes) && m.url.startsWith('https://huggingface.co/')));
  assert.ok(COMFY_REPO.startsWith('https://github.com/'));
});

test('Route tests leave the GPU environment variables as they found them', () => {
  for (const key of ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV']) assert.equal(process.env[key], undefined, `${key} leaked into later tests`);
});

test('Guest Star deals 4 options per player to pick from, takes typed guesses and scores them', async () => {
  const f = fixture('guest');
  try {
    const { GUEST_CATEGORIES } = require('../lib/guest.ts');
    f.engine.setGuestCategory('movies');
    assert.equal(f.engine.snapshot().guestCategory, 'movies');
    f.engine.start();
    const bank = GUEST_CATEGORIES.find((c) => c.key === 'movies').terms;
    const hands = f.ids.map((id) => f.secret(id).options);
    assert.ok(hands.every((h) => Array.isArray(h) && h.length === 4), 'every player is dealt 4 options');
    assert.ok(hands.every((h) => new Set(h).size === 4), 'options are distinct within a hand');
    assert.equal(new Set(hands.flat()).size, 12, 'hands do not overlap while the bank can cover them');
    assert.ok(hands.flat().every((w) => bank.includes(w)), 'every option comes from the category bank');
    assert.ok(f.ids.every((id) => f.secret(id).word === undefined), 'no star is locked in before the pick');
    assert.equal(f.engine.snapshot().duration, 45000, 'pick + draw time');
    assert.equal(f.engine.pick(f.ids[0], 'Not An Option'), false);
    assert.equal(f.engine.pick(f.ids[0], hands[0][2]), true);
    assert.equal(f.secret(f.ids[0]).word, hands[0][2], 'the picked star becomes the secret word');
    assert.equal(f.engine.pick(f.ids[0], hands[0][0]), false, 'a second pick is ignored');
    f.engine.setGuestCategory('animals');
    assert.equal(f.engine.snapshot().guestCategory, 'movies', 'mid-round category picks are ignored');
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'guess');
    assert.equal(s.duration, 60000, 'a full minute to type the guess');
    assert.deepEqual(s.choices, [], 'no multiple choice in Guest Star');
    const image = s.gallery[0], owner = f.owner(image), term = f.secret(owner).word;
    assert.equal(s.guestPattern.replace(/ /g, '').length, term.replace(/ /g, '').length, 'one dash slot per character');
    assert.ok([...s.guestPattern].every((ch) => !/[a-z0-9]/i.test(ch) || ch === '_'), 'no letters revealed yet');
    const guessers = f.ids.filter((id) => id !== owner);
    assert.equal(f.engine.guessText(guessers[0], 'definitely wrong'), true);
    s = f.engine.snapshot();
    assert.equal(s.guestMisses.length, 1, 'wrong guesses are public');
    assert.equal(s.guestMisses[0].text, 'definitely wrong');
    assert.deepEqual(s.guessed, [], 'a wrong guess locks nobody in');
    assert.equal(f.engine.guessText(owner, term), false, 'the maker cannot guess their own star');
    assert.equal(f.engine.guessText(guessers[0], `  ${term.toUpperCase()} `), true, 'case and spacing do not matter');
    assert.equal(f.engine.guessText(guessers[1], term), true);
    await f.advance(700);
    s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.reveal.prompt, term);
    assert.ok(s.reveal.guesses.every((g) => g.correct && g.points === 150), 'instant typed guesses score the full 150');
    assert.equal(s.reveal.ownerPoints, 0);
  } finally { f.restore(); }
});

test('Guest Star reveals a random hint letter after 30 seconds, then every 5 seconds, and pays the maker when nobody gets it', async () => {
  const f = fixture('guest');
  try {
    f.engine.start();
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    const term = f.secret(f.owner(f.engine.snapshot().gallery[0])).word;
    const shownCount = () => [...f.engine.snapshot().guestPattern].filter((ch, i) => /[a-z0-9]/i.test(ch) && ch === term[i]).length;
    await f.advance(29000);
    assert.equal(shownCount(), 0, 'no hints before 30 seconds');
    await f.advance(1000);
    assert.equal(shownCount(), 1, 'first hint letter at 30 seconds');
    await f.advance(5000);
    assert.equal(shownCount(), 2, 'another letter 5 seconds later');
    await f.advance(25000);
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.reveal.ownerPoints, 100, 'a star nobody named pays its maker 100');
  } finally { f.restore(); }
});

test('Guest Star banks hold 100+ drawable terms per category with no repeats', () => {
  const { GUEST_CATEGORIES } = require('../lib/guest.ts');
  assert.ok(GUEST_CATEGORIES.length >= 5, 'several categories to pick from');
  for (const c of GUEST_CATEGORIES) {
    if (c.key === 'memes') {
      assert.equal(c.terms.length, 20, 'Memes keeps only the 20 most popular');
    } else {
      assert.ok(c.terms.length >= 100, `${c.name} has ${c.terms.length} terms`);
    }
    const low = c.terms.map((t) => t.toLowerCase());
    assert.equal(new Set(low).size, low.length, `${c.name} has no duplicate terms`);
  }
  // Every meme carries a web reference picture for its painter, and
  // no other category does.
  const memes = GUEST_CATEGORIES.find((c) => c.key === 'memes');
  for (const t of memes.terms) assert.ok(/^https:\/\//.test(memes.refs?.[t] ?? ''), `${t} has a reference image`);
  for (const c of GUEST_CATEGORIES.filter((x) => x.key !== 'memes')) assert.equal(c.refs, undefined, `${c.name} has no reference images`);
});

test('Guest Star deals the web reference picture with meme terms only', () => {
  const f = fixture('guest');
  try {
    const { GUEST_CATEGORIES } = require('../lib/guest.ts');
    const memes = GUEST_CATEGORIES.find((c) => c.key === 'memes');
    f.engine.setGuestCategory('memes');
    f.engine.start();
    for (const id of f.ids) {
      assert.equal(f.secret(id).ref, undefined, 'no reference before the pick');
      assert.equal(f.engine.pick(id, f.secret(id).options[0]), true);
      const sec = f.secret(id);
      assert.equal(sec.ref, memes.refs[sec.word], 'the painter privately receives the reference for their picked meme');
    }
  } finally { f.restore(); }
  const g = fixture('guest');
  try {
    g.engine.start();
    for (const id of g.ids) {
      g.engine.pick(id, g.secret(id).options[0]);
      assert.equal(g.secret(id).ref, undefined, 'animal terms carry no reference');
    }
  } finally { g.restore(); }
});

test('Guest Star generation asks for lookalikes, not exact depictions', async () => {
  const f = fixture('guest');
  try {
    const { GUEST_ENHANCE_PROMPT } = require('../lib/modes.ts');
    f.engine.start();
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.ok(f.requests.length >= 3, 'every sketch was sent for generation');
    assert.ok(f.requests.every((r) => r.prompt === GUEST_ENHANCE_PROMPT), 'sketch jobs use the loose lookalike prompt, never the clear one');
  } finally { f.restore(); }
  const g = fixture('guest');
  try {
    const { clearSubjectImagePrompt } = require('../lib/modes.ts');
    g.engine.start();
    await g.advance(50000); // nobody picks or draws: after the write clock + grace, unpicked players auto-get their first option and fallback jobs generate from it
    const terms = g.ids.map((id) => g.secret(id).word);
    assert.ok(terms.every(Boolean), 'every unpicked player was auto-assigned a star');
    const prompts = g.requests.map((r) => r.prompt);
    assert.ok(prompts.length >= 3, 'fallback jobs ran');
    for (const t of terms) assert.ok(!prompts.includes(clearSubjectImagePrompt(t)), `no exact-depiction prompt for ${t}`);
    assert.ok(prompts.some((p) => terms.some((t) => p.includes(t))), 'fallback prompts still relate to the dealt terms');
  } finally { g.restore(); }
});

test('Guest Star nudges only the guesser when a guess is nearly right', async () => {
  const f = fixture('guest');
  try {
    f.engine.start();
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    const s = f.engine.snapshot();
    const owner = f.owner(s.gallery[0]);
    const term = f.secret(owner).word;
    const guessers = f.ids.filter((id) => id !== owner);
    const closeText = term.replace(/.$/, (c) => (c.toLowerCase() === 'x' ? 'z' : 'x'));
    f.engine.guessText(guessers[0], 'qqqqqq');
    assert.ok(!f.messages.some((m) => m.t === 'close'), 'a far-off guess earns no nudge');
    f.engine.guessText(guessers[0], closeText);
    const nudges = f.messages.filter((m) => m.t === 'close');
    assert.equal(nudges.length, 1, 'a nearly-right guess earns exactly one nudge');
    assert.equal(nudges[0].to, guessers[0], 'the nudge goes to the guesser only');
    assert.equal(nudges[0].text, closeText);
    assert.ok(!f.engine.snapshot().guessed.includes(guessers[0]), 'a close guess still does not count as correct');
  } finally { f.restore(); }
});

test('isCloseGuestGuess spots near misses and ignores wild ones', () => {
  const { isCloseGuestGuess } = require('../lib/guest.ts');
  assert.equal(isCloseGuestGuess('tigr', 'Tiger'), true);
  assert.equal(isCloseGuestGuess('Tigers', 'tiger'), true);
  assert.equal(isCloseGuestGuess('Hide the Pain Harld', 'Hide the Pain Harold'), true);
  assert.equal(isCloseGuestGuess('cat', 'Dog'), false);
  assert.equal(isCloseGuestGuess('harold', 'Hide the Pain Harold'), false, 'one word of a long name is not close');
  assert.equal(isCloseGuestGuess('banana', 'Tiger'), false);
});
