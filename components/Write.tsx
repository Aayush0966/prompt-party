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
    // Runs on the timer tick once the deadline passes; submit() is guarded
    // by sent.current so a blank prompt is never sent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, deadline, text]);

  // Impostor: if the secret word never arrives, say so instead of spinning
  // on "Receiving your word…" forever.
  useEffect(() => {
    if (s.mode !== 'impostor' || hasWord) {
      setWordMissing(false);
      return;
    }
    const t = setTimeout(() => setWordMissing(true), 8000);
    return () => clearTimeout(t);
  }, [s.mode, hasWord]);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-4">
      <header className="flex items-center justify-between">
        <RoundPips round={s.round} total={s.totalRounds} />
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      <section className="chunk -rotate-1 p-5 sm:p-7">
        <p className="text-base font-bold text-ink/70">{s.mode === 'impostor' ? 'Keep your word secret. One player has a different word.' : 'This round’s challenge'}</p>
        <h1 className="font-display text-[clamp(2rem,7.5vw,3.4rem)] leading-[1.05]">{s.mode === 'impostor' ? (hasWord ? `Your secret word: ${g.privateRound!.word}` : wordMissing ? 'Your word didn’t arrive — ask the host to restart the round' : 'Receiving your word…') : s.challenge}</h1>
        {s.mode === 'impostor' && wordMissing && !hasWord && (
          <Button small tone="white" className="mt-3" onClick={g.requestRoundDetails}>
            Try again
          </Button>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <label htmlFor="prompt" className="text-lg font-extrabold">
          Write the prompt the AI will draw
        </label>
        <textarea
          id="prompt"
          className="field min-h-[130px] resize-none"
          rows={4}
          maxLength={200}
          readOnly={done}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={s.mode === 'impostor' ? "Describe your word without naming it…" : "A dragon mansion with a lava moat and a tiny mailbox"}
        />
        <div className="flex items-start justify-between gap-3 text-sm font-bold">
          <span>{s.mode === 'impostor' ? 'Show your word through the image. Discuss the odd image out afterward.' : s.mode === 'sabotage' ? 'A friend will secretly add a cursed twist to your prompt.' : 'Your writing style is a clue. Friends will try to guess who wrote it.'}</span>
          <span className="tabular-nums">{text.length}/200</span>
        </div>
        <Button tone="mint" disabled={!text.trim() || done || timedOut} onClick={submit} className="w-full">
          {done ? 'Locked in' : timedOut ? 'Time’s up — moving on…' : 'Lock it in'}
        </Button>
        {timedOut && !done && (
          <p role="status" className="chunk p-3 text-center font-bold">
            Time’s up — moving on…
          </p>
        )}
      </section>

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
