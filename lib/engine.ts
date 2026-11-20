import type { Album, GameMode, GameState, GenFailureKind, Phase, Player, PrivateRound, RevealData, RevealGuess } from './types';
import { createAlbums, dealAlbums, heldAlbumImage, snapshotAlbums } from './albums';
import { DRAW_ENHANCE_PROMPT, MIN_PLAYERS_BY_MODE, SUBJECTS, TWISTS, WORD_PAIRS, clearSubjectImagePrompt, enhanceClassicPrompt, similarSubjects } from './modes';
import { pickChallenges, pickSabotageThemes } from './challenges';
import { shrinkImage } from './image';
import { shuffle, sleep, uid } from './util';

export { MIN_PLAYERS_BY_MODE };

export const ROUNDS = 3;
export const WRITE_MS = 60000;
export const DRAW_MS = 30000;
export const WRITE_GRACE_MS = 2500;
export const GUESS_MS = 15000;
export const REVEAL_MS = 8000;
export const SCORES_MS = 9000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const DISCUSS_MS = 30000;
export const VOTE_MS = 20000;
export const SABOTAGE_REVEAL_MS = 12000;

const SAVED_FIELDS = [
  'players', 'phase', 'mode', 'gameId', 'discussion', 'lastChat', 'secrets',
  'sketches', 'sabotagedOwner', 'sabotageTwist', 'sabotagePrompt', 'sabotageAiPrompt', 'sabotageResult', 'impostor', 'words', 'wordPairs', 'choices', 'nextMode',
  'impostorResult', 'albums', 'heldAlbums', 'drafts', 'round', 'challenges',
  'endsAt', 'duration', 'rev', 'participants', 'prompts', 'submitted',
  'gallery', 'images', 'creators', 'current', 'guesses', 'guessStart',
  'reveal', 'roundStartScores', 'roundDelta', 'genDone', 'genTotal',
] as const;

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

// Image generation can only fail in two honest ways: the daily free
// allocation is used up, or the provider is down. The kind travels on the
// thrown error so the game can show the right message for each case.
const GEN_ERROR_COPY: Record<GenFailureKind, string> = {
  'limit-reached': 'AI image generation limit reached for today. You can play again tomorrow.',
  'ai-unavailable': "AI image generation isn't available right now. Please try again later.",
};

function genFailureOf(err: unknown): { kind: GenFailureKind; message: string } {
  if (err instanceof Error) {
    const kind = (err as Error & { kind?: unknown }).kind;
    if (kind === 'limit-reached' || kind === 'ai-unavailable') return { kind, message: err.message };
  }
  return { kind: 'ai-unavailable', message: GEN_ERROR_COPY['ai-unavailable'] };
}

interface Entry {
  id: string;
  owner: string;
  prompt: string;
  aiPrompt?: string;
  twist?: string;
  sketch?: string;
  subject?: string;
  auto?: boolean;
}

export interface EngineOptions {
  mode?: GameMode;
  code: string;
  hostId: string;
  hostName: string;
  onState: (s: GameState) => void;
  onCheckpoint?: (checkpoint: string) => boolean | void;
  onImage: (id: string, data: string) => void;
  sendImage: (id: string, data: string, to?: string) => Promise<void>;
  send: (msg: any) => void;
}

const cleanName = (n: string) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 12);

// Runs in the host's browser so private assignments and prompts stay local until reveal.
export class HostEngine {
  private o: EngineOptions;
  private players: Player[] = [];
  private phase: Phase = 'lobby';
  private mode: GameMode = 'classic';
  // The host's next-game pick made on the winner screen. Kept separate
  // from `mode` (the mode of the game that just finished) so picking
  // Classic there cannot flip the winner screen into the Classic
  // layout and hide the winners; reset() applies it for the new game.
  private nextMode: GameMode | null = null;
  private gameId = uid();
  private wordPairs: string[][] = [];
  private discussion: GameState['discussion'] = [];
  private lastChat: Record<string, number> = {};
  private secrets: Record<string, PrivateRound> = {};
  private sketches: Record<string, string> = {};
  private sabotagedOwner = '';
  private sabotageTwist = '';
  private sabotagePrompt = '';
  private sabotageAiPrompt = '';
  private sabotageResult: GameState['sabotageResult'] = null;
  private impostor = '';
  private words: string[] = [];
  private choices: string[] = [];
  private impostorResult: GameState['impostorResult'] = null;
  private albums: Album[] = [];
  private heldAlbums: Record<string, string> = {};
  private drafts: Record<string, string> = {};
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
  private genError = '';
  private genErrorKind: GenFailureKind | '' = '';
  private destroyed = false;
  private resending = false;
  private genToken = 0;
  private revealTimerArmed = false;
  private imageCtrls = new Set<AbortController>();
  private pregen = new Map<string, { key: string; promise: Promise<string>; failed: boolean }>();
  private lazyPushed = new Map<string, number>();
  private revealedImages = new Set<string>();
  private genResults = new Map<string, string>();
  private lastCheckpointAt = 0;
  private lastCheckpointPhase: Phase | '' = '';
  private lastCheckpointSubmitted = 0;
  private lastCheckpointChoices = 0;

  constructor(o: EngineOptions, checkpoint?: string) {
    this.o = o;
    this.mode = o.mode || 'classic';
    this.players.push({ id: o.hostId, name: cleanName(o.hostName) || 'Host', avatar: 0, score: 0, online: true });
    if (checkpoint) {
      let saved: any;
      try { saved = JSON.parse(checkpoint); } catch { throw new Error('This room could not be restored.'); }
      if (saved.version !== 1 || saved.code !== o.code || saved.hostId !== o.hostId || !saved.data || !Array.isArray(saved.data.players)) {
        throw new Error('This room could not be restored.');
      }
      for (const key of SAVED_FIELDS) {
        if (key in saved.data) (this as unknown as Record<string, unknown>)[key] = saved.data[key];
      }
      const host = this.players.find((p) => p.id === o.hostId);
      if (!host) throw new Error('The saved host is missing.');
      host.online = true;
    }
    this.emit();
  }

  checkpoint(): string {
    return JSON.stringify({
      version: 1,
      code: this.o.code,
      hostId: this.o.hostId,
      data: Object.fromEntries(SAVED_FIELDS.map((key) => [key, this[key]])),
    });
  }

  resume() {
    if (this.mode === 'classic') {
      if (this.phase === 'write') {
        const hostHeld = heldAlbumImage(this.albums, this.heldAlbums, this.o.hostId);
        if (hostHeld && this.images[hostHeld]) this.o.onImage(hostHeld, this.images[hostHeld]);
      } else if (this.phase === 'reveal') {
        this.revealedImages.forEach((id) => {
          if (this.images[id]) this.o.onImage(id, this.images[id]);
        });
      }
    } else {
      Object.entries(this.images).forEach(([id, data]) => this.o.onImage(id, data));
    }
    this.sendSecret(this.o.hostId);
    this.resendImages();
    const remaining = Math.max(0, this.endsAt - Date.now());
    if (this.phase === 'generating') {
      this.phase = 'write';
      void this.generate();
      return;
    }
    if (this.phase === 'write') {
      if (this.mode === 'draw') {
        Object.entries(this.sketches).forEach(([id, img]) => this.startPregen(id, DRAW_ENHANCE_PROMPT, img));
      } else if (this.mode === 'classic' || this.mode === 'impostor' || this.mode === 'sabotage') {
        this.submitted.forEach((id) => {
          if (!this.prompts[id]) return;
          this.startPregen(id, this.mode === 'classic' ? enhanceClassicPrompt(this.prompts[id]) : this.prompts[id]);
        });
      }
    }
    const next: Partial<Record<Phase, () => void>> = {
      write: () => this.afterWrite(),
      guess: () => this.toReveal(),
      reveal: this.mode === 'classic' ? undefined : () => this.afterReveal(),
      discuss: () => this.startVote(),
      vote: () => this.resolveVote(),
      scores: () => this.afterScores(),
    };
    const advance = next[this.phase];
    if (advance) {
      this.setTimer(this.phase === 'write' ? Math.max(0, this.endsAt + WRITE_GRACE_MS - Date.now()) : remaining, advance);
    }
    this.emit();
  }

  requestPrivate(id: string, round: number) {
    if (round !== this.round || !this.participants.includes(id)) return;
    this.sendSecret(id);
  }

  snapshot(): GameState {
    const atReveal = this.phase === 'reveal';
    const showOwners = (this.mode === 'impostor' || this.mode === 'sabotage') && ['discuss', 'vote', 'reveal'].includes(this.phase);
    const totalRounds =
      this.mode === 'classic'
        ? Math.max(this.albums.length || this.players.filter((p) => p.online).length, this.round)
        : ROUNDS;
    return {
      discussion: this.discussion.map((m) => ({ ...m })),
      mode: this.mode,
      nextMode: this.nextMode,
      gameId: this.gameId,
      sabotageResult: this.sabotageResult ? { ...this.sabotageResult, votes: { ...this.sabotageResult.votes } } : null,
      choices: [...this.choices],
      imageOwners: showOwners ? Object.fromEntries(this.gallery.map((g) => [g.id, g.owner])) : {},
      impostorResult: this.impostorResult,
      albums: snapshotAlbums(this.albums, atReveal || this.phase === 'final'),
      heldAlbums: { ...this.heldAlbums },
      code: this.o.code,
      hostId: this.o.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds,
      players: this.players.map((p) => ({ ...p })),
      challenge:
        this.mode === 'classic'
          ? ''
          : this.mode === 'impostor'
            ? 'Find the impostor'
            : this.mode === 'draw'
              ? 'Guess the secret subject'
              : this.challenges[this.round - 1] ?? '',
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
      genError: this.genError,
      genErrorKind: this.genErrorKind,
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
    // Throttle routine checkpoint writes because the payload includes all generated images.
    const now = Date.now();
    const phaseChanged = this.phase !== this.lastCheckpointPhase;
    const votesChanged = this.submitted.length !== this.lastCheckpointSubmitted || Object.keys(this.choices).length !== this.lastCheckpointChoices;
    if (phaseChanged || votesChanged || now - this.lastCheckpointAt >= 1000) {
      let saved = false;
      try { saved = this.o.onCheckpoint?.(this.checkpoint()) !== false; } catch { saved = false; }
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
    this.pregen.clear();
    this.genResults.clear();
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

    if (this.mode === 'classic' && this.phase === 'write' && this.heldAlbums[id] && !this.submitted.includes(id)) {
      const albumId = this.heldAlbums[id];
      delete this.heldAlbums[id];
      delete this.drafts[id];
      const album = this.albums.find((a) => a.id === albumId);
      if (album) {
        const replacement = this.players.find(
          (p) => p.online && !this.heldAlbums[p.id] && !album.touchedBy.includes(p.id),
        );
        if (replacement) {
          this.heldAlbums[replacement.id] = albumId;
          album.touchedBy.push(replacement.id);
          if (!this.participants.includes(replacement.id)) this.participants.push(replacement.id);
          this.deliverHeldImage(replacement.id);
        }
      }
    }

    this.emit();
    this.checkProgress();
    this.endIfTooFewPlayers();
  }

  private endIfTooFewPlayers() {
    if (this.phase === 'lobby' || this.phase === 'final') return;
    // Allow brief disconnects during writing; round boundaries enforce player minimums.
    if (this.phase === 'write') return;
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
    if (!['classic', 'sabotage', 'draw', 'impostor'].includes(mode)) return;
    if (this.phase === 'lobby') {
      this.mode = mode;
      this.emit();
      return;
    }
    if (this.phase === 'final') {
      // Winner already declared: record the pick as nextMode only. The
      // finished game's mode stays put so the winner screen keeps
      // showing the winners/leaderboard for every pick (including
      // Classic); reset() applies nextMode when the next game starts.
      if (mode !== (this.nextMode ?? this.mode)) {
        this.nextMode = mode;
        this.emit();
      }
      return;
    }
    if (this.phase === 'scores' && mode !== this.mode) {
      // A round has finished but the game has not: a mode cannot change
      // mid-game, so end this game and return to the lobby with the new
      // mode selected (reset clears the scores timer and the scores).
      this.reset();
      this.mode = mode;
      this.emit();
      return;
    }
    // Every other phase is mid-round: ignore, the mode is locked in.
  }

  private sendSecret(id: string) {
    if (this.secrets[id]) this.o.send({ t: 'private', to: id, data: this.secrets[id] });
  }

  sketch(id: string, image: string): boolean {
    if (this.mode !== 'draw' || this.phase !== 'write' || !this.participants.includes(id) || this.submitted.includes(id)) return false;
    if (typeof image !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return false;
    this.sketches[id] = image;
    this.prompts[id] = this.secrets[id].word!;
    this.submitted.push(id);
    this.startPregen(id, DRAW_ENHANCE_PROMPT, image);
    this.emit();
    this.checkProgress();
    return true;
  }

  chat(id: string, text: string): boolean {
    if (!['impostor', 'sabotage'].includes(this.mode) || this.phase !== 'discuss' || !this.participants.includes(id)) return false;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean || Date.now() - (this.lastChat[id] || 0) < 1000) return false;
    this.lastChat[id] = Date.now();
    this.discussion = [...this.discussion, { id: uid(), player: id, text: clean }].slice(-40);
    this.emit();
    return true;
  }

  vote(id: string, target: string): boolean {
    // Among Us rules for Sabotage Party: anyone can vote for anyone,
    // including themselves. The Impostor still forbids self-votes.
    if (this.phase !== 'vote' || !this.participants.includes(id) || (id === target && this.mode !== 'sabotage') || !this.participants.includes(target) || this.guesses[id]) return false;
    this.guesses[id] = { target, at: 0 };
    this.emit();
    if (this.participants.filter((p) => this.isOnline(p)).every((p) => this.guesses[p])) this.resolveVote();
    return true;
  }

  start(): boolean {
    if (this.phase === 'final') this.reset();
    if (this.phase !== 'lobby') return false;
    if (this.players.filter((p) => p.online).length < this.minPlayers()) return false;
    this.challenges = this.mode === 'classic' ? [] : this.mode === 'sabotage' ? pickSabotageThemes(ROUNDS) : pickChallenges(ROUNDS);
    this.wordPairs = shuffle(WORD_PAIRS).map((pair) => shuffle(pair));
    this.albums = [];
    this.heldAlbums = {};
    this.drafts = {};
    this.round = 0;
    this.players.forEach((p) => (p.score = 0));
    this.nextRound();
    return true;
  }

  reset() {
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
    this.pregen.clear();
    this.genResults.clear();
    this.players.forEach((p) => (p.score = 0));
    this.phase = 'lobby';
    if (this.nextMode) this.mode = this.nextMode;
    this.nextMode = null;
    this.gameId = uid();
    this.round = 0;
    this.endsAt = 0;
    this.duration = 0;
    this.gallery = [];
    this.images = {};
    this.lazyPushed.clear();
    this.revealedImages.clear();
    this.creators = [];
    this.submitted = [];
    this.guesses = {};
    this.reveal = null;
    this.roundDelta = {};
    this.roundStartScores = {};
    this.genDone = 0;
    this.genTotal = 0;
    this.genError = '';
    this.genErrorKind = '';
    this.secrets = {};
    this.sketches = {};
    this.sabotagedOwner = '';
    this.sabotageTwist = '';
    this.sabotagePrompt = '';
    this.sabotageAiPrompt = '';
    this.sabotageResult = null;
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostor = '';
    this.words = [];
    this.wordPairs = [];
    this.challenges = [];
    this.participants = [];
    this.prompts = {};
    this.albums = [];
    this.heldAlbums = {};
    this.drafts = {};
    this.current = 0;
    this.guessStart = 0;
    this.revealTimerArmed = false;
    this.impostorResult = null;
    this.emit();
  }

  skip() {
    if (this.phase === 'write') this.afterWrite();
    else if (this.phase === 'generating') this.skipGeneration();
    else if (this.phase === 'discuss') this.startVote();
    else if (this.phase === 'vote') this.resolveVote();
    else if (this.phase === 'guess') this.toReveal();
    else if (this.phase === 'reveal') this.afterReveal();
    else if (this.phase === 'scores') this.afterScores();
  }

  skipGeneration() {
    if (this.phase !== 'generating') return;
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
    this.pregen.clear();
    this.genResults.clear();
    this.genError = '';
    this.genErrorKind = '';
    if (this.mode === 'classic') this.startClassicReveal();
    else this.finishRound();
  }

  retryGeneration() {
    if (this.phase !== 'generating') return;
    this.genError = '';
    this.genErrorKind = '';
    void this.runGeneration();
  }

  private nextRound() {
    const online = this.players.filter((p) => p.online).map((p) => p.id);
    if (online.length < this.minPlayers()) {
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
    this.drafts = {};
    this.sketches = {};
    this.sabotagedOwner = '';
    this.sabotageTwist = '';
    this.sabotagePrompt = '';
    this.sabotageAiPrompt = '';
    this.sabotageResult = null;
    this.secrets = {};
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostorResult = null;
    this.submitted = [];
    this.gallery = [];
    this.images = {};
    this.lazyPushed.clear();
    this.revealedImages.clear();
    this.creators = [];
    this.reveal = null;
    this.current = 0;
    this.guesses = {};
    this.roundDelta = {};
    this.genDone = 0;
    this.genTotal = 0;
    this.genError = '';
    this.genErrorKind = '';
    this.pregen.clear();
    this.genResults.clear();
    this.participants = online;
    this.roundStartScores = Object.fromEntries(this.players.map((p) => [p.id, p.score]));

    if (this.mode === 'classic') {
      this.albums = createAlbums(online);
      this.heldAlbums = Object.fromEntries(this.albums.map((a) => [a.originId, a.id]));
    } else if (this.mode === 'impostor') {
      this.impostor = shuffle(this.participants)[0];
      this.words = this.wordPairs[this.round - 1] || shuffle(WORD_PAIRS)[0];
      this.participants.forEach((id) => (this.secrets[id] = { round: this.round, word: this.words[id === this.impostor ? 1 : 0] }));
    } else if (this.mode === 'draw') {
      const subjects = shuffle(SUBJECTS);
      this.participants.forEach((id, i) => (this.secrets[id] = { round: this.round, word: subjects[i] }));
    }

    this.participants.forEach((id) => this.sendSecret(id));
    this.duration = this.mode === 'draw' ? DRAW_MS : WRITE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
    this.emit();
  }

  draft(id: string, text: string, round = this.round): boolean {
    if (this.phase !== 'write' || round !== this.round || this.mode === 'draw') return false;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return false;
    if (this.mode === 'classic' && !this.heldAlbums[id]) return false;
    const clean = String(text || '').trim();
    if (clean) this.drafts[id] = clean;
    else delete this.drafts[id];
    return true;
  }

  prompt(id: string, text: string): boolean {
    if (this.phase !== 'write' || this.mode === 'draw') return false;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return false;
    if (this.mode === 'classic' && !this.heldAlbums[id]) return false;
    const clean = String(text || '').trim();
    if (!clean) return false;
    this.prompts[id] = clean;
    delete this.drafts[id];
    this.submitted.push(id);
    if (this.mode === 'classic' || this.mode === 'impostor' || this.mode === 'sabotage') {
      // Sabotage pre-generates the clean image on lock-in like the others;
      // if this player is later picked by the AI, that job's prompt key
      // won't match the AI rewrite and runGeneration generates it fresh.
      this.startPregen(id, this.mode === 'classic' ? enhanceClassicPrompt(clean) : clean);
    }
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
    const elapsed = typeof at === 'number' && at >= 0 && at <= GUESS_MS ? at : Date.now() - this.guessStart;
    this.guesses[id] = { target, at: elapsed };
    this.emit();
    this.checkProgress();
    return true;
  }

  private checkProgress() {
    if (this.destroyed) return;
    if (this.phase === 'write') {
      const need =
        this.mode === 'classic'
          ? Object.keys(this.heldAlbums).filter((id) => this.isOnline(id))
          : this.participants.filter((id) => this.isOnline(id));
      if (need.every((id) => this.submitted.includes(id))) this.afterWrite();
    } else if (this.phase === 'vote') {
      if (this.participants.filter((p) => this.isOnline(p)).every((p) => this.guesses[p])) this.resolveVote();
    } else if (this.phase === 'guess') {
      const g = this.gallery[this.current];
      if (!g) return;
      const need = this.participants.filter((id) => this.isOnline(id) && id !== g.owner);
      if (need.every((id) => this.guesses[id]) && !this.revealTimerArmed) {
        this.revealTimerArmed = true;
        this.setTimer(need.length ? 700 : 1500, () => {
          this.revealTimerArmed = false;
          this.toReveal();
        });
      }
    }
  }

  private startPregen(id: string, prompt: string, sketch?: string): void {
    const key = `${prompt}\0${sketch || ''}`;
    const existing = this.pregen.get(id);
    if (existing && existing.key === key && !existing.failed) return;
    const entry = { key, failed: false, promise: null as unknown as Promise<string> };
    entry.promise = this.makeImage(prompt, sketch);
    entry.promise.catch(() => {
      entry.failed = true;
    });
    this.pregen.set(id, entry);
  }

  private async makeImage(prompt: string, sketch?: string): Promise<string> {
    const ctl = new AbortController();
    this.imageCtrls.add(ctl);
    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, sketch }),
        signal: ctl.signal,
      });
      const json = await res.json().catch(() => null);
      if (res.ok === false || !json?.image) {
        // The route answers 'limit-reached' when the daily free allocation is
        // used up; anything else is a plain outage. Carry the kind on the
        // error so the game shows the honest message for each case.
        const kind: GenFailureKind = json?.error === 'limit-reached' ? 'limit-reached' : 'ai-unavailable';
        throw Object.assign(new Error(GEN_ERROR_COPY[kind]), { kind });
      }
      const shrunk = await shrinkImage(json.image);
      if (!shrunk) throw new Error('Generated image could not be processed.');
      return shrunk;
    } finally {
      this.imageCtrls.delete(ctl);
    }
  }

  private afterWrite() {
    if (this.phase !== 'write') return;
    if (this.mode === 'classic') {
      for (const [id, albumId] of Object.entries(this.heldAlbums)) {
        if (this.submitted.includes(id)) continue;
        const draft = this.drafts[id]?.trim();
        if (draft) {
          this.prompts[id] = draft;
          delete this.drafts[id];
          this.submitted.push(id);
        } else {
          const album = this.albums.find((a) => a.id === albumId);
          if (album && !album.touchedBy.includes(id)) album.touchedBy.push(id);
          delete this.heldAlbums[id];
        }
      }
      void this.generate();
      return;
    }
    // Sabotage needs no second input phase any more: missing prompts are
    // filled with fallbacks while the generation jobs are built.
    void this.generate();
  }

  private buildJobPrompt(j: { prompt: string; aiPrompt?: string; sketch?: string; subject?: string }): string {
    if (j.aiPrompt) return j.aiPrompt;
    if (j.subject) {
      return j.sketch
        ? DRAW_ENHANCE_PROMPT
        : clearSubjectImagePrompt(j.subject);
    }
    return j.prompt;
  }

  private async generate() {
    if (this.phase !== 'write') return;
    this.clearTimer();
    if (this.mode === 'sabotage' && !this.sabotagedOwner && this.participants.length) {
      // The AI's pick is mandatory and purely random: exactly one player's
      // prompt is selected every round, uniformly at random, before any
      // image is generated. There is no step that can skip or influence
      // the selection, and it is re-rolled fresh each round (nextRound
      // clears it). The pick and the AI's alteration stay host-side
      // secrets until the vote resolves.
      this.sabotagedOwner = shuffle([...this.participants])[0];
      this.sabotageTwist = shuffle(TWISTS)[0];
    }
    this.phase = 'generating';
    this.endsAt = 0;
    this.duration = 0;
    this.genResults.clear();
    this.genError = '';
    this.genErrorKind = '';
    await this.runGeneration();
  }

  private async runGeneration() {
    if (this.phase !== 'generating') return;
    const token = ++this.genToken;
    const stale = () => this.destroyed || token !== this.genToken;

    if (this.mode === 'classic') {
      await this.runClassicGeneration(stale);
      return;
    }

    const jobs = this.participants
      .map((id) => {
        if (this.mode === 'sabotage') {
          const idx = this.participants.indexOf(id);
          const prompt = this.prompts[id] || (this.isOnline(id) ? FALLBACK_PROMPTS[idx % FALLBACK_PROMPTS.length] : '');
          const sabotaged = id === this.sabotagedOwner;
          // The AI uses its own prompt for the selected player: their
          // prompt plus the AI's secret alteration. Every other image is
          // generated from the player's exact prompt.
          const aiPrompt = sabotaged && prompt ? `${prompt}, ${this.sabotageTwist}` : undefined;
          if (sabotaged) {
            this.sabotagePrompt = prompt;
            this.sabotageAiPrompt = aiPrompt || '';
          }
          return {
            id,
            prompt,
            aiPrompt,
            twist: sabotaged ? this.sabotageTwist : undefined as string | undefined,
            sketch: undefined as string | undefined,
            subject: undefined as string | undefined,
            auto: false,
          };
        }
        if (this.mode === 'draw') {
          const anySketched = this.participants.some((p) => this.sketches[p]);
          if (!this.sketches[id] && anySketched) return null;
          const subject = this.secrets[id].word;
          return {
            id,
            prompt: subject,
            aiPrompt: undefined as string | undefined,
            sketch: this.sketches[id],
            subject,
            twist: undefined as string | undefined,
            auto: !this.sketches[id],
          };
        }
        const idx = this.participants.indexOf(id);
        return {
          id,
          prompt: this.prompts[id] || (this.isOnline(id) ? FALLBACK_PROMPTS[idx % FALLBACK_PROMPTS.length] : ''),
          aiPrompt: undefined as string | undefined,
          sketch: undefined as string | undefined,
          subject: undefined as string | undefined,
          twist: undefined as string | undefined,
          auto: false,
        };
      })
      .filter((j): j is NonNullable<typeof j> => !!j && !!j.prompt);

    this.genTotal = jobs.length;
    this.genDone = jobs.filter((j) => this.genResults.has(j.id)).length;
    this.genError = '';
    this.genErrorKind = '';
    this.emit();
    if (!jobs.length) {
      this.finishRound();
      return;
    }

    const outcomes = await Promise.all(
      jobs.map(async (j) => {
        const cached = this.genResults.get(j.id);
        if (cached) return { ok: true as const, entry: { ...j, data: cached } };

        const finalPrompt = this.buildJobPrompt(j);
        const key = `${finalPrompt}\0${j.sketch || ''}`;
        const existing = this.pregen.get(j.id);
        this.pregen.delete(j.id);
        const promise = existing && !existing.failed && existing.key === key ? existing.promise : this.makeImage(finalPrompt, j.sketch);

        try {
          const data = await promise;
          if (!stale()) {
            this.genResults.set(j.id, data);
            this.genDone = this.genResults.size;
            this.emit();
          }
          return { ok: true as const, entry: { ...j, data } };
        } catch (err) {
          const f = genFailureOf(err);
          return { ok: false as const, error: f.message, kind: f.kind };
        }
      }),
    );
    if (stale()) return;

    const failed = outcomes.find((o) => !o.ok);
    if (failed && !failed.ok) {
      this.genError = failed.error;
      this.genErrorKind = failed.kind;
      this.emit();
      return;
    }

    const results = outcomes.map((o) => (o as { ok: true; entry: typeof jobs[number] & { data: string } }).entry);
    const entries: Entry[] = shuffle(results).map((r) => {
      const id = 'i' + uid() + uid();
      this.images[id] = r.data;
      return { id, owner: r.id, prompt: r.prompt, aiPrompt: r.aiPrompt, twist: r.twist, sketch: r.sketch, subject: r.subject, auto: r.auto };
    });
    this.gallery = entries;
    this.creators = this.players.filter((p) => entries.some((e) => e.owner === p.id)).map((p) => p.id);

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
    if (this.mode === 'impostor' || this.mode === 'sabotage') {
      this.phase = 'discuss';
      this.duration = DISCUSS_MS;
      this.endsAt = Date.now() + this.duration;
      this.setTimer(this.duration, () => this.startVote());
      this.emit();
    } else this.startGuess(0);
  }

  private async runClassicGeneration(stale: () => boolean): Promise<void> {
    const jobs = Object.entries(this.heldAlbums)
      .filter(([id]) => !!this.prompts[id]?.trim())
      .map(([id, albumId]) => {
        const prompt = this.prompts[id].trim();
        return { id, albumId, prompt, imagePrompt: enhanceClassicPrompt(prompt) };
      });

    this.genTotal = jobs.length;
    this.genDone = jobs.filter((j) => this.genResults.has(j.id)).length;
    this.genError = '';
    this.genErrorKind = '';
    this.emit();
    if (!jobs.length) {
      this.dealOrReveal();
      return;
    }

    const outcomes = await Promise.all(
      jobs.map(async (j) => {
        const cached = this.genResults.get(j.id);
        if (cached) return { ok: true as const, job: j, data: cached };

        const key = `${j.imagePrompt}\0`;
        const existing = this.pregen.get(j.id);
        this.pregen.delete(j.id);
        const promise = existing && !existing.failed && existing.key === key ? existing.promise : this.makeImage(j.imagePrompt);

        try {
          const data = await promise;
          if (!stale()) {
            this.genResults.set(j.id, data);
            this.genDone = this.genResults.size;
            this.emit();
          }
          return { ok: true as const, job: j, data };
        } catch (err) {
          const f = genFailureOf(err);
          return { ok: false as const, error: f.message, kind: f.kind };
        }
      }),
    );
    if (stale()) return;

    const failed = outcomes.find((o) => !o.ok);
    if (failed && !failed.ok) {
      this.genError = failed.error;
      this.genErrorKind = failed.kind;
      this.emit();
      return;
    }

    const created: { id: string; albumId: string; playerId: string; prompt: string }[] = [];
    for (const outcome of outcomes) {
      if (!outcome.ok) continue;
      const imgId = 'i' + uid() + uid();
      this.images[imgId] = outcome.data;
      created.push({ id: imgId, albumId: outcome.job.albumId, playerId: outcome.job.id, prompt: outcome.job.prompt });
    }

    // Classic keeps generated images in the host engine and streams only each player's dealt
    // image during write rounds and each revealed image as the host scrolls during reveal.
    for (const item of created) {
      if (stale()) return;
      const album = this.albums.find((a) => a.id === item.albumId);
      if (!album) continue;
      album.steps.push(
        { kind: album.steps.length === 0 ? 'prompt' : 'description', playerId: item.playerId, text: item.prompt },
        { kind: 'image', playerId: item.playerId, image: item.id },
      );
    }

    await sleep(900);
    if (stale()) return;
    this.dealOrReveal();
  }

  private deliverHeldImage(playerId: string) {
    const imgId = heldAlbumImage(this.albums, this.heldAlbums, playerId);
    if (!imgId || !this.images[imgId]) return;
    if (playerId === this.o.hostId) {
      this.o.onImage(imgId, this.images[imgId]);
      return;
    }
    void this.o.sendImage(imgId, this.images[imgId], playerId).catch(() => {
      void this.o.sendImage(imgId, this.images[imgId], playerId).catch(() => {});
    });
  }

  private dealOrReveal() {
    const online = this.players.filter((p) => p.online).map((p) => p.id);
    this.heldAlbums = {};

    if (online.length < 2) {
      this.albums.forEach((a) => (a.done = true));
      this.startClassicReveal();
      return;
    }

    const assigned = dealAlbums(this.albums, online);
    if (assigned.size === 0) {
      this.albums.forEach((a) => (a.done = true));
      this.startClassicReveal();
      return;
    }

    for (const [playerId, albumId] of assigned) {
      this.heldAlbums[playerId] = albumId;
      const album = this.albums.find((a) => a.id === albumId);
      if (album && !album.touchedBy.includes(playerId)) album.touchedBy.push(playerId);
      this.deliverHeldImage(playerId);
    }

    this.round++;
    this.participants = online;
    this.prompts = {};
    this.drafts = {};
    this.submitted = [];
    this.genDone = 0;
    this.genTotal = 0;
    this.genError = '';
    this.genErrorKind = '';
    this.pregen.clear();
    this.genResults.clear();
    this.phase = 'write';
    this.duration = WRITE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
    this.emit();
  }

  private startClassicReveal() {
    this.clearTimer();
    this.heldAlbums = {};
    this.gallery = [];
    this.reveal = null;
    this.lazyPushed.clear();
    this.revealedImages.clear();
    this.current = 0;
    this.phase = 'reveal';
    this.duration = 0;
    this.endsAt = 0;
    this.emit();
  }

  selectAlbum(index: number) {
    if (this.mode !== 'classic' || this.phase !== 'reveal') return;
    const completed = this.albums.filter((a) => a.steps.length > 0);
    if (!Number.isInteger(index) || index < 0 || index >= completed.length || index === this.current) return;
    this.current = index;
    this.emit();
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
    if (!g) {
      this.finishRound();
      return;
    }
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
    let ownerPoints = this.mode === 'classic' ? fooled * 40 : list.some((g) => g.correct) ? 0 : 100;
    if (g.auto) ownerPoints = 0;
    const owner = this.players.find((p) => p.id === g.owner);
    if (owner) owner.score += ownerPoints;

    this.reveal = {
      imgId: g.id,
      ownerId: g.owner,
      prompt: g.prompt,
      guesses: list,
      ownerPoints,
      fooled,
      sketch: g.sketch,
    };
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
    this.duration = VOTE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration, () => this.resolveVote());
    this.emit();
  }

  private resolveVote() {
    if (this.phase !== 'vote') return;
    if (this.mode === 'sabotage') {
      this.resolveSabotageVote();
      return;
    }
    const counts: Record<string, number> = {};
    Object.values(this.guesses).forEach((g) => (counts[g.target] = (counts[g.target] || 0) + 1));
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter((id) => counts[id] === max);
    const eliminated = top.length === 1 ? top[0] : null;
    const caught = eliminated === this.impostor;
    const anyVote = Object.keys(this.guesses).length > 0;
    this.players.forEach((p) => {
      if (this.participants.includes(p.id)) {
        p.score += caught ? (p.id !== this.impostor ? 200 : 0) : p.id === this.impostor && anyVote ? 300 : 0;
      }
    });
    this.impostorResult = {
      impostor: this.impostor,
      word: this.words[0],
      otherWord: this.words[1],
      caught,
      eliminated,
      votes: Object.fromEntries(Object.entries(this.guesses).map(([id, g]) => [id, g.target])),
    };
    this.phase = 'reveal';
    this.duration = REVEAL_MS;
    this.endsAt = Date.now() + REVEAL_MS;
    this.setTimer(REVEAL_MS, () => this.afterReveal());
    this.emit();
  }

  // Among Us scoring for Sabotage Party: the player with the unique top
  // vote is accused. Accusing the player whose image the AI sabotaged
  // catches it — every player who voted for them earns 200. A wrong
  // accusation or any tie lets the sabotage slip through and the
  // sabotaged player earns 300 (only if anyone voted at all).
  private resolveSabotageVote() {
    const counts: Record<string, number> = {};
    Object.values(this.guesses).forEach((g) => (counts[g.target] = (counts[g.target] || 0) + 1));
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter((id) => counts[id] === max);
    const accused = top.length === 1 ? top[0] : null;
    const caught = accused !== null && accused === this.sabotagedOwner;
    const anyVote = Object.keys(this.guesses).length > 0;
    if (caught) {
      Object.entries(this.guesses).forEach(([voter, g]) => {
        if (g.target !== this.sabotagedOwner) return;
        const p = this.players.find((x) => x.id === voter);
        if (p && this.participants.includes(p.id)) p.score += 200;
      });
    } else if (anyVote) {
      const owner = this.players.find((p) => p.id === this.sabotagedOwner);
      if (owner && this.participants.includes(owner.id)) owner.score += 300;
    }
    this.sabotageResult = {
      owner: this.sabotagedOwner,
      prompt: this.sabotagePrompt,
      aiPrompt: this.sabotageAiPrompt,
      twist: this.sabotageTwist,
      caught,
      accused,
      votes: Object.fromEntries(Object.entries(this.guesses).map(([id, g]) => [id, g.target])),
    };
    this.phase = 'reveal';
    this.duration = SABOTAGE_REVEAL_MS;
    this.endsAt = Date.now() + SABOTAGE_REVEAL_MS;
    this.setTimer(SABOTAGE_REVEAL_MS, () => this.afterReveal());
    this.emit();
  }

  private afterReveal() {
    if (this.phase !== 'reveal') return;
    if (this.mode === 'classic') {
      const completed = this.albums.filter((a) => a.steps.length > 0);
      if (this.current + 1 < completed.length) {
        this.current++;
        this.emit();
        return;
      }
      this.clearTimer();
      this.phase = 'final';
      this.endsAt = 0;
      this.duration = 0;
      this.emit();
      return;
    }
    if (this.mode === 'impostor' || this.mode === 'sabotage') {
      this.finishRound();
      return;
    }
    if (this.current + 1 < this.gallery.length) this.startGuess(this.current + 1);
    else this.finishRound();
  }

  private finishRound() {
    this.clearTimer();
    this.phase = 'scores';
    this.reveal = null;
    this.roundDelta = Object.fromEntries(this.players.map((p) => [p.id, p.score - (this.roundStartScores[p.id] ?? 0)]));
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

  requestImage(requesterId: string, imgId: string) {
    const data = this.images[imgId];
    if (!data) return;
    if (this.mode === 'classic') {
      if (this.phase === 'write') {
        if (heldAlbumImage(this.albums, this.heldAlbums, requesterId) !== imgId) return;
        this.deliverHeldImage(requesterId);
        return;
      }
      if (this.phase !== 'reveal' && this.phase !== 'final') return;
      if (requesterId === this.o.hostId) {
        this.revealedImages.add(imgId);
        this.o.onImage(imgId, data);
      } else if (!this.revealedImages.has(imgId)) {
        return;
      }
      const now = Date.now();
      if (now - (this.lazyPushed.get(imgId) ?? 0) < 2500) return;
      this.lazyPushed.set(imgId, now);
      void this.o.sendImage(imgId, data).catch(() => this.lazyPushed.delete(imgId));
      return;
    }
    this.resendImage(imgId);
  }

  resendImage(id: string) {
    const e = this.gallery.find((g) => g.id === id);
    const data = this.images[id];
    if (!data) return;
    void (async () => {
      try {
        if (e) this.o.send({ t: 'mine', to: e.owner, id: e.id });
        await this.o.sendImage(id, data);
      } catch {
        // Re-requested by the receiver if a chunk drops.
      }
    })();
  }

  private resendImages() {
    if (this.resending) return;
    if (this.mode === 'classic') {
      if (this.phase === 'write') {
        for (const playerId of Object.keys(this.heldAlbums)) {
          if (this.isOnline(playerId)) this.deliverHeldImage(playerId);
        }
        return;
      }
      if (this.phase !== 'reveal' || !this.revealedImages.size) return;
      this.resending = true;
      (async () => {
        try {
          for (const id of [...this.revealedImages]) {
            if (!this.images[id]) continue;
            try {
              await this.o.sendImage(id, this.images[id]);
            } catch {
              // Continue resending remaining revealed images.
            }
          }
        } finally {
          this.resending = false;
        }
      })();
      return;
    }

    if (!this.gallery.length) return;
    this.resending = true;
    (async () => {
      try {
        for (const e of this.gallery) {
          if (!this.images[e.id]) continue;
          try {
            this.o.send({ t: 'mine', to: e.owner, id: e.id });
            await this.o.sendImage(e.id, this.images[e.id]);
          } catch {
            // Continue resending remaining images.
          }
        }
      } finally {
        this.resending = false;
      }
    })();
  }
}
