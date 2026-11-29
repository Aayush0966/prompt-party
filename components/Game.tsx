'use client';

import { useGame } from '@/lib/useGame';
import Draw from './Draw';
import Sabotage from './Sabotage';
import Impostor from './Impostor';
import JoinInvite from './JoinInvite';
import RoomNav from './RoomNav';
import Home from './Home';
import Lobby from './Lobby';
import Copy from './Copy';
import Write from './Write';
import Generating from './Generating';
import Guess from './Guess';
import GuestGuess, { GuestReveal } from './Guest';
import Reveal from './Reveal';
import Scores from './Scores';
import Final from './Final';
import { Button } from './ui';

// Each phase has its own backdrop so players know where they are at a
// glance. The colours live in app/globals.css (--phase-*) so a theme can
// re-map them.
const PHASES = ['home', 'lobby', 'write', 'sabotage', 'discuss', 'vote', 'generating', 'guess', 'reveal', 'scores', 'final', 'closed'];
const BG: Record<string, string> = Object.fromEntries(PHASES.map((p) => [p, `var(--phase-${p})`]));

export default function Game() {
  const g = useGame();
  const s = g.view?.state;
  const key = g.restoring ? 'home' : g.closed ? 'closed' : s ? s.phase : 'home';

  let screen;
  if (g.restoring) {
    screen = <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 px-5 text-center"><span className="animate-wiggle text-6xl" aria-hidden>🎉</span><h1 className="font-display text-4xl">Getting your party ready…</h1><p className="font-bold">Rejoining your room if you have a game in progress.</p></div>;
  } else if (g.closed) {
    screen = (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-5 text-center">
        <span className="text-7xl" aria-hidden>
          👋
        </span>
        <h1 className="font-display text-5xl leading-none">The host left</h1>
        <p className="text-lg font-bold">The room closes when the host leaves. Start a new one to keep playing.</p>
        <Button tone="sun" onClick={() => g.leave()}>
          Back to start
        </Button>
      </div>
    );
  } else if (!s) screen = g.inviteCode ? <JoinInvite g={g} /> : <Home g={g} />;
  else if (s.phase === 'lobby') screen = <Lobby g={g} />;
  else if (s.mode === 'copy' && (s.phase === 'write' || s.phase === 'vote' || s.phase === 'reveal')) screen = <Copy g={g} />;
  else if (s.phase === 'write') screen = s.mode === 'draw' || s.mode === 'guest' ? <Draw g={g} /> : <Write g={g} />;
  else if (s.mode === 'sabotage' && (s.phase === 'discuss' || s.phase === 'vote' || s.phase === 'reveal')) screen = <Sabotage g={g} />;
  else if (s.phase === 'discuss' || s.phase === 'vote' || (s.phase === 'reveal' && s.mode === 'impostor')) screen = <Impostor g={g} />;
  else if (s.phase === 'generating') screen = <Generating g={g} />;
  else if (s.phase === 'guess') screen = s.mode === 'guest' ? <GuestGuess g={g} /> : <Guess g={g} />;
  else if (s.phase === 'reveal' && s.mode === 'guest') screen = <GuestReveal g={g} />;
  else if (s.phase === 'reveal') screen = <Reveal g={g} />;
  else if (s.phase === 'scores') screen = <Scores g={g} />;
  else screen = <Final g={g} />;

  const screenKey = s ? `${key}-${s.round}-${s.current}` : key;

  return (
    <main
      className="relative h-[100dvh] overflow-hidden transition-colors duration-700"
      style={{ backgroundColor: BG[key] }}
    >
      <div className="dots pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative z-10 flex h-full min-h-0 flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        {s && !g.restoring && !g.closed && <RoomNav g={g} />}
        <div key={screenKey} className="flex min-h-0 flex-1 animate-rise flex-col overflow-hidden">
          {g.reconnecting && <p className="chunk mx-auto mt-3 max-w-lg px-4 py-3 text-center text-sm font-bold" role="status">The host is reconnecting. Hang tight — your room and scores are saved.</p>}
          {screen}
        </div>
      </div>
    </main>
  );
}
