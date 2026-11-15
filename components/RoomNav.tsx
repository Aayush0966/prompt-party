'use client';
import type { GameApi } from '@/lib/useGame';
import { Button } from './ui';

export default function RoomNav({ g }: { g: GameApi }) {
  const s = g.view!.state;
  return <nav aria-label="Room navigation" className="border-b-[3px] border-ink/15 bg-white/60">
    <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-2">
      <div className="min-w-0"><p className="text-xs font-extrabold uppercase tracking-wider">Room <span className="tracking-[.2em]">{s.code}</span></p><p className="text-xs font-semibold text-ink/70">{g.isHost ? 'Leaving closes the room for everyone.' : 'You can leave the party at any time.'}</p></div>
      <Button
        small
        tone="white"
        disabled={g.busy}
        onClick={() => {
          if (g.isHost && !window.confirm('Leaving closes the room for everyone. Are you sure you want to quit?')) return;
          void g.leave();
        }}
        className="shrink-0 !px-3 !text-base"
      >
        Quit to menu
      </Button>
    </div>
  </nav>;
}
