'use client';
import { useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { savedNickname } from '@/lib/navigation';
import { MAX_NAME_LENGTH } from '@/lib/util';
import { Button } from './ui';

export default function JoinInvite({ g }: { g: GameApi }) {
  const [name, setName] = useState(savedNickname);
  // Normalise exactly like Home.tsx: upper-cased, letters only, 4 letters.
  const code = (g.inviteCode || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const codeOk = /^[A-Z]{4}$/.test(code);
  if (!codeOk) {
    return <div className="no-scrollbar mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col justify-center gap-4 overflow-y-auto px-5 py-4">
      <section className="chunk flex flex-col gap-5 p-6 text-center">
        <span className="text-center text-5xl" aria-hidden>🎟️</span>
        <h1 className="font-display text-4xl">That invite link looks wrong</h1>
        <p className="font-bold text-ink/70">Room codes have 4 letters. Ask the host for a fresh invite link.</p>
        <Button tone="mint" onClick={() => void g.leave()}>Back to main menu</Button>
      </section>
    </div>;
  }
  return <div className="no-scrollbar mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col justify-center gap-4 overflow-y-auto px-5 py-4">
    <section className="chunk flex flex-col gap-5 p-6">
      <span className="text-center text-5xl" aria-hidden>🎟️</span>
      <div className="text-center"><p className="text-sm font-extrabold uppercase tracking-widest">You’re invited</p><h1 className="mt-2 font-display text-4xl">Join room {code}</h1><p className="mt-2 font-bold text-ink/70">Pick a nickname and head straight to the lobby.</p></div>
      <form className="flex flex-col gap-3" onSubmit={event => {
        event.preventDefault();
        if (!name.trim() || !codeOk || g.busy) return;
        try { localStorage.setItem('pp_name', name.trim()); } catch { /* Joining still works without storage. */ }
        void g.joinRoom(code, name.trim());
      }}>
        <label htmlFor="invite-name" className="font-extrabold">Your nickname</label><input id="invite-name" className="field" autoFocus autoComplete="nickname" maxLength={MAX_NAME_LENGTH} value={name} onChange={event => { setName(event.target.value); g.clearError(); }} placeholder="Captain Noodle" />
        {g.error && <p role="alert" className="rounded-xl border-2 border-ink bg-tomato/20 p-3 text-sm font-bold">{g.error}</p>}
        <Button tone="mint" type="submit" disabled={!name.trim() || g.busy}>{g.busy ? 'Joining the lobby…' : 'Join lobby →'}</Button>
      </form>
    </section>
    <Button small tone="white" onClick={() => void g.leave()}>Back to main menu</Button>
  </div>;
}
