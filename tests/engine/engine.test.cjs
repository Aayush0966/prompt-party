require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../support/engine-fixture.cjs');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { SUBJECTS } = require('../../lib/modes.ts');
const { SABOTAGE_THEMES } = require('../../lib/challenges.ts');

test('Classic runs as a Gartic Phone chain: 3 players produce 3 albums with prompt -> image -> description -> image', async () => {
  const f = fixture('classic', 3);
  try {
    f.engine.start();
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 1);
    assert.equal(s.totalRounds, 3);
    assert.equal(s.challenge, '');
    assert.equal(s.duration, 60000);
    assert.equal(s.albums.length, 3);
    f.ids.forEach((id) => {
      const held = s.albums.find((a) => a.id === s.heldAlbums[id]);
      assert.equal(held.originId, id, 'Round 1 starts on each player’s own album');
    });

    const seenByPlayer = Object.fromEntries(f.ids.map((id) => [id, new Set([s.heldAlbums[id]])]));
    const phasesSeen = new Set([s.phase]);

    // Round 1: prompts
    f.ids.forEach((id) => f.engine.prompt(id, `origin prompt by ${id}`));
    await f.advance(900);
    s = f.engine.snapshot();
    phasesSeen.add(s.phase);
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 2);

    // Nobody receives their own album first, and everyone holds a distinct album
    assert.equal(new Set(Object.values(s.heldAlbums)).size, 3);
    f.ids.forEach((id) => {
      const albumId = s.heldAlbums[id];
      const album = s.albums.find((a) => a.id === albumId);
      assert.notEqual(album.originId, id, 'nobody receives their own album first');
      assert.ok(!seenByPlayer[id].has(albumId), 'nobody touches the same album twice');
      seenByPlayer[id].add(albumId);
    });

    // Round 2: descriptions
    f.ids.forEach((id) => f.engine.prompt(id, `desc r2 by ${id}`));
    await f.advance(900);
    s = f.engine.snapshot();
    phasesSeen.add(s.phase);
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 3);
    f.ids.forEach((id) => {
      const albumId = s.heldAlbums[id];
      assert.ok(!seenByPlayer[id].has(albumId), 'nobody touches the same album twice in round 3');
      seenByPlayer[id].add(albumId);
    });

    // Round 3: descriptions -> reveal (no guess, no scores)
    f.ids.forEach((id) => f.engine.prompt(id, `desc r3 by ${id}`));
    await f.advance(900);
    s = f.engine.snapshot();
    phasesSeen.add(s.phase);
    assert.equal(s.phase, 'reveal');
    assert.ok(!phasesSeen.has('guess'));
    assert.ok(!phasesSeen.has('scores'));
    assert.ok(s.players.every((p) => p.score === 0), 'no points in classic');

    assert.equal(s.albums.length, 3);
    for (const album of s.albums) {
      assert.equal(album.done, true);
      assert.equal(new Set(album.touchedBy).size, 3);
      assert.deepEqual(
        album.steps.map((st) => st.kind),
        ['prompt', 'image', 'description', 'image', 'description', 'image'],
      );
      assert.equal(album.steps[0].playerId, album.originId);
      assert.equal(album.steps[0].text, `origin prompt by ${album.originId}`);
      assert.ok(album.steps[1].image);
      assert.equal(album.steps[2].playerId, album.steps[3].playerId);
      assert.equal(album.steps[4].playerId, album.steps[5].playerId);
      assert.equal(new Set([album.steps[0].playerId, album.steps[2].playerId, album.steps[4].playerId]).size, 3);
    }

    // Reveal has no timer and steps through albums one by one before Final
    assert.equal(f.engine.snapshot().duration, 0);
    assert.equal(f.engine.snapshot().current, 0);
    await f.advance(500000);
    assert.equal(f.engine.snapshot().phase, 'reveal', 'reveal does not auto-redirect on a timer');
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'reveal');
    assert.equal(f.engine.snapshot().current, 1);
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'reveal');
    assert.equal(f.engine.snapshot().current, 2);
    f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'final');
    f.engine.reset();
    f.engine.setMode('sabotage');
    assert.equal(f.engine.snapshot().mode, 'sabotage');
    assert.equal(f.engine.snapshot().albums.length, 0);
  } finally {
    f.restore();
  }
});

test('Classic timeout submits draft if present, re-deals if empty, and re-deals offline player’s album', async () => {
  const f = fixture('classic', 3);
  try {
    f.engine.start();
    // Round 1: p0 locks in, p1 leaves a draft, p2 leaves nothing.
    f.engine.prompt('p0', 'p0 rocket');
    f.engine.draft('p1', 'p1 draft castle');
    await f.advance(62500 + 900);

    let s = f.engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 2);
    // Round 1 generated 2 images (p0 submitted + p1 draft); p2's album has no steps yet.
    assert.equal(f.requests.length, 2);
    const { enhanceClassicPrompt } = require('../../lib/modes.ts');
    assert.ok(f.requests.some((r) => r.prompt === enhanceClassicPrompt('p1 draft castle')));
    assert.ok(f.requests.every((r) => r.prompt !== 'p1 draft castle' && r.prompt !== 'p0 rocket'));

    // Find who holds p0's album in Round 2 (say holderA) and simulate no draft timeout for them.
    const p0AlbumId = s.albums.find((a) => a.originId === 'p0').id;
    const holderA = f.ids.find((id) => s.heldAlbums[id] === p0AlbumId);
    assert.ok(holderA && holderA !== 'p0');
    for (const id of f.ids) {
      if (id !== holderA) f.engine.prompt(id, `r2 text by ${id}`);
    }
    await f.advance(62500 + 900);

    s = f.engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 3);
    const p0Album = s.albums.find((a) => a.id === p0AlbumId);
    assert.ok(p0Album.touchedBy.includes(holderA), 'timed-out player is marked as having touched the album');
    const holderB = f.ids.find((id) => s.heldAlbums[id] === p0AlbumId);
    assert.ok(holderB && holderB !== 'p0' && holderB !== holderA, 'album is dealt to a different eligible player');

    // Offline player in a 4-player game has their pending album dealt cleanly without stalling.
    f.restore();
    const f4 = fixture('classic', 4);
    try {
      f4.engine.start();
      f4.ids.forEach((id) => f4.engine.prompt(id, `start ${id}`));
      await f4.advance(900);
      f4.engine.leave('p3');
      f4.ids.slice(0, 3).forEach((id) => f4.engine.prompt(id, `desc ${id}`));
      await f4.advance(900);
      const s4 = f4.engine.snapshot();
      assert.equal(s4.phase, 'write');
      assert.ok(!('p3' in s4.heldAlbums));
      assert.equal(Object.keys(s4.heldAlbums).length, 3);
    } finally {
      f4.restore();
    }
  } finally {
    f.restore();
  }
});

test('Sabotage deals a theme, the AI secretly recreates one random image, and the party votes Among Us-style', async () => {
  const f = fixture('sabotage');
  try {
    f.engine.start(); f.engine.setMode('classic');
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
    assert.equal(two.engine.snapshot().players.find(p => p.id === r2.impostor).score, 300);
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
  for (const mode of ['classic', 'sabotage', 'draw', 'impostor']) {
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
      if (mode === 'classic') {
        assert.equal(f.engine.snapshot().phase, 'write');
        assert.equal(f.engine.snapshot().round, 2);
      } else {
        assert.equal(f.engine.snapshot().phase, mode === 'impostor' || mode === 'sabotage' ? 'discuss' : 'guess');
      }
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
  // Every mode's minimum is now 2 players.
  for (const mode of ['sabotage', 'draw', 'impostor']) for (const count of [2, 8]) {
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
    // Minimum is 2 now, so two of the three must leave before the game ends early.
    f.engine.start(); f.engine.leave('p1'); f.engine.leave('p2'); await f.advance(200000);
    assert.equal(f.engine.snapshot().phase, 'final'); assert.equal(f.engine.snapshot().round, 1);
  } finally { f.restore(); }
});

test('Every mode starts with two players and none starts with one', async () => {
  for (const mode of ['classic', 'sabotage', 'draw', 'impostor']) {
    const two = fixture(mode, 2);
    try { two.engine.start(); assert.equal(two.engine.snapshot().phase, 'write', `${mode}/2 players must start`); } finally { two.restore(); }
    const one = fixture(mode, 1);
    try { one.engine.start(); assert.equal(one.engine.snapshot().phase, 'lobby', `${mode}/1 player must not start`); } finally { one.restore(); }
  }
  // A two-player Classic chain also plays through: deadlines take it to
  // the reveal, and the host steps through both albums to the final.
  const classic = fixture('classic', 2);
  try {
    classic.engine.start();
    await classic.advance(1000000);
    assert.equal(classic.engine.snapshot().phase, 'reveal', 'classic/2 players reaches the reveal');
    assert.equal(classic.engine.snapshot().albums.length, 2, 'classic/2 players produces 2 albums');
    for (let i = 0; i < 10 && classic.engine.snapshot().phase !== 'final'; i++) classic.engine.skip();
    assert.equal(classic.engine.snapshot().phase, 'final', 'classic/2 players finishes');
  } finally { classic.restore(); }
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

test('Draw mode has many unique subjects, similar MCQ distractors, and a clear enhance prompt unaware of the word', async () => {
  const { SUBJECTS, SUBJECT_GROUPS, SUBJECT_CLUSTERS, DRAW_ENHANCE_PROMPT, similarSubjects, clearSubjectImagePrompt } = require('../../lib/modes.ts');
  assert.ok(SUBJECTS.length >= 80, `expected 80+ subjects, got ${SUBJECTS.length}`);
  assert.equal(new Set(SUBJECTS).size, SUBJECTS.length, 'subjects must be unique');
  for (const group of SUBJECT_GROUPS) {
    assert.ok(group.items.length >= 8, `group ${group.category} too small`);
  }
  // Every subject belongs to a lookalike cluster, and every MCQ is drawn
  // from a single cluster: all 4 options are mutually similar and equally
  // common, so there is no odd-one-out tell for (or against) the answer.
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
    assert.ok(cluster.length >= 4, 'every lookalike cluster needs at least 4 subjects (answer + 3 distractors)');
    assert.ok(cluster.every((x) => SUBJECTS.includes(x)), 'cluster members must be real subjects');
  }
  assert.equal(similarSubjects('not-a-subject', 3).length, 3, 'unknown subject still gets distractors');
  // The AI image itself must be CLEAR: players reported blurred pictures
  // when the prompt asked for a vague / soft-focus render.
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
    assert.ok(f.requests.every((r) => r.prompt === DRAW_ENHANCE_PROMPT), 'draw prompt must enhance realistically');
    assert.ok(f.requests.every((r) => /realistic|photograph/i.test(r.prompt)), 'draw prompt must ask for realistic output');
    assert.ok(f.requests.every((r) => !/ruined|spaghetti|cursed|jelly/i.test(r.prompt)), 'draw prompt must not ask to ruin');
    assert.ok(f.requests.every((r) => secrets.every((word) => !r.prompt.toLowerCase().includes(word.toLowerCase()))), 'draw prompt must never reveal the secret word');
    const s = f.engine.snapshot();
    assert.equal(new Set(s.choices).size, 4);
    assert.ok(
      SUBJECT_CLUSTERS.some((c) => s.choices.every((x) => c.includes(x))),
      `snapshot choices must all share one lookalike cluster, got ${s.choices.join(', ')}`,
    );
  } finally { f.restore(); }
});

test('Host can change mode after a round finishes (scores) and after the winner is declared (final), but not mid-round', async () => {
  // Scores: changing mode ends the game and lands in the lobby with the
  // new mode selected; picking the current mode is a no-op.
  const f = fixture('draw', 2);
  try {
    f.engine.start();
    f.engine.setMode('classic');
    assert.equal(f.engine.snapshot().mode, 'draw', 'mode is locked mid-round (write)');
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'guess');
    f.engine.setMode('classic');
    assert.equal(f.engine.snapshot().mode, 'draw', 'mode is locked mid-round (guess)');
    for (let i = 0; i < 20 && f.engine.snapshot().phase !== 'scores'; i++) f.engine.skip();
    assert.equal(f.engine.snapshot().phase, 'scores', 'round finished into scores');
    f.engine.setMode('draw');
    assert.equal(f.engine.snapshot().phase, 'scores', 'picking the current mode in scores is a no-op');
    f.engine.setMode('classic');
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'lobby', 'changing mode in scores returns to the lobby');
    assert.equal(s.mode, 'classic', 'new mode is selected in the lobby');
    assert.equal(s.round, 0);
    assert.ok(s.players.every((p) => p.score === 0), 'scores are reset when the game ends');
  } finally { f.restore(); }
  // Final: the pick is recorded on the winner screen and Play Again
  // (reset + start) keeps it.
  const g = fixture('draw', 2);
  try {
    g.engine.start();
    await g.advance(1000000);
    assert.equal(g.engine.snapshot().phase, 'final');
    g.engine.setMode('impostor');
    assert.equal(g.engine.snapshot().mode, 'draw', 'the finished game mode stays put on the winner screen');
    assert.equal(g.engine.snapshot().nextMode, 'impostor', 'the pick is recorded as the next game mode');
    assert.equal(g.engine.snapshot().phase, 'final', 'changing mode in final stays on the winner screen');
    // Picking Classic must behave identically: winners stay on screen
    // (regression: it used to flip the screen into the Classic layout).
    g.engine.setMode('classic');
    assert.equal(g.engine.snapshot().mode, 'draw', 'picking Classic does not change the finished game mode');
    assert.equal(g.engine.snapshot().nextMode, 'classic');
    g.engine.setMode('impostor');
    g.engine.reset();
    assert.equal(g.engine.snapshot().mode, 'impostor', 'Play Again keeps the mode picked on the winner screen');
    assert.equal(g.engine.snapshot().nextMode, null, 'the pick is consumed by Play Again');
    assert.equal(g.engine.snapshot().phase, 'lobby');
  } finally { g.restore(); }
});

test('Locking in starts silent background generation immediately in every mode without duplicating requests', async () => {
  for (const mode of ['classic', 'draw', 'impostor', 'sabotage']) {
    const f = fixture(mode);
    try {
      f.engine.start();
      if (mode === 'draw') {
        f.engine.sketch('p0', sketch);
        assert.equal(f.requests.length, 1, 'draw pre-generates immediately on lock-in');
        assert.equal(f.engine.snapshot().phase, 'write');
        f.engine.sketch('p1', sketch);
        f.engine.sketch('p2', sketch);
      } else if (mode === 'sabotage') {
        f.ids.forEach((id) => f.engine.prompt(id, `${id} dragon`));
        // Each lock-in pre-generates the clean image (3 fetches); the last
        // lock-in also starts the round's generation, which immediately
        // fetches the one AI-recreated image with the AI's own prompt.
        assert.equal(f.requests.length, 4, 'sabotage pre-generates clean images on lock-in, then fetches the recreated one');
        assert.equal(f.requests.filter((r) => f.ids.some((id) => r.prompt === `${id} dragon`)).length, 3, 'pre-generation uses exact prompts');
        assert.equal(f.engine.snapshot().phase, 'generating');
      } else {
        f.engine.prompt('p0', 'a castle');
        assert.equal(f.requests.length, 1, `${mode} pre-generates immediately on lock-in`);
        assert.equal(f.engine.snapshot().phase, 'write');
        f.engine.prompt('p1', 'a boat');
        f.engine.prompt('p2', 'a cat');
      }
      await f.advance(900);
      if (mode === 'sabotage') {
        // The two clean images reuse their pre-generated jobs; only the
        // AI-recreated image needs one extra fetch with the AI prompt.
        assert.equal(f.requests.length, 4, 'sabotage reuses clean pre-generation and fetches only the recreated image');
        assert.equal(f.requests.filter((r) => !f.ids.some((id) => r.prompt === `${id} dragon`)).length, 1);
      } else {
        assert.equal(f.requests.length, 3, `${mode} reuses background jobs without duplicate fetches`);
      }
      assert.equal(f.engine.snapshot().phase, mode === 'classic' ? 'write' : mode === 'impostor' || mode === 'sabotage' ? 'discuss' : 'guess');
    } finally { f.restore(); }
  }
});

test('Failed generation shows a clear error and supports retryGeneration', async () => {
  const f = fixture('classic');
  let failOnce = true;
  global.fetch = async (_url, init) => {
    f.requests.push(JSON.parse(init.body));
    if (failOnce) {
      return { ok: false, status: 429, json: async () => ({ error: 'rate-limited', message: 'Too many requests. Try again in a minute.' }) };
    }
    return { ok: true, json: async () => ({ image: 'data:image/svg+xml,real-image' }) };
  };
  try {
    f.engine.start();
    f.ids.forEach((id) => f.engine.prompt(id, `${id} dragon`));
    await f.advance(50);
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'generating');
    assert.equal(s.genError, "AI image generation isn't available right now. Please try again later.");
    assert.equal(s.genErrorKind, 'ai-unavailable');
    assert.equal(s.albums.every((a) => a.steps.length === 0), true);

    failOnce = false;
    f.engine.retryGeneration();
    await f.advance(900);
    const after = f.engine.snapshot();
    assert.equal(after.phase, 'write');
    assert.equal(after.round, 2);
    assert.equal(after.genError, '');
    assert.equal(after.genErrorKind, '');
    assert.equal(after.albums.every((a) => a.steps.length === 2), true);
  } finally { f.restore(); }
});

test('Daily limit failure shows the limit message, not a generic outage', async () => {
  const f = fixture('classic');
  global.fetch = async (_url, init) => {
    f.requests.push(JSON.parse(init.body));
    return { ok: false, status: 429, json: async () => ({ error: 'limit-reached' }) };
  };
  try {
    f.engine.start();
    f.ids.forEach((id) => f.engine.prompt(id, `${id} dragon`));
    await f.advance(50);
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'generating');
    assert.equal(s.genError, 'AI image generation limit reached for today. You can play again tomorrow.');
    assert.equal(s.genErrorKind, 'limit-reached');
    assert.equal(s.albums.every((a) => a.steps.length === 0), true);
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

test('Classic mode enhances prompts creatively, delivers only held images during write, and streams reveal images on host scroll', async () => {
  const { enhanceClassicPrompt } = require('../../lib/modes.ts');
  const { HostEngine } = require('../../lib/engine.ts');
  const f = fixture('classic', 3);
  const hostImages = [];
  const sentImages = [];
  f.options.onImage = (id) => hostImages.push(id);
  f.options.sendImage = async (id, _data, to) => { sentImages.push({ id, to }); };
  const engine = new HostEngine(f.options);
  f.ids.slice(1).forEach((id) => engine.hello(id, id));
  try {
    engine.start();
    f.ids.forEach((id) => engine.prompt(id, `tiny ${id} frog`));
    assert.ok(f.requests.every((r, i) => r.prompt === enhanceClassicPrompt(`tiny p${i} frog`)));
    await f.advance(900);

    // Round 2 write: host gets only its own dealt image via onImage; each guest gets only its own dealt image via targeted sendImage.
    let s = engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.equal(hostImages.length, 1);
    assert.equal(sentImages.length, 2);
    assert.deepEqual(sentImages.map((x) => x.to).sort(), ['p1', 'p2']);

    // Guests cannot peek at another player's album image during write.
    const otherAlbum = s.albums.find((a) => a.id !== s.heldAlbums.p1);
    const otherImg = otherAlbum.steps.find((st) => st.image).image;
    const beforePeek = sentImages.length;
    engine.requestImage('p1', otherImg);
    assert.equal(sentImages.length, beforePeek, 'unheld album image request rejected during write');

    f.ids.forEach((id) => engine.prompt(id, `r2 ${id}`));
    await f.advance(900);
    hostImages.length = 0;
    sentImages.length = 0;

    // Final round -> reveal: zero images pushed upfront before host scrolls.
    f.ids.forEach((id) => engine.prompt(id, `r3 ${id}`));
    await f.advance(900);
    s = engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(hostImages.length, 0, 'reveal does not preload all host images upfront');
    assert.equal(sentImages.length, 0, 'reveal does not broadcast all images upfront');

    // Album steps preserve exact player text without leaking AI enhancement text.
    for (const album of s.albums) {
      for (const st of album.steps) {
        if (st.text) assert.ok(!st.text.includes('imaginative') && !st.text.includes('cinematic'));
      }
    }

    const firstImg = s.albums[0].steps.find((st) => st.image).image;
    const secondImg = s.albums[0].steps.filter((st) => st.image)[1].image;

    // Guest cannot force-load an image the host has not scrolled to yet.
    engine.requestImage('p1', secondImg);
    assert.equal(sentImages.length, 0);

    // Host scrolls to firstImg: host receives it immediately and broadcasts it once to guests.
    engine.requestImage('p0', firstImg);
    assert.deepEqual(hostImages, [firstImg]);
    assert.deepEqual(sentImages, [{ id: firstImg, to: undefined }]);

    // Host selects albums directly via selectAlbum.
    engine.selectAlbum(2);
    assert.equal(engine.snapshot().current, 2);
    engine.selectAlbum(0);
    assert.equal(engine.snapshot().current, 0);
  } finally {
    engine.destroy();
    f.restore();
  }
});
