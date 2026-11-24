export type GameMode = 'copy' | 'sabotage' | 'draw' | 'impostor' | 'guest';
/** The secret a player is dealt for the round. In The Impostor, `partner` is
    the other impostor's id — only set for impostors, only in games with two. */
export interface PrivateRound { round: number; word?: string; partner?: string; /** Guest Star Memes only: web reference picture for the painter, never AI-generated. */ ref?: string; /** Guest Star: the 4 stars this player may pick from; `word` is set once they pick. */ options?: string[] }

// Why image generation failed, when it failed: the daily free allocation is
// used up ('limit-reached'), or the provider is down ('ai-unavailable').
export type GenFailureKind = 'limit-reached' | 'ai-unavailable';

export type Phase = 'lobby' | 'discuss' | 'vote' | 'write' | 'generating' | 'guess' | 'reveal' | 'scores' | 'final';

export interface Player {
  id: string;
  name: string;
  avatar: number;
  score: number;
  online: boolean;
}

export interface RevealGuess {
  pid: string;
  target: string;
  correct: boolean;
  points: number;
}

export interface RevealData {
  imgId: string;
  ownerId: string;
  prompt: string;
  guesses: RevealGuess[];
  ownerPoints: number;
  fooled: number;
  sketch?: string;
}

// Sabotage Party result, published only once the vote resolves: whose
// image the AI secretly recreated, the prompt it actually used, and how
// the Among Us-style vote went (voter id -> accused player id).
export interface SabotageResult {
  owner: string;
  prompt: string;
  aiPrompt: string;
  twist: string;
  caught: boolean;
  accused: string | null;
  votes: Record<string, string>;
}

// Copy the Picture result, published once the vote resolves: the
// secret target prompt, every player's copy with the prompt they
// wrote and the votes it earned, and the winning player (null on a
// tie for first place).
export interface CopyResult {
  targetPrompt: string;
  winner: string | null;
  entries: { imageId: string; owner: string; prompt: string; votes: number }[];
  votes: Record<string, string>;
}

export interface GameState {
  discussion: { id: string; player: string; text: string }[];
  mode: GameMode;
  /** True when this game is The Impostor played with written clues and no
      AI pictures — picked by the host in the lobby, or switched to when
      the daily AI image limit runs out mid-game. */
  textOnly: boolean;
  /** Text-only Impostor only: each player's written clue, by player id.
      Published from the discussion onward; empty in every other mode. */
  descriptions: Record<string, string>;
  /** Host's next-game mode pick made on the winner screen; null = same as mode. */
  nextMode: GameMode | null;
  gameId: string;
  sabotageResult: SabotageResult | null;
  choices: string[];
  imageOwners: Record<string, string>;
  impostorResult: { impostors: string[]; word: string; otherWord: string; caught: boolean; eliminated: string | null; votes: Record<string, string> } | null;
  /** How many impostors this round has (1, or 2 when the room has 6+ players).
      The count is public — the identities stay secret until the reveal. */
  impostorCount: number;
  copyResult: CopyResult | null;
  // Copy the Picture only, and only while the vote is open: who has
  // picked which copy (voter id -> owner id), shown live on the
  // pictures. Other modes keep their votes secret until the reveal,
  // so this stays empty for them.
  copyVotes: Record<string, string>;
  /** Image id of the Copy the Picture target, while it is on screen. */
  targetImage: string;
  /** Guest Star only: the category key the host picked in the lobby. */
  guestCategory: string;
  /** Guest Star guess phase only: the answer as a dash pattern — one
      slot per letter, spaces kept, hint letters filled in as they are
      revealed. Empty in every other phase/mode. */
  guestPattern: string;
  /** Guest Star guess phase only: the room's wrong text guesses for
      the picture on screen, in the order they were made. */
  guestMisses: { player: string; text: string }[];
  code: string;
  hostId: string;
  phase: Phase;
  round: number;
  totalRounds: number;
  players: Player[];
  challenge: string;
  endsIn: number;
  duration: number;
  submitted: string[];
  gallery: string[];
  creators: string[];
  current: number;
  guessed: string[];
  reveal: RevealData | null;
  roundDelta: Record<string, number>;
  genDone: number;
  genTotal: number;
  genError: string;
  genErrorKind: '' | GenFailureKind;
  rev: number;
}
