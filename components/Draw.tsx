'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { useRoomDraft, draftStorageKey } from '@/lib/useRoomDraft';
import { Button, RoundPips, TimerRing, useNow } from './ui';
import { guestCategory } from '@/lib/guest';

// Backing store is 2x the displayed 384px so strokes stay crisp on retina
// screens; all coordinates and brush sizes are in backing pixels.
const BACKING = 768;

export default function Draw({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const draftKey = `${s.code}_${s.round}_sketch`;
  // Guest Star: the player first picks 1 of their 4 dealt stars;
  // the canvas (and its restore effect) only starts after the pick.
  const picking = s.mode === 'guest' && g.privateRound?.round === s.round && !!g.privateRound.options && !g.privateRound.word;
  const [draft, setDraft] = useRoomDraft(draftKey, s.gameId);
  const restored = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const sent = useRef(false);
  const [locked, setLocked] = useState(false);
  const [refOk, setRefOk] = useState(true);
  const [color, setColor] = useState('#17141F');
  const [eraser, setEraser] = useState(false);
  const [size, setSize] = useState(7);
  const now = useNow();
  const done = locked || s.submitted.includes(g.meId);
  const clear = useCallback(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) { ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, BACKING, BACKING); }
  }, []);
  // Flatten onto white: a real destination-out eraser leaves transparent
  // pixels, which would export as black in a JPEG if flattened naively.
  const flattened = useCallback(() => {
    const src = canvas.current;
    if (!src) return '';
    const flat = document.createElement('canvas');
    flat.width = BACKING;
    flat.height = BACKING;
    const ctx = flat.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, BACKING, BACKING);
    ctx.drawImage(src, 0, 0);
    return flat.toDataURL('image/jpeg', 0.65);
  }, []);
  const save = useCallback(() => {
    if (!canvas.current || !restored.current) return;
    const image = flattened();
    setDraft(image);
    try { sessionStorage.setItem(draftStorageKey(draftKey, s.gameId), image); } catch { /* Storage unavailable. */ }
  }, [draftKey, flattened, setDraft, s.gameId]);
  useEffect(() => {
    let active = true;
    clear();
    if (draft) {
      const image = new Image();
      image.onload = () => { if (active) { canvas.current?.getContext('2d')?.drawImage(image, 0, 0, BACKING, BACKING); restored.current = true; } };
      image.onerror = () => { restored.current = true; };
      image.src = draft;
    } else restored.current = true;
    return () => { active = false; };
  // Restore once per canvas appearance; later draft updates come
  // from the canvas itself. `picking` flips once, before any drawing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking]);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [save]);
  const submit = useCallback(() => {
    if (sent.current || done || !canvas.current || !restored.current) return;
    save();
    sent.current = true;
    setLocked(true);
    drawing.current = false;
    g.submitSketch(flattened());
  }, [done, flattened, g.submitSketch, save]);
  useEffect(() => { if (now >= g.view!.deadline) submit(); }, [now, submit, g.view]);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - bounds.left) * BACKING / bounds.width, (e.clientY - bounds.top) * BACKING / bounds.height];
  };
  const strokeStyle = (ctx: CanvasRenderingContext2D) => {
    // A real eraser: destination-out removes ink instead of painting white
    // over it (which would smear over other strokes and the AI remake).
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = size * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };
  // Guest Star pick screen (see `picking` above): the clock runs
  // during the pick — choosing fast leaves more drawing time.
  if (picking) {
    const cat = guestCategory(s.guestCategory);
    return <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:max-w-6xl">
      <header className="flex items-center justify-between"><RoundPips round={s.round} total={s.totalRounds} /><TimerRing deadline={g.view!.deadline} duration={s.duration} /></header>
      <section className="chunk flex flex-1 flex-col items-center justify-center gap-4 p-5 text-center">
        <p className="font-display text-3xl">Pick your star {cat.icon}</p>
        <p className="-mt-2 max-w-md font-bold text-ink/70">You were dealt 4 {cat.name} stars. Pick the one you want to draw — the clock is already running!</p>
        <div className="grid w-full max-w-md grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          {g.privateRound!.options!.map((term) => (
            <button key={term} type="button" onClick={() => g.pickGuestTerm(term)} className="chunk bg-white px-4 py-3 text-lg font-extrabold transition-transform hover:-translate-y-0.5">
              {term}
            </button>
          ))}
        </div>
      </section>
    </div>;
  }
  return <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:max-w-6xl">
    <header className="flex items-center justify-between"><RoundPips round={s.round} total={s.totalRounds} /><TimerRing deadline={g.view!.deadline} duration={s.duration} /></header>
    <div className="no-scrollbar grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:overflow-visible">
    <section className="chunk p-3 text-center sm:p-4 lg:col-start-1 lg:row-start-1"><p className="text-sm font-bold sm:text-base">Your secret drawing challenge</p><h1 className="font-display text-3xl sm:text-4xl">{g.privateRound?.round === s.round ? g.privateRound.word : 'Receiving subject…'}</h1><p className="font-bold">{Math.round(s.duration / 1000)} seconds. Draw your subject clearly. No letters!</p>{g.privateRound?.round === s.round && g.privateRound.ref && refOk && (
      <figure className="mt-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={g.privateRound.ref} alt="Reference picture of your meme — copy it" referrerPolicy="no-referrer" onError={() => setRefOk(false)} className="mx-auto max-h-28 w-auto max-w-full rounded-xl border-[3px] border-ink bg-white object-contain lg:max-h-48" />
        <figcaption className="pt-1.5 text-sm font-bold text-ink/70">Reference — copy this picture!</figcaption>
      </figure>
    )}</section>
    <div className="flex items-start justify-center lg:col-start-2 lg:row-span-2 lg:row-start-1">
    <canvas ref={canvas} width={BACKING} height={BACKING} aria-label="Drawing canvas. Drag to draw your secret subject." className="chunk mx-auto aspect-square w-[min(100%,384px,34dvh)] touch-none bg-white lg:w-[min(100%,58dvh)]" onPointerDown={e => {
      if (done || !restored.current || now >= g.view!.deadline) return;
      e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true;
      const ctx = e.currentTarget.getContext('2d')!; const [x, y] = point(e);
      strokeStyle(ctx);
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y);
    }} onPointerMove={e => { if (!drawing.current || done) return; const ctx = e.currentTarget.getContext('2d')!; const [x, y] = point(e); ctx.lineTo(x, y); ctx.stroke(); }} onPointerUp={() => { drawing.current = false; save(); }} onPointerCancel={() => { drawing.current = false; save(); }} />
    </div>
    <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-2">
    <div className="flex flex-wrap justify-center gap-2">
      {['#17141F', '#FF4D4D', '#3DB8FF', '#31D6A0', '#FFD21F'].map(c => <button type="button" key={c} disabled={done} onClick={() => { setColor(c); setEraser(false); }} aria-label={`Ink ${c}`} aria-pressed={!eraser && color === c} className={`h-10 w-10 rounded-full border-[3px] border-ink ${!eraser && color === c ? 'ring-4 ring-white' : ''}`} style={{ background: c }} />)}
      <button type="button" disabled={done} onClick={() => setEraser(v => !v)} aria-label="Eraser" aria-pressed={eraser} className={`flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-ink bg-white text-lg ${eraser ? 'ring-4 ring-white' : ''}`}>🧽</button>
      <label className="flex items-center gap-2 font-bold">Brush <select aria-label="Brush size" disabled={done} value={size} onChange={e => setSize(Number(e.target.value))} className="min-h-[40px] rounded-xl border-[3px] border-ink bg-white px-2 text-base font-bold"><option value={4}>Thin</option><option value={7}>Medium</option><option value={16}>Thick</option></select></label>
      <Button small disabled={done} onClick={() => { clear(); save(); }}>Clear</Button>
    </div>
    </div>
    </div>
    {/* Pinned below the scrolling area: the finish button is always on screen, even on short phones. */}
    <footer className="flex shrink-0 flex-col gap-1.5 lg:mx-auto lg:w-full lg:max-w-md">
      <Button tone="mint" disabled={done} onClick={submit}>{done ? 'Doodle locked in' : 'Finish doodle'}</Button>
      <p className="text-center text-sm font-bold">{s.submitted.length} of {s.players.filter(p => p.online).length} ready. The AI will turn your sketch into a clear, realistic image.</p>
    </footer>
  </div>;
}
