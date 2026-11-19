'use client';

import { useEffect, useRef, useState } from 'react';
import { heldAlbumImage } from '@/lib/albums';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, RoundPips, TimerRing, useNow } from './ui';

export default function Write({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const [text, setText] = useRoomDraft(`${s.code}_${s.round}_prompt`, s.gameId);
  const [locked, setLocked] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [wordMissing, setWordMissing] = useState(false);
  const [imgError, setImgError] = useState(false);
  const sent = useRef(false);
  const now = useNow();

  const done = locked || s.submitted.includes(g.meId);
  const hasWord = s.mode === 'impostor' ? g.privateRound?.round === s.round && !!g.privateRound.word : true;
  const heldImageId = s.mode === 'classic' ? heldAlbumImage(s.albums, s.heldAlbums, g.meId) : null;
  const holdingAlbum = s.mode !== 'classic' || !s.heldAlbums || Boolean(s.heldAlbums[g.meId]);
  const isDescribe = s.mode === 'classic' && Boolean(heldImageId);
  const heldImage = heldImageId ? g.images[heldImageId] : undefined;

  useEffect(() => {
    setImgError(false);
  }, [heldImageId]);

  const requestImage = g.requestImage;
  useEffect(() => {
    if (!isDescribe || !heldImageId || heldImage || !requestImage) return;
    const t = setTimeout(() => requestImage(heldImageId), 2500);
    return () => clearTimeout(t);
  }, [isDescribe, heldImageId, heldImage, requestImage]);

  const submit = () => {
    const t = text.trim();
    if (!t || sent.current || !holdingAlbum) return;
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
    if (done || timedOut || !holdingAlbum || !sendDraft) return;
    const t = setTimeout(() => sendDraft(text), 400);
    return () => clearTimeout(t);
  }, [text, done, timedOut, holdingAlbum, sendDraft]);

  useEffect(() => {
    if (s.mode !== 'impostor' || hasWord) {
      setWordMissing(false);
      return;
    }
    const t = setTimeout(() => setWordMissing(true), 8000);
    return () => clearTimeout(t);
  }, [s.mode, hasWord]);

  const cardSubtitle =
    s.mode === 'impostor'
      ? 'Keep your word secret. One player has a different word.'
      : isDescribe
        ? `Round ${s.round} · Describe what you see`
        : s.mode === 'classic'
          ? 'Round 1 · Start your album'
          : s.mode === 'sabotage'
            ? 'This round’s theme — prompt anything related to it'
            : 'This round’s challenge';

  const cardTitle =
    s.mode === 'impostor'
      ? hasWord
        ? `Your secret word: ${g.privateRound!.word}`
        : wordMissing
          ? 'Your word didn’t arrive — ask the host to restart the round'
          : 'Receiving your word…'
      : isDescribe
        ? 'Describe what you see'
        : s.mode === 'classic'
          ? 'Write your own starting prompt'
          : s.challenge;

  const formSection = holdingAlbum ? (
    <section className="flex flex-col gap-3">
      <label htmlFor="prompt" className="text-lg font-extrabold">
        {isDescribe ? 'Describe this picture for the next player' : 'Write the prompt the AI will draw'}
      </label>
      <textarea
        id="prompt"
        className="field min-h-[92px] resize-none"
        rows={4}
        readOnly={done}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter locks it in (same as the button); Shift+Enter keeps
          // its usual meaning and adds a new line instead.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!done && !timedOut) submit();
          }
        }}
        placeholder={
          s.mode === 'impostor'
            ? 'Describe your word without naming it…'
            : isDescribe
              ? 'Describe everything happening in this image…'
              : 'A dragon mansion with a lava moat and a tiny mailbox'
        }
      />
      <div className="flex items-start justify-between gap-3 text-sm font-bold">
        <span>
          {s.mode === 'impostor'
            ? 'Show your word through the image. Discuss the odd image out afterward.'
            : s.mode === 'sabotage'
              ? 'Prompt anything on the theme. The AI will secretly sabotage one player’s image — it could be yours.'
              : isDescribe
                ? 'The AI will generate the next picture from your description.'
                : 'A friend will see only the picture and try to describe it.'}
        </span>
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
  ) : (
    <p className="chunk p-5 text-center font-bold" role="status">
      Waiting for the next round…
    </p>
  );

  return (
    <div className={`mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-4 overflow-hidden px-4 py-4 ${isDescribe ? 'lg:max-w-6xl' : ''}`}>
      <header className="flex items-center justify-between">
        <RoundPips round={s.round} total={s.totalRounds} />
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      <section className="chunk -rotate-1 p-5 sm:p-7">
        <p className="text-base font-bold text-ink/70">{cardSubtitle}</p>
        <h1 className="font-display text-[clamp(2rem,7.5vw,3.4rem)] leading-[1.05]">{cardTitle}</h1>
        {s.mode === 'impostor' && wordMissing && !hasWord && (
          <Button small tone="white" className="mt-3" onClick={g.requestRoundDetails}>
            Try again
          </Button>
        )}
      </section>

      {isDescribe ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto lg:flex-row lg:items-start lg:gap-6 lg:overflow-visible">
          <div className="shrink-0 lg:flex-1">
            <div className="chunk mx-auto w-[min(100%,30dvh)] rotate-1 p-2 lg:w-[min(100%,44dvh)]">
              {heldImage && !imgError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={heldImage}
                  alt="Picture to describe"
                  onError={() => setImgError(true)}
                  className="aspect-square w-full rounded-2xl border-[3px] border-ink object-cover"
                />
              ) : (
                <div className="skeleton flex aspect-square w-full animate-shimmer items-center justify-center rounded-2xl border-[3px] border-ink text-center text-base font-bold">
                  Picture arriving...
                </div>
              )}
            </div>
          </div>
          <div className="lg:flex-1">{formSection}</div>
        </div>
      ) : (
        formSection
      )}

      <ul className="mt-auto flex flex-wrap justify-center gap-4 pt-2" aria-label="Who has locked in">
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
