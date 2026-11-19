'use client';

import type { GameApi } from '@/lib/useGame';
import type { GameMode } from '@/lib/types';
import { MODES } from '@/lib/modes';
import { Button, Leaderboard, TimerRing } from './ui';

const MODE_KEYS = Object.keys(MODES) as GameMode[];

export default function Scores({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const last = s.round >= s.totalRounds;
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:max-w-5xl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl leading-none">Round {s.round} results</h1>
          <p className="mt-1 text-base font-bold">{last ? 'Final scores are next.' : `${s.totalRounds - s.round} to go.`}</p>
        </div>
        <TimerRing deadline={g.view!.deadline} duration={s.duration} size={72} />
      </header>

      {/* Wide screens: board on the left, round controls in their own
          column pinned to the bottom — no internal page scroll. The
          board area itself scrolls only if a full 8-player board cannot
          fit the viewport height. Stacked on small screens. */}
      <div className="flex min-h-0 w-full flex-1 flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-8">
        <div className="flex min-h-0 w-full justify-center overflow-y-auto lg:flex-1">
          <Leaderboard players={s.players} delta={s.roundDelta} meId={g.meId} />
        </div>

        {g.isHost ? (
          <div className="flex flex-col items-center gap-3 pb-2 lg:w-[300px] lg:shrink-0 lg:justify-end">
            <Button small tone="white" onClick={g.skip}>
              {last ? 'See the winner' : 'Next round'}
            </Button>
            {/* The round is finished, so the host may bail out of this game
                and switch mode here: picking a different mode ends this
                game and returns everyone to the lobby with it selected. */}
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-ink/65">Switch mode (ends this game)</p>
              <div className="flex flex-wrap justify-center gap-2">
                {MODE_KEYS.filter((mode) => mode !== s.mode).map((mode) => (
                  <Button key={mode} small tone="white" onClick={() => g.setMode(mode)}>
                    {MODES[mode].icon} {MODES[mode].name}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <p className="pb-2 text-center text-base font-extrabold lg:flex lg:w-[300px] lg:shrink-0 lg:items-end lg:justify-center">Waiting for the host…</p>
        )}
      </div>
    </div>
  );
}
