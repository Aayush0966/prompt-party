'use client';
import type { GameApi } from '@/lib/useGame';
import { GUEST_CATEGORIES } from '@/lib/guest';

// Guest Star category picker, shown wherever the host can set up a
// Guest Star game (lobby, and the final screen for the next game).
// Guests see the host's pick highlighted.
export default function GuestCategoryPicker({ g, compact }: { g: GameApi; compact?: boolean }) {
  const s = g.view!.state;
  const value = s.guestCategory;
  return (
    <section className="flex flex-col gap-2" aria-label="Guest Star category">
      <h3 className={`font-display ${compact ? 'text-lg' : 'text-xl'}`}>{g.isHost ? 'Pick a category' : 'Category'}</h3>
      <div className="flex flex-wrap gap-2">
        {GUEST_CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            disabled={!g.isHost}
            aria-pressed={value === c.key}
            onClick={() => g.setGuestCategory(c.key)}
            className={`chunk px-3 py-2 text-left font-extrabold transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-100 ${compact ? 'text-sm' : ''} ${value === c.key ? 'bg-sun' : 'bg-white'}`}
          >
            {c.icon} {c.name}
            <span className="block text-xs font-bold text-ink/60">{c.terms.length} stars to draw</span>
          </button>
        ))}
      </div>
    </section>
  );
}
