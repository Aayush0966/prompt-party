'use client';

import { useEffect, useRef, useState, type ButtonHTMLAttributes } from 'react';
import { AVATARS } from '@/lib/avatars';
import { cx } from '@/lib/util';
import type { Player } from '@/lib/types';

export function Avatar({ index, size = 56, ring, className }: { index: number; size?: number; ring?: boolean; className?: string }) {
  const a = AVATARS[index % AVATARS.length];
  return (
    <span
      aria-hidden
      className={cx('inline-flex shrink-0 select-none items-center justify-center rounded-full border-[3px] border-ink', className)}
      style={{
        width: size,
        height: size,
        backgroundColor: a.color,
        fontSize: size * 0.55,
        lineHeight: 1,
        boxShadow: ring ? '0 0 0 4px rgb(var(--c-paper)), 0 0 0 7px rgb(var(--c-ink))' : undefined,
      }}
    >
      {a.emoji}
    </span>
  );
}

const TONES = {
  sun: 'bg-sun',
  pink: 'bg-bubblegum',
  mint: 'bg-mint',
  white: 'bg-white',
  sky: 'bg-sky',
  ink: 'bg-ink !text-white',
  tomato: 'bg-tomato',
};

export function Button({
  tone = 'sun',
  small,
  className,
  ...p
}: { tone?: keyof typeof TONES; small?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={cx('btn', small && 'btn-sm', TONES[tone], className)} />;
}

export function useNow(interval = 100) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

export function TimerRing({ deadline, duration, size = 88 }: { deadline: number; duration: number; size?: number }) {
  const now = useNow();
  const left = Math.max(0, deadline - now);
  const secs = Math.ceil(left / 1000);
  const frac = duration > 0 ? Math.min(1, left / duration) : 0;
  const r = (size - 16) / 2;
  const c = 2 * Math.PI * r;
  const low = left > 0 && left <= 5000;
  return (
    <div
      role="timer"
      aria-label={`${secs} seconds left`}
      // Phones get a ring 80% the size, which buys the screen below it room.
      className={cx('relative h-[var(--ring)] w-[var(--ring)] shrink-0 max-sm:h-[calc(var(--ring)*0.8)] max-sm:w-[calc(var(--ring)*0.8)]', low && 'animate-tick')}
      style={{ ['--ring' as string]: `${size}px` }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="rgb(var(--c-paper))" stroke="rgb(var(--c-ink))" strokeWidth={14} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={low ? 'rgb(var(--c-tomato))' : 'rgb(var(--c-mint))'}
          strokeWidth={7}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke 200ms' }}
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center font-display text-[calc(var(--ring)*0.42)] tabular-nums text-ink max-sm:text-[calc(var(--ring)*0.336)]"
      >
        {secs}
      </span>
    </div>
  );
}

export function Dots() {
  return (
    <span className="inline-flex gap-1.5" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-3 w-3 animate-dot rounded-full bg-ink" style={{ animationDelay: `${i * 0.15}s` }} />
      ))}
    </span>
  );
}

export function RoundPips({ round, total }: { round: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={cx(
              'h-5 w-5 rounded-full border-[3px] border-ink',
              // Completed rounds only: round is 1-based, so round 1 has no
              // completed pips. The current round gets its own highlight.
              i < round - 1 ? 'bg-ink' : i === round - 1 ? 'scale-125 bg-sun' : 'bg-white',
            )}
          />
        ))}
      </div>
      <span className="font-display text-xl">
        Round {round} of {total}
      </span>
    </div>
  );
}

export function AnimatedNumber({ value, duration = 900 }: { value: number; duration?: number }) {
  const [v, setV] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    const from = cur.current;
    if (from === value) return;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      cur.current = Math.round(from + (value - from) * e);
      setV(cur.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{v}</>;
}

// Gallery columns follow the picture count: few players get big
// pictures, a full room gets the dense grid. Used by the Sabotage
// and Impostor galleries (discuss, vote and reveal).
export function galleryColsClass(count: number): string {
  if (count <= 4) return 'grid-cols-2';
  if (count <= 6) return 'grid-cols-2 sm:grid-cols-3';
  return 'grid-cols-2 sm:grid-cols-4';
}

// Fit-first gallery sizing: columns AND rows are both derived from
// the picture count, and every row is an equal share of the area's
// height (minmax(0, 1fr)), so a gallery of 2 or 8 pictures always
// fits its bounded area exactly — pictures shrink, nothing scrolls
// and nothing is cropped off-screen.
// Picture galleries: on phones a swipeable row of big pictures (a 2×2 or
// 4×2 grid leaves each one thumbnail-sized next to the chat); from sm up
// the fit-first grid below. Spread `galleryLayout(n)` on the container
// and add GALLERY_CARD to each picture card.
export const GALLERY_CARD = 'max-sm:w-[min(74vw,320px)] max-sm:shrink-0 max-sm:snap-center';
export function galleryLayout(count: number) {
  const { gridTemplateColumns, gridTemplateRows } = galleryGridStyle(count);
  return {
    className: 'no-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto sm:grid sm:snap-none sm:overflow-visible sm:[grid-template-columns:var(--gallery-cols)] sm:[grid-template-rows:var(--gallery-rows)]',
    style: { ['--gallery-cols' as string]: gridTemplateColumns, ['--gallery-rows' as string]: gridTemplateRows },
  };
}

export function galleryGridStyle(count: number): { gridTemplateColumns: string; gridTemplateRows: string } {
  const cols = count <= 2 ? Math.max(1, count) : count <= 4 ? 2 : count <= 6 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(count / cols));
  return {
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
  };
}

// A stack of voter avatars: who picked this picture. Names ride in
// the title so a hover (or a test) can read the full list.
export function VoterChips({ voters, players, size = 22 }: { voters: string[]; players: Player[]; size?: number }) {
  if (!voters.length) return null;
  const byId = (id: string) => players.find((p) => p.id === id);
  return (
    <span className="flex -space-x-1.5" title={voters.map((v) => byId(v)?.name ?? 'Someone').join(', ')}>
      {voters.map((v) => (
        <span key={v} className="rounded-full border-2 border-ink bg-white">
          <Avatar index={byId(v)?.avatar ?? 0} size={size} />
        </span>
      ))}
    </span>
  );
}

export function MiniBoard({ players, meId }: { players: Player[]; meId: string }) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2 pt-1" aria-label="Scoreboard" tabIndex={0} role="region">
      {sorted.map((p) => (
        <div
          key={p.id}
          className={cx(
            'flex shrink-0 items-center gap-2 rounded-full border-[3px] border-ink bg-white py-1 pl-1 pr-3 shadow-chunk-sm',
            p.id === meId && 'bg-sun',
            !p.online && 'opacity-50',
          )}
        >
          <Avatar index={p.avatar} size={32} />
          <span className="max-w-[7rem] truncate text-sm font-bold">{p.name}</span>
          <span className="font-display text-lg tabular-nums">
            <AnimatedNumber value={p.score} />
          </span>
        </div>
      ))}
    </div>
  );
}

const ROW = 80;
const MEDALS = ['🥇', '🥈', '🥉'];

export function Leaderboard({
  players,
  delta = {},
  animate = true,
  meId,
  columns = 1,
}: {
  players: Player[];
  delta?: Record<string, number>;
  animate?: boolean;
  meId?: string;
  columns?: 1 | 2;
}) {
  const [stage, setStage] = useState(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    const t = setTimeout(() => setStage(1), 1100);
    return () => clearTimeout(t);
  }, [animate]);

  const scoreOf = (p: Player) => (stage ? p.score : p.score - (delta[p.id] || 0));
  const sorted = [...players].sort((a, b) => scoreOf(b) - scoreOf(a) || a.name.localeCompare(b.name));
  const max = Math.max(1, ...players.map(scoreOf));

  const perCol = Math.ceil(sorted.length / columns);
  return (
    <ol className="relative w-full shrink-0" style={{ height: perCol * ROW }}>
      {players.map((p) => {
        const rank = sorted.findIndex((s) => s.id === p.id);
        const gained = delta[p.id] || 0;
        const col = columns === 2 ? Math.floor(rank / perCol) : 0;
        const localRank = columns === 2 ? rank % perCol : rank;
        return (
          <li
            key={p.id}
            className="absolute transition-transform duration-700 ease-out"
            style={{ transform: `translateY(${localRank * ROW}px)`, height: ROW - 10, left: col ? 'calc(50% + 6px)' : 0, right: col ? 0 : columns === 2 ? 'calc(50% + 6px)' : 0 }}
          >
            <div className={cx('chunk relative flex h-full items-center gap-3 overflow-hidden px-3', p.id === meId && 'bg-sun')}>
              <div
                className="absolute inset-y-0 left-0 opacity-40 transition-[width] duration-700 ease-out"
                style={{ width: `${(scoreOf(p) / max) * 100}%`, backgroundColor: ['#FF8A3D', '#8BE04E', '#FF6FB5', '#B99BFF', '#31D6A0', '#6EC6FF', '#FFD21F', '#6EC6FF'][p.avatar % 8] }}
              />
              <span className="relative w-9 text-center font-display text-2xl">{MEDALS[rank] ?? rank + 1}</span>
              <span className="relative">
                <Avatar index={p.avatar} size={48} />
              </span>
              <span className="relative min-w-0 flex-1 truncate text-lg font-extrabold">{p.name}</span>
              {stage === 1 && gained > 0 && (
                <span className="relative animate-pop rounded-full border-[3px] border-ink bg-mint px-2 py-0.5 text-sm font-extrabold">
                  +{gained}
                </span>
              )}
              <span className="relative font-display text-3xl tabular-nums">
                <AnimatedNumber value={scoreOf(p)} />
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const COLORS = ['#FF4D4D', '#FFD21F', '#31D6A0', '#3DB8FF', '#FF5FA2', '#B99BFF', '#FF8A3D'];

export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0;
    let H = 0;
    const resize = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = W * dpr;
      cv.height = H * dpr;
      cv.style.width = W + 'px';
      cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    type P = { x: number; y: number; vx: number; vy: number; w: number; h: number; rot: number; vr: number; color: string };
    let ps: P[] = [];
    const piece = (x: number, y: number, vx: number, vy: number): P => ({
      x, y, vx, vy,
      w: 8 + Math.random() * 8,
      h: 5 + Math.random() * 7,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 0.4,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    });
    const burst = (x: number, y: number, n: number, dir: number, spread: number) => {
      for (let i = 0; i < n; i++) {
        const a = dir + (Math.random() - 0.5) * spread;
        const s = 9 + Math.random() * 11;
        ps.push(piece(x, y, Math.cos(a) * s, Math.sin(a) * s));
      }
    };

    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    at(0, () => {
      burst(0, H * 0.8, 70, -Math.PI / 3, 0.9);
      burst(W, H * 0.8, 70, (-2 * Math.PI) / 3, 0.9);
    });
    at(550, () => burst(W / 2, H * 0.95, 90, -Math.PI / 2, 1.4));
    at(1400, () => {
      burst(0, H * 0.6, 50, -Math.PI / 4, 0.8);
      burst(W, H * 0.6, 50, (-3 * Math.PI) / 4, 0.8);
    });
    const rain = setInterval(() => {
      for (let i = 0; i < 4; i++) ps.push(piece(Math.random() * W, -20, (Math.random() - 0.5) * 2, 2 + Math.random() * 3));
    }, 120);
    at(6000, () => clearInterval(rain));

    let raf = 0;
    const loop = () => {
      ctx.clearRect(0, 0, W, H);
      ps = ps.filter((p) => p.y < H + 40);
      for (const p of ps) {
        p.vy += 0.28;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      clearInterval(rain);
      window.removeEventListener('resize', resize);
    };
  }, []);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-50" />;
}
