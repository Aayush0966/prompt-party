'use client';
import type { GameMode } from '@/lib/types';
import { MODES } from '@/lib/modes';

// Mode picker. `layout="rows"` renders slim one-line rows for narrow
// columns (the lobby sidebar) so five modes fit without crowding out
// whatever sits below them; the default grid suits wide screens.
// On short screens the per-mode description steps aside — the name
// and icon carry the choice, and the rules line still explains it.
// When The Impostor is picked, the host can also turn on words-only
// play (no AI pictures) — the fallback when the daily AI limit is out.
export default function ModeSelect({ value, onChange, hideRules, compact, layout, textOnly, onTextOnlyChange }: { value: GameMode; onChange?: (mode: GameMode) => void; hideRules?: boolean; compact?: boolean; layout?: 'grid' | 'rows'; textOnly?: boolean; onTextOnlyChange?: (v: boolean) => void }) {
  const modes = (Object.keys(MODES) as GameMode[]).filter(mode => onChange || mode === value);
  return <section className="flex flex-col gap-2" aria-label="Game mode">
    <h2 className={`font-display ${compact ? 'text-lg' : 'text-2xl'}`}>{onChange ? 'Pick your party' : 'The host picked'}</h2>
    <div className={layout === 'rows' ? 'flex flex-col gap-1.5' : 'grid grid-cols-2 gap-2'}>
      {modes.map(mode => <button key={mode} type="button" disabled={!onChange} aria-pressed={value === mode} onClick={() => onChange?.(mode)} className={`chunk relative ${layout === 'rows' ? 'flex items-center gap-2 px-3 py-1' : compact ? 'p-2.5' : 'p-3'} text-left transition-transform enabled:hover:-translate-y-0.5 enabled:active:translate-y-0.5 ${value === mode ? 'bg-sun' : 'bg-white'} disabled:opacity-100`}>
        {layout === 'rows' ? <>
          <span className="text-base font-extrabold">{MODES[mode].icon} {MODES[mode].name}</span>
          {value === mode && <span className="ml-auto flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-mint text-xs font-extrabold" aria-label="Selected">✓</span>}
        </> : <>
          <span className="mb-1 block pr-4 text-lg font-extrabold">{MODES[mode].icon} {MODES[mode].name}</span>
          <span className={`${compact ? 'text-[13px] leading-snug' : 'text-sm'} block font-semibold [@media(max-height:800px)]:hidden`}>{MODES[mode].description}</span>
          {value === mode && <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border-2 border-ink bg-mint text-xs font-extrabold" aria-label="Selected">✓</span>}
        </>}
      </button>)}
    </div>
    {value === 'impostor' && onTextOnlyChange && (
      <button type="button" aria-pressed={!!textOnly} onClick={() => onTextOnlyChange(!textOnly)} className={`chunk flex items-center gap-2 px-3 py-2 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5 ${textOnly ? 'bg-mint' : 'bg-white'}`}>
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white text-xs font-extrabold" aria-hidden>{textOnly ? '✓' : ''}</span>
        <span className="min-w-0">
          <span className="block text-sm font-extrabold">No pictures — words only</span>
          <span className="block text-xs font-bold text-ink/65">Play The Impostor with written clues. Good when the daily AI limit is out.</span>
        </span>
      </button>
    )}
    {!hideRules && <p className="text-sm font-bold">{MODES[value].rules}</p>}
  </section>;
}
