'use client';

import { useEffect, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button } from './ui';

const LINES = [
  'Mixing the paint',
  'Reading every prompt very seriously',
  'Counting the fingers',
  'Asking the AI to stay on topic',
  'Drying the canvases',
];

export default function Generating({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const [line, setLine] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setLine((l) => (l + 1) % LINES.length), 2200);
    return () => clearInterval(t);
  }, []);
  const pct = s.genTotal ? Math.round((s.genDone / s.genTotal) * 100) : 0;
  const limitReached = s.genErrorKind === 'limit-reached';

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col items-center justify-center gap-6 no-scrollbar overflow-y-auto px-5 py-4 text-center">
      <div className="relative h-36 w-36" aria-hidden>
        <div className="absolute inset-0 animate-spinner">
          {['bg-sun', 'bg-sky', 'bg-mint', 'bg-white'].map((c, i) => (
            <span
              key={c}
              className={`absolute h-14 w-14 rounded-full border-[3px] border-ink ${c}`}
              style={{ left: i % 2 ? 'auto' : 0, right: i % 2 ? 0 : 'auto', top: i < 2 ? 0 : 'auto', bottom: i < 2 ? 'auto' : 0 }}
            />
          ))}
        </div>
        <span className="absolute inset-0 flex items-center justify-center text-6xl">{s.genError ? '⚠️' : '🎨'}</span>
      </div>

      <h1 className="font-display text-5xl leading-none">{s.genError ? (limitReached ? 'Daily limit reached' : 'AI unavailable') : 'The AI is painting'}</h1>

      <div className="w-full">
        <div
          className="h-9 w-full overflow-hidden rounded-full border-[3px] border-ink bg-white shadow-chunk-sm"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full rounded-full border-r-[3px] border-ink bg-sun transition-[width] duration-500" style={{ width: `${Math.max(pct, 6)}%` }} />
        </div>
        <p className="mt-3 text-lg font-extrabold">
          {s.genDone} of {s.genTotal} done
        </p>
        {!s.genError && (
          <p key={line} className="mt-1 animate-rise text-base font-semibold">
            {LINES[line]}
          </p>
        )}
      </div>

      <ul className="flex flex-wrap justify-center gap-3" aria-hidden>
        {s.players.map((p, i) => (
          <li key={p.id} className="animate-floaty" style={{ animationDelay: `${i * 0.25}s` }}>
            <Avatar index={p.avatar} size={48} />
          </li>
        ))}
      </ul>

      {s.genError && (
        <div className="chunk flex max-w-md flex-col gap-3 border-tomato bg-white p-4 text-left shadow-chunk-sm" role="alert">
          <p className="text-sm font-extrabold uppercase tracking-wider text-tomato">Image generation failed</p>
          <p className="text-sm font-bold">{s.genError}</p>
          {limitReached && (
            <p className="text-sm font-bold">
              The pictures run on a free daily limit, and today&apos;s is used up. It comes back tomorrow around 5:45 AM (midnight UTC) — no pictures until then, for anyone. Nothing is broken, and no fake pictures are shown instead.
            </p>
          )}
          {g.isHost ? (
            <div className="flex flex-col gap-2">
              {limitReached && (
                <Button small tone="mint" onClick={g.switchToTextImpostor}>
                  Keep playing: The Impostor, words only →
                </Button>
              )}
              <Button small tone="sun" onClick={g.retryGeneration}>
                Retry
              </Button>
            </div>
          ) : (
            <p className="text-xs font-bold text-ink/70">
              {limitReached
                ? 'Waiting for the host — they can switch the room to The Impostor with words only, or retry.'
                : 'Waiting for the host to retry…'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
