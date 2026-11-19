'use client';
import { useEffect, useRef, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, MiniBoard, TimerRing } from './ui';

// Sabotage Party, reworked: the round deals a theme, everyone prompts on
// it, and the AI secretly picks ONE prompt at random, rewrites it in its
// own way and recreates that image. The party discusses the images, then
// votes Among Us-style for whose image was sabotaged.
export default function Sabotage({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const [pick, setPick] = useRoomDraft(`${s.code}_${s.round}_sabvote`, s.gameId);
  const [message, setMessage] = useState('');
  const chatRef = useRef<HTMLOListElement>(null);
  const r = s.sabotageResult;
  const player = (id: string) => s.players.find(p => p.id === id);
  const voting = s.phase === 'vote' && !r;
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.discussion.length]);
  // Among Us voter board data: for each player, who voted for them.
  const votersFor = (target: string) => (r ? Object.keys(r.votes).filter(voter => r.votes[voter] === target) : []);

  // Every picture is labelled with its maker: the vote is for a player,
  // so the discussion and the vote are both about whose image it is.
  // Only which image was recreated stays secret until the reveal.
  // During the vote the pictures themselves are the vote buttons — there
  // is deliberately no second set of name buttons duplicating them.
  const gallery = (
    <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto sm:grid-cols-4">{s.gallery.map((id, i) => {
      const ownerId = s.imageOwners[id];
      const owner = ownerId ? player(ownerId) : undefined;
      const isMine = ownerId === g.meId;
      const voted = voting && pick === ownerId;
      const canVote = !!(voting && ownerId && !pick && !s.guessed.includes(g.meId));
      const cast = () => { if (canVote && ownerId) { setPick(ownerId); g.submitVote(ownerId); } };
      const sabotagedCard = !!r && ownerId === r.owner;
      return <figure key={id} className={`chunk overflow-hidden p-2 ${voted ? 'bg-sun' : ''} ${sabotagedCard ? 'bg-bubblegum' : ''} ${canVote ? 'cursor-pointer' : ''}`} role={canVote ? 'button' : undefined} tabIndex={canVote ? 0 : undefined} aria-label={owner ? `Picture ${i + 1} by ${owner.name}${voted ? ', your vote' : ''}` : `Picture ${i + 1}`} onClick={cast} onKeyDown={e => { if (canVote && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cast(); } }}>{g.images[id] ? <img src={g.images[id]} alt={`AI image, picture ${i + 1} of ${s.gallery.length}${owner ? ` by ${owner.name}` : ''}`} className="aspect-square w-full rounded-xl object-cover" /> : <div className="skeleton aspect-square animate-shimmer" />}<figcaption className="pt-2 text-center font-extrabold">Picture {i + 1}{owner ? ` · ${owner.name}` : ''}{isMine ? ' (you)' : ''}{voted ? ' · your vote' : ''}{sabotagedCard ? ' · SABOTAGED' : ''}</figcaption></figure>;
    })}</div>
  );

  const resultPanel = r ? (
    <section className="chunk shrink-0 bg-sun p-4 text-center">
      <p className="text-xl font-extrabold">The AI sabotaged {player(r.owner)?.name}’s image!</p>
      <p className="font-bold">{player(r.owner)?.name} prompted: “{r.prompt}”</p>
      <p className="font-bold">The AI secretly used its own prompt: “{r.aiPrompt}”</p>
      <p className="font-bold">{r.caught ? 'Caught! Every correct voter earns 200.' : r.accused ? `${player(r.accused)?.name} took the most votes — wrong image. ${player(r.owner)?.name} earns 300.` : `No clear winner in the vote — ${player(r.owner)?.name} earns 300.`}</p>
    </section>
  ) : null;

  // Among Us-style reveal board: each player's card shows the icons of
  // the players who voted for them, so the whole vote is visible at once.
  const voterBoard = r ? (
    <ul className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-1">{s.creators.map(id => {
      const voters = votersFor(id);
      return <li key={id} className={`chunk p-3 ${id === r.owner ? 'bg-bubblegum' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-extrabold"><Avatar index={player(id)?.avatar ?? 0} size={32} />{player(id)?.name}{id === r.owner ? ' 😈 sabotaged' : ''}</span>
          <span className="rounded-full border-[3px] border-ink bg-white px-2 py-0.5 font-display text-lg">{voters.length} {voters.length === 1 ? 'vote' : 'votes'}</span>
        </div>
        {voters.length ? <div className="mt-2 flex items-center gap-2"><span className="text-sm font-bold">Voted by</span><span className="flex -space-x-1.5">{voters.map(v => <span key={v} className="rounded-full border-2 border-ink bg-white" title={player(v)?.name}><Avatar index={player(v)?.avatar ?? 0} size={24} /></span>)}</span><span className="text-sm font-bold">{voters.map(v => player(v)?.name).join(', ')}</span></div> : <p className="mt-2 text-sm font-bold text-ink/60">Nobody voted for them.</p>}
      </li>;
    })}</ul>
  ) : null;

  return <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3">
    <header className="flex items-center justify-between gap-3"><h1 className="font-display text-4xl">{r ? r.caught ? 'Sabotage caught!' : 'Sabotage slipped through!' : s.phase === 'discuss' ? 'Spot the sabotaged image' : 'Vote out the sabotage'}</h1><TimerRing deadline={g.view!.deadline} duration={s.duration} /></header>
    <p className="chunk inline-flex items-center gap-2 self-start bg-sun px-4 py-2 font-display text-xl">🎨 Theme: {s.challenge}</p>
    <MiniBoard players={s.players} meId={g.meId} />
    {r ? (
      <div className="flex min-h-0 flex-1 flex-col gap-3 xl:flex-row">
        <div className="order-2 flex min-h-0 flex-1 xl:order-1">{gallery}</div>
        <div className="order-1 flex min-h-0 flex-1 flex-col gap-3 xl:order-2 xl:w-[400px] xl:flex-none">
          {resultPanel}
          {voterBoard}
        </div>
      </div>
    ) : (
      <>
        <p className="chunk p-4 font-bold">One of these images was secretly recreated by the AI from its own prompt — the rest are exactly what their makers asked for. {s.phase === 'discuss' ? 'Discuss, then vote when the timer ends.' : 'Tap the image you think it is. Anyone can vote for anyone — even themselves.'}</p>
        <div className="flex min-h-0 flex-1 flex-col gap-3 xl:flex-row">
          {gallery}
          <section className="chunk flex flex-col gap-3 p-3 xl:w-[380px] xl:shrink-0" aria-label="Round discussion">
            <h2 className="font-display text-2xl">Party chat</h2>
            <ol ref={chatRef} className="flex max-h-32 flex-col gap-2 overflow-y-auto break-words xl:max-h-none xl:min-h-0 xl:flex-1" aria-live="polite">{s.discussion.length === 0 && <li className="font-bold text-ink/55">No messages yet — start the accusations!</li>}{s.discussion.map(m => <li key={m.id}><strong>{player(m.player)?.name}: </strong>{m.text}</li>)}</ol>
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (voting || !message.trim()) return; g.sendChat(message); setMessage(''); }}><input aria-label="Discussion message" className="field min-w-0" maxLength={200} value={message} disabled={voting} onChange={e => setMessage(e.target.value)} placeholder={voting ? 'Chat paused' : 'Which one is fake?'} /><Button small type="submit" disabled={voting || !message.trim()}>Send</Button></form>
            {voting && <p className="text-sm font-bold text-ink/70">Voting is open — chat is paused until the reveal.</p>}
          </section>
        </div>
        {s.phase === 'vote' && <p className="text-center font-bold">{s.guessed.length} votes locked in. {pick ? 'Your vote is secret until the reveal.' : 'Tap a picture to vote.'}</p>}
      </>
    )}
    {g.isHost && s.phase !== 'vote' && <Button small onClick={g.skip}>{r ? 'Round results' : 'Open voting'}</Button>}
  </div>;
}
