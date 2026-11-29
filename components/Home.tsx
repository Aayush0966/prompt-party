'use client';

import { useEffect, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import type { GameMode } from '@/lib/types';
import { MODES } from '@/lib/modes';
import ModeSelect from './ModeSelect';
import { Avatar, Button } from './ui';

export default function Home({ g }: { g: GameApi }) {
  const [mode, setMode] = useState<GameMode>('copy');
  const [textOnly, setTextOnly] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [action, setAction] = useState<'host' | 'join' | null>(null);
  // Phones show one panel at a time; wider screens show both side by side.
  const [tab, setTab] = useState<'host' | 'join'>('host');
  // Whether the free daily AI picture limit has already been seen to run
  // out today. There is no live counter — the server only knows the limit
  // is out once a generation has actually hit it — so a "not out" answer
  // here just means it has not run out yet, and the note below says so.
  const [aiOut, setAiOut] = useState(false);

  useEffect(() => {
    setName(localStorage.getItem('pp_name') || '');
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/generate')
      .then((r) => r.json())
      .then((j) => { if (!cancelled && j?.aiOut) setAiOut(true); })
      .catch(() => { /* No answer: fall back to the honest note below. */ });
    return () => { cancelled = true; };
  }, []);

  const nameOk = name.trim().length > 0;
  const codeOk = /^[A-Z]{4}$/.test(code);
  const remember = () => localStorage.setItem('pp_name', name.trim());
  const create = () => { if (!nameOk || g.busy) return; remember(); setAction('host'); void g.createRoom(name.trim(), mode, mode === 'impostor' && textOnly); };
  const join = () => { if (!nameOk || !codeOk || g.busy) return; remember(); setAction('join'); void g.joinRoom(code, name.trim()); };
  // Enter in the nickname box submits whatever is ready: join when a full
  // room code has been typed, otherwise create a room as host.
  const nicknameEnter = () => { if (codeOk) join(); else create(); };
  const steps = mode === 'copy' ? ['Study the target picture', 'Write a prompt to copy it', 'Vote for the best match'] : mode === 'draw' ? ['Draw a doodle', 'AI makes it clear', 'Guess the subject'] : mode === 'sabotage' ? ['Write to the theme', 'AI sabotages one image', 'Discuss & vote it out'] : mode === 'guest' ? ['Pick a category', 'Draw your star', 'Type the guess as letters reveal'] : mode === 'impostor' && textOnly ? ['Get a secret word', 'Describe it in words', 'Find the impostor'] : ['Get a secret word', 'Make AI art', 'Find the impostor'];

  return (
    <div className="no-scrollbar mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-y-auto px-4 py-2 sm:px-8 sm:py-3">
      <div className="m-auto flex w-full flex-col gap-2">
      <header className="relative flex flex-col items-center gap-2 text-center">
        <span className="pointer-events-none absolute left-0 top-4 hidden -rotate-12 animate-floaty lg:block" aria-hidden><Avatar index={0} size={76} /></span>
        <span className="pointer-events-none absolute right-0 top-4 hidden rotate-12 animate-floaty lg:block" aria-hidden><Avatar index={2} size={76} /></span>
        <picture className="[@media(max-height:800px)]:hidden"><source srcSet="/mascot.webp" type="image/webp" /><img src="/mascot.png" alt="Prompt Party mascot — a blue character with a paintbrush" width={80} height={80} className="h-20 w-20 rounded-3xl border-[3px] border-ink object-cover shadow-chunk-sm" /></picture>
        <p className="rounded-full border-[3px] border-ink bg-white px-4 py-1 text-xs font-extrabold uppercase tracking-widest shadow-chunk-sm">Your friends. Questionable art.</p>
        <h1 className="flex flex-wrap justify-center gap-x-5 font-display text-[clamp(2.2rem,8vh,5.25rem)] leading-[.95]" aria-label="Prompt Party" style={{ WebkitTextStroke: '7px rgb(var(--c-ink))', paintOrder: 'stroke fill', textShadow: '0 6px 0 rgb(var(--c-ink))' }}>
          <span className="-rotate-3 text-white">Prompt</span><span className="rotate-2 text-bubblegum">Party</span>
        </h1>
        <p className="max-w-lg text-base font-bold sm:text-lg">Make ridiculous AI art. Blame your friends. Play again.</p>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm font-extrabold [@media(max-height:800px)]:hidden"><span>👥 2–8 players</span><span>🏆 3 rounds</span><span>✨ No accounts</span></div>
      </header>

      {!g.configured && <p className="chunk border-tomato p-4 font-bold" role="alert">This party is offline right now — try again in a bit.</p>}

      <div className="chunk flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:gap-5 sm:px-6">
        <label htmlFor="nick" className="shrink-0 text-lg font-extrabold">First, your nickname</label>
        <input id="nick" className="field sm:max-w-sm" value={name} maxLength={14} autoComplete="nickname" placeholder="Captain Noodle" onChange={e => { setName(e.target.value); g.clearError(); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); nicknameEnter(); } }} />
        <span className="text-sm font-bold text-ink/65">This is how your friends will see you.</span>
      </div>

      {g.error && <p role="alert" className="chunk animate-shake border-tomato bg-white p-4 font-bold">{g.error}</p>}

      <div className="grid shrink-0 grid-cols-2 gap-1 rounded-2xl border-[3px] border-ink bg-white/60 p-1 md:hidden" role="group" aria-label="Host or join">
        {(['host', 'join'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`min-h-[48px] rounded-xl font-display text-lg transition-colors ${tab === t ? 'border-[3px] border-ink bg-sun shadow-chunk-sm' : 'border-[3px] border-transparent'}`}>
            {t === 'host' ? '👑 Host' : '🎟️ Join'}
          </button>
        ))}
      </div>

      <div className="grid shrink-0 auto-rows-max items-start gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className={`chunk min-w-0 flex-col gap-3 p-3 sm:p-4 ${tab === 'host' ? 'flex' : 'hidden md:flex'}`} aria-labelledby="host-title">
          <header className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-[3px] border-ink bg-sun text-2xl" aria-hidden>👑</span><div><h2 id="host-title" className="font-display text-3xl">Host a party</h2><p className="text-sm font-bold text-ink/65">You pick the mode. Friends bring the chaos.</p></div></header>
          <ModeSelect value={mode} onChange={setMode} hideRules compact textOnly={textOnly} onTextOnlyChange={setTextOnly} />
          <Button tone="sun" disabled={!nameOk || g.busy} onClick={create} className="w-full">{g.busy && action === 'host' ? 'Creating your room…' : 'Create a room →'}</Button>
          {!nameOk && <p className="mt-1 text-center text-xs font-bold text-ink/65">Enter your nickname above to get started.</p>}
        </section>

        <aside className={`min-w-0 flex-col gap-4 ${tab === 'join' ? 'flex' : 'hidden md:flex'}`}>
          <section className="chunk flex flex-col gap-3 p-3 sm:p-4" aria-labelledby="join-title">
            <header className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-[3px] border-ink bg-bubblegum text-2xl" aria-hidden>🎟️</span><div><h2 id="join-title" className="font-display text-3xl">Join friends</h2><p className="text-sm font-bold text-ink/65">Already got an invite? You’re in the right place.</p></div></header>
            <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); join(); }}>
              <label htmlFor="room-code" className="font-extrabold">Your 4-letter room code</label>
              <div className="flex items-stretch gap-3"><input id="room-code" aria-label="Room code" className="field min-w-0 !px-2 text-center font-display !text-3xl uppercase tracking-[0.2em]" value={code} maxLength={4} inputMode="text" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="ABCD" onChange={e => { setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '')); g.clearError(); }} /><Button type="submit" tone="pink" className="!px-5" disabled={!nameOk || !codeOk || g.busy}>{g.busy && action === 'join' ? 'Joining…' : 'Join →'}</Button></div>
              <p className="text-xs font-bold text-ink/65">{!nameOk ? 'Add your nickname above, then enter your host’s code.' : 'The host chooses the mode. Just bring yourself.'}</p>
            </form>
          </section>
          <section className="rounded-3xl border-[3px] border-ink bg-white/50 p-4 [@media(max-height:900px)]:hidden" aria-label="How to play">
            <h2 className="mb-4 font-display text-2xl">{MODES[mode].icon} How {MODES[mode].name} works</h2>
            <ol className="flex flex-col gap-3">{steps.map((step, i) => <li key={step} className="flex items-center gap-3 font-bold"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white font-display">{i + 1}</span>{step}</li>)}</ol>
          </section>
        </aside>
      </div>
      {aiOut ? (
        <p className="chunk border-tomato bg-white p-4 text-center font-bold" role="status">
          Heads up: the free daily AI picture limit is already used up today, so picture modes can&apos;t draw until tomorrow around 5:45 AM. The Impostor still works with words only — pick it above and keep playing.
        </p>
      ) : (
        <p className="text-center text-sm font-bold text-ink/70">
          The pictures run on a free daily AI limit — on a busy day it can run out, and picture modes pause until tomorrow around 5:45 AM. The Impostor also works with words only, no pictures needed.
        </p>
      )}
      <p className="text-center text-[11px] font-bold text-ink/65 [@media(max-height:800px)]:hidden">One device each. One very questionable masterpiece at a time.</p>
      </div>
    </div>
  );
}
