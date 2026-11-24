import type { GameMode, GameState, GenFailureKind, Phase, Player, PrivateRound, RevealData, RevealGuess } from './types';
import { DRAW_ENHANCE_PROMPT, GUEST_ENHANCE_PROMPT, MIN_PLAYERS_BY_MODE, SUBJECTS, TWISTS, WORD_PAIRS, clearSubjectImagePrompt, guestImagePrompt, similarSubjects } from './modes';
import { COPY_TARGETS, SABOTAGE_THEMES } from './challenges';
import { DEFAULT_GUEST_CATEGORY, GUEST_CATEGORY_KEYS, guestCategory, isCloseGuestGuess } from './guest';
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
export const SABOTAGE_REVEAL_MS = 12000;
export const COPY_REVEAL_MS = 15000;
export const GUEST_GUESS_MS = 60000;
export const GUEST_WRITE_MS = 45000; // pick a star + draw it
export const GUEST_OPTIONS = 4; // stars dealt to each player to pick from
export const GUEST_HINT_START_MS = 30000;
export const GUEST_HINT_STEP_MS = 5000;

const SAVED_FIELDS = [
  'players', 'phase', 'mode', 'textOnly', 'gameId', 'discussion', 'descriptions', 'lastChat', 'secrets',
  'sketches', 'sabotagedOwner', 'sabotageTwist', 'sabotagePrompt', 'sabotageAiPrompt', 'sabotageResult', 'impostors', 'words', 'wordPairs', 'choices', 'nextMode',
  'impostorResult', 'copyTargets', 'targetPrompt', 'targetImageId', 'targetPending', 'copyResult', 'drafts', 'round', 'challenges',
  'endsAt', 'duration', 'rev', 'participants', 'prompts', 'submitted',
  'gallery', 'images', 'creators', 'current', 'guesses', 'guessStart', 'guestCategory', 'guestRevealed', 'guestMisses',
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
  /** Start as text-only Impostor (no AI pictures). Only meaningful with mode 'impostor'. */
  textOnly?: boolean;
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
  private mode: GameMode = 'copy';
  // Text-only Impostor: the round is played with written clues and no
  // AI pictures. `descriptions` holds each player's clue, by player id.
  private textOnly = false;
  private descriptions: Record<string, string> = {};
  // The host's next-game pick made on the winner screen. Kept separate
  // from `mode` (the mode of the game that just finished) so the
  // finished game's result screen never changes under the players;
  // reset() applies it for the new game.
  private nextMode: GameMode | null = null;
  private gameId = uid();
  private wordPairs: string[][] = [];
  // AI-invented content queues (see refillWords). Picks consume these
  // first; the built-in banks are only the fallback when no AI content
  // has arrived, so games stop cycling the same words every time.
  private aiThemes: string[] = [];
  private aiTargets: string[] = [];
  private aiPairs: string[][] = [];
  private aiSubjects: { s: string; like: string[] }[] = [];
  private aiSimilar = new Map<string, string[]>();
  private usedThemes = new Set<string>();
  private usedTargets = new Set<string>();
  private usedPairWords = new Set<string>();
  private usedSubjects = new Set<string>();
  private guestCategory = DEFAULT_GUEST_CATEGORY;
  private usedGuestTerms = new Set<string>();
  private guestRevealed: number[] = [];
  private guestMisses: { player: string; text: string }[] = [];
  private hintTimers: ReturnType<typeof setTimeout>[] = [];
  private hintToken = 0;
  private wordsBusy = false;
  private discussion: GameState['discussion'] = [];
  private lastChat: Record<string, number> = {};
  private secrets: Record<string, PrivateRound> = {};
  private sketches: Record<string, string> = {};
  private sabotagedOwner = '';
  private sabotageTwist = '';
  private sabotagePrompt = '';
  private sabotageAiPrompt = '';
  private sabotageResult: GameState['sabotageResult'] = null;
  private impostors: string[] = [];
  private words: string[] = [];
  private choices: string[] = [];
  private impostorResult: GameState['impostorResult'] = null;
  private copyTargets: string[] = [];
  private targetPrompt = '';
  private targetImageId = '';
  private targetPending = false;
  private copyResult: GameState['copyResult'] = null;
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
    this.mode = o.mode || 'copy';
    this.textOnly = !!o.textOnly;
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
    Object.entries(this.images).forEach(([id, data]) => this.o.onImage(id, data));
    this.sendSecret(this.o.hostId);
    this.resendImages();
    const remaining = Math.max(0, this.endsAt - Date.now());
    if (this.phase === 'generating') {
      if (this.mode === 'copy' && this.targetPending) {
        void this.generateTarget();
        return;
      }
      this.phase = 'write';
      void this.generate();
      return;
    }
    if (this.phase === 'write') {
      if (this.mode === 'draw' || this.mode === 'guest') {
        Object.entries(this.sketches).forEach(([id, img]) => this.startPregen(id, this.mode === 'guest' ? GUEST_ENHANCE_PROMPT : DRAW_ENHANCE_PROMPT, img));
      } else if (this.mode === 'copy' || this.mode === 'impostor' || this.mode === 'sabotage') {
        this.submitted.forEach((id) => {
          if (!this.prompts[id]) return;
          this.startPregen(id, this.prompts[id]);
        });
      }
    }
    const next: Partial<Record<Phase, () => void>> = {
      write: () => this.afterWrite(),
      guess: () => this.toReveal(),
      reveal: () => this.afterReveal(),
      discuss: () => this.startVote(),
      scores: () => this.afterScores(),
    };
    const advance = next[this.phase];
    if (advance) {
      this.setTimer(this.phase === 'write' ? Math.max(0, this.endsAt + WRITE_GRACE_MS - Date.now()) : remaining, advance);
    }
    if (this.phase === 'guess' && this.mode === 'guest') this.scheduleGuestHints();
    this.emit();
  }

  requestPrivate(id: string, round: number) {
    if (round !== this.round || !this.participants.includes(id)) return;
    this.sendSecret(id);
  }

  snapshot(): GameState {
    const showOwners = (this.mode === 'impostor' || this.mode === 'sabotage' || this.mode === 'copy') && ['discuss', 'vote', 'reveal'].includes(this.phase);
    const totalRounds = ROUNDS;
    return {
      discussion: this.discussion.map((m) => ({ ...m })),
      mode: this.mode,
      textOnly: this.mode === 'impostor' && this.textOnly,
      // Clues are public only once the discussion starts; during the
      // write phase they stay hidden so nobody copies a neighbour's clue.
      descriptions: this.textOnly && ['discuss', 'vote', 'reveal'].includes(this.phase) ? { ...this.descriptions } : {},
      nextMode: this.nextMode,
      gameId: this.gameId,
      sabotageResult: this.sabotageResult ? { ...this.sabotageResult, votes: { ...this.sabotageResult.votes } } : null,
      choices: [...this.choices],
      imageOwners: showOwners ? Object.fromEntries(this.gallery.map((g) => [g.id, g.owner])) : {},
      impostorResult: this.impostorResult,
      impostorCount: this.impostors.length,
      copyResult: this.copyResult ? { ...this.copyResult, entries: this.copyResult.entries.map((e) => ({ ...e })), votes: { ...this.copyResult.votes } } : null,
      copyVotes: this.mode === 'copy' && this.phase === 'vote' ? Object.fromEntries(Object.entries(this.guesses).map(([id, g]) => [id, g.target])) : {},
      targetImage: this.mode === 'copy' && ['write', 'vote', 'reveal'].includes(this.phase) ? this.targetImageId : '',
      guestCategory: this.guestCategory,
      guestPattern: this.mode === 'guest' && this.phase === 'guess' ? this.guestPattern() : '',
      guestMisses: this.mode === 'guest' && (this.phase === 'guess' || this.phase === 'reveal') ? this.guestMisses.map((m) => ({ ...m })) : [],
      code: this.o.code,
      hostId: this.o.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds,
      players: this.players.map((p) => ({ ...p })),
      challenge:
        this.mode === 'copy'
          ? ''
          : this.mode === 'impostor'
            ? this.impostors.length > 1 ? 'Find the impostors' : 'Find the impostor'
            : this.mode === 'draw'
              ? 'Guess the secret subject'
              : this.mode === 'guest'
                ? `Guess the ${guestCategory(this.guestCategory).name} star`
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
    this.clearGuestHints();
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
    if (!['copy', 'sabotage', 'draw', 'impostor', 'guest'].includes(mode)) return;
    // Text-only only means anything for The Impostor: picking any other
    // mode drops it, so a later game never silently starts picture-less.
    if (mode !== 'impostor') this.textOnly = false;
    if (this.phase === 'lobby') {
      this.mode = mode;
      this.emit();
      return;
    }
    if (this.phase === 'final') {
      // Winner already declared: record the pick as nextMode only. The
      // finished game's mode stays put so the winner screen keeps
      // showing the winners/leaderboard for every pick; reset()
      // applies nextMode when the next game starts.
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

  // Guest Star category pick: changeable while the room is in the
  // lobby (applies to the coming game) and on the final screen
  // (applies to the next game; reset() keeps the category). Mid-round
  // picks are ignored, exactly like mode picks.
  setGuestCategory(key: string) {
    if (!GUEST_CATEGORY_KEYS.includes(key)) return;
    if (this.phase !== 'lobby' && this.phase !== 'final') return;
    if (key === this.guestCategory) return;
    this.guestCategory = key;
    this.emit();
  }

  // Text-only Impostor (no pictures) is picked in the lobby, like a mode
  // pick. It only means anything for The Impostor; other modes ignore it.
  setTextOnly(v: boolean) {
    if (this.phase !== 'lobby' && this.phase !== 'final') return;
    if (this.mode !== 'impostor') return;
    if (v === this.textOnly) return;
    this.textOnly = v;
    this.emit();
  }

  // The AI limit killed an image round mid-game: abandon the round and
  // replay it as The Impostor with words instead of pictures. The round
  // number and the scores stay put, so the room keeps playing instead of
  // staring at a dead generating screen.
  switchToTextImpostor(): boolean {
    if (this.phase !== 'generating' || this.genErrorKind !== 'limit-reached') return false;
    this.genToken++;
    this.clearTimer();
    this.imageCtrls.forEach((c) => c.abort());
    this.imageCtrls.clear();
    this.pregen.clear();
    this.genResults.clear();
    this.genError = '';
    this.genErrorKind = '';
    this.mode = 'impostor';
    this.textOnly = true;
    this.clearRoundState();
    this.dealImpostor();
    this.participants.forEach((id) => this.sendSecret(id));
    this.duration = WRITE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
    this.emit();
    return true;
  }

  private sendSecret(id: string) {
    if (this.secrets[id]) this.o.send({ t: 'private', to: id, data: this.secrets[id] });
  }

  sketch(id: string, image: string): boolean {
    if ((this.mode !== 'draw' && this.mode !== 'guest') || this.phase !== 'write' || !this.participants.includes(id) || this.submitted.includes(id)) return false;
    if (typeof image !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)) return false;
    // A Guest Star sketch from a player who never picked counts as
    // picking their first option, so the round can never stall.
    if (this.mode === 'guest' && !this.secrets[id]?.word && this.secrets[id]?.options?.length) this.assignGuestTerm(id, this.secrets[id].options[0]);
    this.sketches[id] = image;
    this.prompts[id] = this.secrets[id].word!;
    this.submitted.push(id);
    this.startPregen(id, this.mode === 'guest' ? GUEST_ENHANCE_PROMPT : DRAW_ENHANCE_PROMPT, image);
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
    // including themselves. Copy the Picture also allows self-votes -
    // with two players it is the only honest ballot. The Impostor
    // still forbids self-votes. In Copy the target must own a copy.
    if (this.phase !== 'vote' || !this.participants.includes(id) || (id === target && this.mode !== 'sabotage' && this.mode !== 'copy') || !this.participants.includes(target) || this.guesses[id]) return false;
    if (this.mode === 'copy' && !this.creators.includes(target)) return false;
    this.guesses[id] = { target, at: 0 };
    this.emit();
    if (this.participants.filter((p) => this.isOnline(p)).every((p) => this.guesses[p])) this.resolveVote();
    return true;
  }

  start(): boolean {
    if (this.phase === 'final') this.reset();
    if (this.phase !== 'lobby') return false;
    if (this.players.filter((p) => p.online).length < this.minPlayers()) return false;
    // Round content is picked lazily in nextRound (AI queues first,
    // banks as fallback), so a refill landing during round 1 already
    // freshens round 2.
    this.challenges = [];
    this.copyTargets = [];
    this.wordPairs = [];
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
    this.descriptions = {};
    this.sabotagedOwner = '';
    this.sabotageTwist = '';
    this.sabotagePrompt = '';
    this.sabotageAiPrompt = '';
    this.sabotageResult = null;
    this.discussion = [];
    this.lastChat = {};
    this.choices = [];
    this.impostors = [];
    this.words = [];
    this.wordPairs = [];
    this.challenges = [];
    this.participants = [];
    this.prompts = {};
    this.copyTargets = [];
    this.targetPrompt = '';
    this.targetImageId = '';
    this.targetPending = false;
    this.copyResult = null;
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
    if (this.mode === 'copy' && this.targetPending) {
      void this.generateTarget();
      return;
    }
    this.finishRound();
  }

  retryGeneration() {
    if (this.phase !== 'generating') return;
    this.genError = '';
    this.genErrorKind = '';
    if (this.mode === 'copy' && this.targetPending) {
      void this.generateTarget();
      return;
    }
    void this.runGeneration();
  }

  // Everything a fresh round clears. Shared by nextRound and by
  // switchToTextImpostor, which replays the current round without
  // incrementing it — so the round number and the participants stay
  // exactly as they were.
  private clearRoundState() {
    this.phase = 'write';
    this.prompts = {};
    this.drafts = {};
    this.sketches = {};
    this.sabotagedOwner = '';
    this.sabotageTwist = '';
    this.sabotagePrompt = '';
    this.sabotageAiPrompt = '';
    this.sabotageResult = null;
    this.copyResult = null;
    this.targetPrompt = '';
    this.targetImageId = '';
    this.targetPending = false;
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
    this.guestRevealed = [];
    this.guestMisses = [];
    this.clearGuestHints();
    this.roundDelta = {};
    this.genDone = 0;
    this.genTotal = 0;
    this.genError = '';
    this.genErrorKind = '';
    this.pregen.clear();
    this.genResults.clear();
    this.descriptions = {};
    this.roundStartScores = Object.fromEntries(this.players.map((p) => [p.id, p.score]));
  }

  // Deals the Impostor round's secret words: two impostors when the room
  // has 6+ players, one otherwise. Both impostors share the cousin word,
  // and each is told who the other is so they can play together instead
  // of voting each other out.
  private dealImpostor() {
    const count = this.participants.length >= 6 ? 2 : 1;
    this.impostors = shuffle(this.participants).slice(0, count);
    this.words = this.takePair();
    this.participants.forEach((id) => {
      const isImp = this.impostors.includes(id);
      const partner = isImp ? this.impostors.find((p) => p !== id) : undefined;
      this.secrets[id] = { round: this.round, word: this.words[isImp ? 1 : 0], ...(partner ? { partner } : {}) };
    });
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
    this.clearRoundState();
    this.participants = online;

    if (this.mode === 'sabotage') this.challenges[this.round - 1] = this.takeTheme();

    if (this.mode === 'copy') {
      // Copy the Picture starts by generating the round's target
      // picture: everyone studies it while they write, so it has to
      // exist before the write phase opens. The prompt that made it
      // stays a host-side secret until the reveal.
      this.targetPrompt = this.takeTarget();
      this.targetPending = true;
      this.phase = 'generating';
      this.genTotal = 1;
      this.genDone = 0;
      this.genError = '';
      this.endsAt = 0;
      this.duration = 0;
      this.emit();
      void this.generateTarget();
      return;
    }
    if (this.mode === 'impostor') {
      this.dealImpostor();
    } else if (this.mode === 'draw') {
      const subjects = this.takeSubjects(this.participants.length);
      this.participants.forEach((id, i) => (this.secrets[id] = { round: this.round, word: subjects[i] }));
    } else if (this.mode === 'guest') {
      // Every player is dealt 4 stars from the category and picks
      // the one they want to draw; the pick (or the first option, on
      // timeout) becomes their secret word.
      const hands = this.takeGuestOptions();
      this.participants.forEach((id, i) => {
        this.secrets[id] = { round: this.round, options: hands[i] };
      });
    }

    this.participants.forEach((id) => this.sendSecret(id));
    this.duration = this.mode === 'guest' ? GUEST_WRITE_MS : this.mode === 'draw' ? DRAW_MS : WRITE_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
    this.emit();
  }

  // Generates the Copy the Picture target for the round, broadcasts
  // it to everyone, then opens the write phase with the target on
  // screen. Failures land on the shared generating screen, whose
  // retry button calls back into this method.
  private async generateTarget() {
    if (this.mode !== 'copy' || !this.targetPending) return;
    const token = ++this.genToken;
    const stale = () => this.destroyed || token !== this.genToken;
    try {
      const data = await this.makeImage(this.targetPrompt);
      if (stale()) return;
      const id = 't' + uid() + uid();
      this.images[id] = data;
      this.targetImageId = id;
      this.targetPending = false;
      this.genDone = 1;
      this.o.onImage(id, data);
      try {
        await this.o.sendImage(id, data);
      } catch {
        // Receivers can re-request the image by id.
      }
      if (stale()) return;
      this.phase = 'write';
      this.duration = WRITE_MS;
      this.endsAt = Date.now() + this.duration;
      this.setTimer(this.duration + WRITE_GRACE_MS, () => this.afterWrite());
      this.emit();
    } catch (err) {
      if (stale()) return;
      this.genError = err instanceof Error ? err.message : 'Local model is unavailable.';
      this.genErrorKind = genFailureOf(err).kind;
      this.emit();
    }
  }

  draft(id: string, text: string, round = this.round): boolean {
    if (this.phase !== 'write' || round !== this.round || this.mode === 'draw') return false;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return false;
    const clean = String(text || '').trim();
    if (clean) this.drafts[id] = clean;
    else delete this.drafts[id];
    return true;
  }

  prompt(id: string, text: string): boolean {
    if (this.phase !== 'write' || this.mode === 'draw') return false;
    if (!this.participants.includes(id) || this.submitted.includes(id)) return false;
    const clean = String(text || '').trim();
    if (!clean) return false;
    this.prompts[id] = clean;
    delete this.drafts[id];
    this.submitted.push(id);
    // Text-only Impostor never generates: the written line IS the clue.
    if (!this.textOnly && (this.mode === 'copy' || this.mode === 'impostor' || this.mode === 'sabotage')) {
      // Sabotage pre-generates the clean image on lock-in like the others;
      // if this player is later picked by the AI, that job's prompt key
      // won't match the AI rewrite and runGeneration generates it fresh.
      // Copy the Picture copies are always the player's exact words.
      this.startPregen(id, clean);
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

  // Guest Star terms come from the chosen category's bank (100+
  // terms each). Terms never repeat within a host session: the used
  // set spans games, and only resets when the bank is exhausted.
  // Deals every participant a hand of GUEST_OPTIONS distinct stars
  // from the current category. Hands never overlap within a round
  // while the bank can cover them (the small Memes bank refills
  // mid-deal at big tables, where an overlap becomes possible).
  // Only the star a player actually PICKS joins the session used-set,
  // so unpicked options come back in later rounds.
  private takeGuestOptions(): string[][] {
    const cat = guestCategory(this.guestCategory);
    const key = (t: string) => `${cat.key}:${t.toLowerCase()}`;
    let pool = shuffle(cat.terms.filter((t) => !this.usedGuestTerms.has(key(t))));
    const dealt = new Set<string>();
    return this.participants.map(() => {
      const hand: string[] = [];
      while (hand.length < GUEST_OPTIONS) {
        if (!pool.length) {
          pool = shuffle(cat.terms.filter((t) => !dealt.has(key(t)) && !hand.includes(t)));
          if (!pool.length) break;
        }
        const term = pool.pop()!;
        hand.push(term);
        dealt.add(key(term));
      }
      return hand;
    });
  }

  // Locks a Guest Star player's star in: records the word (and the
  // Memes reference picture, when the category carries one), marks
  // it used for the session, and re-sends the private state.
  private assignGuestTerm(id: string, term: string) {
    const cat = guestCategory(this.guestCategory);
    this.usedGuestTerms.add(`${cat.key}:${term.toLowerCase()}`);
    const ref = cat.refs?.[term];
    this.secrets[id] = { ...this.secrets[id], round: this.round, word: term, ...(ref ? { ref } : {}) };
    this.sendSecret(id);
  }

  // Guest Star: the player picks which of their dealt stars to draw.
  pick(id: string, term: string): boolean {
    if (this.mode !== 'guest' || this.phase !== 'write' || !this.participants.includes(id)) return false;
    const secret = this.secrets[id];
    if (!secret?.options || secret.word) return false;
    if (!secret.options.includes(term)) return false;
    this.assignGuestTerm(id, term);
    this.emit();
    return true;
  }

  // The answer as the room sees it during a Guest Star guess: one
  // slot per letter, spaces kept, unrevealed letters as '_'.
  private guestPattern(): string {
    const g = this.gallery[this.current];
    if (!g || !g.subject) return '';
    return [...g.subject].map((ch, i) => (!/[a-z0-9]/i.test(ch) ? ch : this.guestRevealed.includes(i) ? ch : '_')).join('');
  }

  private clearGuestHints() {
    this.hintToken++;
    this.hintTimers.forEach(clearTimeout);
    this.hintTimers = [];
  }

  // Letter hints: the first random letter appears once 30 seconds
  // have elapsed, then one more every 5 seconds. At least one letter
  // always stays hidden, so the dashes never give the answer away.
  private scheduleGuestHints() {
    this.clearGuestHints();
    if (this.mode !== 'guest' || this.phase !== 'guess') return;
    const token = this.hintToken;
    const elapsed = Date.now() - this.guessStart;
    for (let at = GUEST_HINT_START_MS; at < GUEST_GUESS_MS; at += GUEST_HINT_STEP_MS) {
      const delay = at - elapsed;
      if (delay <= 0) continue;
      this.hintTimers.push(setTimeout(() => {
        if (this.destroyed || token !== this.hintToken) return;
        this.revealGuestLetter();
      }, delay));
    }
  }

  private revealGuestLetter() {
    if (this.mode !== 'guest' || this.phase !== 'guess') return;
    const g = this.gallery[this.current];
    if (!g || !g.subject) return;
    const letters = [...g.subject].map((ch, i) => (/[a-z0-9]/i.test(ch) ? i : -1)).filter((i) => i >= 0);
    const hidden = letters.filter((i) => !this.guestRevealed.includes(i));
    if (hidden.length <= 1) return;
    this.guestRevealed.push(hidden[Math.floor(Math.random() * hidden.length)]);
    this.emit();
  }

  // A typed guess in Guest Star. Correct (case/space/punctuation
  // insensitive) locks the player in with the usual speed bonus;
  // wrong guesses are public — the room sees every miss.
  guessText(id: string, rawText: string, at?: number): boolean {
    if (this.mode !== 'guest' || this.phase !== 'guess') return false;
    const g = this.gallery[this.current];
    if (!g || g.owner === id || this.guesses[id] || !this.participants.includes(id)) return false;
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const text = String(rawText || '').trim().slice(0, 60);
    if (!text) return false;
    if (norm(text) === norm(g.subject || '')) {
      const elapsed = typeof at === 'number' && at >= 0 && at <= GUEST_GUESS_MS ? at : Date.now() - this.guessStart;
      this.guesses[id] = { target: g.subject!, at: elapsed };
      this.emit();
      this.checkProgress();
      return true;
    }
    this.guestMisses = [...this.guestMisses, { player: id, text }].slice(-40);
    // A NEARLY-right guess earns the guesser — and only the guesser —
    // a private "close" nudge, so they know to keep pushing. The miss
    // itself stays public like every other wrong guess.
    if (isCloseGuestGuess(text, g.subject || '')) this.o.send({ t: 'close', to: id, text, round: this.round, current: this.current });
    this.emit();
    return true;
  }

  // Asks the game server for AI-invented round content for the current
  // mode (themes / targets / pairs / subjects) and queues it. Called by
  // the client hook in the lobby and between rounds; safe to call any
  // time — it no-ops while a fetch is in flight or the queue is full,
  // and any failure simply leaves the built-in banks in charge.
  refillWords() {
    if (this.mode === 'guest') return; // Guest Star deals from its category banks, not the AI word queues.
    if (this.wordsBusy || this.destroyed) return;
    const kind = this.mode === 'sabotage' ? 'themes' : this.mode === 'copy' ? 'targets' : this.mode === 'impostor' ? 'pairs' : 'subjects';
    const have =
      kind === 'themes' ? this.aiThemes.length : kind === 'targets' ? this.aiTargets.length : kind === 'pairs' ? this.aiPairs.length : this.aiSubjects.length;
    const want = kind === 'subjects' ? 24 : 6;
    if (have >= want) return;
    this.wordsBusy = true;
    const used = kind === 'themes' ? this.usedThemes : kind === 'targets' ? this.usedTargets : kind === 'pairs' ? this.usedPairWords : this.usedSubjects;
    const queued =
      kind === 'themes'
        ? this.aiThemes
        : kind === 'targets'
          ? this.aiTargets
          : kind === 'pairs'
            ? this.aiPairs.flat()
            : this.aiSubjects.map((x) => x.s);
    const avoid = [...used, ...queued.map((v) => v.toLowerCase())].slice(-48);
    void (async () => {
      try {
        const res = await fetch('/api/words', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind, count: want, avoid }),
        });
        const json = await res.json().catch(() => null);
        if (!Array.isArray(json?.items)) return;
        if (kind === 'themes') {
          for (const it of json.items) if (typeof it === 'string' && it.trim()) this.aiThemes.push(it.trim());
        } else if (kind === 'targets') {
          for (const it of json.items) if (typeof it === 'string' && it.trim()) this.aiTargets.push(it.trim());
        } else if (kind === 'pairs') {
          for (const it of json.items) {
            if (Array.isArray(it) && it.length === 2 && typeof it[0] === 'string' && typeof it[1] === 'string') {
              this.aiPairs.push([it[0], it[1]]);
            }
          }
        } else {
          for (const it of json.items) {
            const like = (it as { like?: unknown })?.like;
            if (typeof (it as { s?: unknown })?.s === 'string' && Array.isArray(like) && like.every((l) => typeof l === 'string')) {
              this.aiSubjects.push({ s: (it as { s: string }).s, like: like as string[] });
            }
          }
        }
      } catch {
        // No AI words this time — the banks cover the game.
      } finally {
        this.wordsBusy = false;
      }
    })();
  }

  private bankPick(bank: string[], used: Set<string>): string {
    let pool = bank.filter((v) => !used.has(v.toLowerCase()));
    if (!pool.length) {
      used.clear();
      pool = bank;
    }
    const value = pool[Math.floor(Math.random() * pool.length)];
    used.add(value.toLowerCase());
    return value;
  }

  private takeTheme(): string {
    const value = this.aiThemes.shift();
    if (value) {
      this.usedThemes.add(value.toLowerCase());
      return value;
    }
    return this.bankPick(SABOTAGE_THEMES, this.usedThemes);
  }

  private takeTarget(): string {
    const value = this.aiTargets.shift();
    if (value) {
      this.usedTargets.add(value.toLowerCase());
      return value;
    }
    return this.bankPick(COPY_TARGETS, this.usedTargets);
  }

  private takePair(): string[] {
    const pair = this.aiPairs.shift();
    if (pair) {
      pair.forEach((w) => this.usedPairWords.add(w.toLowerCase()));
      return shuffle(pair);
    }
    let pool = WORD_PAIRS.filter((p) => !p.some((w) => this.usedPairWords.has(w.toLowerCase())));
    if (!pool.length) {
      this.usedPairWords.clear();
      pool = WORD_PAIRS;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    picked.forEach((w) => this.usedPairWords.add(w.toLowerCase()));
    return shuffle(picked);
  }

  private takeSubjects(n: number): string[] {
    const out: string[] = [];
    while (out.length < n && this.aiSubjects.length) {
      const item = this.aiSubjects.shift()!;
      this.aiSimilar.set(item.s, item.like);
      this.usedSubjects.add(item.s.toLowerCase());
      out.push(item.s);
    }
    if (out.length < n) {
      const rest = shuffle(SUBJECTS.filter((s) => !this.usedSubjects.has(s.toLowerCase()) && !out.includes(s)));
      for (const s of rest) {
        if (out.length >= n) break;
        this.usedSubjects.add(s.toLowerCase());
        out.push(s);
      }
      if (out.length < n) {
        for (const s of shuffle(SUBJECTS)) {
          if (out.length >= n) break;
          if (!out.includes(s)) out.push(s);
        }
      }
    }
    return out;
  }

  private checkProgress() {
    if (this.destroyed) return;
    if (this.phase === 'write') {
      const need = this.participants.filter((id) => this.isOnline(id));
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
    // Text-only Impostor skips generation entirely: the written lines
    // are the round, so go straight to discussing them.
    if (this.mode === 'impostor' && this.textOnly) {
      this.startTextOnlyDiscuss();
      return;
    }
    // Missing prompts are filled with fallbacks while the generation
    // jobs are built, so a timed-out player never stalls the round.
    void this.generate();
  }

  // Text-only Impostor: no images are generated. Every player's written
  // line becomes their card for the discussion, so the room debates the
  // words instead of the pictures. The vote and the reveal are identical
  // to the image version — scoring does not care how the clues were made.
  private startTextOnlyDiscuss() {
    if (this.phase !== 'write') return;
    this.descriptions = {};
    this.participants.forEach((id) => {
      const text = (this.prompts[id] || '').trim();
      this.descriptions[id] = text || 'No clue given — suspicious already.';
    });
    this.phase = 'discuss';
    this.duration = DISCUSS_MS;
    this.endsAt = Date.now() + this.duration;
    this.setTimer(this.duration, () => this.startVote());
    this.emit();
  }

  private buildJobPrompt(j: { prompt: string; aiPrompt?: string; sketch?: string; subject?: string }): string {
    if (j.aiPrompt) return j.aiPrompt;
    if (j.subject) {
      // Guest Star pictures are deliberately lookalikes, not exact
      // depictions (see modes.ts) — every other draw mode stays clear.
      if (this.mode === 'guest') return j.sketch ? GUEST_ENHANCE_PROMPT : guestImagePrompt(j.subject);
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
    // Guest Star players who never picked get their first option,
    // so everyone has a star before jobs are built.
    if (this.mode === 'guest') {
      this.participants.forEach((id) => {
        if (!this.secrets[id]?.word && this.secrets[id]?.options?.length) this.assignGuestTerm(id, this.secrets[id].options[0]);
      });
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
        if (this.mode === 'draw' || this.mode === 'guest') {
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
    } else if (this.mode === 'copy') {
      // Straight to the vote: the copies are on screen next to the
      // target, makers hidden behind the pictures until the reveal.
      this.phase = 'vote';
      this.guesses = {};
      // No vote timer: the phase ends when every online player has
      // voted (checkProgress), or when the host skips it.
      this.duration = 0;
      this.endsAt = 0;
      this.clearTimer();
      this.emit();
    } else this.startGuess(0);
  }

  private startGuess(i: number) {
    this.phase = 'guess';
    this.revealTimerArmed = false;
    this.current = i;
    const subject = this.gallery[i].subject!;
    const aiLike = this.aiSimilar.get(subject);
    this.choices = this.mode === 'draw' ? shuffle([subject, ...(aiLike && aiLike.length >= 3 ? aiLike.slice(0, 3) : similarSubjects(subject, 3))]) : [];
    this.guesses = {};
    this.reveal = null;
    this.guestRevealed = [];
    this.guestMisses = [];
    this.guessStart = Date.now();
    // Guest Star guesses are typed, not picked: a full minute per
    // picture, with letter hints landing along the way (see
    // scheduleGuestHints). Draw Bad keeps its 15-second MCQ clock.
    const windowMs = this.mode === 'guest' ? GUEST_GUESS_MS : GUESS_MS;
    this.duration = windowMs;
    this.endsAt = this.guessStart + windowMs;
    this.setTimer(windowMs, () => this.toReveal());
    if (this.mode === 'guest') this.scheduleGuestHints();
    this.emit();
    this.checkProgress();
  }

  private toReveal() {
    if (this.phase !== 'guess') return;
    this.clearTimer();
    this.clearGuestHints();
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
      const correct = gu.target === (this.mode === 'draw' || this.mode === 'guest' ? g.subject : g.owner);
      let points = 0;
      if (correct) points = 100 + Math.round(50 * Math.max(0, 1 - gu.at / (this.mode === 'guest' ? GUEST_GUESS_MS : GUESS_MS)));
      else fooled++;
      return { pid: p.id, target: gu.target, correct, points };
    });
    list.forEach((r) => {
      const p = this.players.find((x) => x.id === r.pid);
      if (p) p.score += r.points;
    });
    let ownerPoints = list.some((g) => g.correct) ? 0 : 100;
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
    // No vote timer: the phase ends when every online player has
    // voted (checkProgress), or when the host skips it.
    this.duration = 0;
    this.endsAt = 0;
    this.clearTimer();
    this.emit();
  }

  private resolveVote() {
    if (this.phase !== 'vote') return;
    if (this.mode === 'sabotage') {
      this.resolveSabotageVote();
      return;
    }
    if (this.mode === 'copy') {
      this.resolveCopyVote();
      return;
    }
    const counts: Record<string, number> = {};
    Object.values(this.guesses).forEach((g) => (counts[g.target] = (counts[g.target] || 0) + 1));
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter((id) => counts[id] === max);
    const eliminated = top.length === 1 ? top[0] : null;
    // Caught means the eliminated player is one of the impostors. One catch
    // pays the whole team; if nobody is caught, every impostor is paid.
    const caught = eliminated !== null && this.impostors.includes(eliminated);
    const anyVote = Object.keys(this.guesses).length > 0;
    this.players.forEach((p) => {
      if (this.participants.includes(p.id)) {
        const isImp = this.impostors.includes(p.id);
        p.score += caught ? (isImp ? 0 : 200) : isImp && anyVote ? 300 : 0;
      }
    });
    this.impostorResult = {
      impostors: [...this.impostors],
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

  // Copy the Picture scoring: every vote a copy receives earns its
  // maker 50 points, and the single most-voted copy takes a 100
  // bonus. A tie for first means no bonus - the votes still pay.
  private resolveCopyVote() {
    const counts: Record<string, number> = {};
    Object.values(this.guesses).forEach((g) => (counts[g.target] = (counts[g.target] || 0) + 1));
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter((id) => counts[id] === max);
    const winner = max > 0 && top.length === 1 ? top[0] : null;
    const entries = this.gallery.map((e) => ({
      imageId: e.id,
      owner: e.owner,
      prompt: e.prompt,
      votes: counts[e.owner] || 0,
    }));
    entries.forEach((e) => {
      const p = this.players.find((x) => x.id === e.owner);
      if (!p || !this.participants.includes(p.id)) return;
      p.score += e.votes * 50 + (winner === e.owner ? 100 : 0);
    });
    this.copyResult = {
      targetPrompt: this.targetPrompt,
      winner,
      entries,
      votes: Object.fromEntries(Object.entries(this.guesses).map(([id, g]) => [id, g.target])),
    };
    this.phase = 'reveal';
    this.duration = COPY_REVEAL_MS;
    this.endsAt = Date.now() + COPY_REVEAL_MS;
    this.setTimer(COPY_REVEAL_MS, () => this.afterReveal());
    this.emit();
  }

  private afterReveal() {
    if (this.phase !== 'reveal') return;
    if (this.mode === 'impostor' || this.mode === 'sabotage' || this.mode === 'copy') {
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
    if (!this.images[imgId]) return;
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
    if (!this.gallery.length && !this.targetImageId) return;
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
        if (this.targetImageId && this.images[this.targetImageId]) {
          try {
            await this.o.sendImage(this.targetImageId, this.images[this.targetImageId]);
          } catch {
            // The target can be re-requested by id.
          }
        }
      } finally {
        this.resending = false;
      }
    })();
  }
}
