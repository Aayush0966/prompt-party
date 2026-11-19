'use client';

import type { GameApi } from '@/lib/useGame';
import { clearDraftsForRoom, bumpGameEpoch } from '@/lib/useRoomDraft';
import ModeSelect from './ModeSelect';
import { Avatar, Button, Confetti, Leaderboard, Dots } from './ui';

export default function Final({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const isClassic = s.mode === 'classic';
  const top = Math.max(...s.players.map((p) => p.score));
  const winners = s.players.filter((p) => p.score === top);
  const tie = winners.length > 1;
  const winnerNames = winners.map((w) => w.name);
  const winnersLabel =
    winnerNames.length <= 2
      ? winnerNames.join(' & ')
      : `${winnerNames.slice(0, -1).join(', ')} & ${winnerNames[winnerNames.length - 1]}`;

  const playAgain = () => {
    clearDraftsForRoom(s.code);
    bumpGameEpoch(s.code);
    g.playAgain();
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col items-center gap-4 overflow-y-auto px-4 py-4">
      <Confetti />
      {s.round < s.totalRounds && (
        <p className="chunk p-3 font-bold">
          {isClassic
            ? 'Party ended early: not enough players stayed connected to finish the chain.'
            : 'Party ended early: fewer than two players are connected. Invite your friends back for another game.'}
        </p>
      )}

      {isClassic ? (
        <>
          <section className="flex shrink-0 flex-col items-center gap-3 pt-6 text-center">
            <span className="text-6xl" aria-hidden>📞</span>
            <h1 className="font-display text-[clamp(2.4rem,10vw,4.2rem)] leading-[.95]">What a chain!</h1>
            <p className="text-lg font-bold">All albums complete. Ready for another round?</p>
          </section>
          <ul className="flex flex-wrap justify-center gap-4">
            {s.players.map((p) => (
              <li key={p.id} className="chunk flex flex-col items-center gap-2 px-4 py-3">
                <Avatar index={p.avatar} size={64} />
                <span className="max-w-[7rem] truncate font-extrabold">{p.name}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <section className="flex shrink-0 flex-col items-center gap-2 pt-8 text-center">
            <div className="flex flex-wrap items-end justify-center gap-4">
              {winners.map((w) => (
                <div key={w.id} className="relative">
                  <span className="absolute -top-10 left-1/2 -translate-x-1/2 animate-crown text-6xl" aria-hidden>
                    👑
                  </span>
                  <Avatar index={w.avatar} size={tie ? 88 : 120} ring />
                </div>
              ))}
            </div>
            <p className="mt-2 text-lg font-extrabold">{tie ? "It's a tie" : 'Winner'}</p>
            <h1 className="font-display text-[clamp(2.4rem,9vw,3.8rem)] leading-[.95]">{winnersLabel}</h1>
            <p className="chunk rounded-full px-5 py-1 font-display text-xl shadow-chunk-sm">{top} points</p>
          </section>

          <Leaderboard players={s.players} animate={false} meId={g.meId} />
        </>
      )}

      <div className="mt-auto flex w-full shrink-0 flex-col items-center gap-3 pb-1">
        {/* The game is over, so the host can line up a different mode for
            the next game right here on the winner screen. Guests see the
            pick the host makes. */}
        <div className="w-full max-w-sm">
          <ModeSelect value={s.mode} onChange={g.isHost ? g.setMode : undefined} hideRules compact />
          {g.isHost && <p className="mt-2 text-center text-xs font-bold text-ink/65">Pick a different mode for the next game, then hit Play again.</p>}
        </div>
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
