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
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col items-center gap-4 overflow-y-auto px-4 py-4 lg:max-w-6xl">
      <Confetti />
      {s.round < s.totalRounds && (
        <p className="chunk p-3 font-bold">
          {isClassic
            ? 'Party ended early: not enough players stayed connected to finish the chain.'
            : 'Party ended early: fewer than two players are connected. Invite your friends back for another game.'}
        </p>
      )}

      {/* Wide screens: celebration + board on the left, next-game controls
          in their own column — the screen fits without scrolling instead
          of stacking everything into one tall narrow column. Stacked in
          the same order on small screens; the root only scrolls when a
          viewport is genuinely too short for the content. */}
      <div className="flex w-full min-h-0 flex-1 flex-col items-center gap-4 lg:flex-row lg:items-stretch lg:gap-8">
        <div className="flex w-full min-w-0 flex-col items-center gap-4 lg:min-h-0 lg:flex-1">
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
              {/* pt-12 leaves room for the crowns, which sit 40px above the
                  avatars — with less padding they were clipped by the room
                  bar at the top of the screen. */}
              <section className="flex shrink-0 flex-col items-center gap-2 pt-12 text-center">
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

              {/* The board scrolls inside its own area only when a full
                  8-player board cannot fit beside the winner block —
                  the page itself never grows a scrollbar here. */}
              <div className="flex min-h-0 w-full flex-1 justify-center overflow-y-auto">
                <Leaderboard players={s.players} animate={false} meId={g.meId} columns={s.players.length >= 5 ? 2 : 1} />
              </div>
            </>
          )}
        </div>

        <div className="flex w-full flex-col items-center gap-3 lg:w-[380px] lg:shrink-0 lg:self-stretch">
          {/* The game is over, so the host can line up a different mode for
              the next game right here on the winner screen. Guests see the
              pick the host makes. */}
          <div className="w-full max-w-sm lg:max-w-none">
            <ModeSelect value={s.nextMode ?? s.mode} onChange={g.isHost ? g.setMode : undefined} hideRules compact />
            {g.isHost && <p className="mt-2 text-center text-xs font-bold text-ink/65">Pick a different mode for the next game, then hit Play again.</p>}
          </div>
          <div className="mt-auto flex w-full flex-col items-center pb-1">
            {g.isHost ? (
              <Button tone="mint" onClick={playAgain} className="w-full max-w-sm lg:max-w-none">
                Play again
              </Button>
            ) : (
              <p className="flex items-center gap-3 text-base font-extrabold">
                Waiting for the host to start another game <Dots />
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
