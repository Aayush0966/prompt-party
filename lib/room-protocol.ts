import type { GameState, PrivateRound } from './types';

export interface Credentials {
  code: string;
  id: string;
  token: string;
}

export interface GuestAction {
  t: string;
  id: string;
  name?: string;
  text?: string;
  round?: number;
  imgId?: string;
  target?: string;
  at?: number;
  term?: string;
  image?: string;
}
export interface ActionRecord {
  n: number;
  key: string;
  action: GuestAction;
  clock?: { gameId: string; round: number; phase: string; current: number };
}
export type HostMessage =
  | { t: 'private'; to: string; data: PrivateRound }
  | { t: 'mine'; to: string; id: string }
  | { t: 'close'; to: string; text: string; round: number; current: number }
  | { t: 'reject'; to: string; reason: string };
export interface Snapshot {
  state: GameState | null;
  deadline: number;
  actions?: ActionRecord[];
  notes: HostMessage[];
}
