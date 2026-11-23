'use client';

import { useEffect, useRef, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { cx } from '@/lib/util';
import { guestCategory } from '@/lib/guest';
import { Avatar, Button, Dots, MiniBoard, TimerRing } from './ui';

// The dash pattern for the answer on screen: one tile per letter,
// spaces become gaps, revealed hint letters sit in their real slot.
function DashPattern({ pattern }: { pattern: string }) {
  if (!pattern) return null;
  return (
    <div className="flex flex-wrap items-end justify-center gap-1 px-2" role="img" aria-label={`The answer has ${pattern.replace(/ /g, '').length} letters`}>
      {[...pattern].map((ch, i) =>
        ch === ' ' ? (
          <span key={i} className="w-3 sm:w-5" aria-hidden />
        ) : (
          <span
            key={i}
            className={cx(
              'flex h-9 w-6 items-center justify-center rounded-lg border-[3px] border-ink font-display text-xl min-[420px]:h-10 min-[420px]:w-7 min-[420px]:text-2xl sm:h-12 sm:w-9 sm:text-3xl',
              ch === '_' ? 'bg-white text-ink/30' : 'animate-pop bg-sun',
            )}
          >
            {ch === '_' ? '_' : ch}
          </span>
        ),
      )}
    </div>
  );
}

function MissFeed({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const listRef = useRef<HTMLUListElement>(null);
  const count = s.guestMisses.length;
  // Chat behaviour: misses read top-to-bottom in arrival order and
  // the feed pins itself to the newest guess at the bottom whenever
  // one lands — no row is ever left half-clipped at the top.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);
  if (!count) return null;
  const byId = (id: string) => s.players.find((p) => p.id === id);
  return (
    <ul ref={listRef} className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 [overflow-anchor:none]" aria-label="Wrong guesses">
      {s.guestMisses.map((m, i) => (
        <li key={`${m.player}-${i}`} className="chunk flex shrink-0 items-center gap-2 px-2.5 py-1 text-sm shadow-chunk-sm">
          <Avatar index={byId(m.player)?.avatar ?? 0} size={22} />
          <span className="font-extrabold">{byId(m.player)?.name ?? 'Someone'}</span>
          <span className="min-w-0 flex-1 truncate font-semibold text-ink/70">&ldquo;{m.text}&rdquo;</span>
          <span aria-hidden>✗</span>
        </li>
      ))}
    </ul>
  );
}

export default function GuestGuess({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const gid = s.gallery[s.current];
  const img = gid ? g.images[gid] : undefined;
  const isMine = gid ? g.mine.includes(gid) : false;
  const alreadyGuessed = s.guessed.includes(g.meId);
  const [text, setText] = useState('');
  const [imgError, setImgError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setImgError(false);
    setText('');
  }, [gid]);

  if (!gid) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 py-4 text-center">
        <span className="text-5xl" aria-hidden>🌟</span>
        <h1 className="font-display text-3xl">Waiting for the next star…</h1>
        <p className="font-bold">The host is moving things along — hang tight.</p>
      </div>
    );
  }

  const locked = s.players.filter((p) => s.guessed.includes(p.id));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || isMine || alreadyGuessed) return;
    g.submitTextGuess(clean);
    setText('');
    inputRef.current?.focus();
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden py-3 lg:max-w-5xl">
      <header className="flex items-center justify-between gap-3 px-4">
        <div className="min-w-0">
          <p className="font-display text-2xl leading-none">
            Picture {s.current + 1} of {s.gallery.length}
          </p>
          <p className="mt-1 truncate text-sm font-bold text-ink/75">
            {guestCategory(s.guestCategory).icon} {s.challenge}
          </p>
        </div>
        <TimerRing deadline={deadline} duration={s.duration} size={76} />
      </header>

      <DashPattern pattern={s.guestPattern} />
      <p className="-mt-1 text-center text-xs font-bold text-ink/60">Letters appear as hints — first at 30 seconds, then every 5 seconds.</p>

      <MiniBoard players={s.players} meId={g.meId} />

      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto lg:flex-row lg:items-stretch lg:overflow-visible">
        <div className="px-4 lg:flex-1">
          <div className="chunk relative mx-auto w-[min(100%,34dvh)] rotate-1 p-2 lg:w-[min(100%,50dvh)]">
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

        <section className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 lg:flex-1">
          {isMine ? (
            <p className="chunk px-4 py-4 text-center text-lg font-extrabold">
              You drew this star. Stay quiet and watch them sweat!
            </p>
          ) : alreadyGuessed ? (
            <p className="chunk bg-mint/40 px-4 py-4 text-center text-lg font-extrabold" aria-live="polite">
              You got it! 🎉 Waiting for the others…
            </p>
          ) : (
            <form onSubmit={submit} className="flex gap-2">
              <label className="sr-only" htmlFor="guest-guess-input">Your guess</label>
              <input
                id="guest-guess-input"
                ref={inputRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={60}
                autoComplete="off"
                placeholder="Type your guess…"
                className="chunk min-w-0 flex-1 px-4 py-3 text-lg font-bold outline-none placeholder:text-ink/40 focus:ring-4 focus:ring-white"
              />
              <Button type="submit" tone="mint" disabled={!text.trim()}>
                Guess
              </Button>
            </form>
          )}
          {!isMine && !alreadyGuessed && (
            <p className="text-center text-sm font-bold text-ink/70">No multiple choice here — type it. Faster guesses score more.</p>
          )}
          {g.closeGuess && g.closeGuess.round === s.round && g.closeGuess.current === s.current && (
            <p key={g.closeGuess.key} className="chunk animate-pop bg-sun px-3 py-2 text-center font-extrabold" role="status">
              🔥 So close! “{g.closeGuess.text}” is nearly it — only you can see this. Keep going!
            </p>
          )}
          <MissFeed g={g} />
          {locked.length > 0 && (
            <ul className="flex flex-wrap justify-center gap-2" aria-label="Got it">
              {locked.map((p) => (
                <li key={p.id} className="animate-pop" aria-label={`${p.name} got it`}>
                  <Avatar index={p.avatar} size={34} />
                  <span className="sr-only">{p.name} got it</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export function GuestReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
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
        <p className="font-bold">Waiting for the host to name the star.</p>
      </div>
    );
  }
  const img = g.images[r.imgId];
  const owner = s.players.find((p) => p.id === r.ownerId);
  const byId = (id: string) => s.players.find((p) => p.id === id);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden py-3 lg:max-w-4xl">
      <header className="flex items-center justify-between gap-3 px-4">
        <p className="font-display text-2xl leading-none">
          Picture {s.current + 1} of {s.gallery.length}
        </p>
        <p className="text-sm font-bold text-ink/75">
          {guestCategory(s.guestCategory).icon} {guestCategory(s.guestCategory).name}
        </p>
      </header>

      <MiniBoard players={s.players} meId={g.meId} />

      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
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
            <div className="chunk animate-rise p-4 text-center" style={{ animationDelay: '150ms' }}>
              <p className="text-sm font-bold text-ink/70">The star was</p>
              <p className="font-display text-4xl leading-tight">{r.prompt}</p>
            </div>
            <div className="chunk flex animate-rise items-center gap-3 p-3" style={{ animationDelay: '250ms' }}>
              {owner && <Avatar index={owner.avatar} size={56} className="animate-pop" />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ink/70">Drawn by</p>
                <p className="truncate font-display text-2xl leading-tight">{owner?.name ?? 'Someone'}</p>
              </div>
              {r.ownerPoints > 0 && (
                <span className="rounded-full border-[3px] border-ink bg-mint px-3 py-1 text-lg font-extrabold">+{r.ownerPoints}</span>
              )}
            </div>
            <p className="animate-rise text-center text-base font-extrabold" style={{ animationDelay: '300ms' }}>
              {r.ownerPoints ? `+${r.ownerPoints}: nobody named the star!` : 'Named it! Correct guesses scored points.'}
            </p>
            {r.sketch && (
              <div className="chunk animate-rise p-2" style={{ animationDelay: '350ms' }}>
                <p className="pb-1 text-center text-sm font-bold text-ink/70">The original sketch</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.sketch} alt="Original rough sketch" className="mx-auto aspect-square w-[min(100%,22dvh)] rounded-xl border-[3px] border-ink" />
              </div>
            )}
          </div>
        </div>

        <ul className="grid gap-2 px-4 sm:grid-cols-2">
          {r.guesses.map((gu, i) => {
            const p = byId(gu.pid);
            if (!p) return null;
            return (
              <li
                key={gu.pid}
                className={cx('chunk flex animate-rise items-center gap-3 rounded-2xl p-2 pr-3 shadow-chunk-sm', gu.correct ? 'bg-mint/40' : 'bg-white')}
                style={{ animationDelay: `${500 + i * 140}ms` }}
              >
                <Avatar index={p.avatar} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-extrabold">{p.name}</p>
                  <p className="truncate text-sm font-semibold text-ink/75">{gu.correct ? 'named the star' : 'did not get it'}</p>
                </div>
                <span className={cx('rounded-full border-[3px] border-ink px-2.5 py-0.5 text-base font-extrabold', gu.correct ? 'bg-mint' : 'bg-white text-ink/60')}>
                  {gu.correct ? `+${gu.points}` : 'Miss'}
                </span>
              </li>
            );
          })}
        </ul>

        {s.guestMisses.length > 0 && (
          <div className="px-4">
            <p className="pb-1 text-sm font-bold text-ink/70">Wrong guesses along the way</p>
            <div className="flex flex-wrap gap-1.5">
              {s.guestMisses.map((m, i) => (
                <span key={i} className="chunk px-2 py-0.5 text-sm font-semibold shadow-chunk-sm">
                  {byId(m.player)?.name ?? 'Someone'}: &ldquo;{m.text}&rdquo;
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {g.isHost ? (
        <div className="flex justify-center px-4 pb-4 pt-2">
          <Button small tone="white" onClick={g.skip}>
            Next picture
          </Button>
        </div>
      ) : (
        <p className="flex items-center justify-center gap-3 px-4 pb-4 pt-2 text-center text-base font-extrabold">
          Waiting for the host <Dots />
        </p>
      )}
    </div>
  );
}
