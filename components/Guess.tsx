'use client';

import { useEffect, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { cx } from '@/lib/util';
import { Avatar, Button, MiniBoard, TimerRing } from './ui';

export default function Guess({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const gid = s.gallery[s.current];
  const img = gid ? g.images[gid] : undefined;
  const isMine = gid ? g.mine.includes(gid) : false;
  const alreadyGuessed = s.guessed.includes(g.meId);
  const [pick, setPick] = useRoomDraft(`${s.code}_${s.round}_guess_${gid}`, s.gameId);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [gid]);

  const options = s.creators
    .filter((id) => id !== g.meId)
    .map((id) => s.players.find((p) => p.id === id))
    .filter(Boolean);
  const locked = s.players.filter((p) => s.guessed.includes(p.id));

  if (!gid) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 py-4 text-center">
        <span className="text-5xl" aria-hidden>
          🎨
        </span>
        <h1 className="font-display text-3xl">Waiting for the next picture…</h1>
        <p className="font-bold">The host is moving things along — hang tight.</p>
      </div>
    );
  }

  const choose = (id: string) => {
    if (pick || isMine || alreadyGuessed) return;
    setPick(id);
    g.submitGuess(gid, id);
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden py-3 lg:max-w-5xl">
      <header className="flex items-center justify-between gap-3 px-4">
        <div className="min-w-0">
          <p className="font-display text-2xl leading-none">
            Picture {s.current + 1} of {s.gallery.length}
          </p>
          <p className="mt-1 truncate text-sm font-bold text-ink/75">{s.challenge}</p>
        </div>
        <TimerRing deadline={deadline} duration={s.duration} size={76} />
      </header>

      <MiniBoard players={s.players} meId={g.meId} />

      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto lg:flex-row lg:items-start lg:overflow-visible">
      <div className="px-4 lg:flex-1">
        <div className="chunk relative mx-auto w-[min(100%,44dvh)] rotate-1 p-2 lg:w-[min(100%,56dvh)]">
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
          {isMine && (
            <span className="absolute -left-3 -top-3 -rotate-6 rounded-xl border-[3px] border-ink bg-sun px-3 py-1 font-display text-xl shadow-chunk-sm">
              Yours
            </span>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3 px-4 pb-4 lg:flex-1">
        {s.mode === 'draw' ? (
          <>
            <h2 className="text-center font-display text-3xl">What were they trying to draw?</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
              {s.choices.map((subject) => (
                <Button
                  key={subject}
                  tone={pick === subject ? 'sun' : 'white'}
                  disabled={isMine || !!pick || alreadyGuessed}
                  onClick={() => choose(subject)}
                  className={cx('disabled:opacity-100', pick === subject && 'scale-[1.04] ring-4 ring-white')}
                >
                  {subject}
                </Button>
              ))}
            </div>
            <p className="text-center text-base font-extrabold" aria-live="polite">
              {isMine
                ? 'You drew this one. Keep the subject secret while everyone chooses!'
                : pick || alreadyGuessed
                  ? 'Locked in. Waiting for the others.'
                  : 'Tap a subject to lock in your guess. Faster guesses score more.'}
            </p>
          </>
        ) : isMine ? (
          <p className="chunk px-4 py-4 text-center text-lg font-extrabold">
            {'You wrote this one. Stay quiet while everyone else guesses.'}
          </p>
        ) : (
          <>
            <h2 className="text-center font-display text-3xl">Who wrote this prompt?</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
              {options.map((p: any) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={pick === p.id}
                  disabled={!!pick}
                  onClick={() => choose(p.id)}
                  className={cx(
                    'btn !min-h-[64px] justify-start !gap-2 !px-3 !py-2 !text-lg',
                    pick === p.id ? 'scale-[1.04] bg-sun' : 'bg-white',
                    pick && pick !== p.id && 'opacity-50',
                  )}
                >
                  <Avatar index={p.avatar} size={40} />
                  <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
            <p className="text-center text-base font-extrabold" aria-live="polite">
              {pick ? 'Locked in. Waiting for the others.' : 'Tap a name to lock in your guess. Faster guesses score more.'}
            </p>
          </>
        )}
        {locked.length > 0 && (
          <ul className="flex flex-wrap justify-center gap-2" aria-label="Locked in">
            {locked.map((p) => (
              <li key={p.id} className="animate-pop" aria-label={`${p.name} locked in`}>
                <Avatar index={p.avatar} size={34} />
                <span className="sr-only">{p.name} locked in</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
    </div>
  );
}
