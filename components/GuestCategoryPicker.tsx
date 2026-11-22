'use client';
import type { GameApi } from '@/lib/useGame';
import { GUEST_CATEGORIES } from '@/lib/guest';

// Guest Star category picker, shown wherever the host can set up a
// Guest Star game (lobby, and the final screen for the next game).
// Guests see the host's pick highlighted. Deliberately compact — a
// 3-wide grid of small pills — so it always fits the screen beside
// the mode cards without pushing anything off the bottom.
export default function GuestCategoryPicker({ g, compact }: { g: GameApi; compact?: boolean }) {
  const s = g.view!.state;
  const value = s.guestCategory;
  return (
    <section className="flex flex-col gap-2" aria-label="Guest Star category">
      <h3 className={`font-display ${compact ? 'text-lg' : 'text-xl'}`}>{g.isHost ? 'Pick a category' : 'Category'}</h3>
      <div className="grid grid-cols-2 gap-1.5 min-[420px]:grid-cols-3">
        {GUEST_CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={!g.isHost}
            aria-pressed={value === c.key}
            onClick={() => g.setGuestCategory(c.key)}
            className={`chunk px-2 py-1 text-left font-extrabold leading-tight transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-100 ${compact ? 'text-xs' : 'text-sm'} ${value === c.key ? 'bg-sun' : 'bg-white'}`}
          >
            <span className="whitespace-nowrap">{c.icon} {c.name}</span>
            <span className="block text-[11px] font-bold text-ink/60 [@media(max-height:760px)]:hidden">{c.terms.length} stars</span>
          </button>
        ))}
      </div>
    </section>
  );
}
