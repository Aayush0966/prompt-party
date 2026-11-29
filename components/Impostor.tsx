'use client';
import { useEffect, useRef, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, MiniBoard, TimerRing, galleryGridStyle, galleryLayout, GALLERY_CARD } from './ui';
export default function Impostor({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const [pick, setPick] = useRoomDraft(`${s.code}_${s.round}_vote`, s.gameId);
  const [message, setMessage] = useState('');
  const chatRef = useRef<HTMLOListElement>(null);
  const r = s.impostorResult;
  const player = (id: string) => s.players.find(p => p.id === id);
  const voting = s.phase === 'vote' && !r;
  // The room knows how many impostors it is hunting; the identities stay
  // secret until the reveal. One impostor reads exactly as before.
  const plural = (r ? r.impostors.length : s.impostorCount) > 1;
  const title = r ? r.caught ? plural ? 'Impostors caught!' : 'Impostor caught!' : plural ? 'Impostors escaped!' : 'Impostor escaped!' : s.phase === 'discuss' ? 'Spot the odd word' : plural ? 'Vote out the impostors' : 'Vote out the impostor';
  const word = g.privateRound?.round === s.round ? g.privateRound.word : null;
  const partnerName = word && g.privateRound?.partner ? player(g.privateRound.partner)?.name : undefined;
  const impostorNames = r ? r.impostors.map((id) => player(id)?.name).filter(Boolean).join(' and ') : '';
  // Text-only Impostor: no pictures — each player's written clue is their
  // card, in player order, so the room debates the words instead.
  const textOnly = s.textOnly;
  const clues = textOnly ? s.players.filter((p) => s.descriptions[p.id]).map((p) => ({ id: p.id, text: s.descriptions[p.id] })) : [];
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.discussion.length]);
  return <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3">
    <header className="flex items-center justify-between gap-3"><h1 className="font-display text-4xl">{title}</h1>{!r && s.phase === 'discuss' && <TimerRing deadline={g.view!.deadline} duration={s.duration} />}</header>
    <MiniBoard players={s.players} meId={g.meId} />
    {r ? <section className="chunk bg-sun p-4 text-center"><p className="text-xl font-extrabold">{impostorNames} {plural ? 'were the impostors' : 'was the impostor'}: “{r.otherWord}”</p><p className="font-bold">Everyone else had “{r.word}”. {r.eliminated ? `${player(r.eliminated)?.name} received the most votes.` : 'The vote was tied or nobody voted.'}</p><p className="font-bold">{r.caught ? 'Team wins! +200 each.' : plural ? 'Impostors win! +300 each.' : 'Impostor wins! +300.'}</p></section> : <p className="chunk inline-flex items-center gap-2 self-start bg-sun px-4 py-2 font-display text-xl">🔤 Your word: {word ?? 'Receiving…'}{partnerName ? ` · Your fellow impostor is ${partnerName}` : ''}</p>}
    {textOnly && !r && <p className="chunk inline-flex items-center gap-2 self-start bg-mint px-4 py-2 text-sm font-extrabold">No pictures this game — the AI limit is out, so you&apos;re playing with words only.</p>}
    {/* Each picture is labelled with its maker from discussion onward: the
        discussion is about the odd picture AND who made it, and tapping a
        picture during voting votes for its maker. The secret words stay hidden.
        Text-only plays the same way with written clues instead of pictures. */}
    <div className="flex min-h-0 flex-1 flex-col gap-3 xl:flex-row">
    {textOnly ? <div className="grid min-h-0 flex-1 gap-3" style={galleryGridStyle(clues.length)}>{clues.map((c) => {
      const owner = player(c.id);
      const isMine = c.id === g.meId;
      const voted = voting && pick === c.id;
      const canVote = !!(voting && !isMine && !pick && !s.guessed.includes(g.meId));
      const cast = () => { if (canVote) { setPick(c.id); g.submitVote(c.id); } };
      return <figure key={c.id} className={`chunk flex min-h-0 min-w-0 flex-col p-3 ${voted ? 'bg-sun' : ''} ${canVote ? 'cursor-pointer' : ''}`} role={canVote ? 'button' : undefined} tabIndex={canVote ? 0 : undefined} aria-label={owner ? `Clue by ${owner.name}${voted ? ', your vote' : ''}` : 'Clue'} onClick={cast} onKeyDown={e => { if (canVote && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cast(); } }}><blockquote className="min-h-0 flex-1 overflow-y-auto text-lg font-bold leading-snug">“{c.text}”</blockquote><figcaption className="shrink-0 pt-2 text-center font-extrabold">{owner ? owner.name : 'Clue'}{isMine ? ' (you)' : ''}{voted ? ' · your vote' : ''}</figcaption></figure>;
    })}</div> : <div {...galleryLayout(s.gallery.length)}>{s.gallery.map((id, i) => {
      const ownerId = s.imageOwners[id];
      const owner = ownerId ? player(ownerId) : undefined;
      const isMine = ownerId === g.meId;
      const voted = voting && pick === ownerId;
      const canVote = !!(voting && ownerId && !isMine && !pick && !s.guessed.includes(g.meId));
      const cast = () => { if (canVote) { setPick(ownerId); g.submitVote(ownerId); } };
      return <figure key={id} className={`chunk relative flex min-h-0 min-w-0 flex-col p-1.5 ${GALLERY_CARD} ${voted ? 'bg-sun' : ''} ${canVote ? 'cursor-pointer' : ''}`} role={canVote ? 'button' : undefined} tabIndex={canVote ? 0 : undefined} aria-label={owner ? `Picture ${i + 1} by ${owner.name}${voted ? ', your vote' : ''}` : `Picture ${i + 1}`} onClick={cast} onKeyDown={e => { if (canVote && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cast(); } }}><span className="relative block min-h-[72px] flex-1">{g.images[id] ? <img src={g.images[id]} alt={`AI image, picture ${i + 1} of ${s.gallery.length}${owner ? ` by ${owner.name}` : ''}`} className="absolute inset-0 h-full w-full rounded-xl object-contain" /> : <div className="skeleton absolute inset-0 animate-shimmer rounded-xl" />}</span><figcaption className="pointer-events-none absolute inset-x-2 bottom-2 mx-auto w-fit max-w-[calc(100%-1rem)] truncate rounded-full border-2 border-ink bg-white px-2.5 py-0.5 text-center text-sm font-extrabold shadow-chunk-sm">{owner ? owner.name : `Picture ${i + 1}`}{isMine ? ' (you)' : ''}{voted ? ' · your vote' : ''}</figcaption></figure>;
    })}</div>}
    {!r && <section className="chunk flex flex-col gap-3 p-3 xl:w-[380px] xl:shrink-0" aria-label="Round discussion">
      <h2 className="font-display text-2xl">Party chat</h2>
      <ol ref={chatRef} className="no-scrollbar flex max-h-48 flex-col gap-2 overflow-y-auto break-words sm:max-h-56 xl:max-h-none xl:min-h-0 xl:flex-1" aria-live="polite">{s.discussion.length === 0 && <li className="font-bold text-ink/55">No messages yet — share a clue!</li>}{s.discussion.map(m => { const speaker = player(m.player); return <li key={m.id} className="flex items-start gap-2"><Avatar index={speaker?.avatar ?? 0} size={22} className="mt-0.5 shrink-0" /><p className="min-w-0"><strong>{speaker?.name}: </strong>{m.text}</p></li>; })}</ol>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (voting || !message.trim()) return; g.sendChat(message); setMessage(''); }}><input aria-label="Discussion message" className="field min-w-0" maxLength={200} value={message} disabled={voting} onChange={e => setMessage(e.target.value)} placeholder={voting ? 'Chat paused' : 'Who seems suspicious?'} /><Button small type="submit" disabled={voting || !message.trim()}>Send</Button></form>
      {voting && <p className="text-sm font-bold text-ink/70">Voting is open — chat is paused until the reveal.</p>}
    </section>}
    </div>
    {s.phase === 'vote' && <div className="flex flex-col items-center gap-1.5"><p className="text-center font-bold">{s.guessed.length} votes locked in. {pick ? 'Your vote is secret until the reveal.' : textOnly ? 'Tap a clue to vote.' : 'Tap a picture to vote.'}</p><ul className="flex flex-wrap justify-center gap-2" aria-label="Who has voted">{s.players.map(pl => { const has = s.guessed.includes(pl.id); return <li key={pl.id} className={`relative ${has ? '' : 'opacity-40'}`} title={has ? `${pl.name} has voted` : `${pl.name} has not voted yet`}><Avatar index={pl.avatar} size={30} />{has && <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-ink bg-mint text-[9px] font-extrabold" aria-hidden>✓</span>}</li>; })}</ul></div>}
    {/* Text-only has no creators (no pictures): the reveal lists who voted, from the vote record itself. */}
    {r && <ul className="grid gap-2 sm:grid-cols-2">{(textOnly ? Object.keys(r.votes) : s.creators).map(id => <li key={id} className="chunk p-3 font-bold">{player(id)?.name} → {r.votes[id] ? player(r.votes[id])?.name : 'did not vote'}</li>)}</ul>}
    {g.isHost && s.phase !== 'vote' && <Button small onClick={g.skip}>{r ? 'Round results' : 'Open voting'}</Button>}
  </div>;
}
