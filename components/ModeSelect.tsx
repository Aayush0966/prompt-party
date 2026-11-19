'use client';
import type { GameMode } from '@/lib/types';
import { MODES } from '@/lib/modes';
export default function ModeSelect({ value, onChange, hideRules }: { value: GameMode; onChange?: (mode: GameMode) => void; hideRules?: boolean }) {
  return <section className="flex flex-col gap-3" aria-label="Game mode">
    <h2 className="font-display text-2xl">{onChange ? 'Pick your party' : 'The host picked'}</h2>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {(Object.keys(MODES) as GameMode[]).filter(mode => onChange || mode === value).map(mode => <button key={mode} type="button" disabled={!onChange} aria-pressed={value === mode} onClick={() => onChange?.(mode)} className={`chunk relative p-3 text-left transition-transform enabled:hover:-translate-y-0.5 enabled:active:translate-y-0.5 ${value === mode ? 'bg-sun' : 'bg-white'} disabled:opacity-100`}>
        <span className="mb-1 block pr-4 text-lg font-extrabold">{MODES[mode].icon} {MODES[mode].name}</span>
        <span className="text-sm font-semibold">{MODES[mode].description}</span>
        {value === mode && <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border-2 border-ink bg-mint text-xs font-extrabold" aria-label="Selected">✓</span>}
      </button>)}
    </div>
    {!hideRules && <p className="text-sm font-bold">{MODES[value].rules}</p>}
  </section>;
}
