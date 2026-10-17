'use client';
import { useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { savedNickname } from '@/lib/navigation';
import { Button } from './ui';

export default function JoinInvite({ g }: { g: GameApi }) {
  const [name, setName] = useState(savedNickname);
  return <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5 px-5 py-8">
    <section className="chunk flex flex-col gap-5 p-6">
      <span className="text-center text-5xl" aria-hidden>🎟️</span>
      <div className="text-center"><p className="text-sm font-extrabold uppercase tracking-widest">You’re invited</p><h1 className="mt-2 font-display text-4xl">Join room {g.inviteCode}</h1><p className="mt-2 font-bold text-ink/70">Pick a nickname and head straight to the lobby.</p></div>
      <form className="flex flex-col gap-3" onSubmit={event => {
        event.preventDefault();
        if (!name.trim() || !g.inviteCode || g.busy) return;
        try { localStorage.setItem('pp_name', name.trim()); } catch { /* Joining still works without storage. */ }
        void g.joinRoom(g.inviteCode, name.trim());
      }}>
        <label htmlFor="invite-name" className="font-extrabold">Your nickname</label><input id="invite-name" className="field" autoFocus autoComplete="nickname" maxLength={14} value={name} onChange={event => { setName(event.target.value); g.clearError(); }} placeholder="Captain Noodle" />
        {g.error && <p role="alert" className="rounded-xl border-2 border-ink bg-tomato/20 p-3 text-sm font-bold">{g.error}</p>}
        <Button tone="mint" type="submit" disabled={!name.trim() || g.busy}>{g.busy ? 'Joining the lobby…' : 'Join lobby →'}</Button>
      </form>
    </section>
    <Button small tone="white" onClick={() => void g.leave()}>Back to main menu</Button>
  </div>;
}
