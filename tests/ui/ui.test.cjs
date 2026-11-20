require('../support/register.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { HostEngine } = require('../../lib/engine.ts');
const { fixture } = require('../support/engine-fixture.cjs');
const { SAMPLE_SKETCH: sketch } = require('../support/fakes.cjs');

test('Home/lobby selectors and every new phase render meaningful controls and reveals', async () => {
  const render = (name, g) => renderToStaticMarkup(React.createElement(require(`../../components/${name}.tsx`).default, { g }));
  const api = f => ({ view: { state: f.engine.snapshot(), deadline: Date.now() + f.engine.snapshot().endsIn }, privateRound: f.secret('p0'), images: {}, mine: [], meId: 'p0', isHost: true, configured: true, busy: false, error: '', setMode() {}, submitPrompt() {}, sendDraft() {}, submitSketch() {}, submitSabotage() {}, submitGuess() {}, submitVote() {}, sendChat() {}, clearError() {}, skip() {} });
  const c = fixture('classic');
  try {
    c.engine.start();
    assert.ok(render('Write', api(c)).includes('Write your own starting prompt'));
    c.ids.forEach((id) => c.engine.prompt(id, `origin ${id}`));
    await c.advance(900);
    assert.ok(render('Write', api(c)).includes('Describe what you see'));
    c.ids.forEach((id) => c.engine.prompt(id, `desc r2 ${id}`));
    await c.advance(900);
    c.ids.forEach((id) => c.engine.prompt(id, `desc r3 ${id}`));
    await c.advance(900);
    const revealHtml = render('Reveal', api(c));
    assert.ok(revealHtml.includes('The Chain Reveal'));
    assert.ok(revealHtml.includes('Album 1 of 3'));
    assert.ok(revealHtml.includes('1 / 6 steps'));
    assert.ok(revealHtml.includes('Prompt'));
    assert.ok(!revealHtml.includes('Description'), 'steps reveal one by one from top to bottom');
    assert.ok(!revealHtml.includes('role="timer"'), 'no timer during album reveal');
    c.engine.skip();
    assert.ok(render('Reveal', api(c)).includes('Album 2 of 3'));
    c.engine.skip();
    assert.ok(render('Reveal', api(c)).includes('Album 3 of 3'));
    c.engine.skip();
    const finalHtml = render('Final', api(c));
    assert.ok(finalHtml.includes('What a chain!'));
    assert.ok(!finalHtml.includes('points'));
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
    s.choices.forEach((choice) => assert.ok(drawerHtml.includes(choice), 'drawer also sees all MCQ choices'));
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

test('Scores and winner screens offer the host a mode change; text boxes hint that Enter submits', async () => {
  const render = (name, g) => renderToStaticMarkup(React.createElement(require(`../../components/${name}.tsx`).default, { g }));
  const api = f => ({ view: { state: f.engine.snapshot(), deadline: Date.now() + f.engine.snapshot().endsIn }, privateRound: f.secret('p0'), images: {}, mine: [], meId: 'p0', isHost: true, configured: true, busy: false, error: '', setMode() {}, submitPrompt() {}, sendDraft() {}, submitSketch() {}, submitSabotage() {}, submitGuess() {}, submitVote() {}, sendChat() {}, clearError() {}, skip() {}, playAgain() {} });
  const d = fixture('draw', 2);
  try {
    d.engine.start();
    d.ids.forEach((id) => d.engine.sketch(id, sketch));
    await d.advance(900);
    for (let i = 0; i < 20 && d.engine.snapshot().phase !== 'scores'; i++) d.engine.skip();
    assert.equal(d.engine.snapshot().phase, 'scores');
    const hostScores = render('Scores', api(d));
    assert.ok(hostScores.includes('Switch mode (ends this game)'), 'host sees a mode switch on the scores screen');
    assert.ok(hostScores.includes('Classic'), 'other modes are offered on the scores screen');
    const guestScores = render('Scores', { ...api(d), isHost: false });
    assert.ok(!guestScores.includes('Switch mode'), 'guests do not get the mode switch');
    await d.advance(1000000);
    assert.equal(d.engine.snapshot().phase, 'final');
    const finalHtml = render('Final', api(d));
    assert.ok(finalHtml.includes('Pick your party'), 'host gets the mode picker on the winner screen');
    assert.ok(finalHtml.includes('Play again'), 'winner screen still offers Play again');
    assert.ok(finalHtml.includes('points'), 'scored winner screen shows the winners');
    // Regression: picking Classic for the next game must not flip the
    // winner screen into the Classic layout and hide the winners.
    d.engine.setMode('classic');
    const classicPickHtml = render('Final', api(d));
    assert.ok(classicPickHtml.includes('points'), 'picking Classic keeps the winners on screen');
    assert.ok(!classicPickHtml.includes('What a chain!'), 'picking Classic does not swap in the Classic end screen');
    assert.ok(classicPickHtml.includes('Play again'), 'Play again survives the Classic pick');
  } finally { d.restore(); }
  const c = fixture('classic');
  try {
    c.engine.start();
    assert.ok(render('Write', api(c)).includes('press Enter to lock it in'), 'prompt box hints Enter locks in');
  } finally { c.restore(); }
  const home = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'Home.tsx'), 'utf8');
  assert.ok(home.includes("e.key === 'Enter'"), 'nickname box submits on Enter');
  const sab = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'Sabotage.tsx'), 'utf8');
  assert.ok(sab.includes('Party chat') && sab.includes('onSubmit'), 'sabotage chat form submits on Enter');
  const lb = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'ui.tsx'), 'utf8');
  assert.ok(lb.includes('shrink-0') && lb.includes('perCol * ROW'), 'leaderboard board cannot be flex-shrunk into the next block');
});

test('App shell fits the viewport height and the page never scrolls', () => {
  const root = path.join(__dirname, '..', '..');
  const game = fs.readFileSync(path.join(root, 'components', 'Game.tsx'), 'utf8');
  assert.ok(game.includes('h-[100dvh]'), 'shell is exactly the viewport height');
  assert.ok(game.includes('overflow-hidden'), 'shell clips overflow instead of scrolling');
  assert.ok(!game.includes('min-h-[100dvh]'), 'shell must not grow past the viewport');
  const css = fs.readFileSync(path.join(root, 'app', 'globals.css'), 'utf8');
  assert.ok(/body\s*\{[^}]*overflow:\s*hidden/.test(css), 'body never scrolls');
  const reveal = fs.readFileSync(path.join(root, 'components', 'ClassicReveal.tsx'), 'utf8');
  assert.ok(!reveal.includes('window.scrollY'), 'classic reveal no longer scrolls the window');
  assert.ok(reveal.includes('scrollRef'), 'classic reveal scrolls its own bounded area');
  const modes = require('../../lib/modes.ts');
  assert.ok(Object.values(modes.MIN_PLAYERS_BY_MODE).every((n) => n === 2), 'every mode starts with 2 players');
  const sabTimer = fs.readFileSync(path.join(root, 'components', 'Sabotage.tsx'), 'utf8');
  assert.ok(sabTimer.includes('voting && <TimerRing'), 'sabotage shows its timer ring only while voting');
  assert.ok(!sabTimer.includes('chunk overflow-hidden p-2'), 'gallery cards never clip their own captions');
  const scoresSrc = fs.readFileSync(path.join(root, 'components', 'Scores.tsx'), 'utf8');
  assert.ok(!scoresSrc.includes('TimerRing'), 'scores is a waiting screen: no timer ring');
  const drawRevealSrc = fs.readFileSync(path.join(root, 'components', 'Reveal.tsx'), 'utf8');
  assert.ok(!drawRevealSrc.includes('TimerRing'), 'picture reveal is a waiting screen: no timer ring');
  const uiSrc = fs.readFileSync(path.join(root, 'components', 'ui.tsx'), 'utf8');
  assert.ok(uiSrc.includes('galleryColsClass'), 'galleries size their columns by picture count');
  const sabSrc = fs.readFileSync(path.join(root, 'components', 'Sabotage.tsx'), 'utf8');
  assert.ok(!sabSrc.includes('secretly recreated by the AI from its own prompt'), 'sabotage carries no description paragraph');
  assert.ok(sabSrc.includes('speaker?.avatar'), 'sabotage chat shows the speaker avatar');
  const impSrc = fs.readFileSync(path.join(root, 'components', 'Impostor.tsx'), 'utf8');
  assert.ok(impSrc.includes('speaker?.avatar') && impSrc.includes('Your word:'), 'impostor chat shows avatars and keeps the word chip');
  const homeSrc = fs.readFileSync(path.join(root, 'components', 'Home.tsx'), 'utf8');
  assert.ok(homeSrc.includes('m-auto') && homeSrc.includes('shrink-0') && homeSrc.includes('hideRules'), 'home centres safely: content can never shrink-wrap and paint over the caption');
  const lobby = fs.readFileSync(path.join(root, 'components', 'Lobby.tsx'), 'utf8');
  assert.ok(lobby.includes('max-w-6xl') && lobby.includes('lg:flex-row'), 'lobby uses the wide screen: code/mode beside the seats');
  const sabUi = fs.readFileSync(path.join(root, 'components', 'Sabotage.tsx'), 'utf8');
  assert.ok(sabUi.includes('xl:flex-row'), 'discussion screens put the chat beside the pictures on wide screens');
  assert.ok(sabUi.includes('xl:w-[380px]') && sabUi.includes('xl:w-[400px]'), 'chat and reveal columns are wide enough for their placeholders and text');
  assert.ok(sabUi.includes('Tap a picture to vote.') && !sabUi.includes('or a name to vote'), 'pictures are the only vote buttons in sabotage (no duplicate name buttons)');
  const impUi = fs.readFileSync(path.join(root, 'components', 'Impostor.tsx'), 'utf8');
  assert.ok(impUi.includes('Tap a picture to vote.') && !impUi.includes('or a name to vote'), 'pictures are the only vote buttons in impostor too');
  assert.ok(sabUi.includes('No messages yet') && impUi.includes('No messages yet'), 'empty chats show a hint instead of a blank box');
  const write = fs.readFileSync(path.join(root, 'components', 'Write.tsx'), 'utf8');
  assert.ok(write.includes('lg:flex-row') && write.includes('overflow-y-auto'), 'describe step puts the picture beside the typing box and never crops the form');
  const final = fs.readFileSync(path.join(root, 'components', 'Final.tsx'), 'utf8');
  assert.ok(final.includes('lg:flex-row') && final.includes('pt-12'), 'winner screen uses two columns and leaves room for the crowns');
  const scores = fs.readFileSync(path.join(root, 'components', 'Scores.tsx'), 'utf8');
  assert.ok(scores.includes('max-w-xl') && scores.includes('justify-center') && scores.includes('overflow-y-auto'), 'scores screen keeps the board centred with a height-bounded board area');
  const draw = fs.readFileSync(path.join(root, 'components', 'Draw.tsx'), 'utf8');
  assert.ok(draw.includes('lg:grid-cols-[340px_minmax(0,1fr)]'), 'draw screen puts subject/tools beside a bigger canvas on wide screens');
  const revealSrc = fs.readFileSync(path.join(root, 'components', 'Reveal.tsx'), 'utf8');
  assert.ok(revealSrc.includes('26dvh') && revealSrc.includes('flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto'), 'reveal bounds its middle so the Next button is never cropped');
  const chainSrc = fs.readFileSync(path.join(root, 'components', 'ClassicReveal.tsx'), 'utf8');
  assert.ok(chainSrc.includes('lg:grid-cols-[340px_minmax(0,1fr)]'), 'chain reveal puts the album header/nav in a side column on wide screens');
});

test('Host refresh restores every timed phase, images and secrets without resetting deadlines or scores', async () => {
  for (const mode of ['classic', 'sabotage', 'draw', 'impostor']) {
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
      if (mode === 'classic') {
        assert.equal(current.snapshot().phase, 'write');
        assert.equal(current.snapshot().round, 2);
        await refresh();
        assert.deepEqual(current.snapshot().heldAlbums, current.snapshot().heldAlbums);
        f.ids.forEach((id) => current.prompt(id, `desc r2 ${id}`));
        await f.advance(900);
        f.ids.forEach((id) => current.prompt(id, `desc r3 ${id}`));
        await f.advance(900);
        assert.equal(current.snapshot().phase, 'reveal');
        await refresh();
        current.skip();
        current.skip();
        current.skip();
        assert.equal(current.snapshot().phase, 'final');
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
  const { readRoomSession, saveRoomSession, saveCheckpoint, readCheckpoint, clearRoomSession } = require('../../lib/session.ts');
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
  const render = (name, g) => renderToStaticMarkup(React.createElement(require(`../../components/${name}.tsx`).default, { g }));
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
  const session = require('../../lib/session.ts');
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../lib/useGame.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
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
    const deps = { react, './supabase': { getSupabase: () => sb, supabaseConfigured: () => true }, './session': scopedSession, './engine': { HostEngine }, './navigation': require('../../lib/navigation.ts'), './image': require('../../lib/image.ts'), './util': { ...require('../../lib/util.ts'), waitFor: async condition => { for (let i=0; i<50; i++) { if (condition()) return true; await new Promise(r => setImmediate(r)); } return false; } } };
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
    // All prompts are in, so the round moves straight to generation (the
    // harness has no GPU behind /api/generate, so it stays there) with
    // every submission locked in — that is the state a reload must keep.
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
    invitedStorage.setItem('pp_room', JSON.stringify({ code: 'ZZZZ', name: 'OldName', role: 'host', mode: 'classic' }));
    const invited = tab(invitedStorage, { search: `?join=${inviteCode.toLowerCase()}`, nickname: 'Invitee' }); await tick();
    assert.equal(invited.api.view.state.code, inviteCode); assert.equal(invited.api.view.state.phase, 'lobby');
    assert.equal(host.api.view.state.players.find(p => p.id === invited.api.meId).name, 'Invitee');
    const freshStorage = storage(), fresh = tab(freshStorage, { search: `?join=${inviteCode}` }); await tick();
    assert.equal(fresh.api.view, null); assert.equal(fresh.api.inviteCode, inviteCode); assert.equal(fresh.api.restoring, false);
    await fresh.run(() => fresh.api.joinRoom(inviteCode, 'FirstTimer')); await tick();
    assert.equal(fresh.api.view.state.phase, 'lobby');
    // Host reveal-view broadcasts sync to all guests; forged guest reveal-view broadcasts are ignored.
    host.api.sendRevealView({ album: 0, count: 2, seg: 1, segProgress: 0.4, focalFrac: 0.5 }); await tick();
    assert.deepEqual(invited.api.revealView, { album: 0, count: 2, seg: 1, segProgress: 0.4, focalFrac: 0.5 });
    assert.deepEqual(fresh.api.revealView, { album: 0, count: 2, seg: 1, segProgress: 0.4, focalFrac: 0.5 });
    fresh.api.sendRevealView({ album: 2, count: 6, seg: 4, segProgress: 1, focalFrac: 1 }); await tick();
    assert.deepEqual(invited.api.revealView, { album: 0, count: 2, seg: 1, segProgress: 0.4, focalFrac: 0.5 });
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
  const { inviteCodeFromSearch, clearInviteUrl } = require('../../lib/navigation.ts');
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
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../components/Game.tsx'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const f = fixture();
  let g = { view: { state: f.engine.snapshot(), deadline: Date.now() + 60000 }, privateRound: null, images: {}, mine: [], meId: 'p0', isHost: true, configured: true, error: '', busy: false, restoring: false, reconnecting: false, closed: false, leave() {}, setMode() {}, clearError() {} };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', source)(id => id === '@/lib/useGame' ? { useGame: () => g } : require(id.startsWith('./') ? `../../components/${id.slice(2)}.tsx` : id), module, module.exports);
  try {
    for (const phase of ['lobby', 'write', 'generating', 'guess', 'reveal', 'scores', 'final', 'discuss', 'vote']) {
      g.view.state = { ...f.engine.snapshot(), phase, mode: ['discuss', 'vote'].includes(phase) ? 'impostor' : 'classic' };
      const html = renderToStaticMarkup(React.createElement(module.exports.default));
      assert.ok(html.includes('Quit to menu'), `${phase} has an exit`);
      assert.ok(html.includes('Leaving closes the room for everyone.'));
    }
    g.view.state = { ...f.engine.snapshot(), phase: 'generating', genError: 'AI unavailable. Try again.' };
    const errHtml = renderToStaticMarkup(React.createElement(module.exports.default));
    assert.ok(errHtml.includes('AI unavailable'));
    assert.ok(errHtml.includes('AI unavailable. Try again.'));
    assert.ok(errHtml.includes('Retry'));
    assert.ok(!errHtml.includes('demo art'));
    g.view.state = { ...f.engine.snapshot(), phase: 'generating', genError: 'AI image generation limit reached for today. You can play again tomorrow.', genErrorKind: 'limit-reached' };
    const limitHtml = renderToStaticMarkup(React.createElement(module.exports.default));
    assert.ok(limitHtml.includes('Daily limit reached'));
    assert.ok(limitHtml.includes('AI image generation limit reached for today. You can play again tomorrow.'));
    assert.ok(limitHtml.includes('Retry'));
    g = { ...g, view: null, inviteCode: 'ABCD' };
    const html = renderToStaticMarkup(React.createElement(module.exports.default));
    assert.ok(html.includes('Join room ABCD')); assert.ok(html.includes('Your nickname'));
    assert.ok(!html.includes('Host a party')); assert.ok(html.includes('Back to main menu'));
  } finally { f.restore(); }
});

test('ClassicReveal locks non-host interaction, mirrors host step count, and computes jump-free cross-viewport scroll positions', async () => {
  const { captureRevealScroll, computeGuestScrollY } = require('../../lib/reveal-sync.ts');
  const ClassicReveal = require('../../components/ClassicReveal.tsx').default;
  const c = fixture('classic', 3);
  try {
    c.engine.start();
    c.ids.forEach((id) => c.engine.prompt(id, `origin ${id}`));
    await c.advance(900);
    c.ids.forEach((id) => c.engine.prompt(id, `desc r2 ${id}`));
    await c.advance(900);
    c.ids.forEach((id) => c.engine.prompt(id, `desc r3 ${id}`));
    await c.advance(900);

    const state = c.engine.snapshot();
    const baseApi = {
      view: { state, deadline: 0 },
      privateRound: null,
      images: {},
      mine: [],
      configured: true,
      busy: false,
      error: '',
      selectAlbum() {},
      skip() {},
    };

    // Host sees interactive album buttons and controls.
    const hostHtml = renderToStaticMarkup(React.createElement(ClassicReveal, {
      g: { ...baseApi, meId: 'p0', isHost: true, revealView: null },
    }));
    assert.ok(hostHtml.includes('<button'), 'host has interactive controls');
    assert.ok(hostHtml.includes('Scroll down to reveal step 2 of 6'));

    // Guest has zero buttons, pointer-events-none + select-none, and mirrors exact host step count.
    const guestHtml = renderToStaticMarkup(React.createElement(ClassicReveal, {
      g: {
        ...baseApi,
        meId: 'p1',
        isHost: false,
        revealView: { album: 0, count: 3, seg: 2, segProgress: 0.5, focalFrac: 0.5 },
      },
    }));
    assert.ok(!guestHtml.includes('<button'), 'non-host cannot click any buttons in ClassicReveal');
    assert.ok(guestHtml.includes('pointer-events-none'));
    assert.ok(guestHtml.includes('select-none'));
    assert.ok(guestHtml.includes('3 / 6 steps'), 'guest mirrors host revealed step count');
    assert.ok(guestHtml.includes('Description'), 'step 3 description visible once host scrolled to 3');

    // Identical viewports reproduce exact pixel scrollY.
    const hostSteps = [
      { top: 280, bottom: 440 },
      { top: 460, bottom: 880 },
      { top: 900, bottom: 1060 },
    ];
    for (const y of [0, 120, 340, 520]) {
      const rv = captureRevealScroll(0, 3, y, 900, 1500, hostSteps, false);
      const guestY = computeGuestScrollY(rv, 900, 1500, hostSteps, false);
      assert.ok(Math.abs(guestY - y) < 1e-6, `identical viewport matches scrollY=${y} (got ${guestY})`);
    }

    // Appending step 4 below does not shift scroll coordinates while scrolling mid-album.
    const beforeAppend = captureRevealScroll(0, 3, 460, 900, 1500, hostSteps, false);
    const afterAppend = captureRevealScroll(0, 4, 460, 900, 1980, [...hostSteps, { top: 1080, bottom: 1500 }], false);
    assert.equal(beforeAppend.seg, afterAppend.seg);
    assert.ok(Math.abs(beforeAppend.segProgress - afterAppend.segProgress) < 1e-6);
    assert.ok(Math.abs(beforeAppend.focalFrac - afterAppend.focalFrac) < 1e-6);

    // Different viewport sizes (desktop host -> mobile guest) align top=0, centered card, and bottom=maxScroll.
    const mobileSteps = [
      { top: 340, bottom: 510 },
      { top: 530, bottom: 870 },
      { top: 890, bottom: 1060 },
    ];
    const topRv = captureRevealScroll(0, 3, 0, 900, 1400, hostSteps, true);
    assert.equal(computeGuestScrollY(topRv, 700, 1300, mobileSteps, true), 0);

    const bottomRv = captureRevealScroll(0, 3, 500, 900, 1400, hostSteps, true);
    assert.equal(computeGuestScrollY(bottomRv, 700, 1300, mobileSteps, true), 600);
  } finally {
    c.restore();
  }
});
