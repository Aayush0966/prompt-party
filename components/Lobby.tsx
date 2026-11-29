'use client';

import { useEffect, useState } from 'react';
import type { GameApi } from '@/lib/useGame';
import { MIN_PLAYERS_BY_MODE } from '@/lib/modes';
import { clearDraftsForRoom, bumpGameEpoch } from '@/lib/useRoomDraft';
import ModeSelect from './ModeSelect';
import GuestCategoryPicker from './GuestCategoryPicker';
import { Avatar, Button, Dots } from './ui';

const TILE_COLORS = ['bg-sun', 'bg-bubblegum', 'bg-mint', 'bg-white'];
const TILE_ROT = ['-rotate-3', 'rotate-2', '-rotate-1', 'rotate-3'];

export default function Lobby({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const [copied, setCopied] = useState(false);
  const host = s.players.find((p) => p.id === s.hostId);
  const onlineCount = s.players.filter((p) => p.online).length;
  const minPlayers = MIN_PLAYERS_BY_MODE[s.mode];
  const enough = onlineCount >= minPlayers;

  // Entering the lobby means a fresh game (or a first join): drop any drafts
  // left over from a previous game in this room code and start a new epoch,
  // so non-hosts get clean drafts even though they never pressed Play Again.
  useEffect(() => {
    clearDraftsForRoom(s.code);
    bumpGameEpoch(s.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = async () => {
    const link = `${window.location.origin}/?join=${s.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy this link', link);
    }
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3">

      {/* Wide screens: use the horizontal space instead of one tall narrow
          column — room code + mode picker on the left, the seats beside
          them, so nothing has to squeeze or scroll on a desktop. On small
          screens it stacks and only the seat grid scrolls internally. */}
      <div className="no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto lg:flex-row lg:gap-8 lg:overflow-visible">
        {/* Phones: this column dissolves (contents) so its blocks can be
            reordered around the seats: code, players, then mode. */}
        <div className="no-scrollbar contents lg:flex lg:min-h-0 lg:w-[380px] lg:shrink-0 lg:flex-col lg:gap-2 lg:overflow-y-auto lg:pr-1">
          <section className="order-1 flex flex-col items-center gap-2 text-center lg:order-none lg:items-start lg:text-left">
            <p className="text-base font-extrabold">Room code</p>
            <div className="flex w-full flex-wrap items-end justify-center gap-2 lg:justify-start">
            <div className="flex gap-2" aria-label={`Room code ${s.code.split('').join(' ')}`}>
              {s.code.split('').map((ch, i) => (
                <span
                  key={i}
                  className={`chunk flex h-12 w-11 animate-pop items-center justify-center font-display text-3xl ${TILE_COLORS[i]} ${TILE_ROT[i]}`}
                  style={{ animationDelay: `${i * 90}ms` }}
                >
                  {ch}
                </span>
              ))}
            </div>
            <Button small tone="white" onClick={copy}>
              {copied ? 'Link copied' : 'Copy invite link'}
            </Button>
            </div>
          </section>

          <div className="order-3 flex flex-col gap-2 lg:order-none">
            <ModeSelect value={s.mode} onChange={g.isHost ? g.setMode : undefined} hideRules compact layout="rows" textOnly={s.textOnly} onTextOnlyChange={g.isHost ? g.setTextOnly : undefined} />
            {s.mode === 'guest' && <GuestCategoryPicker g={g} compact />}
          </div>
          <p className="order-4 rounded-2xl border-2 border-ink/30 bg-white/50 px-3 py-2 text-xs font-bold lg:order-none">
            The pictures run on a free daily AI limit — on a busy day it can run out, and picture modes pause until tomorrow around 5:45 AM. The Impostor also works with words only.
          </p>
        </div>

        <section className="order-2 flex shrink-0 flex-col gap-2 lg:order-none lg:min-h-0 lg:flex-1 lg:shrink lg:gap-3" aria-label="Players">
          <h2 className="flex items-baseline justify-between gap-2 font-display text-2xl">Players <span className="font-body text-base font-extrabold tabular-nums">{s.players.length} of 8</span></h2>
          <ul className="no-scrollbar grid grid-cols-4 content-start gap-2 sm:gap-3 lg:min-h-0 lg:grid-cols-3 lg:overflow-y-auto xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => {
              const p = s.players[i];
              return p ? (
                <li key={p.id} className={`chunk flex min-w-0 animate-pop flex-col items-center gap-1 px-1 py-2 sm:px-2 sm:py-3 ${p.online ? '' : 'opacity-50'} ${p.id === g.meId ? 'bg-sun' : ''}`}>
                  <Avatar index={p.avatar} size={48} className="animate-wiggle" />
                  <span className="max-w-full truncate text-sm font-extrabold sm:text-lg">{p.name}</span>
                  <span className="h-5 text-xs font-bold text-ink/70 sm:h-6 sm:text-sm">
                    {!p.online ? 'Offline' : p.id === s.hostId ? 'Host' : p.id === g.meId ? 'You' : ''}
                  </span>
                </li>
              ) : (
                <li
                  key={`empty-${i}`}
                  className="flex min-h-[96px] items-center justify-center rounded-3xl border-[3px] border-dashed border-ink/40 px-1 text-center text-xs font-bold text-ink/50 sm:min-h-[104px] sm:text-base"
                >
                  Open seat
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <footer className="flex flex-col items-center gap-3 pb-2 text-center">

        {g.isHost ? (
          <Button tone="mint" disabled={!enough} onClick={g.startGame} className="w-full max-w-sm">
            {enough ? 'Start the game' : `Waiting for ${minPlayers - onlineCount} more player${minPlayers - onlineCount === 1 ? '' : 's'}`}
          </Button>
        ) : (
          <div className="chunk flex w-full max-w-sm items-center justify-center gap-3 px-5 py-4 text-lg font-extrabold">
            Waiting for {host?.name ?? 'the host'} to start <Dots />
          </div>
        )}
      </footer>
    </div>
  );
}
