'use client';

import { useEffect, useRef, useState } from 'react';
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
  const sent = useRef(false);
  const now = useNow();

  const done = locked || s.submitted.includes(g.meId);
  const hasWord = s.mode === 'impostor' ? g.privateRound?.round === s.round && !!g.privateRound.word : true;
  // Text-only Impostor: the line you write IS the clue everyone debates —
  // no picture is drawn from it.
  const textOnly = s.mode === 'impostor' && s.textOnly;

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
      ? s.impostorCount > 1
        ? 'Keep your word secret. Two players have a different word.'
        : 'Keep your word secret. One player has a different word.'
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
      : s.challenge;

  const formSection = (
    <section className="flex flex-col gap-3">
      <label htmlFor="prompt" className="text-lg font-extrabold">
        {textOnly ? 'Describe your word in one line' : 'Write the prompt the AI will draw'}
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
            : 'A dragon mansion with a lava moat and a tiny mailbox'
        }
      />
      <div className="flex items-start justify-between gap-3 text-sm font-bold">
        <span>
          {s.mode === 'impostor'
            ? textOnly
              ? 'Everyone will read your clue — don’t name the word. Discuss the odd clue out afterward.'
              : 'Show your word through the image. Discuss the odd image out afterward.'
            : s.mode === 'sabotage'
              ? 'Prompt anything on the theme. The AI will secretly sabotage one player’s image — it could be yours.'
              : 'The AI will draw exactly what you write.'}
        </span>
        <span className="tabular-nums">{text.length}</span>
      </div>
      <Button tone="mint" disabled={!text.trim() || done || timedOut} onClick={submit} className="w-full">
        {done ? 'Locked in' : timedOut ? 'Time’s up — moving on…' : 'Lock it in'}
      </Button>
      {!done && !timedOut && <p className="text-center text-xs font-bold text-ink/65 [@media(max-height:700px)]:hidden">or press Enter to lock it in · Shift+Enter for a new line</p>}
      {timedOut && !done && (
        <p role="status" className="chunk p-3 text-center font-bold">
          Time’s up — moving on…
        </p>
      )}
    </section>
  );

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-4 overflow-hidden px-4 py-4">
      <header className="flex items-center justify-between">
        <RoundPips round={s.round} total={s.totalRounds} />
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      {/* The card and the form scroll together, so the lock-in button stays
          reachable on short phones and with the on-screen keyboard open. */}
      <div className="no-scrollbar -mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
      <section className="chunk -rotate-1 p-4 sm:p-7">
        <p className="text-base font-bold text-ink/70">{cardSubtitle}</p>
        <h1 className="font-display text-[clamp(2rem,7.5vw,3.4rem)] leading-[1.05]">{cardTitle}</h1>
        {s.mode === 'impostor' && wordMissing && !hasWord && (
          <Button small tone="white" className="mt-3" onClick={g.requestRoundDetails}>
            Try again
          </Button>
        )}
      </section>

      {formSection}
      </div>

      <ul className="flex shrink-0 flex-wrap justify-center gap-4 [@media(max-height:700px)]:gap-2" aria-label="Who has locked in">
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
