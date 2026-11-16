require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../support/engine-fixture.cjs');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { SUBJECTS } = require('../../lib/modes.ts');

test('Classic retains scoring, author exclusion, timers and three rounds', async () => {
  const f = fixture();
  try {
    f.engine.start();
    assert.equal(f.engine.snapshot().duration, 60000);
    for (let round = 1; round <= 3; round++) {
      f.ids.forEach(id => f.engine.prompt(id, `${id}'s dragon house`));
      await f.advance(900);
      assert.equal(f.engine.snapshot().phase, 'guess');
      for (let i = 0; i < 3; i++) {
        const s = f.engine.snapshot(), image = s.gallery[s.current], owner = f.owner(image);
        f.engine.guess(owner, image, f.ids.find(id => id !== owner));
        assert.equal(f.engine.snapshot().guessed.length, 0);
        const others = f.ids.filter(id => id !== owner);
        f.engine.guess(others[0], image, owner);
        f.engine.guess(others[0], image, others[1]); // duplicate cannot change vote
        f.engine.guess(others[1], image, others[0]);
        await f.advance(700);
        const r = f.engine.snapshot().reveal;
        assert.equal(r.guesses.find(g => g.pid === others[0]).points, 150);
        assert.equal(r.ownerPoints, 40);
        assert.equal(r.fooled, 1);
        f.engine.skip();
      }
      assert.equal(f.engine.snapshot().phase, 'scores');
      assert.equal(Object.values(f.engine.snapshot().roundDelta).reduce((a,b) => a+b, 0), 570);
      f.engine.skip();
    }
    assert.equal(f.engine.snapshot().phase, 'final');
    f.engine.reset(); f.engine.setMode('sabotage');
    assert.equal(f.engine.snapshot().mode, 'sabotage');
    assert.ok(f.engine.snapshot().players.every(p => p.score === 0));
  } finally { f.restore(); }
});

test('Sabotage privately offers other prompts, preserves original and twist, rewards undetected sabotage', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.engine.setMode('classic');
    assert.equal(f.engine.snapshot().mode, 'sabotage');
    f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    assert.equal(f.engine.snapshot().phase, 'sabotage');
    assert.equal(f.engine.snapshot().duration, 25000);
    f.ids.forEach((id, i) => {
      assert.ok(f.secret(id).prompts.every(p => p.owner !== id));
      f.engine.sabotage(id, id, 'self');
      assert.ok(!f.engine.snapshot().submitted.includes(id));
      f.engine.sabotage(id, f.ids[(i + 1) % 3], 'made of cheese');
    });
    await f.advance(900);
    assert.ok(f.requests.every(r => r.prompt.endsWith(', made of cheese')));
    const s = f.engine.snapshot(), image = s.gallery[0], owner = f.owner(image);
    // The sabotage answer (original author + twist) must stay hidden while
    // guessing — it is only revealed afterwards.
    assert.equal(s.activeEntry, null);
    assert.ok(!JSON.stringify(s).includes('originalOwner'));
    const others = f.ids.filter(id => id !== owner);
    others.forEach(id => f.engine.guess(id, image, others.find(other => other !== id)));
    await f.advance(700);
    assert.equal(f.engine.snapshot().reveal.ownerPoints, 100);
    assert.equal(f.engine.snapshot().reveal.twist, 'made of cheese');
    assert.equal(f.engine.snapshot().activeEntry.twist, 'made of cheese');
    assert.notEqual(f.engine.snapshot().activeEntry.owner, owner);
    f.engine.skip(); await f.advance(15000);
    assert.equal(f.engine.snapshot().phase, 'reveal');
  } finally { f.restore(); }
});

test('Drawing uses real sketch input, private subjects, four choices and correct subject scoring', async () => {
  const f = fixture('draw');
  try {
    f.engine.start();
    assert.equal(f.engine.snapshot().duration, 20000);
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
      assert.equal(result.impostor, impostor); assert.equal(result.caught, true);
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

test('Impostor needs three players, ties mean survival, and the impostor is re-drawn every round', async () => {
  // Two players can never work: the vote always ties 1-1, so the impostor
  // always escapes. Starting with two is blocked outright.
  const two = fixture('impostor', 2);
  try {
    two.engine.start();
    assert.equal(two.engine.snapshot().phase, 'lobby');
  } finally { two.restore(); }
  const f = fixture('impostor', 3);
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, 'mystery'));
    await f.advance(900); f.engine.skip();
    // A three-way tie: every player votes for a different target.
    f.engine.vote('p0', 'p1'); f.engine.vote('p1', 'p2'); f.engine.vote('p2', 'p0');
    const r = f.engine.snapshot().impostorResult;
    assert.equal(r.caught, false); assert.equal(r.eliminated, null);
    assert.equal(f.engine.snapshot().players.find(p => p.id === r.impostor).score, 300);
    f.engine.skip(); f.engine.skip();
    // The next round draws a fresh impostor at random: it may be the same
    // player again, so the test only checks the round plays through with a
    // valid impostor.
    f.ids.forEach(id => f.engine.prompt(id, 'mystery'));
    await f.advance(900); f.engine.skip(); await f.advance(20000);
    assert.ok(f.ids.includes(f.engine.snapshot().impostorResult.impostor));
  } finally { f.restore(); }
});

test('Timeouts auto-complete submissions and reconnect replays private state', async () => {
  // Classic, Sabotage and Impostor need 3 players to start; Draw works with 2.
  for (const mode of ['classic', 'sabotage', 'draw', 'impostor']) {
    const f = fixture(mode, mode === 'draw' ? 2 : 3);
    try {
      f.engine.start();
      if (mode === 'impostor' || mode === 'draw') {
        const before = f.messages.length;
        f.engine.leave('p1'); f.engine.hello('p1', 'again');
        assert.ok(f.messages.slice(before).some(m => m.t === 'private' && m.to === 'p1'));
      }
      await f.advance(mode === 'draw' ? 22500 : 62500);
      if (mode === 'sabotage') { assert.equal(f.engine.snapshot().phase, 'sabotage'); await f.advance(27500); }
      await f.advance(900);
      assert.equal(f.engine.snapshot().phase, mode === 'impostor' ? 'discuss' : 'guess');
    } finally { f.restore(); }
  }
});

test('Room limits reject a ninth player and require two before starting', () => {
  const f = fixture('classic', 1);
  try {
    f.engine.start(); assert.equal(f.engine.snapshot().phase, 'lobby');
    for (let i = 1; i <= 8; i++) f.engine.hello(`p${i}`, 'Player');
    assert.equal(f.engine.snapshot().players.length, 8);
    assert.ok(f.messages.some(m => m.t === 'reject' && m.to === 'p8'));
  } finally { f.restore(); }
});

test('All new modes finish three rounds at their minimum and 8 players using only deadlines', async () => {
  // Sabotage and Impostor need 3 players; Draw works with 2.
  for (const mode of ['sabotage', 'draw', 'impostor']) for (const count of [mode === 'draw' ? 2 : 3, 8]) {
    const f = fixture(mode, count);
    try {
      f.engine.start();
      await f.advance(1000000);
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
    f.engine.start(); f.engine.leave('p1'); await f.advance(200000);
    assert.equal(f.engine.snapshot().phase, 'final'); assert.equal(f.engine.snapshot().round, 1);
  } finally { f.restore(); }
});

test('Classic, Sabotage and Impostor need three players; Draw needs two', async () => {
  for (const mode of ['classic', 'sabotage', 'impostor']) {
    const f = fixture(mode, 2);
    try { f.engine.start(); assert.equal(f.engine.snapshot().phase, 'lobby', `${mode}/2 players must not start`); } finally { f.restore(); }
  }
  const draw = fixture('draw', 2);
  try { draw.engine.start(); assert.equal(draw.engine.snapshot().phase, 'write'); } finally { draw.restore(); }
  const classic = fixture('classic', 3);
  try { classic.engine.start(); assert.equal(classic.engine.snapshot().phase, 'write'); } finally { classic.restore(); }
});

test('Two saboteurs cannot curse the same victim', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    assert.equal(f.engine.snapshot().phase, 'sabotage');
    assert.equal(f.engine.sabotage('p0', 'p1', 'on fire'), true);
    assert.equal(f.engine.sabotage('p1', 'p1', 'made of cheese'), false);
    assert.ok(!f.engine.snapshot().submitted.includes('p1'));
    assert.equal(f.engine.sabotage('p1', 'p2', 'made of cheese'), true);
  } finally { f.restore(); }
});

test('Auto-generated sabotage entries earn no owner points', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.ids.forEach(id => f.engine.prompt(id, `${id} dragon`));
    f.engine.sabotage('p0', 'p1', 'on fire');
    await f.advance(27500 + 900);
    assert.equal(f.engine.snapshot().phase, 'guess');
    for (let i = 0; i < 3; i++) {
      const s = f.engine.snapshot(), image = s.gallery[s.current], owner = f.owner(image);
      const others = f.ids.filter(id => id !== owner);
      others.forEach(id => f.engine.guess(id, image, others.find(other => other !== id)));
      await f.advance(700);
      const expected = owner === 'p0' ? 100 : 0;
      assert.equal(f.engine.snapshot().reveal.ownerPoints, expected, `entry owned by ${owner}`);
      f.engine.skip();
    }
  } finally { f.restore(); }
});

test('Reset during generation does not resurrect the game', async () => {
  const f = fixture('classic');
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
  const f = fixture('classic');
  try {
    const before = f.engine.snapshot().gameId;
    assert.ok(typeof before === 'string' && before.length > 0);
    f.engine.reset();
    assert.notEqual(f.engine.snapshot().gameId, before);
  } finally { f.restore(); }
});

test('Draw mode has many unique subjects, similar MCQ distractors, and a ruin prompt', async () => {
  const { SUBJECTS, SUBJECT_GROUPS, RUIN_STYLES, similarSubjects } = require('../../lib/modes.ts');
  assert.ok(SUBJECTS.length >= 80, `expected 80+ subjects, got ${SUBJECTS.length}`);
  assert.equal(new Set(SUBJECTS).size, SUBJECTS.length, 'subjects must be unique');
  for (const group of SUBJECT_GROUPS) {
    assert.ok(group.items.length >= 8, `group ${group.category} too small`);
    for (const s of group.items.slice(0, 3)) {
      const d = similarSubjects(s, 3);
      assert.equal(d.length, 3);
      assert.ok(!d.includes(s), 'distractors must not include the answer');
      assert.equal(new Set(d).size, 3, 'distractors must be distinct');
      assert.ok(d.every((x) => SUBJECTS.includes(x)));
      assert.ok(d.filter((x) => group.items.includes(x)).length >= 2, 'most distractors should come from the same group');
    }
  }
  assert.equal(similarSubjects('not-a-subject', 3).length, 3, 'unknown subject still gets distractors');
  const f = fixture('draw');
  try {
    f.engine.start();
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.ok(f.requests.length > 0);
    assert.ok(f.requests.every((r) => /ruined/.test(r.prompt)), 'draw prompt must ask for a ruined version');
    assert.ok(f.requests.every((r) => RUIN_STYLES.some((style) => r.prompt.includes(style))), 'draw prompt must carry a ruin style');
    assert.ok(f.requests.every((r) => !SUBJECTS.includes(r.prompt)), 'draw prompt must not be the bare subject');
    const s = f.engine.snapshot();
    assert.equal(new Set(s.choices).size, 4);
  } finally { f.restore(); }
});

test('Impostor word pairs are many, unique, and close cousins', () => {
  const { WORD_PAIRS } = require('../../lib/modes.ts');
  assert.ok(WORD_PAIRS.length >= 16, `expected 16+ pairs, got ${WORD_PAIRS.length}`);
  WORD_PAIRS.forEach((pair) => assert.equal(pair.length, 2));
  const words = WORD_PAIRS.flat();
  assert.equal(new Set(words).size, words.length, 'no word may appear in two pairs');
  assert.ok(words.every((w) => typeof w === 'string' && w.length > 0));
});
