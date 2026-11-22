'use client';

import type { GameApi } from '@/lib/useGame';
import type { GameMode } from '@/lib/types';
import { MODES } from '@/lib/modes';
import { Button, Dots, Leaderboard } from './ui';

const MODE_KEYS = Object.keys(MODES) as GameMode[];

export default function Scores({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const last = s.round >= s.totalRounds;
  // Big rooms get a wider board in two columns so the screen's sides
  // are used; small rooms keep the centred single column, which a
  // 2-4 player board fills naturally.
  const twoCol = s.players.length >= 5;
  return (
    <div className={`mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 ${twoCol ? 'lg:max-w-4xl' : ''}`}>
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl leading-none">Round {s.round} results</h1>
          <p className="mt-1 text-base font-bold">{last ? 'Final scores are next.' : `${s.totalRounds - s.round} to go.`}</p>
        </div>
      </header>

      {/* Centred single column: a leaderboard is a podium moment, and a
          side column of controls floating in empty space looked broken.
          The board area is height-bounded and scrolls internally only
          when a full 8-player board cannot fit the viewport. */}
      <div className="no-scrollbar flex min-h-0 w-full flex-1 justify-center overflow-y-auto">
        <Leaderboard players={s.players} delta={s.roundDelta} meId={g.meId} columns={twoCol ? 2 : 1} />
      </div>

      {g.isHost ? (
        <div className="flex flex-col items-center gap-3 pb-2">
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
        <p className="flex items-center justify-center gap-3 pb-2 text-center text-base font-extrabold">Waiting for the host <Dots /></p>
      )}
    </div>
  );
}
