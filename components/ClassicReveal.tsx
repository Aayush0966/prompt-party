'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { captureRevealScroll, computeGuestScrollY, type StepBounds } from '@/lib/reveal-sync';
import type { GameApi } from '@/lib/useGame';
import { cx } from '@/lib/util';
import { Avatar, Button, Dots } from './ui';

const SCROLL_THROTTLE_MS = 80;
const VIEW_HEARTBEAT_MS = 1500;
const REVEAL_BOTTOM_MARGIN_PX = 48;
const SCROLL_BLOCK_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export default function ClassicReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const isHost = g.isHost;
  const rv = g.revealView ?? null;
  const albums = (s.albums ?? []).filter((a) => a.steps.length > 0);
  const byId = (id: string) => s.players.find((p) => p.id === id);

  const [fallbackIdx, setFallbackIdx] = useState(() => Math.min(Math.max(0, s.current || 0), Math.max(0, albums.length - 1)));
  const [hostCount, setHostCount] = useState(1);
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFallbackIdx(Math.min(Math.max(0, s.current || 0), Math.max(0, albums.length - 1)));
  }, [s.current, albums.length]);

  const rawIdx = g.selectAlbum ? (s.current || 0) : fallbackIdx;
  const safeIdx = Math.min(Math.max(0, rawIdx), Math.max(0, albums.length - 1));
  const album = albums[safeIdx];
  const totalSteps = album?.steps.length ?? 0;

  const guestCount = rv && rv.album === safeIdx ? rv.count : 1;
  const shownCount = totalSteps > 0 ? Math.min(totalSteps, Math.max(1, isHost ? hostCount : guestCount)) : 0;
  const allStepsVisible = totalSteps === 0 || shownCount >= totalSteps;

  const stepElsRef = useRef<(HTMLLIElement | null)[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const loadSentinelRef = useRef<HTMLDivElement | null>(null);
  const pushedImgsRef = useRef<Set<string>>(new Set());
  const appliedScrollYRef = useRef(0);
  const targetScrollYRef = useRef(0);
  const smoothFrameRef = useRef(0);

  // Start each album cleanly at the top without autoscrolling during the chain.
  // Scrolling lives inside this screen's own bounded scroll area (the page
  // itself never scrolls), so all scroll reads/writes go to that container.
  useEffect(() => {
    setHostCount(1);
    appliedScrollYRef.current = 0;
    targetScrollYRef.current = 0;
    scrollRef.current?.scrollTo(0, 0);
  }, [safeIdx]);

  const readStepBounds = useCallback((): StepBounds[] => {
    const out: StepBounds[] = [];
    const sc = scrollRef.current;
    const scrollY = sc?.scrollTop ?? 0;
    const containerTop = sc?.getBoundingClientRect().top ?? 0;
    for (let i = 0; i < shownCount; i++) {
      const el = stepElsRef.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      out.push({ top: rect.top - containerTop + scrollY, bottom: rect.bottom - containerTop + scrollY });
    }
    return out;
  }, [shownCount]);

  // Host only: reveal what fits in the host's current viewport, then load further steps only as the host scrolls down.
  useEffect(() => {
    if (!isHost || allStepsVisible) return;
    const sc = scrollRef.current;
    if (!sc) return;
    let raf = 0;
    const check = () => {
      const sentinel = loadSentinelRef.current;
      if (!sentinel) return;
      if (sentinel.getBoundingClientRect().top <= sc.getBoundingClientRect().bottom - REVEAL_BOTTOM_MARGIN_PX) {
        setHostCount((prev) => Math.min(totalSteps, prev + 1));
      }
    };
    raf = window.requestAnimationFrame(check);
    const onScrollOrResize = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(check);
    };
    sc.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      sc.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isHost, allStepsVisible, safeIdx, shownCount, totalSteps]);

  // Stream images progressively: only steps revealed by the host's scroll position are pushed over the channel.
  const requestImage = g.requestImage;
  useEffect(() => {
    if (!album || !requestImage) return;
    if (isHost) {
      for (let i = 0; i < shownCount; i++) {
        const imgId = album.steps[i]?.image;
        if (imgId && !pushedImgsRef.current.has(imgId)) {
          pushedImgsRef.current.add(imgId);
          requestImage(imgId);
        }
      }
      return;
    }
    const missing: string[] = [];
    for (let i = 0; i < shownCount; i++) {
      const imgId = album.steps[i]?.image;
      if (imgId && !g.images[imgId]) missing.push(imgId);
    }
    if (!missing.length) return;
    const retry = setTimeout(() => {
      missing.forEach((id) => requestImage(id));
    }, 1800);
    return () => clearTimeout(retry);
  }, [isHost, album, shownCount, requestImage, g.images]);

  // Host: broadcast album, loaded step count, and step-anchored scroll coordinates.
  const sendRevealView = g.sendRevealView;
  const stateRef = useRef({ safeIdx, shownCount, allStepsVisible, readStepBounds });
  stateRef.current = { safeIdx, shownCount, allStepsVisible, readStepBounds };

  const pushHostView = useCallback(() => {
    if (!sendRevealView) return;
    const cur = stateRef.current;
    if (cur.shownCount < 1) return;
    const sc = scrollRef.current;
    if (!sc) return;
    sendRevealView(
      captureRevealScroll(
        cur.safeIdx,
        cur.shownCount,
        sc.scrollTop,
        sc.clientHeight,
        sc.scrollHeight,
        cur.readStepBounds(),
        cur.allStepsVisible,
      ),
    );
  }, [sendRevealView]);

  useEffect(() => {
    if (!isHost || !sendRevealView) return;
    const raf = window.requestAnimationFrame(pushHostView);
    return () => window.cancelAnimationFrame(raf);
  }, [isHost, sendRevealView, pushHostView, safeIdx, shownCount, allStepsVisible]);

  useEffect(() => {
    if (!isHost || !sendRevealView) return;
    let lastSent = 0;
    let trailing: ReturnType<typeof setTimeout> | undefined;
    const onMove = () => {
      const now = Date.now();
      if (now - lastSent >= SCROLL_THROTTLE_MS) {
        lastSent = now;
        pushHostView();
      } else {
        clearTimeout(trailing);
        trailing = setTimeout(() => {
          lastSent = Date.now();
          pushHostView();
        }, SCROLL_THROTTLE_MS);
      }
    };
    const sc = scrollRef.current;
    sc?.addEventListener('scroll', onMove, { passive: true });
    window.addEventListener('resize', onMove, { passive: true });
    const heartbeat = setInterval(pushHostView, VIEW_HEARTBEAT_MS);
    return () => {
      sc?.removeEventListener('scroll', onMove);
      window.removeEventListener('resize', onMove);
      clearTimeout(trailing);
      clearInterval(heartbeat);
    };
  }, [isHost, sendRevealView, pushHostView]);

  // Guests: request initial host view if needed, lock all manual scroll/input, and smoothly mirror host scroll.
  const requestRevealView = g.requestRevealView;
  const hasCurrentHostView = Boolean(rv && rv.album === safeIdx);
  useEffect(() => {
    if (isHost || hasCurrentHostView || !requestRevealView) return;
    requestRevealView();
    const poll = setInterval(requestRevealView, 1000);
    return () => clearInterval(poll);
  }, [isHost, hasCurrentHostView, safeIdx, requestRevealView]);

  useEffect(() => {
    if (isHost) return;
    // The page itself never scrolls, and the guest's scroll area is
    // overflow-hidden, so the only lock needed is a guard that snaps the
    // area back if anything scrolls it other than the mirror below.
    // (Keyboard scroll keys are still blocked so focus can't move it.)
    const sc = scrollRef.current;
    const blockKeys = (e: KeyboardEvent) => {
      if (SCROLL_BLOCK_KEYS.has(e.key)) e.preventDefault();
    };
    const guardUnexpectedScroll = () => {
      if (sc && Math.abs(sc.scrollTop - appliedScrollYRef.current) > 2) {
        sc.scrollTo(0, appliedScrollYRef.current);
      }
    };

    window.addEventListener('keydown', blockKeys);
    sc?.addEventListener('scroll', guardUnexpectedScroll, { passive: true });

    return () => {
      window.cancelAnimationFrame(smoothFrameRef.current);
      window.removeEventListener('keydown', blockKeys);
      sc?.removeEventListener('scroll', guardUnexpectedScroll);
    };
  }, [isHost]);

  useEffect(() => {
    if (isHost || !rv || rv.album !== safeIdx) return;

    const applyTarget = () => {
      const sc = scrollRef.current;
      if (!sc) return;
      targetScrollYRef.current = computeGuestScrollY(
        rv,
        sc.clientHeight,
        sc.scrollHeight,
        readStepBounds(),
        allStepsVisible,
      );
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.cancelAnimationFrame(smoothFrameRef.current);

      const step = () => {
        const current = sc.scrollTop;
        const target = targetScrollYRef.current;
        const diff = target - current;
        if (reduced || Math.abs(diff) <= 1.5) {
          const snapped = Math.round(target);
          appliedScrollYRef.current = snapped;
          sc.scrollTo(0, snapped);
          return;
        }
        const next = Math.round(current + diff * 0.35);
        const moved = next === current ? current + Math.sign(diff) : next;
        appliedScrollYRef.current = moved;
        sc.scrollTo(0, moved);
        smoothFrameRef.current = window.requestAnimationFrame(step);
      };
      smoothFrameRef.current = window.requestAnimationFrame(step);
    };

    applyTarget();
    window.addEventListener('resize', applyTarget, { passive: true });
    return () => {
      window.cancelAnimationFrame(smoothFrameRef.current);
      window.removeEventListener('resize', applyTarget);
    };
  }, [isHost, rv, safeIdx, shownCount, allStepsVisible, readStepBounds]);

  if (albums.length === 0 || !album) {
    return (
      <div
        className={cx(
          'mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center justify-center gap-5 overflow-hidden px-4 py-4 text-center',
          !isHost && 'pointer-events-none select-none',
        )}
      >
        <span className="text-6xl" aria-hidden>📞</span>
        <h1 className="font-display text-4xl">The Chain Reveal</h1>
        <p className="chunk p-6 text-lg font-bold">No albums were completed this game.</p>
        {isHost ? (
          <Button tone="mint" onClick={g.skip}>
            Finish game →
          </Button>
        ) : (
          <p className="text-base font-extrabold">Waiting for the host…</p>
        )}
      </div>
    );
  }

  const origin = byId(album.originId);
  const visibleSteps = album.steps.slice(0, shownCount);
  const hasPrevAlbum = safeIdx > 0;
  const hasNextAlbum = safeIdx + 1 < albums.length;

  const selectAlbum = (idx: number) => {
    if (!isHost) return;
    if (g.selectAlbum) {
      g.selectAlbum(idx);
    } else {
      setFallbackIdx(idx);
      setHostCount(1);
    }
  };

  const handleNextAlbum = () => {
    if (!isHost || !hasNextAlbum) return;
    if (safeIdx === s.current) {
      g.skip();
    } else {
      selectAlbum(safeIdx + 1);
    }
  };

  const handlePrevAlbum = () => {
    if (!isHost || !hasPrevAlbum) return;
    selectAlbum(safeIdx - 1);
  };

  return (
    <div
      aria-disabled={!isHost || undefined}
      className={cx(
        'mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-4 overflow-hidden px-4 py-4 lg:max-w-6xl',
        !isHost && 'pointer-events-none select-none',
      )}
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-4 lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:col-start-1 lg:row-start-1 lg:flex-col lg:items-start">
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
            const pillClass = cx(
              'flex items-center gap-2 rounded-full border-[3px] border-ink px-3 py-1.5 text-sm font-extrabold',
              isHost && 'transition-transform active:translate-y-0.5',
              active ? 'scale-105 bg-sun shadow-chunk-sm' : visited ? 'bg-mint' : cx('bg-white', isHost && 'hover:bg-sun/30'),
            );
            if (!isHost) {
              return (
                <span
                  key={a.id}
                  aria-label={`Album ${idx + 1}: ${p?.name ?? 'Player'}`}
                  aria-current={active ? 'step' : undefined}
                  className={pillClass}
                >
                  {p && <Avatar index={p.avatar} size={26} />}
                  <span className="font-display text-base">#{idx + 1}</span>
                </span>
              );
            }
            return (
              <button
                key={a.id}
                type="button"
                aria-label={`Album ${idx + 1}: ${p?.name ?? 'Player'}`}
                aria-current={active ? 'step' : undefined}
                onClick={() => selectAlbum(idx)}
                className={pillClass}
              >
                {p && <Avatar index={p.avatar} size={26} />}
                <span className="font-display text-base">#{idx + 1}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <div
        ref={scrollRef}
        className={cx('no-scrollbar min-h-0 lg:col-start-2 lg:row-span-2 lg:row-start-1', isHost ? 'overflow-y-auto' : 'overflow-hidden')}
      >
      <section
        key={album.id}
        className="flex flex-col gap-4"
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
            {shownCount} / {totalSteps} steps
          </span>
        </div>

        <ol className="flex flex-col items-stretch gap-2 py-2">
          {visibleSteps.map((step, idx) => {
            const author = byId(step.playerId);
            const imageOrder = Math.floor((idx + 1) / 2);

            if (step.kind === 'image') {
              const imgId = step.image ?? '';
              const src = imgId ? g.images[imgId] : undefined;
              const failed = Boolean(imgId && failedImgs[imgId]);
              return (
                <li
                  key={`${album.id}-step-${idx}`}
                  ref={(el) => {
                    stepElsRef.current[idx] = el;
                  }}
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
                        draggable={false}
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
                ref={(el) => {
                  stepElsRef.current[idx] = el;
                }}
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

        {!allStepsVisible && (
          <div ref={loadSentinelRef} className="flex flex-col items-center pb-[16dvh] pt-2 text-center">
            <div className="chunk inline-flex items-center gap-2.5 bg-white/95 px-4 py-2.5 text-sm font-extrabold shadow-chunk-sm">
              {isHost ? (
                <span>↓ Scroll down to reveal step {shownCount + 1} of {totalSteps}</span>
              ) : (
                <>
                  <Dots />
                  <span>Host is scrolling ({shownCount} of {totalSteps} steps)…</span>
                </>
              )}
            </div>
          </div>
        )}
      </section>
      </div>

      <footer className="chunk z-20 flex flex-wrap items-center justify-between gap-3 bg-white/95 p-3 sm:px-5 lg:col-start-1 lg:row-start-2 lg:self-end">
        {!isHost ? (
          <div className="flex w-full items-center justify-center gap-3 py-1 text-base font-extrabold" role="status" aria-live="polite">
            <Dots />
            <span>
              {allStepsVisible ? 'Waiting for the host…' : `Following the host (${shownCount}/${totalSteps})…`}
            </span>
          </div>
        ) : !allStepsVisible ? (
          <>
            <div className="flex items-center gap-2">
              {hasPrevAlbum && (
                <Button small tone="white" onClick={handlePrevAlbum}>
                  ← Prev album
                </Button>
              )}
              <span className="px-2 text-base font-extrabold" role="status" aria-live="polite">
                ↓ Scroll to reveal ({shownCount}/{totalSteps})
              </span>
            </div>
            {hasNextAlbum && (
              <Button small tone="white" onClick={handleNextAlbum}>
                Skip album →
              </Button>
            )}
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
              ) : (
                <Button small tone="mint" onClick={g.skip}>
                  Finish game →
                </Button>
              )}
            </div>
          </>
        )}
      </footer>
      </div>
    </div>
  );
}
