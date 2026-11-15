'use client';

import type { GameApi } from '@/lib/useGame';
import { clearDraftsForRoom, bumpGameEpoch } from '@/lib/useRoomDraft';
import { Avatar, Button, Confetti, Leaderboard, Dots } from './ui';

export default function Final({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const top = Math.max(...s.players.map((p) => p.score));
  const winners = s.players.filter((p) => p.score === top);
  const tie = winners.length > 1;
  const winnerNames = winners.map((w) => w.name);
  const winnersLabel =
    winnerNames.length <= 2
      ? winnerNames.join(' & ')
      : `${winnerNames.slice(0, -1).join(', ')} & ${winnerNames[winnerNames.length - 1]}`;
  const playAgain = () => {
    // Fresh game, fresh drafts: stale prompts/guesses from this game must not
    // leak into the next one in the same room code.
    clearDraftsForRoom(s.code);
    bumpGameEpoch(s.code);
    g.playAgain();
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center gap-6 px-4 py-6">
      <Confetti />
      {s.round < s.totalRounds && <p className="chunk p-3 font-bold">Party ended early: fewer than two players are connected. Invite your friends back for another game.</p>}

      <section className="flex flex-col items-center gap-3 pt-10 text-center">
        <div className="flex flex-wrap items-end justify-center gap-4">
          {winners.map((w) => (
            <div key={w.id} className="relative">
              <span className="absolute -top-14 left-1/2 -translate-x-1/2 animate-crown text-7xl" aria-hidden>
                👑
              </span>
              <Avatar index={w.avatar} size={tie ? 100 : 148} ring />
            </div>
          ))}
        </div>
        <p className="mt-4 text-lg font-extrabold">{tie ? 'It\'s a tie' : 'Winner'}</p>
        <h1 className="font-display text-[clamp(2.6rem,11vw,4.6rem)] leading-[.95]">
          {winnersLabel}
        </h1>
        <p className="chunk rounded-full px-5 py-1.5 font-display text-2xl shadow-chunk-sm">{top} points</p>
      </section>

      <Leaderboard players={s.players} animate={false} meId={g.meId} />

      <div className="mt-auto flex w-full flex-col items-center gap-3 pb-3">
        {g.isHost ? (
          <Button tone="mint" onClick={playAgain} className="w-full max-w-sm">
            Play again
          </Button>
        ) : (
          <p className="flex items-center gap-3 text-base font-extrabold">
            Waiting for the host to start another game <Dots />
          </p>
        )}

      </div>
    </div>
  );
}
