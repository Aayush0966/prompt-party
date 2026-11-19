'use client';

import { useEffect, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { cx } from '@/lib/util';
import ClassicReveal from './ClassicReveal';
import { Avatar, Button, MiniBoard, TimerRing } from './ui';

export default function Reveal({ g }: { g: GameApi }) {
  if (g.view!.state.mode === 'classic') return <ClassicReveal g={g} />;
  return <RoundReveal g={g} />;
}

function RoundReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const r = s.reveal;
  const [imgError, setImgError] = useState(false);
  useEffect(() => {
    setImgError(false);
  }, [r?.imgId]);
  if (!r) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 py-4 text-center">
        <div className="skeleton h-40 w-40 animate-shimmer rounded-2xl border-[3px] border-ink" aria-hidden />
        <h1 className="font-display text-3xl">The reveal isn’t ready yet…</h1>
        <p className="font-bold">Waiting for the host to show who fooled whom.</p>
      </div>
    );
  }
  const img = g.images[r.imgId];
  const owner = s.players.find((p) => p.id === r.ownerId);
  const byId = (id: string) => s.players.find((p) => p.id === id);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden py-3">
      <header className="flex items-center justify-between gap-3 px-4">
        <p className="font-display text-2xl leading-none">
          Picture {s.current + 1} of {s.gallery.length}
        </p>
        <TimerRing deadline={deadline} duration={s.duration} size={64} />
      </header>

      <MiniBoard players={s.players} meId={g.meId} />

      <div className="grid gap-4 px-4 sm:grid-cols-2 sm:items-start">
        <div className="chunk mx-auto w-[min(100%,36dvh)] -rotate-1 animate-pop p-2 sm:w-full">
          {img && !imgError ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={img}
              alt={`AI drawing, picture ${s.current + 1} of ${s.gallery.length}`}
              onError={() => setImgError(true)}
              className="aspect-square w-full rounded-2xl border-[3px] border-ink object-cover"
            />
          ) : (
            <div className="skeleton flex aspect-square w-full animate-shimmer items-center justify-center rounded-2xl border-[3px] border-ink text-center text-base font-bold">
              Picture arriving...
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="chunk flex animate-rise items-center gap-3 p-3" style={{ animationDelay: '200ms' }}>
            {owner && <Avatar index={owner.avatar} size={64} className="animate-pop" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ink/70">{s.mode === 'sabotage' ? 'Sabotaged by' : s.mode === 'draw' ? 'Drawn by' : 'Written by'}</p>
              <p className="truncate font-display text-3xl leading-tight">{owner?.name ?? 'Someone'}</p>
            </div>
            {r.ownerPoints > 0 && (
              <span className="rounded-full border-[3px] border-ink bg-mint px-3 py-1 text-lg font-extrabold">+{r.ownerPoints}</span>
            )}
          </div>
          <p className="animate-rise text-center text-base font-extrabold" style={{ animationDelay: '300ms' }}>
            {s.mode === 'classic' ? (r.fooled === 0 ? 'Nobody was fooled.' : r.fooled === 1 ? 'Fooled 1 player.' : `Fooled ${r.fooled} players.`) : r.ownerPoints ? `+${r.ownerPoints}: nobody guessed it!` : 'Spotted! Correct guesses scored points.'}
          </p>
          <blockquote
            className="chunk animate-rise bg-white px-4 py-4 text-xl font-bold leading-snug"
            style={{ animationDelay: '400ms' }}
          >
            &ldquo;{r.prompt}&rdquo;
            {r.twist && <span className="mt-2 block text-base">Original by {byId(r.originalOwner || '')?.name ?? 'Someone'}. Twist: {r.twist}</span>}
            {r.sketch && <img src={r.sketch} alt="Original rough sketch" className="mt-3 aspect-square w-full rounded-xl border-[3px] border-ink" />}
          </blockquote>
        </div>
      </div>

      <ul className="grid gap-2 px-4 sm:grid-cols-2">
        {r.guesses.map((gu, i) => {
          const p = byId(gu.pid);
          const t = gu.target ? byId(gu.target) : null;
          if (!p) return null;
          return (
            <li
              key={gu.pid}
              className={cx(
                'chunk flex animate-rise items-center gap-3 rounded-2xl p-2 pr-3 shadow-chunk-sm',
                gu.correct ? 'bg-mint/40' : 'bg-white',
              )}
              style={{ animationDelay: `${600 + i * 140}ms` }}
            >
              <Avatar index={p.avatar} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-extrabold">{p.name}</p>
                <p className="truncate text-sm font-semibold text-ink/75">{s.mode === 'draw' && gu.target ? `guessed ${gu.target}` : t ? `guessed ${t.name}` : 'did not guess'}</p>
              </div>
              <span
                className={cx(
                  'rounded-full border-[3px] border-ink px-2.5 py-0.5 text-base font-extrabold',
                  gu.correct ? 'bg-mint' : 'bg-white text-ink/60',
                )}
              >
                {gu.correct ? `+${gu.points}` : gu.target ? 'Miss' : 'Skip'}
              </span>
            </li>
          );
        })}
      </ul>

      {g.isHost ? (
        <div className="mt-auto flex justify-center px-4 pb-4 pt-2">
          <Button small tone="white" onClick={g.skip}>
            Next picture
          </Button>
        </div>
      ) : (
        <p className="mt-auto px-4 pb-4 pt-2 text-center text-base font-extrabold">Waiting for the host…</p>
      )}
    </div>
  );
}
