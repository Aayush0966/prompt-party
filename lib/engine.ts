import type { GameMode, GameState, Phase, Player, PrivateRound, RevealData, RevealGuess } from './types';
import { RUIN_STYLES, SUBJECTS, TWISTS, WORD_PAIRS, similarSubjects } from './modes';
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
// Classic, Sabotage and Impostor are broken with 2 players: Classic/Sabotage
// guessing has exactly one legal target, and an Impostor vote always ties 1-1.
// Draw works with 2 (subject guessing is a real 1-in-4 choice).
export const MIN_PLAYERS_BY_MODE: Record<GameMode, number> = { classic: 3, sabotage: 3, draw: 2, impostor: 3 };
export const GEN_WATCHDOG_MS = 150000;

// 'images' stays in the checkpoint: it is the only copy of the round's
// pictures, so dropping it would make a host refresh lose the round.
// The quota risk is handled by throttling checkpoint writes in emit()
// (at most once a second) instead of on every state change.
const SAVED_FIELDS = ['players', 'phase', 'mode', 'gameId', 'discussion', 'lastChat', 'secrets', 'sketches', 'sabotages', 'impostor', 'impostorHistory', 'words', 'wordPairs', 'choices', 'impostorResult', 'round', 'challenges', 'endsAt', 'duration', 'rev', 'participants', 'prompts', 'submitted', 'gallery', 'images', 'creators', 'current', 'guesses', 'guessStart', 'reveal', 'roundStartScores', 'roundDelta', 'genDone', 'genTotal', 'demo'] as const;

// Distinct fallbacks: every non-writer used to get the same potato prompt,
// producing near-identical images that were unguessable by content.
const FALLBACK_PROMPTS = [
  'a very confused potato, mostly just a potato',
  'a sleepy sandwich wearing a tiny hat',
  'a grumpy teapot that refuses to pour',
  'a lost sock on an epic quest',
  'a very serious banana in a suit',
  'a haunted toaster with big dreams',
  'a confused cactus learning to dance',
  'a heroic paperclip saving the day',
];

interface Entry {
  id: string;
  owner: string;
  prompt: string;
  originalOwner?: string;
  twist?: string;
  sketch?: string;
  subject?: string;
  // True when the entry was auto-generated for an idle player (no real
  // sabotage submitted / no sketch drawn). Auto entries earn no owner points.
  auto?: boolean;
}

export interface EngineOptions {
  mode?: GameMode;
  code: string;
  hostId: string;
  hostName: string;
  onState: (s: GameState) => void;
  // Returns true when the checkpoint actually landed in storage.
  onCheckpoint?: (checkpoint: string) => boolean | void;
  onImage: (id: string, data: string) => void;
  sendImage: (id: string, data: string) => Promise<void>;
  send: (msg: any) => void;
}

// Slice to 12 so the " 2" dedup suffix in hello() still fits in 14 chars.
const cleanName = (n: string) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 12);

// Runs in the host's browser. It owns the game, so the secret parts (who drew
// what, and the prompts) never leave this object until the reveal.
export class HostEngine {
  private o: EngineOptions;
  private players: Player[] = [];
  private phase: Phase = 'lobby';
  private mode: GameMode = 'classic';
  private gameId = uid();
  private wordPairs: string[][] = [];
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
  private genToken = 0;
  private revealTimerArmed = false;
  private imageCtrls = new Set<AbortController>();
  private lastCheckpointAt = 0;
  private lastCheckpointPhase: Phase | '' = '';
  private lastCheckpointSubmitted = 0;
  private lastCheckpointChoices = 0;

  constructor(o: EngineOptions, checkpoint?: string) {
    this.o = o;
    this.mode = o.mode || 'classic';
    this.players.push({ id: o.hostId, name: cleanName(o.hostName) || 'Host', avatar: 0, score: 0, online: true });
    if (checkpoint) {
      // Tolerant restore: a corrupt or older checkpoint merges defaults for
      // missing fields instead of rejecting the whole room.
      let saved: any;
      try { saved = JSON.parse(checkpoint); } catch { throw new Error('This room could not be restored.'); }
      if (saved.version !== 1 || saved.code !== o.code || saved.hostId !== o.hostId || !saved.data || !Array.isArray(saved.data.players)) throw new Error('This room could not be restored.');
      for (const key of SAVED_FIELDS) {
        if (key in saved.data) (this as unknown as Record<string, unknown>)[key] = saved.data[key];
      }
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
    // Leaks closed on purpose: the sabotage answer (original author + twist)
    // stays hidden until reveal. The impostor image->owner map is sent from
    // discussion onward: knowing who made each picture is the point of the
    // discussion, and it never reveals the impostor by itself — the secret
    // words stay private until the reveal.
    const atReveal = this.phase === 'reveal';
    const showOwners = this.mode === 'impostor' && ['discuss', 'vote', 'reveal'].includes(this.phase);
    return {
      discussion: this.discussion.map(m => ({ ...m })),
      mode: this.mode,
      gameId: this.gameId,
      activeEntry: this.mode === 'sabotage' && atReveal && this.gallery[this.current] ? { owner: this.gallery[this.current].originalOwner!, prompt: this.gallery[this.current].prompt, twist: this.gallery[this.current].twist! } : null,
      choices: [...this.choices],
      imageOwners: showOwners ? Object.fromEntries(this.gallery.map(g => [g.id, g.owner])) : {},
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

  private minPlayers() {
    return MIN_PLAYERS_BY_MODE[this.mode];
  }

  private emit() {
    if (this.destroyed) return;
    this.rev++;
    this.o.onState(this.snapshot());
    // Checkpoint at most once a second, but always on a phase change and
    // always when a submission or a vote lands: the payload includes the
    // round's images, and serialising it on every guess/vote risked blowing
    // the ~5 MB sessionStorage quota — while skipping phase changes would
    // restore a stale phase after a refresh, and skipping a sabotage
    // submission would restore a round where that player can submit again.
    // The throttle only advances when the write actually landed: a failed
    // write (storage unavailable) must not mark the phase as checkpointed,
    // or the next emit would skip the write and recovery would restore a
    // stale phase.
    const now = Date.now();
    const phaseChanged = this.phase !== this.lastCheckpointPhase;
    const votesChanged = this.submitted.length !== this.lastCheckpointSubmitted || Object.keys(this.choices).length !== this.lastCheckpointChoices;
    if (phaseChanged || votesChanged || now - this.lastCheckpointAt >= 1000) {
      let saved = false;
      try { saved = this.o.onCheckpoint?.(this.checkpoint()) !== false; } catch { saved = false; }
      // A failed write still rate-limits retries (once a second), but does
      // not mark the phase as checkpointed, so the next emit retries it.
      this.lastCheckpointAt = now;
      if (saved) {
        this.lastCheckpointPhase = this.phase;
        this.lastCheckpointSubmitted = this.submitted.length;
        this.lastCheckpointChoices = Object.keys(this.choices).length;
      }
    }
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
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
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
    this.endIfTooFewPlayers();
  }

  // A game that drops below its mode's minimum mid-round ends cleanly at
  // the final screen instead of playing on solo with a void mechanic.
  private endIfTooFewPlayers() {
    if (this.phase === 'lobby' || this.phase === 'final') return;
    // Not during write/sabotage: a player who dropped may still rejoin
    // before the round is decided, and the round-boundary check in
    // nextRound() ends the game cleanly if they do not come back.
    if (this.phase === 'write' || this.phase === 'sabotage') return;
    if (this.players.filter((p) => p.online).length < this.minPlayers()) {
      this.genToken++;
      this.clearTimer();
      this.phase = 'final';
      this.endsAt = 0;
      this.duration = 0;
      this.emit();
    }
  }

  setMode(mode: GameMode) {
    if (this.phase !== 'lobby' || !['classic', 'sabotage', 'draw', 'impostor'].includes(mode)) return;
    this.mode = mode;
    this.emit();
  }

  private sendSecret(id: string) {
    if (this.secrets[id]) this.o.send({ t: 'private', to: id, data: this.secrets[id] });
  }

  sketch(id: string, image: string): boolean {
    if (this.mode !== 'draw' || this.phase !== 'write' || !this.participants.includes(id) || this.submitted.includes(id)) return false;
    if (typeof image !== 'string' || image.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return false;
    this.sketches[id] = image;
    this.prompts[id] = this.secrets[id].word!;
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
    return true;
  }

  sabotage(id: string, owner: string, twist: string, round = this.round): boolean {
    if (round !== this.round) return false;
    if (this.phase !== 'sabotage' || !this.participants.includes(id) || this.submitted.includes(id) || owner === id || !this.participants.includes(owner)) return false;
    // One victim per round: without this two saboteurs could curse the same
    // prompt twice while another player's prompt never appears at all.
    if (Object.values(this.sabotages).some((s) => s.owner === owner)) return false;
    const clean = String(twist || '').trim().slice(0, 60);
    if (!clean) return false;
    this.sabotages[id] = { owner, twist: clean };
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
    return true;
  }

  chat(id: string, text: string): boolean {
    // Chat only during discussion: votes are supposed to be secret, and
    // players were able to lobby each other while voting.
    if (this.mode !== 'impostor' || this.phase !== 'discuss' || !this.participants.includes(id)) return false;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean || Date.now() - (this.lastChat[id] || 0) < 1000) return false;
    this.lastChat[id] = Date.now();
    this.discussion = [...this.discussion, { id: uid(), player: id, text: clean }].slice(-40);
    this.emit();
    return true;
  }

  vote(id: string, target: string): boolean {
    if (this.phase !== 'vote' || !this.participants.includes(id) || id === target || !this.participants.includes(target) || this.guesses[id]) return false;
    this.guesses[id] = { target, at: 0 };
    this.emit();
    if (this.participants.filter(p => this.isOnline(p)).every(p => this.guesses[p])) this.resolveVote();
    return true;
  }

  start(): boolean {
    // After a finished game the host can start again directly; reset() is
    // folded in instead of leaving the button apparently dead.
    if (this.phase === 'final') this.reset();
    if (this.phase !== 'lobby') return false;
    if (this.players.filter((p) => p.online).length < this.minPlayers()) return false;
    this.challenges = pickChallenges(ROUNDS);
    // Deal word pairs without replacement for the whole game instead of
    // re-drawing from the pair list every round.
    this.wordPairs = shuffle(WORD_PAIRS).map((pair) => shuffle(pair));
    this.round = 0;
    this.impostorHistory = [];
    this.players.forEach((p) => (p.score = 0));
    this.nextRound();
    return true;
  }

  reset() {
    // Invalidate any in-flight generation: without the token, a generate()
    // that was awaiting images would rebuild the gallery and silently turn
    // the fresh lobby back into a live game.
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
    // Keep offline players (marked offline) instead of dropping them: a
    // briefly disconnected player used to lose their seat and score.
    this.players.forEach((p) => (p.score = 0));
    this.phase = 'lobby';
    this.gameId = uid();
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
    this.roundStartScores = {};
    this.demo = false;
    this.genDone = 0;
    this.genTotal = 0;
    this.secrets = {};
    this.sketches = {};
    this.sabotages = {};
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostor = '';
    this.impostorHistory = [];
    this.words = [];
    this.wordPairs = [];
    this.challenges = [];
    this.participants = [];
    this.prompts = {};
    this.current = 0;
    this.guessStart = 0;
    this.revealTimerArmed = false;
    this.impostorResult = null;
    this.emit();
  }

  skip() {
    if (this.phase === 'write') this.afterWrite();
    else if (this.phase === 'sabotage') void this.generate();
    else if (this.phase === 'generating') this.skipGeneration();
    else if (this.phase === 'discuss') this.startVote();
    else if (this.phase === 'vote') this.resolveVote();
    else if (this.phase === 'guess') this.toReveal();
    else if (this.phase === 'reveal') this.afterReveal();
    else if (this.phase === 'scores') this.afterScores();
  }

  // Host escape hatch for a stuck generation: cancel the in-flight work
  // and end the round at the scores screen instead of wedging forever.
  skipGeneration() {
    if (this.phase !== 'generating') return;
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
    this.finishRound();
  }

  private nextRound() {
    // Applies to every mode now: Classic used to keep playing solo.
    if (this.players.filter(p => p.online).length < this.minPlayers()) {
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
      this.words = this.wordPairs[this.round - 1] || shuffle(WORD_PAIRS)[0];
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

  prompt(id: string, text: string): boolean {
    if (this.phase !== 'write' || this.mode === 'draw') return false;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return false;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean) return false;
    this.prompts[id] = clean;
    this.submitted.push(id);
    this.emit();
    this.checkProgress();
    return true;
  }

  guess(id: string, imgId: string, target: string, at?: number): boolean {
    if (this.phase !== 'guess') return false;
    const g = this.gallery[this.current];
    if (!g || g.id !== imgId || g.owner === id || (this.mode !== 'draw' && target === id)) return false;
    if (this.guesses[id] || !this.players.some((p) => p.id === id)) return false;
    if (!this.participants.includes(id) || !(this.mode === 'draw' ? this.choices : this.creators).includes(target)) return false;
    // Prefer the client's own tap timestamp (sent with the guess) so a fast
    // player on a slow connection is not scored worse than a slower player
    // on a fast one. Fall back to the host's receipt time.
    const elapsed = typeof at === 'number' && at >= 0 && at <= GUESS_MS ? at : Date.now() - this.guessStart;
    this.guesses[id] = { target, at: elapsed };
    this.emit();
    this.checkProgress();
    return true;
  }

  private checkProgress() {
    if (this.destroyed) return;
    if (this.phase === 'write') {
      const need = this.participants.filter((id) => this.isOnline(id));
      if (need.every((id) => this.submitted.includes(id))) this.afterWrite();
    } else if (this.phase === 'sabotage') {
      if (this.participants.filter(id => this.isOnline(id)).every(id => this.submitted.includes(id))) void this.generate();
    } else if (this.phase === 'vote') {
      if (this.participants.filter(id => this.isOnline(id)).every(id => this.guesses[id])) this.resolveVote();
    } else if (this.phase === 'guess') {
      const g = this.gallery[this.current];
      if (!g) return;
      // Only participants can guess; waiting on a reconnected non-participant
      // used to stall every guess round to the full timer.
      const need = this.participants.filter((id) => this.isOnline(id) && id !== g.owner);
      if (need.every((id) => this.guesses[id]) && !this.revealTimerArmed) {
        this.revealTimerArmed = true;
        this.setTimer(need.length ? 700 : 1500, () => { this.revealTimerArmed = false; this.toReveal(); });
      }
    }
  }

  private async makeImage(prompt: string, sketch?: string): Promise<{ data: string; demo: boolean }> {
    const ctl = new AbortController();
    this.imageCtrls.add(ctl);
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
      if (json?.image) {
        const shrunk = await shrinkImage(json.image);
        return { data: shrunk ?? demoImage('fallback'), demo: !!json?.demo };
      }
    } catch {
      // fall through to the local demo image
    } finally {
      clearTimeout(to);
      this.imageCtrls.delete(ctl);
    }
    return { data: sketch ? demoSketch(sketch) : demoImage('fallback'), demo: true };
  }

  private afterWrite() {
    if (this.phase !== 'write') return;
    if (this.mode !== 'sabotage') { void this.generate(); return; }
    // Distinct fallbacks per idle player instead of one shared potato.
    this.participants.forEach((id, i) => { this.prompts[id] ||= FALLBACK_PROMPTS[i % FALLBACK_PROMPTS.length]; });
    this.phase = 'sabotage';
    this.submitted = [];
    this.participants.forEach(id => {
      this.secrets[id] = { round: this.round, prompts: this.participants.filter(p => p !== id).map(owner => ({ owner, prompt: this.prompts[owner] })) };
      this.sendSecret(id);
    });
    this.duration = 25000;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => void this.generate());
    this.emit();
  }

  private async generate() {
    if (this.phase !== 'write' && this.phase !== 'sabotage') return;
    const token = ++this.genToken;
    const stale = () => this.destroyed || token !== this.genToken;
    this.clearTimer();
    this.phase = 'generating';
    this.endsAt = 0;
    this.duration = 0;
    // Watchdog: if generation is still stuck after 150 s (a failed
    // broadcast, a hung model call), end the round instead of wedging.
    const watchdog = setTimeout(() => { if (!stale() && this.phase === 'generating') this.skipGeneration(); }, GEN_WATCHDOG_MS);
    try {
      const jobs = this.participants.map(id => {
        if (this.mode === 'sabotage') {
          const sabotage = this.sabotages[id];
          const auto = !sabotage;
          const s = sabotage || { owner: shuffle(this.participants.filter(p => p !== id))[0], twist: shuffle(TWISTS)[0] };
          return { id, prompt: this.prompts[s.owner], originalOwner: s.owner, twist: s.twist, sketch: undefined as string | undefined, subject: undefined as string | undefined, auto };
        }
        if (this.mode === 'draw') {
          // A player who never sketched gets no entry when others did: the
          // old behaviour generated an image straight from the secret
          // subject (trivially guessable) and still earned owner points.
          // But if nobody sketched at all, everyone gets a subject image
          // (marked auto, so it earns no owner points) so the round still
          // plays instead of skipping straight to scores.
          const anySketched = this.participants.some((p) => this.sketches[p]);
          if (!this.sketches[id] && anySketched) return null;
          const subject = this.secrets[id].word;
          return { id, prompt: subject, sketch: this.sketches[id], subject, originalOwner: undefined as string | undefined, twist: undefined as string | undefined, auto: !this.sketches[id] };
        }
        const idx = this.participants.indexOf(id);
        return { id, prompt: this.prompts[id] || (this.isOnline(id) ? FALLBACK_PROMPTS[idx % FALLBACK_PROMPTS.length] : ''), sketch: undefined as string | undefined, subject: undefined as string | undefined, originalOwner: undefined as string | undefined, twist: undefined as string | undefined, auto: false };
      }).filter((j): j is NonNullable<typeof j> => !!j && !!j.prompt);
      this.genTotal = jobs.length;
      this.genDone = 0;
      this.demo = false;
      this.emit();
      if (!jobs.length) {
        this.finishRound();
        return;
      }

      const results = await Promise.all(
        jobs.map(async (j) => {
          try {
            const { data, demo } = await this.makeImage(j.twist ? `${j.prompt}, ${j.twist}` : j.subject ? `Redraw this rough sketch as a hilariously ruined, cursed version: ${shuffle(RUIN_STYLES)[0]}. Keep it barely recognizable, messy and wrong on purpose. No text or labels.` : j.prompt, j.sketch);
            if (demo) this.demo = true;
            this.genDone++;
            this.emit();
            return { ...j, data };
          } catch {
            // One bad job must not kill the round: fall back to demo art.
            this.demo = true;
            this.genDone++;
            this.emit();
            return { ...j, data: demoImage('fallback') };
          }
        }),
      );
      if (stale()) return;

      const entries: Entry[] = shuffle(results).map((r) => {
        const id = 'i' + uid() + uid();
        this.images[id] = r.data;
        return { id, owner: r.id, prompt: r.prompt, originalOwner: r.originalOwner, twist: r.twist, sketch: r.sketch, subject: r.subject, auto: r.auto };
      });
      this.gallery = entries;
      this.creators = this.players.filter((p) => entries.some((e) => e.owner === p.id)).map((p) => p.id);

      // A failed broadcast drops just that picture (with a retry), not the
      // whole round — previously one rejection wedged the game forever.
      const sent: Entry[] = [];
      for (const e of entries) {
        if (stale()) return;
        try {
          this.o.onImage(e.id, this.images[e.id]);
          this.o.send({ t: 'mine', to: e.owner, id: e.id });
          await this.o.sendImage(e.id, this.images[e.id]);
          sent.push(e);
        } catch {
          try {
            await this.o.sendImage(e.id, this.images[e.id]);
            sent.push(e);
          } catch {
            delete this.images[e.id];
          }
        }
      }
      this.gallery = sent;
      this.creators = this.players.filter((p) => sent.some((e) => e.owner === p.id)).map((p) => p.id);
      if (!sent.length) {
        this.finishRound();
        return;
      }
      await sleep(900);
      if (stale()) return;
      if (this.mode === 'impostor') {
        this.phase = 'discuss';
        this.duration = 30000;
        this.endsAt = Date.now() + this.duration;
        this.setTimer(this.duration, () => this.startVote());
        this.emit();
      } else this.startGuess(0);
    } finally {
      clearTimeout(watchdog);
    }
  }

  private startGuess(i: number) {
    this.phase = 'guess';
    this.revealTimerArmed = false;
    this.current = i;
    this.choices = this.mode === 'draw' ? shuffle([this.gallery[i].subject!, ...similarSubjects(this.gallery[i].subject!, 3)]) : [];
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
    this.revealTimerArmed = false;
    const g = this.gallery[this.current];
    // A corrupt/restored checkpoint could leave the gallery empty; end the
    // round instead of throwing inside the timer and stranding the game.
    if (!g) { this.finishRound(); return; }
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
    // No points for auto-generated sabotage entries (the idle-player
    // reward). Otherwise the documented rule stands: a drawing/sabotage
    // nobody guesses correctly earns 100 — AFK guessers and genuinely
    // stumped guessers are indistinguishable, so "no guesses at all" still
    // counts as nobody guessing it.
    let ownerPoints = this.mode === 'classic' ? fooled * 40 : list.some(g => g.correct) ? 0 : 100;
    if (g.auto) ownerPoints = 0;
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
    // Nobody voting is not a successful deception: the impostor only earns
    // the 300 when at least one vote was cast and still missed them.
    const anyVote = Object.keys(this.guesses).length > 0;
    this.players.forEach(p => { if (this.participants.includes(p.id)) p.score += caught ? (p.id !== this.impostor ? 200 : 0) : (p.id === this.impostor && anyVote ? 300 : 0); });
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
  resendImage(id: string) {
    const e = this.gallery.find((g) => g.id === id);
    if (!e || !this.images[id]) return;
    void (async () => {
      try {
        this.o.send({ t: 'mine', to: e.owner, id: e.id });
        await this.o.sendImage(e.id, this.images[e.id]);
      } catch { /* A failed resend is retried by the requester. */ }
    })();
  }

  private resendImages() {
    if (this.resending || !this.gallery.length) return;
    this.resending = true;
    (async () => {
      try {
        for (const e of this.gallery) {
          try {
            this.o.send({ t: 'mine', to: e.owner, id: e.id });
            await this.o.sendImage(e.id, this.images[e.id]);
          } catch { /* One failed resend must not abort the rest. */ }
        }
      } finally {
        this.resending = false;
      }
    })();
  }
}
