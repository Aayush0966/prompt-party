'use client';

import { useEffect, useRef, useState } from 'react';
import { useRoomDraft } from '@/lib/useRoomDraft';
import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, RoundPips, TimerRing, useNow } from './ui';

export default function Write({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const [text, setText] = useRoomDraft(`${s.code}_${s.round}_prompt`);
  const [locked, setLocked] = useState(false);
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
    if (deadline - now <= 400) submit();
  });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-4">
      <header className="flex items-center justify-between">
        <RoundPips round={s.round} total={s.totalRounds} />
        <TimerRing deadline={deadline} duration={s.duration} />
      </header>

      <section className="chunk -rotate-1 p-5 sm:p-7">
        <p className="text-base font-bold text-ink/70">{s.mode === 'impostor' ? 'Keep your word secret. One player has a different word.' : 'This round’s challenge'}</p>
        <h1 className="font-display text-[clamp(2rem,7.5vw,3.4rem)] leading-[1.05]">{s.mode === 'impostor' ? (g.privateRound?.round === s.round ? `Your secret word: ${g.privateRound.word}` : 'Receiving your word…') : s.challenge}</h1>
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
        <Button tone="mint" disabled={!text.trim() || done} onClick={submit} className="w-full">
          {done ? 'Locked in' : 'Lock it in'}
        </Button>
      </section>

      <ul className="mt-auto flex flex-wrap justify-center gap-4 pt-2" aria-label="Who has locked in">
        {s.players.map((p) => {
          const ok = s.submitted.includes(p.id);
          return (
            <li key={p.id} className={`flex flex-col items-center gap-1 ${p.online ? '' : 'opacity-40'}`}>
              <span className="relative">
                <Avatar index={p.avatar} size={52} className={ok ? '' : 'animate-wiggle'} />
                {ok && (
                  <span className="absolute -bottom-1 -right-1 flex h-6 w-6 animate-pop items-center justify-center rounded-full border-[3px] border-ink bg-mint text-xs font-extrabold">
                    ✓
                  </span>
                )}
              </span>
              <span className="max-w-[4.5rem] truncate text-xs font-bold">{p.name}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
