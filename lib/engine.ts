import type { GameMode, GameState, Phase, Player, PrivateRound, RevealData, RevealGuess } from './types';
import { SUBJECTS, TWISTS, WORD_PAIRS } from './modes';
import { pickChallenges } from './challenges';
import { demoImage, demoSketch } from './demo';
import { shrinkImage } from './image';
import { shuffle, sleep, uid } from './util';

export const ROUNDS = 3;
export const WRITE_MS = 60000;
export const WRITE_GRACE_MS = 2500;
export const GUESS_MS = 15000;
export const REVEAL_MS = 8000;
export const SCORES_MS = 9000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

const SAVED_FIELDS = ['players', 'phase', 'mode', 'discussion', 'lastChat', 'secrets', 'sketches', 'sabotages', 'impostor', 'impostorHistory', 'words', 'choices', 'impostorResult', 'round', 'challenges', 'endsAt', 'duration', 'rev', 'participants', 'prompts', 'submitted', 'gallery', 'images', 'creators', 'current', 'guesses', 'guessStart', 'reveal', 'roundStartScores', 'roundDelta', 'genDone', 'genTotal', 'demo'] as const;

const FALLBACK_PROMPT = 'a very confused potato, mostly just a potato';

interface Entry {
  id: string;
  owner: string;
  prompt: string;
  originalOwner?: string;
  twist?: string;
  sketch?: string;
  subject?: string;
}

export interface EngineOptions {
  mode?: GameMode;
  code: string;
  hostId: string;
  hostName: string;
  onState: (s: GameState) => void;
  onCheckpoint?: (checkpoint: string) => void;
  onImage: (id: string, data: string) => void;
  sendImage: (id: string, data: string) => Promise<void>;
  send: (msg: any) => void;
}

const cleanName = (n: string) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14);

// Runs in the host's browser. It owns the game, so the secret parts (who drew
// what, and the prompts) never leave this object until the reveal.
export class HostEngine {
  private o: EngineOptions;
  private players: Player[] = [];
  private phase: Phase = 'lobby';
  private mode: GameMode = 'classic';
  private discussion: GameState['discussion'] = [];
  private lastChat: Record<string, number> = {};
  private secrets: Record<string, PrivateRound> = {};
  private sketches: Record<string, string> = {};
  private sabotages: Record<string, { owner: string; twist: string }> = {};
  private impostor = '';
  private impostorHistory: string[] = [];
  private words: string[] = [];
  private choices: string[] = [];
  private impostorResult: GameState['impostorResult'] = null;
  private round = 0;
  private challenges: string[] = [];
  private endsAt = 0;
  private duration = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private rev = 0;
  private participants: string[] = [];
  private prompts: Record<string, string> = {};
  private submitted: string[] = [];
  private gallery: Entry[] = [];
  private images: Record<string, string> = {};
  private creators: string[] = [];
  private current = 0;
  private guesses: Record<string, { target: string; at: number }> = {};
  private guessStart = 0;
  private reveal: RevealData | null = null;
  private roundStartScores: Record<string, number> = {};
  private roundDelta: Record<string, number> = {};
  private genDone = 0;
  private genTotal = 0;
  private demo = false;
  private destroyed = false;
  private resending = false;

  constructor(o: EngineOptions, checkpoint?: string) {
    this.o = o;
    this.mode = o.mode || 'classic';
    this.players.push({ id: o.hostId, name: cleanName(o.hostName) || 'Host', avatar: 0, score: 0, online: true });
    if (checkpoint) {
      const saved = JSON.parse(checkpoint);
      if (saved.version !== 1 || saved.code !== o.code || saved.hostId !== o.hostId || !saved.data || !SAVED_FIELDS.every(key => key in saved.data) || !Array.isArray(saved.data.players)) throw new Error('This room could not be restored.');
      for (const key of SAVED_FIELDS) (this as unknown as Record<string, unknown>)[key] = saved.data[key];
      const host = this.players.find(p => p.id === o.hostId);
      if (!host) throw new Error('The saved host is missing.');
      host.online = true;
    }
    this.emit();
  }

  checkpoint(): string {
    return JSON.stringify({ version: 1, code: this.o.code, hostId: this.o.hostId, data: Object.fromEntries(SAVED_FIELDS.map(key => [key, this[key]])) });
  }

  // Re-arm absolute deadlines rather than giving a refreshed tab a fresh timer.
  resume() {
    Object.entries(this.images).forEach(([id, data]) => this.o.onImage(id, data));
    this.sendSecret(this.o.hostId);
    this.resendImages();
    const remaining = Math.max(0, this.endsAt - Date.now());
    if (this.phase === 'generating') {
      this.phase = this.mode === 'sabotage' ? 'sabotage' : 'write';
      void this.generate();
      return;
    }
    const next: Partial<Record<Phase, () => void>> = {
      write: () => this.afterWrite(), sabotage: () => { void this.generate(); },
      guess: () => this.toReveal(), reveal: () => this.afterReveal(),
      discuss: () => this.startVote(), vote: () => this.resolveVote(), scores: () => this.afterScores(),
    };
    const advance = next[this.phase];
    if (advance) this.setTimer(this.phase === 'write' ? Math.max(0, this.endsAt + WRITE_GRACE_MS - Date.now()) : remaining, advance);
    this.emit();
  }

  requestPrivate(id: string, round: number) {
    if (round !== this.round || !this.participants.includes(id)) return;
    this.sendSecret(id);
  }

  snapshot(): GameState {
    return {
      discussion: this.discussion.map(m => ({ ...m })),
      mode: this.mode,
      activeEntry: this.mode === 'sabotage' && this.phase === 'guess' && this.gallery[this.current] ? { owner: this.gallery[this.current].originalOwner!, prompt: this.gallery[this.current].prompt, twist: this.gallery[this.current].twist! } : null,
      choices: [...this.choices],
      imageOwners: this.mode === 'impostor' ? Object.fromEntries(this.gallery.map(g => [g.id, g.owner])) : {},
      impostorResult: this.impostorResult,
      code: this.o.code,
      hostId: this.o.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds: ROUNDS,
      players: this.players.map((p) => ({ ...p })),
      challenge: this.mode === 'impostor' ? 'Find the impostor' : this.mode === 'draw' ? 'Guess the secret subject' : this.challenges[this.round - 1] ?? '',
      endsIn: this.endsAt ? Math.max(0, this.endsAt - Date.now()) : 0,
      duration: this.duration,
      submitted: [...this.submitted],
      gallery: this.gallery.map((g) => g.id),
      creators: [...this.creators],
      current: this.current,
      guessed: Object.keys(this.guesses),
      reveal: this.reveal,
      roundDelta: { ...this.roundDelta },
      genDone: this.genDone,
      genTotal: this.genTotal,
      demo: this.demo,
      rev: this.rev,
    };
  }

  private emit() {
    if (this.destroyed) return;
    this.rev++;
    this.o.onState(this.snapshot());
    this.o.onCheckpoint?.(this.checkpoint());
  }

  private setTimer(ms: number, fn: () => void) {
    this.clearTimer();
    this.timer = setTimeout(() => {
      if (!this.destroyed) fn();
    }, ms);
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private isOnline(id: string) {
    return !!this.players.find((p) => p.id === id && p.online);
  }

  destroy() {
    this.destroyed = true;
    this.clearTimer();
  }

  hello(id: string, rawName: string) {
    const existing = this.players.find((p) => p.id === id);
    if (existing) {
      existing.online = true;
      this.emit();
      this.resendImages();
      this.sendSecret(id);
      return;
    }
    if (this.phase !== 'lobby') {
      this.o.send({ t: 'reject', to: id, reason: 'That game already started. Ask for a new room.' });
      return;
    }
    if (this.players.length >= MAX_PLAYERS) {
      this.o.send({ t: 'reject', to: id, reason: 'That room is full (8 players).' });
      return;
    }
    const used = new Set(this.players.map((p) => p.avatar));
    let avatar = 0;
    while (used.has(avatar)) avatar++;
    const base = cleanName(rawName) || 'Player';
    let name = base;
    let n = 2;
    while (this.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) name = `${base} ${n++}`;
    this.players.push({ id, name, avatar, score: 0, online: true });
    this.emit();
  }

  online(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p || p.online) return;
    p.online = true;
    this.emit();
    this.resendImages();
    this.sendSecret(id);
  }

  leave(id: string) {
    if (id === this.o.hostId) return;
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return;
    if (this.phase === 'lobby') this.players.splice(idx, 1);
    else this.players[idx].online = false;
    this.emit();
    this.checkProgress();
  }

  setMode(mode: GameMode) {
    if (this.phase !== 'lobby' || !['classic', 'sabotage', 'draw', 'impostor'].includes(mode)) return;
    this.mode = mode;
    this.emit();
  }

  private sendSecret(id: string) {
    if (this.secrets[id]) this.o.send({ t: 'private', to: id, data: this.secrets[id] });
  }

  sketch(id: string, image: string) {
    if (this.mode !== 'draw' || this.phase !== 'write' || !this.participants.includes(id) || this.submitted.includes(id)) return;
    if (typeof image !== 'string' || image.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return;
    this.sketches[id] = image;
    this.prompts[id] = this.secrets[id].word!;
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
  }

  sabotage(id: string, owner: string, twist: string, round = this.round) {
    if (round !== this.round) return;
    if (this.phase !== 'sabotage' || !this.participants.includes(id) || this.submitted.includes(id) || owner === id || !this.participants.includes(owner)) return;
    const clean = String(twist || '').trim().slice(0, 60);
    if (!clean) return;
    this.sabotages[id] = { owner, twist: clean };
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
  }

  chat(id: string, text: string) {
    if (this.mode !== 'impostor' || !['discuss', 'vote'].includes(this.phase) || !this.participants.includes(id)) return;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean || Date.now() - (this.lastChat[id] || 0) < 1000) return;
    this.lastChat[id] = Date.now();
    this.discussion = [...this.discussion, { id: uid(), player: id, text: clean }].slice(-40);
    this.emit();
  }

  vote(id: string, target: string) {
    if (this.phase !== 'vote' || !this.participants.includes(id) || id === target || !this.participants.includes(target) || this.guesses[id]) return;
    this.guesses[id] = { target, at: 0 };
    this.emit();
    if (this.participants.filter(p => this.isOnline(p)).every(p => this.guesses[p])) this.resolveVote();
  }

  start() {
    if (this.phase !== 'lobby') return;
    if (this.players.filter((p) => p.online).length < MIN_PLAYERS) return;
    this.challenges = pickChallenges(ROUNDS);
    this.round = 0;
    this.impostorHistory = [];
    this.players.forEach((p) => (p.score = 0));
    this.nextRound();
  }

  reset() {
    this.clearTimer();
    this.players = this.players.filter((p) => p.online);
    this.players.forEach((p) => (p.score = 0));
    this.phase = 'lobby';
    this.round = 0;
    this.endsAt = 0;
    this.duration = 0;
    this.gallery = [];
    this.images = {};
    this.creators = [];
    this.submitted = [];
    this.guesses = {};
    this.reveal = null;
    this.roundDelta = {};
    this.demo = false;
    this.genDone = 0;
    this.genTotal = 0;
    this.secrets = {};
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostorResult = null;
    this.emit();
  }

  skip() {
    if (this.phase === 'discuss') this.startVote();
    else if (this.phase === 'vote') this.resolveVote();
    else if (this.phase === 'guess') this.toReveal();
    else if (this.phase === 'reveal') this.afterReveal();
    else if (this.phase === 'scores') this.afterScores();
  }

  private nextRound() {
    if (this.mode !== 'classic' && this.players.filter(p => p.online).length < MIN_PLAYERS) {
      this.clearTimer();
      this.phase = 'final';
      this.endsAt = 0;
      this.duration = 0;
      this.emit();
      return;
    }
    this.round++;
    this.phase = 'write';
    this.prompts = {};
    this.sketches = {};
    this.sabotages = {};
    this.secrets = {};
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostorResult = null;
    this.submitted = [];
    this.gallery = [];
    this.images = {};
    this.creators = [];
    this.reveal = null;
    this.current = 0;
    this.guesses = {};
    this.roundDelta = {};
    this.genDone = 0;
    this.genTotal = 0;
    this.participants = this.players.filter((p) => p.online).map((p) => p.id);
    this.roundStartScores = Object.fromEntries(this.players.map((p) => [p.id, p.score]));
    if (this.mode === 'impostor') {
      const eligible = this.participants.filter(id => !this.impostorHistory.includes(id));
      this.impostor = shuffle(eligible.length ? eligible : this.participants.filter(id => id !== this.impostor))[0];
      this.impostorHistory.push(this.impostor);
      this.words = shuffle(shuffle(WORD_PAIRS)[0]);
      this.participants.forEach(id => this.secrets[id] = { round: this.round, word: this.words[id === this.impostor ? 1 : 0] });
    } else if (this.mode === 'draw') {
      const subjects = shuffle(SUBJECTS);
      this.participants.forEach((id, i) => this.secrets[id] = { round: this.round, word: subjects[i] });
    }
    this.participants.forEach(id => this.sendSecret(id));
    this.duration = this.mode === 'draw' ? 20000 : WRITE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
    this.emit();
  }

  prompt(id: string, text: string) {
    if (this.phase !== 'write' || this.mode === 'draw') return;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean) return;
    this.prompts[id] = clean;
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
  }

  guess(id: string, imgId: string, target: string) {
    if (this.phase !== 'guess') return;
    const g = this.gallery[this.current];
    if (!g || g.id !== imgId || g.owner === id || (this.mode !== 'draw' && target === id)) return;
    if (this.guesses[id] || !this.players.some((p) => p.id === id)) return;
    if (!this.participants.includes(id) || !(this.mode === 'draw' ? this.choices : this.creators).includes(target)) return;
    this.guesses[id] = { target, at: Date.now() - this.guessStart };
    this.emit();
    this.checkProgress();
  }

  private checkProgress() {
    if (this.destroyed) return;
    if (this.phase === 'write') {
      const need = this.participants.filter((id) => this.isOnline(id));
      if (need.every((id) => this.submitted.includes(id))) this.afterWrite();
    } else if (this.phase === 'sabotage') {
      if (this.participants.filter(id => this.isOnline(id)).every(id => this.submitted.includes(id))) this.generate();
    } else if (this.phase === 'vote') {
      if (this.participants.filter(id => this.isOnline(id)).every(id => this.guesses[id])) this.resolveVote();
    } else if (this.phase === 'guess') {
      const g = this.gallery[this.current];
      if (!g) return;
      const need = this.players.filter((p) => p.online && p.id !== g.owner);
      if (need.every((p) => this.guesses[p.id])) this.setTimer(need.length ? 700 : 1500, () => this.toReveal());
    }
  }

  private async makeImage(prompt: string, sketch?: string): Promise<string> {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 50000);
    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, sketch }),
        signal: ctl.signal,
      });
      clearTimeout(to);
      const json = await res.json();
      if (json?.demo) this.demo = true;
      if (json?.image) return await shrinkImage(json.image);
    } catch {
      // fall through to the local demo image
    } finally {
      clearTimeout(to);
    }
    this.demo = true;
    return sketch ? demoSketch(sketch) : demoImage(this.mode === 'draw' ? 'Mystery doodle' : prompt);
  }

  private afterWrite() {
    if (this.phase !== 'write') return;
    if (this.mode !== 'sabotage') { this.generate(); return; }
    this.participants.forEach(id => this.prompts[id] ||= FALLBACK_PROMPT);
    this.phase = 'sabotage';
    this.submitted = [];
    this.participants.forEach(id => {
      this.secrets[id] = { round: this.round, prompts: this.participants.filter(p => p !== id).map(owner => ({ owner, prompt: this.prompts[owner] })) };
      this.sendSecret(id);
    });
    this.duration = 25000;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration, () => this.generate());
    this.emit();
  }

  private async generate() {
    if (this.phase !== 'write' && this.phase !== 'sabotage') return;
    this.clearTimer();
    this.phase = 'generating';
    this.endsAt = 0;
    this.duration = 0;
    const jobs = this.participants.map(id => {
      if (this.mode === 'sabotage') {
        const sabotage = this.sabotages[id] || { owner: shuffle(this.participants.filter(p => p !== id))[0], twist: shuffle(TWISTS)[0] };
        return { id, prompt: this.prompts[sabotage.owner], originalOwner: sabotage.owner, twist: sabotage.twist, sketch: undefined as string | undefined, subject: undefined as string | undefined };
      }
      const subject = this.mode === 'draw' ? this.secrets[id].word : undefined;
      return { id, prompt: this.prompts[id] || subject || (this.isOnline(id) ? FALLBACK_PROMPT : ''), sketch: this.sketches[id], subject, originalOwner: undefined as string | undefined, twist: undefined as string | undefined };
    }).filter(j => j.prompt);
    this.genTotal = jobs.length;
    this.genDone = 0;
    this.emit();
    if (!jobs.length) {
      this.finishRound();
      return;
    }

    const results = await Promise.all(
      jobs.map(async (j) => {
        const data = await this.makeImage(j.twist ? `${j.prompt}, ${j.twist}` : j.subject ? 'Turn this rough sketch into a colorful finished illustration. Preserve its shapes and composition. No text or labels.' : j.prompt, j.sketch);
        this.genDone++;
        this.emit();
        return { ...j, data };
      }),
    );
    if (this.destroyed) return;

    const entries: Entry[] = shuffle(results).map((r) => {
      const id = 'i' + uid() + uid();
      this.images[id] = r.data;
      return { id, owner: r.id, prompt: r.prompt, originalOwner: r.originalOwner, twist: r.twist, sketch: r.sketch, subject: r.subject };
    });
    this.gallery = entries;
    this.creators = this.players.filter((p) => entries.some((e) => e.owner === p.id)).map((p) => p.id);

    for (const e of entries) {
      this.o.onImage(e.id, this.images[e.id]);
      this.o.send({ t: 'mine', to: e.owner, id: e.id });
      await this.o.sendImage(e.id, this.images[e.id]);
      if (this.destroyed) return;
    }
    await sleep(900);
    if (this.destroyed) return;
    if (this.mode === 'impostor') {
      this.phase = 'discuss';
      this.duration = 30000;
      this.endsAt = Date.now() + this.duration;
      this.setTimer(this.duration, () => this.startVote());
      this.emit();
    } else this.startGuess(0);
  }

  private startGuess(i: number) {
    this.phase = 'guess';
    this.current = i;
    this.choices = this.mode === 'draw' ? shuffle([this.gallery[i].subject!, ...shuffle(SUBJECTS.filter(s => s !== this.gallery[i].subject)).slice(0, 3)]) : [];
    this.guesses = {};
    this.reveal = null;
    this.guessStart = Date.now();
    this.duration = GUESS_MS;
    this.endsAt = this.guessStart + GUESS_MS;
    this.setTimer(GUESS_MS, () => this.toReveal());
    this.emit();
    this.checkProgress();
  }

  private toReveal() {
    if (this.phase !== 'guess') return;
    this.clearTimer();
    const g = this.gallery[this.current];
    const guessers = this.players.filter((p) => p.id !== g.owner && (this.guesses[p.id] || p.online));
    let fooled = 0;
    const list: RevealGuess[] = guessers.map((p) => {
      const gu = this.guesses[p.id];
      if (!gu) return { pid: p.id, target: '', correct: false, points: 0 };
      const correct = gu.target === (this.mode === 'draw' ? g.subject : g.owner);
      let points = 0;
      if (correct) points = 100 + Math.round(50 * Math.max(0, 1 - gu.at / GUESS_MS));
      else fooled++;
      return { pid: p.id, target: gu.target, correct, points };
    });
    list.forEach((r) => {
      const p = this.players.find((x) => x.id === r.pid);
      if (p) p.score += r.points;
    });
    const ownerPoints = this.mode === 'classic' ? fooled * 40 : list.some(g => g.correct) ? 0 : 100;
    const owner = this.players.find((p) => p.id === g.owner);
    if (owner) owner.score += ownerPoints;

    this.reveal = { imgId: g.id, ownerId: g.owner, prompt: g.prompt, guesses: list, ownerPoints, fooled, originalOwner: g.originalOwner, twist: g.twist, sketch: g.sketch };
    this.phase = 'reveal';
    this.duration = REVEAL_MS;
    this.endsAt = Date.now() + REVEAL_MS;
    this.setTimer(REVEAL_MS, () => this.afterReveal());
    this.emit();
  }

  private startVote() {
    if (this.phase !== 'discuss') return;
    this.phase = 'vote';
    this.guesses = {};
    this.duration = 20000;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration, () => this.resolveVote());
    this.emit();
  }

  private resolveVote() {
    if (this.phase !== 'vote') return;
    const counts: Record<string, number> = {};
    Object.values(this.guesses).forEach(g => counts[g.target] = (counts[g.target] || 0) + 1);
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter(id => counts[id] === max);
    const eliminated = top.length === 1 ? top[0] : null;
    const caught = eliminated === this.impostor;
    this.players.forEach(p => { if (this.participants.includes(p.id)) p.score += caught ? (p.id !== this.impostor ? 200 : 0) : (p.id === this.impostor ? 300 : 0); });
    this.impostorResult = { impostor: this.impostor, word: this.words[0], otherWord: this.words[1], caught, eliminated, votes: Object.fromEntries(Object.entries(this.guesses).map(([id, g]) => [id, g.target])) };
    this.phase = 'reveal';
    this.duration = REVEAL_MS;
    this.endsAt = Date.now() + REVEAL_MS;
    this.setTimer(REVEAL_MS, () => this.afterReveal());
    this.emit();
  }

  private afterReveal() {
    if (this.phase !== 'reveal') return;
    if (this.mode === 'impostor') { this.finishRound(); return; }
    if (this.current + 1 < this.gallery.length) this.startGuess(this.current + 1);
    else this.finishRound();
  }

  private finishRound() {
    this.clearTimer();
    this.phase = 'scores';
    this.reveal = null;
    this.roundDelta = Object.fromEntries(
      this.players.map((p) => [p.id, p.score - (this.roundStartScores[p.id] ?? 0)]),
    );
    this.duration = SCORES_MS;
    this.endsAt = Date.now() + SCORES_MS;
    this.setTimer(SCORES_MS, () => this.afterScores());
    this.emit();
  }

  private afterScores() {
    if (this.phase !== 'scores') return;
    if (this.round < ROUNDS) this.nextRound();
    else {
      this.clearTimer();
      this.phase = 'final';
      this.endsAt = 0;
      this.duration = 0;
      this.emit();
    }
  }

  // A player who reconnects mid-game needs the current round's pictures again.
  private resendImages() {
    if (this.resending || !this.gallery.length) return;
    this.resending = true;
    (async () => {
      try {
        for (const e of this.gallery) {
          this.o.send({ t: 'mine', to: e.owner, id: e.id });
          await this.o.sendImage(e.id, this.images[e.id]);
        }
      } finally {
        this.resending = false;
      }
    })();
  }
}
