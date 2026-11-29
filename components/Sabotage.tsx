'use client';
import { useEffect, useRef, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, MiniBoard, TimerRing, galleryLayout, GALLERY_CARD } from './ui';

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
    <div {...galleryLayout(s.gallery.length)}>{s.gallery.map((id, i) => {
      const ownerId = s.imageOwners[id];
      const owner = ownerId ? player(ownerId) : undefined;
      const isMine = ownerId === g.meId;
      const voted = voting && pick === ownerId;
      const canVote = !!(voting && ownerId && !pick && !s.guessed.includes(g.meId));
      const cast = () => { if (canVote && ownerId) { setPick(ownerId); g.submitVote(ownerId); } };
      const sabotagedCard = !!r && ownerId === r.owner;
      return <figure key={id} className={`chunk relative flex min-h-0 min-w-0 flex-col p-1.5 ${GALLERY_CARD} ${voted ? 'bg-sun' : ''} ${sabotagedCard ? 'bg-bubblegum' : ''} ${canVote ? 'cursor-pointer' : ''}`} role={canVote ? 'button' : undefined} tabIndex={canVote ? 0 : undefined} aria-label={owner ? `Picture ${i + 1} by ${owner.name}${voted ? ', your vote' : ''}` : `Picture ${i + 1}`} onClick={cast} onKeyDown={e => { if (canVote && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cast(); } }}><span className="relative block min-h-[72px] flex-1">{g.images[id] ? <img src={g.images[id]} alt={`AI image, picture ${i + 1} of ${s.gallery.length}${owner ? ` by ${owner.name}` : ''}`} className="absolute inset-0 h-full w-full rounded-xl object-contain" /> : <div className="skeleton absolute inset-0 animate-shimmer rounded-xl" />}</span><figcaption className="pointer-events-none absolute inset-x-2 bottom-2 mx-auto w-fit max-w-[calc(100%-1rem)] truncate rounded-full border-2 border-ink bg-white px-2.5 py-0.5 text-center text-sm font-extrabold shadow-chunk-sm">{owner ? owner.name : `Picture ${i + 1}`}{isMine ? ' (you)' : ''}{voted ? ' · your vote' : ''}{sabotagedCard ? ' · SABOTAGED' : ''}</figcaption></figure>;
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
    <ul className="no-scrollbar grid min-h-0 flex-1 content-start gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-1">{s.creators.map(id => {
      const voters = votersFor(id);
      return <li key={id} className={`chunk flex items-center justify-between gap-2 p-2 ${id === r.owner ? 'bg-bubblegum' : ''}`}>
        <span className="flex min-w-0 items-center gap-2 font-extrabold"><Avatar index={player(id)?.avatar ?? 0} size={28} /><span className="truncate">{player(id)?.name}</span>{id === r.owner ? <span aria-label="sabotaged">😈</span> : null}</span>
        <span className="flex shrink-0 items-center gap-2">{voters.length > 0 && <span className="flex -space-x-1.5" title={voters.map(v => player(v)?.name).join(', ')}>{voters.map(v => <span key={v} className="rounded-full border-2 border-ink bg-white"><Avatar index={player(v)?.avatar ?? 0} size={22} /></span>)}</span>}<span className="rounded-full border-[3px] border-ink bg-white px-2 py-0.5 font-display">{voters.length} {voters.length === 1 ? 'vote' : 'votes'}</span></span>
      </li>;
    })}</ul>
  ) : null;

  return <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3">
    <header className="flex items-center justify-between gap-3"><h1 className="font-display text-4xl">{r ? r.caught ? 'Sabotage caught!' : 'Sabotage slipped through!' : s.phase === 'discuss' ? 'Spot the sabotaged image' : 'Vote out the sabotage'}</h1>{!r && s.phase === 'discuss' && <TimerRing deadline={g.view!.deadline} duration={s.duration} />}</header>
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
        <div className="flex min-h-0 flex-1 flex-col gap-3 xl:flex-row">
          {gallery}
          <section className="chunk flex flex-col gap-3 p-3 xl:w-[380px] xl:shrink-0" aria-label="Round discussion">
            <h2 className="font-display text-2xl">Party chat</h2>
            <ol ref={chatRef} className="no-scrollbar flex max-h-32 flex-col gap-2 overflow-y-auto break-words xl:max-h-none xl:min-h-0 xl:flex-1" aria-live="polite">{s.discussion.length === 0 && <li className="font-bold text-ink/55">No messages yet — start the accusations!</li>}{s.discussion.map(m => { const speaker = player(m.player); return <li key={m.id} className="flex items-start gap-2"><Avatar index={speaker?.avatar ?? 0} size={22} className="mt-0.5 shrink-0" /><p className="min-w-0"><strong>{speaker?.name}: </strong>{m.text}</p></li>; })}</ol>
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (voting || !message.trim()) return; g.sendChat(message); setMessage(''); }}><input aria-label="Discussion message" className="field min-w-0" maxLength={200} value={message} disabled={voting} onChange={e => setMessage(e.target.value)} placeholder={voting ? 'Chat paused' : 'Which one is fake?'} /><Button small type="submit" disabled={voting || !message.trim()}>Send</Button></form>
            {voting && <p className="text-sm font-bold text-ink/70">Voting is open — chat is paused until the reveal.</p>}
          </section>
        </div>
        {s.phase === 'vote' && <div className="flex flex-col items-center gap-1.5"><p className="text-center font-bold">{s.guessed.length} votes locked in. {pick ? 'Your vote is secret until the reveal.' : 'Tap a picture to vote.'}</p><ul className="flex flex-wrap justify-center gap-2" aria-label="Who has voted">{s.players.map(pl => { const has = s.guessed.includes(pl.id); return <li key={pl.id} className={`relative ${has ? '' : 'opacity-40'}`} title={has ? `${pl.name} has voted` : `${pl.name} has not voted yet`}><Avatar index={pl.avatar} size={30} />{has && <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-ink bg-mint text-[9px] font-extrabold" aria-hidden>✓</span>}</li>; })}</ul></div>}
      </>
    )}
    {g.isHost && s.phase !== 'vote' && <Button small onClick={g.skip}>{r ? 'Round results' : 'Open voting'}</Button>}
  </div>;
}
