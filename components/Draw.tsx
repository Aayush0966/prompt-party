'use client';
import { useEffect, useRef, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { useRoomDraft } from '@/lib/useRoomDraft';
import { Button, RoundPips, TimerRing, useNow } from './ui';

export default function Draw({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const draftKey = `${s.code}_${s.round}_sketch`;
  const [draft, setDraft] = useRoomDraft(draftKey);
  const restored = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const sent = useRef(false);
  const [locked, setLocked] = useState(false);
  const [color, setColor] = useState('#17141F');
  const [size, setSize] = useState(7);
  const now = useNow();
  const done = locked || s.submitted.includes(g.meId);
  const clear = () => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 384, 384); }
  };
  const save = () => {
    if (!canvas.current || !restored.current) return;
    const image = canvas.current.toDataURL('image/jpeg', 0.65);
    setDraft(image);
    try { sessionStorage.setItem(`pp_draft_${draftKey}`, image); } catch { /* Storage unavailable. */ }
  };
  useEffect(() => {
    let active = true;
    clear();
    if (draft) {
      const image = new Image();
      image.onload = () => { if (active) { canvas.current?.getContext('2d')?.drawImage(image, 0, 0, 384, 384); restored.current = true; } };
      image.onerror = () => { restored.current = true; };
      image.src = draft;
    } else restored.current = true;
    return () => { active = false; };
  // Restore once; later draft updates come from the canvas itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  });
  const submit = () => {
    if (sent.current || done || !canvas.current || !restored.current) return;
    save();
    sent.current = true;
    setLocked(true);
    drawing.current = false;
    g.submitSketch(canvas.current.toDataURL('image/jpeg', 0.65));
  };
  useEffect(() => { if (now >= g.view!.deadline) submit(); });
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - bounds.left) * 384 / bounds.width, (e.clientY - bounds.top) * 384 / bounds.height];
  };
  return <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-4">
    <header className="flex items-center justify-between"><RoundPips round={s.round} total={s.totalRounds} /><TimerRing deadline={g.view!.deadline} duration={s.duration} /></header>
    <section className="chunk p-4 text-center"><p className="font-bold">Your secret drawing challenge</p><h1 className="font-display text-4xl">{g.privateRound?.round === s.round ? g.privateRound.word : 'Receiving subject…'}</h1><p className="font-bold">20 seconds. Draw badly. No letters!</p></section>
    <canvas ref={canvas} width={384} height={384} aria-label="Drawing canvas. Drag to draw your secret subject." className="chunk mx-auto aspect-square w-full max-w-[384px] touch-none bg-white" onPointerDown={e => {
      if (done || !restored.current || now >= g.view!.deadline) return;
      e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true;
      const ctx = e.currentTarget.getContext('2d')!; const [x, y] = point(e);
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.arc(x, y, size / 2, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y);
    }} onPointerMove={e => { if (!drawing.current || done) return; const ctx = e.currentTarget.getContext('2d')!; const [x, y] = point(e); ctx.lineTo(x, y); ctx.stroke(); }} onPointerUp={() => { drawing.current = false; save(); }} onPointerCancel={() => { drawing.current = false; save(); }} />
    <div className="flex flex-wrap justify-center gap-2">
      {['#17141F', '#FF4D4D', '#3DB8FF', '#31D6A0', '#FFD21F', '#ffffff'].map(c => <button type="button" key={c} disabled={done} onClick={() => setColor(c)} aria-label={c === '#ffffff' ? 'Eraser' : `Ink ${c}`} aria-pressed={color === c} className={`h-10 w-10 rounded-full border-[3px] border-ink ${color === c ? 'ring-4 ring-white' : ''}`} style={{ background: c }} />)}
      <label className="flex items-center gap-2 font-bold">Brush <select aria-label="Brush size" disabled={done} value={size} onChange={e => setSize(Number(e.target.value))}><option value={4}>Thin</option><option value={7}>Medium</option><option value={16}>Thick</option></select></label>
      <Button small disabled={done} onClick={() => { clear(); save(); }}>Clear</Button>
    </div>
    <Button tone="mint" disabled={done} onClick={submit}>{done ? 'Doodle locked in' : 'Finish doodle'}</Button>
    <p className="text-center font-bold">{s.submitted.length} of {s.players.filter(p => p.online).length} ready. The AI will remake your sketch.</p>
  </div>;
}
