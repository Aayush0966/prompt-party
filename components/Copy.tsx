'use client';

import { useEffect, useRef, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, RoundPips, TimerRing, VoterChips, galleryGridStyle, useNow } from './ui';

// Copy the Picture: everyone studies the same AI-made target, writes a
// prompt to recreate it, the AI redraws everyone's words, and the room
// votes for the copy that matches the target best. Makers stay hidden
// behind the pictures until the reveal.
export default function Copy({ g }: { g: GameApi }) {
  const s = g.view!.state;
  if (s.phase === 'write') return <CopyWrite g={g} />;
  if (s.phase === 'vote') return <CopyVote g={g} />;
  return <CopyReveal g={g} />;
}

function TargetCard({ g, caption }: { g: GameApi; caption: string }) {
  const s = g.view!.state;
  const target = s.targetImage ? g.images[s.targetImage] : undefined;
  const requestImage = g.requestImage;
  useEffect(() => {
    if (!s.targetImage || target || !requestImage) return;
    const t = setTimeout(() => requestImage(s.targetImage), 1500);
    return () => clearTimeout(t);
  }, [s.targetImage, target, requestImage]);
  return (
    <figure className="chunk p-2">
      {target ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={target} alt="The target picture" className="aspect-square w-full rounded-2xl border-[3px] border-ink object-cover" />
      ) : (
        <div className="skeleton flex aspect-square w-full animate-shimmer items-center justify-center rounded-2xl border-[3px] border-ink text-center text-base font-bold">
          Target arriving...
        </div>
      )}
      <figcaption className="px-1 pb-1 pt-2 text-center text-sm font-extrabold">{caption}</figcaption>
    </figure>
  );
}

function CopyWrite({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const [text, setText] = useRoomDraft(`${s.code}_${s.round}_copy`, s.gameId);
  const [locked, setLocked] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const sent = useRef(false);
  const now = useNow();

  const done = locked || s.submitted.includes(g.meId);

  const submit = () => {
    const t = text.trim();
    if (!t || sent.current) return;
    sent.current = true;
    setLocked(true);
    g.submitPrompt(t);
  };

  useEffect(() => {
    if (now < deadline) return;
    setTimedOut(true);
    if (text.trim()) submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, deadline, text]);

  const sendDraft = g.sendDraft;
  useEffect(() => {
    if (done || timedOut || !sendDraft) return;
    const t = setTimeout(() => sendDraft(text), 400);
    return () => clearTimeout(t);
  }, [text, done, timedOut, sendDraft]);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-4 overflow-hidden px-4 py-4 lg:max-w-6xl">
      <header className="flex items-center justify-between">
        <RoundPips round={s.round} total={s.totalRounds} />
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto lg:flex-row lg:items-start lg:gap-6 lg:overflow-visible">
        <div className="mx-auto w-[min(100%,36dvh)] shrink-0 lg:w-[min(100%,44dvh)]">
          <TargetCard g={g} caption="🎯 Copy this picture" />
        </div>
        <section className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="font-display text-[clamp(1.7rem,5vw,2.6rem)] leading-[1.05]">Recreate it with words</h1>
          <label htmlFor="copy-prompt" className="text-lg font-extrabold">
            Write the prompt that draws this picture
          </label>
          <textarea
            id="copy-prompt"
            className="field min-h-[92px] resize-none"
            rows={4}
            readOnly={done}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!done && !timedOut) submit();
              }
            }}
            placeholder="Name everything you see: subject, colors, place, style…"
          />
          <div className="flex items-start justify-between gap-3 text-sm font-bold">
            <span>Details win. The AI redraws everyone&apos;s words, then the room votes for the closest copy.</span>
            <span className="tabular-nums">{text.length}</span>
          </div>
          <Button tone="mint" disabled={!text.trim() || done || timedOut} onClick={submit} className="w-full">
            {done ? 'Locked in' : timedOut ? 'Time’s up — moving on…' : 'Lock it in'}
          </Button>
          {!done && !timedOut && <p className="text-center text-xs font-bold text-ink/65">or press Enter to lock it in · Shift+Enter for a new line</p>}
          {timedOut && !done && (
            <p role="status" className="chunk p-3 text-center font-bold">
              Time’s up — moving on…
            </p>
          )}
        </section>
      </div>

      <ul className="flex flex-wrap justify-center gap-4 pt-2" aria-label="Who has locked in">
        {s.players.map((p) => {
          const ok = s.submitted.includes(p.id);
          return (
            <li key={p.id} className={`flex flex-col items-center gap-1 ${p.online ? '' : 'opacity-40'}`} aria-label={ok ? `${p.name} locked in` : p.name}>
              <span className="relative">
                <Avatar index={p.avatar} size={52} className={ok ? '' : 'animate-wiggle'} />
                {ok && (
                  <span className="absolute -bottom-1 -right-1 flex h-6 w-6 animate-pop items-center justify-center rounded-full border-[3px] border-ink bg-mint text-xs font-extrabold" aria-hidden>
                    ✓
                  </span>
                )}
                {ok && <span className="sr-only">locked in</span>}
              </span>
              <span className="max-w-[4.5rem] truncate text-xs font-bold">{p.name}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CopyVote({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const [pick, setPick] = useRoomDraft(`${s.code}_${s.round}_copyvote`, s.gameId);
  const voted = s.guessed.includes(g.meId);
  const myPick = voted ? pick : '';

  const vote = (ownerId: string) => {
    if (voted) return;
    setPick(ownerId);
    g.submitVote(ownerId);
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:max-w-6xl">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl leading-none">Which copy matches best?</h1>
          <p className="mt-1 font-bold" role="status">
            {s.guessed.length} vote{s.guessed.length === 1 ? '' : 's'} in. Tap the copy closest to the target.
          </p>
        </div>
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden lg:flex-row lg:gap-6">
        <div className="mx-auto w-[min(100%,24dvh)] shrink-0 lg:w-[280px] lg:self-start">
          <TargetCard g={g} caption="🎯 The target" />
        </div>
        {/* Fit-first gallery: rows share the available height equally
            (galleryGridStyle), so 2 or 8 copies all stay on screen —
            pictures shrink, nothing scrolls, nothing is cropped. */}
        <div className="grid min-h-0 min-w-0 flex-1 gap-3" style={galleryGridStyle(s.gallery.length)}>
          {s.gallery.map((id) => {
            const ownerId = s.imageOwners[id];
            const isPick = !!ownerId && myPick === ownerId;
            const voters = ownerId ? Object.entries(s.copyVotes).filter(([, owner]) => owner === ownerId).map(([voter]) => voter) : [];
            return (
              <figure
                key={id}
                role="button"
                tabIndex={0}
                aria-pressed={isPick}
                aria-label={isPick ? 'Your voted copy' : 'Vote for this copy'}
                onClick={() => ownerId && vote(ownerId)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && ownerId) {
                    e.preventDefault();
                    vote(ownerId);
                  }
                }}
                className={`relative flex min-h-0 min-w-0 flex-col rounded-2xl border-[3px] border-ink p-1.5 shadow-chunk-sm transition ${
                  isPick ? 'bg-sun' : voted ? 'bg-white opacity-80' : 'cursor-pointer bg-white hover:-translate-y-0.5'
                }`}
              >
                <span className="relative block min-h-0 flex-1">
                  {g.images[id] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.images[id]} alt="A player's copy of the target" className="absolute inset-0 h-full w-full rounded-xl object-contain" />
                  ) : (
                    <div className="skeleton absolute inset-0 animate-shimmer rounded-xl" aria-hidden />
                  )}
                  {voters.length > 0 && (
                    <span className="absolute bottom-1 left-1">
                      <VoterChips voters={voters} players={s.players} />
                    </span>
                  )}
                </span>
                <figcaption className="flex items-center justify-center px-1 py-1 text-center text-xs font-extrabold">
                  {isPick ? '✓ your vote' : ' '}
                </figcaption>
              </figure>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CopyReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const r = s.copyResult;
  if (!r) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 py-4 text-center">
        <div className="skeleton h-40 w-40 animate-shimmer rounded-2xl border-[3px] border-ink" aria-hidden />
        <h1 className="font-display text-3xl">Counting the votes…</h1>
      </div>
    );
  }
  const byId = (id: string) => s.players.find((p) => p.id === id);
  const winner = r.winner ? byId(r.winner) : null;
  const winnerEntry = r.winner ? r.entries.find((e) => e.owner === r.winner) : null;
  const points = (owner: string, votes: number) => votes * 50 + (r.winner === owner ? 100 : 0);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:max-w-6xl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl leading-none">
            {winner ? (
              <>
                {winner.name}&apos;s copy wins! <span aria-hidden>🏆</span>
              </>
            ) : (
              'It’s a tie for best copy!'
            )}
          </h1>
          <p className="mt-1 font-bold">
            The target was made from: <span className="italic">“{r.targetPrompt}”</span>
          </p>
        </div>
        {g.isHost && (
          <Button small tone="sun" onClick={g.skip}>
            Round results
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto lg:flex-row lg:items-start lg:gap-6 lg:overflow-visible">
        <div className="mx-auto flex w-[min(100%,34dvh)] shrink-0 flex-col gap-3 lg:w-[300px]">
          <TargetCard g={g} caption="🎯 The target" />
          {winnerEntry && (
            <figure className="chunk bg-sun p-2">
              {g.images[winnerEntry.imageId] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={g.images[winnerEntry.imageId]} alt="The winning copy" className="aspect-square w-full rounded-2xl border-[3px] border-ink object-cover" />
              ) : (
                <div className="skeleton aspect-square w-full animate-shimmer rounded-2xl border-[3px] border-ink" aria-hidden />
              )}
              <figcaption className="px-1 pb-1 pt-2 text-center text-sm font-extrabold">🏆 Best copy — {winner?.name}</figcaption>
            </figure>
          )}
        </div>

        <ul className="grid min-w-0 flex-1 grid-cols-1 content-start gap-3 sm:grid-cols-2" aria-label="Every copy and its prompt">
          {[...r.entries]
            .sort((a, b) => b.votes - a.votes)
            .map((e) => {
              const maker = byId(e.owner);
              const pts = points(e.owner, e.votes);
              const voters = Object.keys(r.votes).filter((v) => r.votes[v] === e.owner);
              return (
                <li key={e.imageId} className={`chunk flex gap-3 p-3 ${r.winner === e.owner ? 'bg-sun' : ''}`}>
                  {g.images[e.imageId] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.images[e.imageId]} alt="" className="h-16 w-16 shrink-0 rounded-xl border-[3px] border-ink object-cover" />
                  ) : (
                    <div className="skeleton h-16 w-16 shrink-0 rounded-xl border-[3px] border-ink" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-extrabold">
                      {maker && <Avatar index={maker.avatar} size={22} />}
                      <span className="truncate">
                        {maker?.name ?? 'Someone'}
                        {e.owner === g.meId ? ' (you)' : ''}
                      </span>
                      {r.winner === e.owner && <span aria-label="winning copy">🏆</span>}
                    </p>
                    <p className="text-sm font-bold italic text-ink/75">“{e.prompt}”</p>
                    <p className="mt-1 flex items-center gap-2 text-sm font-extrabold">
                      <span className="rounded-full border-2 border-ink bg-white px-2 py-0.5">
                        {e.votes} vote{e.votes === 1 ? '' : 's'}
                      </span>
                      <VoterChips voters={voters} players={s.players} size={20} />
                      {pts > 0 && <span className="text-ink/70">+{pts}</span>}
                    </p>
                  </div>
                </li>
              );
            })}
        </ul>
      </div>
    </div>
  );
}
