'use client';

import type { GameApi } from '@/lib/useGame';
import { Avatar, Button, TimerRing } from './ui';

export default function ClassicReveal({ g }: { g: GameApi }) {
  const s = g.view!.state;
  const deadline = g.view!.deadline;
  const albums = (s.albums ?? []).filter((a) => a.steps.length > 0);
  const byId = (id: string) => s.players.find((p) => p.id === id);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl leading-none">The Chain Reveal</h1>
          <p className="mt-1 text-base font-bold">Watch how every prompt evolved from start to finish.</p>
        </div>
        <TimerRing deadline={deadline} duration={s.duration} size={68} />
      </header>

      {albums.length === 0 ? (
        <p className="chunk p-6 text-center text-lg font-bold">No albums were completed this game.</p>
      ) : (
        <div className="flex flex-col gap-6">
          {albums.map((album) => {
            const origin = byId(album.originId);
            return (
              <section key={album.id} className="chunk flex flex-col gap-4 bg-white/90 p-4 sm:p-5" aria-label={`${origin?.name ?? 'Player'}'s album`}>
                <header className="flex items-center gap-3 border-b-[3px] border-ink/15 pb-3">
                  {origin && <Avatar index={origin.avatar} size={44} />}
                  <h2 className="font-display text-3xl leading-none">{origin?.name ?? 'Someone'}&rsquo;s album</h2>
                </header>

                <ol className="relative flex flex-col gap-3 pl-4 before:absolute before:bottom-3 before:left-1.5 before:top-3 before:w-[3px] before:bg-ink/20">
                  {album.steps.map((step, idx) => {
                    const author = byId(step.playerId);
                    if (step.kind === 'image') {
                      const src = step.image ? g.images[step.image] : undefined;
                      return (
                        <li key={`${album.id}-${idx}`} className="relative flex flex-col gap-2">
                          <span className="absolute -left-[1.15rem] top-4 h-3 w-3 rounded-full border-2 border-ink bg-bubblegum" aria-hidden />
                          <div className="chunk w-full max-w-xs overflow-hidden bg-white p-2 shadow-chunk-sm">
                            {src ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={src}
                                alt={`AI image from ${author?.name ?? 'player'}`}
                                className="aspect-square w-full rounded-xl border-[3px] border-ink object-cover"
                              />
                            ) : (
                              <div className="skeleton flex aspect-square w-full animate-shimmer items-center justify-center rounded-xl border-[3px] border-ink text-sm font-bold">
                                Picture arriving...
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    }

                    const isPrompt = step.kind === 'prompt';
                    return (
                      <li key={`${album.id}-${idx}`} className="relative">
                        <span
                          className={`absolute -left-[1.15rem] top-4 h-3 w-3 rounded-full border-2 border-ink ${isPrompt ? 'bg-sun' : 'bg-mint'}`}
                          aria-hidden
                        />
                        <div className="chunk flex flex-col gap-1.5 bg-white p-3 shadow-chunk-sm">
                          <div className="flex items-center gap-2">
                            {author && <Avatar index={author.avatar} size={28} />}
                            <span className="text-sm font-extrabold">{author?.name ?? 'Someone'}</span>
                            <span className={`ml-auto rounded-full border-2 border-ink px-2 py-0.5 text-xs font-extrabold ${isPrompt ? 'bg-sun' : 'bg-mint'}`}>
                              {isPrompt ? 'Prompt' : 'Description'}
                            </span>
                          </div>
                          <p className="break-words text-lg font-bold leading-snug">&ldquo;{step.text}&rdquo;</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      )}

      {g.isHost ? (
        <div className="mt-auto flex justify-center pb-4 pt-2">
          <Button tone="sun" onClick={g.skip}>
            Finish game
          </Button>
        </div>
      ) : (
        <p className="mt-auto pb-4 pt-2 text-center text-base font-extrabold">Waiting for the host…</p>
      )}
    </div>
  );
}
