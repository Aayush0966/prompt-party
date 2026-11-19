'use client';
import type { GameApi } from '@/lib/useGame';
import { useRoomDraft } from '@/lib/useRoomDraft';
import { TWISTS } from '@/lib/modes';
import { Avatar, Button, TimerRing } from './ui';

export default function Sabotage({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const [chosenOwner, setOwner] = useRoomDraft(`${s.code}_${s.round}_target`, s.gameId);
  const [twist, setTwist] = useRoomDraft(`${s.code}_${s.round}_twist`, s.gameId);
  const done = s.submitted.includes(g.meId);
  const prompts = g.privateRound?.round === s.round ? g.privateRound.prompts || [] : [];
  // Start with a valid target so choosing a twist is enough to enable submission.
  const owner = prompts.some(p => p.owner === chosenOwner) ? chosenOwner : prompts[0]?.owner || '';
  const selected = prompts.find(p => p.owner === owner);
  const ready = !!selected && !!twist.trim();
  const submit = () => { if (ready && !done) g.submitSabotage(owner, twist); };
  return <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col gap-4 overflow-hidden px-4 py-4">
    <header className="flex items-center justify-between gap-3"><div><p className="text-sm font-extrabold uppercase tracking-widest text-ink/65">Round {s.round} · Sabotage Party</p><h1 className="font-display text-4xl sm:text-5xl">Time to make it cursed</h1></div><TimerRing deadline={g.view!.deadline} duration={s.duration} /></header>
    {done ? <section className="chunk flex flex-col items-center gap-3 bg-mint p-8 text-center" role="status"><span className="text-5xl" aria-hidden>😈</span><h2 className="font-display text-3xl">Sabotage locked in!</h2><p className="font-bold">Keep a straight face. Waiting for your friends…</p></section> : <div className="grid items-start gap-5 md:grid-cols-2">
      <section className="chunk flex flex-col gap-3 p-4 sm:p-5" aria-labelledby="target-heading"><h2 id="target-heading" className="font-display text-2xl">1. Pick a victim</h2><p className="text-sm font-bold text-ink/65">We picked the first prompt for you. Tap another to switch.</p>
        {prompts.length ? prompts.map(p => { const player = s.players.find(person => person.id === p.owner); return <button type="button" key={p.owner} aria-pressed={owner === p.owner} onClick={() => setOwner(p.owner)} className={`rounded-2xl border-[3px] border-ink p-3 text-left transition-transform active:scale-[.98] ${owner === p.owner ? 'bg-sun shadow-chunk-sm' : 'bg-white hover:bg-sun/20'}`}><span className="mb-2 flex items-center gap-2 font-extrabold">{player && <Avatar index={player.avatar} size={32} />}<span className="min-w-0 flex-1 truncate">{player?.name}</span><span aria-hidden>{owner === p.owner ? '✓ Selected' : 'Select'}</span></span><span className="block break-words text-sm font-semibold">“{p.prompt}”</span></button>; }) : <div className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-ink/40 p-4" role="status"><p className="font-bold">Getting your friends’ prompts… You can choose your twist while they arrive.</p><Button small tone="white" onClick={g.requestRoundDetails}>Retry loading prompts</Button></div>}
      </section>
      <section className="chunk flex flex-col gap-4 p-4 sm:p-5" aria-labelledby="twist-heading"><div><h2 id="twist-heading" className="font-display text-2xl">2. Add a cursed twist</h2><p className="mt-1 text-sm font-bold text-ink/65">Tap a twist or invent your own.</p></div>
        <div className="flex flex-wrap gap-2">{TWISTS.map(t => <button type="button" key={t} aria-pressed={twist === t} className={`rounded-xl border-[3px] border-ink px-3 py-2 text-sm font-extrabold transition-transform active:translate-y-0.5 ${twist === t ? 'bg-bubblegum shadow-chunk-sm' : 'bg-white hover:bg-bubblegum/20'}`} onClick={() => setTwist(t)}>{twist === t ? '✓ ' : '+ '}{t}</button>)}</div>
        <label className="font-extrabold" htmlFor="twist">Your twist</label><input id="twist" className="field" value={twist} onChange={e => setTwist(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} placeholder="e.g. made of cheese" autoComplete="off" />
        <div className="rounded-2xl border-2 border-dashed border-ink/40 bg-sun/15 p-3" aria-live="polite"><p className="mb-1 text-xs font-extrabold uppercase tracking-wider">Your cursed creation</p><p className="break-words font-bold">{selected?.prompt || 'Your selected prompt'}<span className="text-purple-800">{twist.trim() ? `, ${twist.trim()}` : ' + your twist'}</span></p></div>
        <Button tone="pink" disabled={!ready} onClick={submit} className="w-full">Unleash the curse</Button>
        <p className="text-center text-xs font-bold text-ink/65" role="status">{!selected ? 'Waiting for prompts. Your twist will stay here.' : !twist.trim() ? 'Choose a twist above to unlock your sabotage.' : 'Ready! Lock it in before time runs out.'}</p>
      </section>
    </div>}
    <p className="text-center text-sm font-bold">{s.submitted.length} of {s.players.filter(p => p.online).length} sabotages locked in. {done ? 'The AI paints when everyone is ready.' : 'Time’s up? We’ll pick a random curse for you.'}</p>
  </div>;
}
