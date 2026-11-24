require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../support/engine-fixture.cjs');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');
const { SUBJECTS } = require('../../lib/modes.ts');
const { SABOTAGE_THEMES } = require('../../lib/challenges.ts');

test('Copy the Picture: a secret target is dealt, everyone recreates it, the room votes and the best copy is paid', async () => {
  const f = fixture('copy', 3);
  try {
    f.engine.start();
    // The round opens by generating the target picture.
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
    // The prompt behind the target stays secret until the reveal.
    const { COPY_TARGETS } = require('../../lib/challenges.ts');
    assert.ok(!COPY_TARGETS.some((tp) => JSON.stringify(s).includes(tp)), 'target prompt is not leaked');
    assert.ok(f.requests.some((r) => COPY_TARGETS.includes(r.prompt)), 'target generated from the bank');

    f.ids.forEach((id) => f.engine.prompt(id, `copy by ${id}`));
    await f.advance(900);
    s = f.engine.snapshot();
    assert.equal(s.phase, 'vote');
    assert.equal(s.gallery.length, 3);
    assert.equal(s.copyResult, null, 'nothing is revealed before the vote resolves');
    // Every copy was generated from its maker's exact words.
    f.ids.forEach((id) => assert.ok(f.requests.some((r) => r.prompt === `copy by ${id}`)));

    // p1's copy collects all three votes (self-vote included).
    f.engine.vote('p0', 'p1');
    assert.deepEqual(f.engine.snapshot().copyVotes, { p0: 'p1' }, 'copy votes are visible live while the vote is open');
    f.engine.vote('p1', 'p1');
    f.engine.vote('p2', 'p1');
    s = f.engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.equal(s.copyResult.winner, 'p1');
    assert.equal(s.copyResult.entries.length, 3);
    const win = s.copyResult.entries.find((e) => e.owner === 'p1');
    assert.equal(win.prompt, 'copy by p1');
    assert.equal(win.votes, 3);
    assert.ok(COPY_TARGETS.includes(s.copyResult.targetPrompt), 'the reveal publishes the target prompt');
    // 3 votes x 50 + the 100 best-copy bonus.
    assert.equal(s.players.find((p) => p.id === 'p1').score, 250);
    f.engine.skip();
    s = f.engine.snapshot();
    assert.equal(s.phase, 'scores');
    assert.equal(s.roundDelta['p1'], 250);

    // Rounds 2 and 3 play the same way and the game ends on points.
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
    // Nobody writes a word: the write deadline fills both copies with
    // fallback prompts and the round still reaches the vote.
    await f.advance(62500 + 900);
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'vote');
    assert.equal(s.gallery.length, 2);
    // A 1-1 split is a tie: each copy earns its vote, nobody takes the bonus.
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

test('Impostor deals two impostors at six players, they know each other, and catching one pays the team', async () => {
  const f = fixture('impostor', 6);
  try {
    f.engine.start();
    const words = f.ids.map(id => f.secret(id).word);
    // Exactly two players hold the cousin word.
    const cousin = words.find(w => words.filter(x => x === w).length === 2);
    const pair = f.ids.filter(id => f.secret(id).word === cousin);
    assert.equal(pair.length, 2, 'two impostors share the cousin word');
    assert.equal(f.engine.snapshot().impostorCount, 2);
    // Each impostor is told who the other one is, and nobody else is told.
    assert.equal(f.secret(pair[0]).partner, pair[1]);
    assert.equal(f.secret(pair[1]).partner, pair[0]);
    f.ids.filter(id => !pair.includes(id)).forEach(id => assert.equal(f.secret(id).partner, undefined));
    f.ids.forEach(id => f.engine.prompt(id, `a picture of ${f.secret(id).word}`));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'discuss');
    await f.advance(30000);
    assert.equal(f.engine.snapshot().phase, 'vote');
    // The team votes one impostor out; the voted-out impostor votes for a
    // team member instead, so the count is 5-1.
    f.ids.forEach(id => f.engine.vote(id, id === pair[0] ? f.ids.find(p => p !== id && !pair.includes(p)) : pair[0]));
    const result = f.engine.snapshot().impostorResult;
    assert.deepEqual([...result.impostors].sort(), [...pair].sort());
    assert.equal(result.caught, true);
    assert.equal(result.eliminated, pair[0]);
    // The delta is only settled once the reveal is skipped to the scores
    // phase, same as the four-player test above.
    f.engine.skip();
    const delta = f.engine.snapshot().roundDelta;
    pair.forEach(id => assert.equal(delta[id], 0, 'a caught round pays no impostor'));
    f.ids.filter(id => !pair.includes(id)).forEach(id => assert.equal(delta[id], 200));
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

test('All new modes finish three rounds at their minimum and 8 players', async () => {
  // Every mode's minimum is now 2 players. Timed phases run on their
  // deadlines; vote phases have no timer, so the driver casts a vote
  // for every player whenever a vote is open.
  for (const mode of ['copy', 'sabotage', 'draw', 'impostor']) for (const count of [2, 8]) {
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

test('Every mode starts with two players and none starts with one', async () => {
  for (const mode of ['copy', 'sabotage', 'draw', 'impostor']) {
    const two = fixture(mode, 2);
    try { two.engine.start(); assert.equal(two.engine.snapshot().phase, mode === 'copy' ? 'generating' : 'write', `${mode}/2 players must start`); } finally { two.restore(); }
    const one = fixture(mode, 1);
    try { one.engine.start(); assert.equal(one.engine.snapshot().phase, 'lobby', `${mode}/1 player must not start`); } finally { one.restore(); }
  }
  // A two-player Copy game also plays through to the end once both
  // players vote each round (votes no longer resolve on a deadline).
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
    f.engine.setMode('copy');
    assert.equal(f.engine.snapshot().mode, 'draw', 'mode is locked mid-round (write)');
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.equal(f.engine.snapshot().phase, 'guess');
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
    // Picking any other mode must behave identically: the finished
    // game's mode stays put and only the next-game pick is recorded.
    g.engine.setMode('copy');
    assert.equal(g.engine.snapshot().mode, 'draw', 'picking Copy does not change the finished game mode');
    assert.equal(g.engine.snapshot().nextMode, 'copy');
    g.engine.setMode('impostor');
    g.engine.reset();
    assert.equal(g.engine.snapshot().mode, 'impostor', 'Play Again keeps the mode picked on the winner screen');
    assert.equal(g.engine.snapshot().nextMode, null, 'the pick is consumed by Play Again');
    assert.equal(g.engine.snapshot().phase, 'lobby');
  } finally { g.restore(); }
});

test('Locking in starts silent background generation immediately in every mode without duplicating requests', async () => {
  for (const mode of ['copy', 'draw', 'impostor', 'sabotage']) {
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
        // Copy generates its target picture first: let that finish so
        // the write phase is open, and count its request in the base.
        if (mode === 'copy') await f.advance(100);
        const base = mode === 'copy' ? 1 : 0;
        f.engine.prompt('p0', 'a castle');
        assert.equal(f.requests.length, 1 + base, `${mode} pre-generates immediately on lock-in`);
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
        assert.equal(f.requests.length, 3 + (mode === 'copy' ? 1 : 0), `${mode} reuses background jobs without duplicate fetches`);
      }
      assert.equal(f.engine.snapshot().phase, mode === 'copy' ? 'vote' : mode === 'impostor' || mode === 'sabotage' ? 'discuss' : 'guess');
    } finally { f.restore(); }
  }
});

test('Failed generation shows a clear error and supports retryGeneration', async () => {
  const f = fixture('copy');
  let fail = true;
  global.fetch = async (_url, init) => {
    f.requests.push(JSON.parse(init.body));
    if (fail) {
      return { ok: false, status: 503, json: async () => ({ error: 'no-worker', message: 'No local GPU worker is connected to the relay.' }) };
    }
    return { ok: true, json: async () => ({ image: 'data:image/svg+xml,real-image' }) };
  };
  try {
    f.engine.start();
    await f.advance(50);
    const s = f.engine.snapshot();
    assert.equal(s.phase, 'generating');
    assert.equal(s.genError, "AI image generation isn't available right now. Please try again later.");
    assert.equal(s.genErrorKind, 'ai-unavailable');
    assert.equal(s.targetImage, '', 'no target is shown when its generation failed');

    fail = false;
    f.engine.retryGeneration();
    await f.advance(900);
    const after = f.engine.snapshot();
    assert.equal(after.phase, 'write');
    assert.equal(after.round, 1);
    assert.equal(after.genError, '');
    assert.equal(after.genErrorKind, '');
    assert.ok(after.targetImage, 'the retry delivers the target and opens the round');
  } finally { f.restore(); }
});

test('Daily limit failure shows the limit message, not a generic outage', async () => {
  const f = fixture('copy');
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
    assert.equal(s.gallery.length, 0, 'no images are created when generation fails');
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

test('Copy the Picture broadcasts the target to everyone and keeps every prompt secret until the reveal', async () => {
  const { HostEngine } = require('../../lib/engine.ts');
  const f = fixture('copy', 3);
  const hostImages = [];
  const sentImages = [];
  f.options.onImage = (id) => hostImages.push(id);
  f.options.sendImage = async (id, _data, to) => { sentImages.push({ id, to }); };
  const engine = new HostEngine(f.options);
  f.ids.slice(1).forEach((id) => engine.hello(id, id));
  try {
    engine.start();
    await f.advance(100);
    let s = engine.snapshot();
    assert.equal(s.phase, 'write');
    assert.ok(s.targetImage);
    assert.ok(hostImages.includes(s.targetImage), 'the host receives the target');
    assert.ok(sentImages.some((x) => x.id === s.targetImage && x.to === undefined), 'the target is broadcast to all guests');

    f.ids.forEach((id) => engine.prompt(id, `secret copy ${id}`));
    await f.advance(900);
    s = engine.snapshot();
    assert.equal(s.phase, 'vote');
    assert.ok(!JSON.stringify(s).includes('secret copy'), 'prompts stay secret while voting');

    engine.vote('p0', 'p2'); engine.vote('p1', 'p2'); engine.vote('p2', 'p2');
    s = engine.snapshot();
    assert.equal(s.phase, 'reveal');
    assert.ok(JSON.stringify(s.copyResult).includes('secret copy p2'), 'the reveal publishes the prompts');
    assert.equal(s.copyResult.winner, 'p2');
  } finally {
    engine.destroy();
    f.restore();
  }
});

test('Guest Star deals 4 options per player to pick from, takes typed guesses and scores them', async () => {
  const f = fixture('guest');
  try {
    const { GUEST_CATEGORIES } = require('../../lib/guest.ts');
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
    // The pick: invalid terms and double picks are rejected.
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
  const { GUEST_CATEGORIES } = require('../../lib/guest.ts');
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
    const { GUEST_CATEGORIES } = require('../../lib/guest.ts');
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
    const { GUEST_ENHANCE_PROMPT } = require('../../lib/modes.ts');
    f.engine.start();
    f.ids.forEach((id) => f.engine.sketch(id, sketch));
    await f.advance(900);
    assert.ok(f.requests.length >= 3, 'every sketch was sent for generation');
    assert.ok(f.requests.every((r) => r.prompt === GUEST_ENHANCE_PROMPT), 'sketch jobs use the loose lookalike prompt, never the clear one');
  } finally { f.restore(); }
  const g = fixture('guest');
  try {
    const { clearSubjectImagePrompt } = require('../../lib/modes.ts');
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
  const { isCloseGuestGuess } = require('../../lib/guest.ts');
  assert.equal(isCloseGuestGuess('tigr', 'Tiger'), true);
  assert.equal(isCloseGuestGuess('Tigers', 'tiger'), true);
  assert.equal(isCloseGuestGuess('Hide the Pain Harld', 'Hide the Pain Harold'), true);
  assert.equal(isCloseGuestGuess('cat', 'Dog'), false);
  assert.equal(isCloseGuestGuess('harold', 'Hide the Pain Harold'), false, 'one word of a long name is not close');
  assert.equal(isCloseGuestGuess('banana', 'Tiger'), false);
});

test('Text-only Impostor plays a full game on written clues with no images at all', async () => {
  const f = fixture('impostor', 4);
  try {
    f.engine.setTextOnly(true);
    assert.equal(f.engine.snapshot().textOnly, true, 'the lobby pick sticks');
    f.engine.start();
    for (let round = 1; round <= 3; round++) {
      const words = f.ids.map((id) => f.secret(id).word);
      const impostor = f.ids.find((id) => words.filter((w) => w === f.secret(id).word).length === 1);
      assert.ok(impostor, 'each round deals a fresh impostor');
      // Each player writes a one-line clue about their word.
      f.ids.forEach((id) => f.engine.prompt(id, `a clue about ${f.secret(id).word}`));
      await f.advance(100);
      const s = f.engine.snapshot();
      assert.equal(s.phase, 'discuss', 'no generating phase in text-only mode');
      assert.equal(s.gallery.length, 0, 'no pictures are made');
      assert.equal(f.requests.length, 0, 'no image generation is attempted');
      assert.deepEqual(Object.keys(s.descriptions).sort(), [...f.ids].sort(), 'every player has a clue on the table');
      f.ids.forEach((id) => assert.equal(s.descriptions[id], `a clue about ${f.secret(id).word}`));
      // Clues are hidden again while the next round is being written.
      await f.advance(30000); // discuss -> vote
      assert.equal(f.engine.snapshot().phase, 'vote');
      f.ids.forEach((id) => f.engine.vote(id, id === impostor ? f.ids.find((p) => p !== id) : impostor));
      const result = f.engine.snapshot().impostorResult;
      assert.equal(result.caught, true, 'the team catches the impostor from the clues');
      assert.equal(result.word, f.secret(f.ids.find((id) => id !== impostor)).word, 'the reveal names the team word');
      f.engine.skip(); // reveal -> scores
      const delta = f.engine.snapshot().roundDelta;
      assert.equal(delta[impostor], 0, 'a caught round pays no impostor');
      assert.ok(f.ids.filter((id) => id !== impostor).every((id) => delta[id] === 200), 'the team earns 200 each');
      f.engine.skip(); // scores -> next round (or final)
    }
    assert.equal(f.engine.snapshot().phase, 'final', 'three text-only rounds end the game');
  } finally { f.restore(); }
});

test('Daily limit mid-game offers a switch: the round replays as text-only Impostor with scores kept', async () => {
  const f = fixture('copy', 3);
  global.fetch = async (_url, init) => {
    f.requests.push(JSON.parse(init.body));
    return { ok: false, status: 429, json: async () => ({ error: 'limit-reached' }) };
  };
  try {
    assert.equal(f.engine.switchToTextImpostor(), false, 'no switch before any failure');
    f.engine.start();
    await f.advance(50);
    let s = f.engine.snapshot();
    assert.equal(s.phase, 'generating');
    assert.equal(s.genErrorKind, 'limit-reached');
    assert.equal(f.requests.length, 1, 'only the failed target was ever requested');
    assert.equal(f.engine.switchToTextImpostor(), true, 'the host can switch from the limit screen');
    s = f.engine.snapshot();
    assert.equal(s.mode, 'impostor');
    assert.equal(s.textOnly, true);
    assert.equal(s.phase, 'write');
    assert.equal(s.round, 1, 'the same round replays, it is not skipped');
    assert.equal(s.genError, '');
    assert.equal(s.genErrorKind, '');
    // The replayed round plays on words: clues, discussion, vote, reveal.
    const words = f.ids.map((id) => f.secret(id).word);
    const impostor = f.ids.find((id) => words.filter((w) => w === f.secret(id).word).length === 1);
    assert.ok(impostor, 'the replay deals a fresh impostor');
    f.ids.forEach((id) => f.engine.prompt(id, `clue for ${f.secret(id).word}`));
    await f.advance(100);
    s = f.engine.snapshot();
    assert.equal(s.phase, 'discuss');
    assert.equal(Object.keys(s.descriptions).length, 3, 'every player has a clue on the table');
    assert.equal(f.requests.length, 1, 'the switch triggers no image generation');
    await f.advance(30000); // discuss -> vote
    f.ids.forEach((id) => f.engine.vote(id, id === impostor ? f.ids.find((p) => p !== id) : impostor));
    assert.equal(f.engine.snapshot().impostorResult.caught, true);
    f.engine.skip(); // reveal -> scores
    assert.equal(f.engine.snapshot().roundDelta[impostor], 0, 'the caught impostor earns nothing');
  } finally { f.restore(); }
});

test('Text-only is a lobby pick for The Impostor only, and leaving Impostor drops it', () => {
  const f = fixture('impostor', 3);
  try {
    f.engine.setTextOnly(true);
    assert.equal(f.engine.snapshot().textOnly, true);
    f.engine.setMode('copy');
    assert.equal(f.engine.snapshot().textOnly, false, 'leaving Impostor drops the pick');
    f.engine.setTextOnly(true);
    assert.equal(f.engine.snapshot().textOnly, false, 'text-only means nothing for Copy the Picture');
    f.engine.setMode('impostor');
    f.engine.setTextOnly(true);
    assert.equal(f.engine.snapshot().textOnly, true);
  } finally { f.restore(); }
});
