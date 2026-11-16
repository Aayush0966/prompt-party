export type GameMode = 'classic' | 'sabotage' | 'draw' | 'impostor';
export interface PrivateRound { round: number; word?: string; prompts?: { owner: string; prompt: string }[] }

// Why image generation failed, when it failed: the daily free allocation is
// used up ('limit-reached'), or the provider is down ('ai-unavailable').
export type GenFailureKind = 'limit-reached' | 'ai-unavailable';

export type Phase = 'lobby' | 'sabotage' | 'discuss' | 'vote' | 'write' | 'generating' | 'guess' | 'reveal' | 'scores' | 'final';

export type AlbumStepKind = 'prompt' | 'image' | 'description';

export interface AlbumStep {
  kind: AlbumStepKind;
  playerId: string;
  text?: string;
  image?: string;
}

export interface Album {
  id: string;
  originId: string;
  steps: AlbumStep[];
  touchedBy: string[];
  done: boolean;
}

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
  originalOwner?: string;
  twist?: string;
  sketch?: string;
}

export interface GameState {
  discussion: { id: string; player: string; text: string }[];
  mode: GameMode;
  gameId: string;
  activeEntry: { owner: string; prompt: string; twist: string } | null;
  choices: string[];
  imageOwners: Record<string, string>;
  impostorResult: { impostor: string; word: string; otherWord: string; caught: boolean; eliminated: string | null; votes: Record<string, string> } | null;
  albums: Album[];
  heldAlbums: Record<string, string>;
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
