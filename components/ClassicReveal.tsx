'use client';

import { useEffect, useRef, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { cx } from '@/lib/util';
import { Avatar, Button, Dots } from './ui';

const STEP_REVEAL_MS = 2200;

export default function ClassicReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const albums = (s.albums ?? []).filter((a) => a.steps.length > 0);
  const byId = (id: string) => s.players.find((p) => p.id === id);

  const [albumIdx, setAlbumIdx] = useState(() => Math.min(Math.max(0, s.current || 0), Math.max(0, albums.length - 1)));
  const [visibleCount, setVisibleCount] = useState(1);
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});
  const lastStepRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    const nextIdx = Math.min(Math.max(0, s.current || 0), Math.max(0, albums.length - 1));
    setAlbumIdx(nextIdx);
    setVisibleCount(1);
  }, [s.current, albums.length]);

  const safeIdx = Math.min(Math.max(0, albumIdx), Math.max(0, albums.length - 1));
  const album = albums[safeIdx];
  const totalSteps = album?.steps.length ?? 0;
  const allStepsVisible = totalSteps === 0 || visibleCount >= totalSteps;

  useEffect(() => {
    if (!album || visibleCount >= album.steps.length) return;
    const timer = setTimeout(() => {
      setVisibleCount((prev) => Math.min(album.steps.length, prev + 1));
    }, STEP_REVEAL_MS);
    return () => clearTimeout(timer);
  }, [album, visibleCount]);

  useEffect(() => {
    if (visibleCount <= 1) return;
    lastStepRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [visibleCount, safeIdx]);

  if (albums.length === 0 || !album) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-5 px-4 py-8 text-center">
        <span className="text-6xl" aria-hidden>📞</span>
        <h1 className="font-display text-4xl">The Chain Reveal</h1>
        <p className="chunk p-6 text-lg font-bold">No albums were completed this game.</p>
        {g.isHost && (
          <Button tone="mint" onClick={g.skip}>
            Finish game →
          </Button>
        )}
      </div>
    );
  }

  const origin = byId(album.originId);
  const visibleSteps = album.steps.slice(0, visibleCount);
  const hasPrevAlbum = safeIdx > 0;
  const hasNextAlbum = safeIdx + 1 < albums.length;

  const selectAlbum = (idx: number) => {
    setAlbumIdx(idx);
    setVisibleCount(1);
  };

  const handleNextAlbum = () => {
    if (!hasNextAlbum) return;
    if (g.isHost && safeIdx === s.current) {
      g.skip();
    } else {
      selectAlbum(safeIdx + 1);
    }
  };

  const handlePrevAlbum = () => {
    if (!hasPrevAlbum) return;
    selectAlbum(safeIdx - 1);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border-[3px] border-ink bg-white px-3.5 py-1 text-xs font-extrabold uppercase tracking-widest shadow-chunk-sm">
            📞 The Chain Reveal · Album {safeIdx + 1} of {albums.length}
          </span>
          <h1
            className="mt-2 font-display text-[clamp(2.2rem,7vw,3.5rem)] leading-none text-white"
            style={{ WebkitTextStroke: '5px #17141F', paintOrder: 'stroke fill', textShadow: '0 4px 0 #17141F' }}
          >
            {origin?.name ?? 'Player'}&rsquo;s Chain
          </h1>
        </div>

        <nav aria-label="Albums" className="flex flex-wrap items-center gap-2">
          {albums.map((a, idx) => {
            const p = byId(a.originId);
            const active = idx === safeIdx;
            const visited = idx < safeIdx;
            return (
              <button
                key={a.id}
                type="button"
                aria-label={`Album ${idx + 1}: ${p?.name ?? 'Player'}`}
                aria-current={active ? 'step' : undefined}
                onClick={() => selectAlbum(idx)}
                className={cx(
                  'flex items-center gap-2 rounded-full border-[3px] border-ink px-3 py-1.5 text-sm font-extrabold transition-transform active:translate-y-0.5',
                  active ? 'scale-105 bg-sun shadow-chunk-sm' : visited ? 'bg-mint' : 'bg-white hover:bg-sun/30',
                )}
              >
                {p && <Avatar index={p.avatar} size={26} />}
                <span className="font-display text-base">#{idx + 1}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <section
        key={album.id}
        className="flex flex-1 flex-col gap-4"
        aria-label={`${origin?.name ?? 'Player'}'s album`}
      >
        <div className="chunk -rotate-1 flex flex-wrap items-center justify-between gap-3 bg-sun px-4 py-3 shadow-chunk-sm sm:px-5">
          <div className="flex items-center gap-3">
            {origin && <Avatar index={origin.avatar} size={52} ring className="animate-pop" />}
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-ink/75">Album Originator</p>
              <p className="font-display text-2xl leading-tight sm:text-3xl">{origin?.name ?? 'Someone'}&rsquo;s album</p>
            </div>
          </div>
          <span className="rounded-full border-[3px] border-ink bg-white px-3.5 py-1 font-display text-lg shadow-chunk-sm">
            {visibleCount} / {totalSteps} steps
          </span>
        </div>

        <ol className="flex flex-col items-stretch gap-2 py-2">
          {visibleSteps.map((step, idx) => {
            const author = byId(step.playerId);
            const isLastVisible = idx === visibleSteps.length - 1;
            const imageOrder = Math.floor((idx + 1) / 2);

            if (step.kind === 'image') {
              const imgId = step.image ?? '';
              const src = imgId ? g.images[imgId] : undefined;
              const failed = Boolean(imgId && failedImgs[imgId]);
              return (
                <li
                  key={`${album.id}-step-${idx}`}
                  ref={isLastVisible ? lastStepRef : undefined}
                  className="flex animate-pop flex-col items-center"
                >
                  {idx > 0 && (
                    <div className="my-1 flex flex-col items-center" aria-hidden>
                      <div className="h-3 w-[3px] bg-ink" />
                      <span className="flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-ink bg-bubblegum font-display text-base text-white shadow-chunk-sm">
                        🎨
                      </span>
                      <div className="h-3 w-[3px] bg-ink" />
                    </div>
                  )}

                  <div
                    className={cx(
                      'chunk relative mx-auto w-[min(100%,42dvh)] p-3',
                      imageOrder % 2 === 1 ? 'rotate-1' : '-rotate-1',
                    )}
                  >
                    <span className="absolute -left-3 -top-3 -rotate-6 rounded-xl border-[3px] border-ink bg-bubblegum px-3 py-1 font-display text-base text-white shadow-chunk-sm">
                      AI Image #{imageOrder}
                    </span>

                    {src && !failed ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={src}
                        alt={`AI image from ${author?.name ?? 'player'}`}
                        onError={() => setFailedImgs((prev) => ({ ...prev, [imgId]: true }))}
                        className="aspect-square w-full rounded-2xl border-[3px] border-ink object-cover"
                      />
                    ) : (
                      <div className="skeleton flex aspect-square w-full animate-shimmer items-center justify-center rounded-2xl border-[3px] border-ink text-center text-base font-bold">
                        Picture arriving...
                      </div>
                    )}

                    <div className="mt-2.5 flex items-center justify-center gap-2 rounded-xl border-2 border-ink bg-sun/25 px-3 py-1.5 text-xs font-extrabold">
                      {author && <Avatar index={author.avatar} size={22} />}
                      <span className="truncate">
                        Painted from {author?.name ?? 'Someone'}&rsquo;s {idx === 1 ? 'starting prompt' : 'description'}
                      </span>
                    </div>
                  </div>
                </li>
              );
            }

            const isPrompt = step.kind === 'prompt';
            return (
              <li
                key={`${album.id}-step-${idx}`}
                ref={isLastVisible ? lastStepRef : undefined}
                className="flex animate-rise flex-col items-center"
              >
                {idx > 0 && (
                  <div className="my-1 flex flex-col items-center" aria-hidden>
                    <div className="h-3 w-[3px] bg-ink" />
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-ink bg-mint font-display text-base shadow-chunk-sm">
                      👀
                    </span>
                    <div className="h-3 w-[3px] bg-ink" />
                  </div>
                )}

                <div
                  className={cx(
                    'chunk relative w-full p-4 sm:p-5',
                    isPrompt ? '-rotate-1 bg-white' : 'rotate-1 bg-white',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    {author && <Avatar index={author.avatar} size={46} className="animate-pop" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-ink/65">
                        {isPrompt ? 'Started the chain' : 'Saw the picture & wrote'}
                      </p>
                      <p className="truncate font-display text-2xl leading-tight">{author?.name ?? 'Someone'}</p>
                    </div>
                    <span
                      className={cx(
                        'rounded-full border-[3px] border-ink px-3 py-1 text-xs font-extrabold uppercase tracking-wider shadow-chunk-sm',
                        isPrompt ? 'bg-sun' : 'bg-mint',
                      )}
                    >
                      {isPrompt ? 'Prompt' : 'Description'}
                    </span>
                  </div>

                  <blockquote
                    className={cx(
                      'mt-3 rounded-2xl border-[3px] border-ink px-4 py-3.5 text-xl font-extrabold leading-snug',
                      isPrompt ? 'bg-sun/25' : 'bg-mint/25',
                    )}
                  >
                    &ldquo;{step.text}&rdquo;
                  </blockquote>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <footer className="chunk sticky bottom-3 z-20 mt-auto flex flex-wrap items-center justify-between gap-3 bg-white/95 p-3 sm:px-5">
        {!allStepsVisible ? (
          <>
            <div className="flex items-center gap-3 text-base font-extrabold" role="status" aria-live="polite">
              <Dots />
              <span>
                Revealing step {visibleCount + 1} of {totalSteps}…
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                small
                tone="white"
                onClick={() => setVisibleCount(totalSteps)}
              >
                Show all
              </Button>
              <Button
                small
                tone="sun"
                onClick={() => setVisibleCount((c) => Math.min(totalSteps, c + 1))}
              >
                Next step ↓
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {hasPrevAlbum ? (
                <Button small tone="white" onClick={handlePrevAlbum}>
                  ← Prev album
                </Button>
              ) : (
                <span className="px-2 text-base font-extrabold">🎉 Album complete!</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {hasNextAlbum ? (
                <Button small tone="sun" onClick={handleNextAlbum}>
                  Next album ({safeIdx + 2}/{albums.length}) →
                </Button>
              ) : g.isHost ? (
                <Button small tone="mint" onClick={g.skip}>
                  Finish game →
                </Button>
              ) : (
                <span className="px-2 text-base font-extrabold">Waiting for the host…</span>
              )}
            </div>
          </>
        )}
      </footer>
    </div>
  );
}
