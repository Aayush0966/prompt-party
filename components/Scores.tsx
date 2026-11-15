'use client';

import type { GameApi } from '@/lib/useGame';
import { Button, Leaderboard, TimerRing } from './ui';

export default function Scores({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const last = s.round >= s.totalRounds;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-5">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl leading-none">Round {s.round} results</h1>
          <p className="mt-1 text-base font-bold">{last ? 'Final scores are next.' : `${s.totalRounds - s.round} to go.`}</p>
        </div>
        <TimerRing deadline={g.view!.deadline} duration={s.duration} size={72} />
      </header>

      <Leaderboard players={s.players} delta={s.roundDelta} meId={g.meId} />

      {g.isHost ? (
        <div className="mt-auto flex justify-center pb-2">
          <Button small tone="white" onClick={g.skip}>
            {last ? 'See the winner' : 'Next round'}
          </Button>
        </div>
      ) : (
        <p className="mt-auto pb-2 text-center text-base font-extrabold">Waiting for the host…</p>
      )}
    </div>
  );
}
