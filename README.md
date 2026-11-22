# Prompt Party

A party game in the spirit of Gartic Phone, with AI images. Everyone gets the same
challenge, writes a prompt, the AI draws all of them, and the room guesses who wrote what.

Stack: Next.js (App Router), Tailwind CSS 3, Supabase Realtime, Cloudflare Workers AI
(`@cf/black-forest-labs/flux-1-schnell`).

## Run it

```bash
npm install
cp .env.example .env.local   # then fill it in
npm run dev
```

Open http://localhost:3000. To test alone, open a second browser window (each tab gets its own
player id) and join with the 4-letter code.

### Environment

| Variable | Needed for |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Realtime rooms. Required. Find them in Supabase under Project settings, API. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Real images in production, and AI-invented game words via a Workers AI text model. Optional. The token needs the "Workers AI" permission. |
| `DEPLOY_ENV` | `production` (or unset) uses Cloudflare Workers AI for images; `local` uses the friend GPU through the relay only. Set `local` in `.env.local`, leave unset in Vercel. |
| `RELAY_URL`, `PARTY_ROOM_CODE` | Friend GPUs. Optional. See "Friend GPUs" below. |
| `GPU_WORKER` | Name of the one friend GPU a deployment should prefer. Optional. See "Friend GPUs" below. |

Round content — Sabotage themes, Copy target scenes, Impostor word pairs and
Draw subjects (with lookalikes for the guess options) — is invented fresh by a
text model through `/api/words`: Cloudflare Workers AI when configured, else
the keyless Pollinations text API. The host fetches batches in the lobby and
between rounds and passes along everything already used, so words do not
repeat from game to game. The built-in banks in `lib/challenges.ts` and
`lib/modes.ts` remain only as the fallback when no provider answers.


`/api/generate` picks one image provider from `DEPLOY_ENV` and never falls back
to the other: `production` (or unset) uses Cloudflare Workers AI only, `local`
uses the friend GPU through the relay only. If the chosen provider is down or
unconfigured, the game answers with an honest error instead of a fake picture.

No database tables are needed. The game only uses Realtime Broadcast and Presence on public
channels, which Supabase allows by default.

Changing the Supabase variables in Vercel requires a redeploy: `next.config.mjs`
inlines them into the client bundle at build time, so new values only take effect
on the next deploy.

## How a game works

1. The host creates a room. Friends join with the 4-letter code or the invite link, using a nickname only.
2. 2 to 8 players, 3 rounds — every mode starts with at least 2 players. Each round
   everyone writes a prompt for the same challenge (Sabotage Party: the round's theme)
   in 60 seconds. The round ends early once everyone locks in.
3. The host's browser calls `/api/generate` for every prompt in parallel.
4. Pictures appear one at a time and anonymously. Everyone except the author picks who wrote it (15 seconds).
5. Reveal shows the author and the prompt, then points.
6. Round results with a live leaderboard. After round 3, the winner is crowned with confetti.

Scoring: a correct guess earns 100 points plus up to 50 for speed. The author earns 40 for each
player they fooled.

## How it is built

- **No server-side authority.** There is no backend game server. The host's
  browser runs `lib/engine.ts`, which owns the game state, the timers and the
  secrets (who made which picture, and the prompts). It broadcasts state over a
  Supabase Realtime channel. Players send prompts and guesses back to the host.
  Authors and prompts are only included in the state at the reveal. Clients
  trust whatever the host broadcasts; only the host can send engine state
  (host-gating), which stops a guest from driving the game but does not stop a
  determined player with dev tools from reading the shared channel. This is a
  trusted-friends game, not a secure one.
- **Images** are shrunk to 512px JPEG in the host's browser and sent to everyone in small chunks, to
  stay under Realtime message limits.
- **`lib/useGame.ts`** wires the engine and the channel into React.

## Things to know

- Refreshing the same tab automatically restores the room. Host game state is checkpointed in session storage; returning players rejoin with their existing identity. A temporary disconnect gets a 20-second grace period. Explicit Leave closes the host’s room immediately. There is no host migration.
- Players who lose connection are skipped and can rejoin the same room while the game is running.
- This is built for friends, not for competitive integrity. Because everything travels over the same
  broadcast channel, someone with dev tools open could work out who drew what. See
  "Security / rate limiting" below.

## Security / rate limiting

- `/api/generate` is protected by a per-IP sliding-window rate limit: **20 requests
  per IP per 60 seconds** (sized for an 8-player round generating 8 images at once).
  Requests over the limit get a `429` response with a `Retry-After` header.
  This caps how fast one caller can burn the Workers AI quota, but it is not
  authentication — anyone who can reach the endpoint can still spend quota up
  to the limit. The limit is in-memory per server instance, so it resets on
  redeploy and does not aggregate across instances.
- There is no server-side authority over game state (see "How it is built"):
  the host's browser runs the engine and clients trust its broadcasts.
  Host-gating keeps guests from sending engine state, but anyone with dev tools
  open on the shared Realtime channel can read private assignments.
- The Supabase anon key is public by design. No database rows are stored, so
  row-level security does not apply — the game uses only Realtime Broadcast and
  Presence on public channels.

## Files

```
app/page.tsx                    Home, lobby, and game screens (via components/)
app/layout.tsx                  Root layout
app/globals.css                 Tailwind styles
app/api/generate/route.ts       Workers AI call, with demo fallback
lib/engine.ts                   Game state machine (runs on the host)
lib/useGame.ts                  Realtime channel + React state
lib/demo.ts                     Demo drawings
lib/types.ts                    Shared types
lib/modes.ts                    Party-mode definitions and rules
lib/challenges.ts               Round challenges and Impostor word pairs
lib/image.ts                    Image shrinking / chunking helpers
lib/avatars.ts                  Player avatar helpers
lib/navigation.ts               Invite-link and room navigation helpers
lib/session.ts                  Session-storage checkpoints and recovery
lib/useRoomDraft.ts             Per-tab drafts (prompts, sketches, guesses, votes)
lib/supabase.ts                 Supabase client
lib/util.ts                     Small shared utilities
components/Draw.tsx             Draw Bad canvas screen
components/Sabotage.tsx         Sabotage discussion, Among Us voting and voter-board screen
components/Impostor.tsx         Impostor discussion and voting screens
components/Write.tsx            Prompt-writing screen
components/Guess.tsx            Guessing screen
components/Reveal.tsx           Reveal screen
components/Generating.tsx       Image-generation waiting screen
components/Game.tsx             Game screen router
components/Home.tsx             Home / create-and-join screen
components/Lobby.tsx            Lobby screen
components/ModeSelect.tsx       Party-mode picker
components/JoinInvite.tsx       Invite-link join screen
components/Final.tsx            Winner / confetti screen
components/Scores.tsx           Round results and leaderboard
components/RoomNav.tsx          Quit-to-menu navigation
components/ui.tsx               Shared UI primitives
tests/game.cjs                  Engine transitions, scoring, privacy, timeouts, API contracts
next.config.mjs                 Inlines Supabase env vars into the client bundle at build time
tailwind.config.ts              Tailwind configuration
postcss.config.mjs              PostCSS configuration
tsconfig.json                   TypeScript configuration
package.json                    Scripts and dependencies
```

## Friend GPUs (optional)

A friend can donate their laptop GPU. Players never install anything: they just open the site.
The volunteer runs one command, which starts a local ComfyUI with FLUX.2 klein 4B and dials out
to the relay. No ports are opened and no port forwarding is needed.

**1. Deploy the relay** (Cloudflare free tier, from `relay/`):

```bash
npx wrangler deploy
npx wrangler secret put ROOM_CODE      # any shared passphrase; the host picks it
```

**2. Point the game at it.** In Vercel (or `.env.local`), set `RELAY_URL` to the relay's URL and
`PARTY_ROOM_CODE` to the same passphrase. Redeploy.

**Choosing which GPU serves which deployment.** When several friends' workers are connected,
jobs normally spread across all of them. To pin a deployment to one GPU, set `GPU_WORKER` to
that worker's name — the name it connects with (its `--name`, or its computer's name by
default; the worker prints `Connected to the relay as "<name>"` on startup). The relay then
sends that deployment's jobs to the named worker whenever it is online, and falls back to any
other online worker when it is not, so a game never breaks because one PC is off. Typical
setup: production uses Cloudflare, so `GPU_WORKER` only matters for local play —
set it in `.env.local` to the worker whose GPU should serve local games.

**3. The volunteer runs the worker** (Node 22+, Python 3.10+, git, about 20 GB free disk, NVIDIA GPU
with 8 GB VRAM or more recommended):

```bash
node worker/prompt-party-worker.mjs --relay https://<your-relay> --room <passphrase>
```

The first run clones ComfyUI into `~/.prompt-party/ComfyUI`, installs PyTorch and the ComfyUI
requirements, and downloads the three model files (about 12.5 GB, resumable). Later runs skip
straight to starting. If PyTorch cannot see the GPU, set `TORCH_INDEX_URL` to the CUDA index from
pytorch.org and rerun.

The lobby shows `GPUs online: N` to the host while a worker is connected. If the named
worker is offline, local image generation answers with an honest error — there is
no cloud fallback in local mode.


## Party modes

The host selects a mode while creating a room, or changes it in the lobby. The
selection is broadcast to everyone and locks when play begins — with two
exceptions for the host: on the between-rounds scores screen, picking a
different mode ends the current game and returns everyone to the lobby with
that mode selected, and on the winner screen the host can pick the next
game's mode before pressing Play again. The pick is stored separately
(nextMode) from the finished game's mode, so the winner screen keeps
showing the winners and leaderboard for every pick — Classic included —
and Play Again applies the pick as the new game starts. Pressing Enter in a text box (prompt,
description, nickname) locks it in / submits it, just like the
on-screen button; Shift+Enter still adds a new line in the prompt box. Every
mode is playable by 2–8 players. The app shell is exactly the viewport height
(100dvh) and the page never scrolls: each screen fits itself to the visible
height and reflows when the viewport changes; the one long view, the Classic
album reveal, scrolls inside its own bounded area (guests still mirror the
host's position inside that area), and tall blocks such as picture grids,
seat grids and voter boards are bounded the same way so nothing can overlap
or push controls off-screen. The leaderboard's rows are absolutely
positioned for their score animation, so the board itself is flex-fixed
(shrink-0) — it can never be compressed into the block below it. On wide
screens the layouts spread out instead of stretching one narrow column:
the lobby puts the room code and mode picker beside the seat grid, the
discussion screens put the party chat beside the pictures, the guessing
screen puts the picture beside its answer options, the Classic describe
step puts the picture beside the typing box, the drawing screen puts the
subject and tools beside a bigger canvas, the winner screen puts its
controls in a column beside the leaderboard, and the Classic chain
reveal puts the album header and navigation in a side column beside
the timeline — so on a desktop nothing needs a page scrollbar and
nothing is cropped. The scores screen deliberately stays a centred
single column (a leaderboard is a podium moment; a side column of
controls floating in empty space looked broken), with its board area
height-bounded instead. All modes use the
same nickname-only rooms, player limits, host timer, leaderboard, three-round
structure, and confetti finish. Classic retains the rules and scoring above.

- **Sabotage Party:** each round deals a broad theme (Cartoon, Outer space,
  Dinosaurs…) and everyone writes a prompt on it in 60 seconds. The AI then
  secretly picks one player's prompt completely at random — the pick is
  mandatory, uniform, and made before any image is generated, so it can never
  be skipped or influenced — rewrites it with its own secret alteration and
  recreates that image from its own prompt. Every other image is generated
  from its maker's exact prompt. The party then discusses the labelled images
  in the party chat and votes Among Us-style for whose image was sabotaged:
  anyone can vote for anyone, including themselves, and the reveal shows each
  player's card with the icons of everyone who voted for them. If the
  sabotaged player is the unique top vote, every correct voter earns 200; a
  wrong accusation or a tie lets the sabotage slip through and the sabotaged
  player earns 300. The pick, the AI's prompt and its alteration stay
  host-side secrets until the vote resolves. Missing prompts receive
  automatic fallbacks when time expires.
- **Draw Bad, AI Ruins It:** each player receives a different secret subject as
  their drawing challenge. Draw on the touch/mouse/pen canvas in 20 seconds, using
  colors, brush sizes, clear, and eraser. The canvas submits automatically at the
  deadline. The AI turns the sketch into a clear, realistic image — sharp focus
  and highly detailed, with the subject large and fully visible — without
  knowing the word. Others choose the intended subject from four options, and all four are
  drawn from a single hand-curated lookalike cluster in `lib/modes.ts`
  (`SUBJECT_CLUSTERS`): subjects that share a silhouette, habitat or function
  and a similar level of familiarity, so every option is equally plausible for
  the picture and no option stands out as the odd one out. Correct guesses
  earn 100–150 points; an unguessed drawing earns its creator 100. Reveal shows
  the subject and original sketch beside the finished image. A player who draws
  nothing gets no picture when others did; if nobody draws at all, everyone
  gets a subject image marked as demo (no owner points) so the round still plays.
- **The Impostor:** everyone privately receives one word; one random player gets
  a related but different word. Nobody is told their role. Write for 60 seconds,
  inspect all attributed images and discuss in party chat for 30 seconds, then
  secretly vote. Voting has no timer in any mode: the vote ends when every
  player still in the game has voted (the host can also skip it). A unique
  highest vote catches the impostor only if it names them. Ties let the
  impostor survive; if nobody votes at all, no one earns the impostor bonus.
  A successful team earns 200 each; a surviving impostor earns 300. Roles
  rotate without repeats until everyone has been impostor. Rejoining players
  receive their current secret again.
- **Guest Star:** the host picks a category in the lobby — Animals, Movies,
  Food & Drink, Sports or Famous Places with 100+ drawable terms each in
  `lib/guest.ts`, or Memes, which keeps only the 20 most popular. Every
  player is dealt **4 stars** from the category and picks the one they want
  to draw (45 seconds for pick + drawing; picked stars never repeat within
  a host session, and anyone who never picks is auto-dealt their first
  option so the round never stalls). Meme painters privately get the
  original meme picture from the web beside their canvas as a reference
  (hosted on the Know Your Meme / imgflip CDNs — never AI-generated). The
  AI then redraws every sketch as a **loose lookalike** — similar in spirit,
  deliberately not an exact depiction — so pictures are guessable, never
  giveaways. Pictures are shown one by one with a 60-second clock and **no
  multiple choice**: players type their guesses, and matching ignores case,
  spacing and punctuation. Wrong guesses are public, but a nearly-right
  guess earns that guesser alone a private "so close" nudge. The answer
  hides behind dash tiles up top; after 30 seconds a random letter is
  revealed in its real slot, then one more every 5 seconds, always leaving
  at least one letter hidden. Correct guesses earn 100–150 points (faster =
  more); a star nobody names earns its maker 100.

Sketches are sent as 384px JPEG inputs to Workers AI's
`@cf/black-forest-labs/flux-2-klein-4b`, using multipart `input_image_0` uploads.
Text modes retain `@cf/black-forest-labs/flux-1-schnell`. This is the multipart
input-image pattern Cloudflare documents for FLUX.2 on Workers AI
([announcement](https://blog.cloudflare.com/flux-2-workers-ai/)).

Draw img2img verified live 2026-11-16 against the deployed endpoint: a red-circle
sketch (with the word TEST in it) came back as the same-geometry circle with TEST
preserved, and a green-triangle sketch with HELLO came back the same way, so
`input_image_0` is genuinely honoured. One quirk: the model preserves the
sketch's shape and embedded text faithfully but re-colours it (red became blue,
green became red) — the prompt's colour is not respected.
No additional environment variables or Supabase tables are required. Without AI
credentials (or on a provider failure), sketch rounds use a local makeover of the
actual drawing; other rounds use the existing generated demo art. The game labels
fallback art as demo. These local fallbacks make no AI calls.

Private words and prompt selections are delivered only to their intended screen,
not included in public game snapshots. As with Classic, this is a trusted-friends
browser-hosted game: targeted messages still travel over the room's shared
Broadcast channel and can be inspected with developer tools. Keep the host tab open between games; refreshing it is supported.
Every mode plays with 2–8 players. A game ends early if fewer than 2 players
remain connected at a round boundary; a drop below the minimum mid-round also
ends the game once the round is in progress.

## Validation

```bash
npm run test       # engine transitions, scoring, privacy, timeouts, API contracts
npm run typecheck
npm run build
```

Tests use a simulated clock and mocked Workers AI; they never send paid AI calls.

### Refresh and recovery

The host saves room membership, mode, private assignments, prompts, the
sabotage pick and result, images, guesses, scores, and absolute timer deadlines on every phase change,
submission, and vote (and at most once a second otherwise, to keep the
session-storage checkpoint small). Refreshing restores the saved engine and
re-arms its current phase. An interrupted image generation batch is retried; a
stuck generation is skipped automatically after 150 seconds, or sooner by the
host's Skip button in the Generating screen. Player tabs remember the room code
and nickname and automatically rejoin. Prompt drafts, sketch drafts,
guesses, and votes survive refresh in that same tab. Explicit Leave
clears room recovery and its drafts. This uses browser session storage, so
clearing browser storage or closing the tab ends that tab's recovery session.

Votes retry until acknowledged by the host or the phase expires. Late
submissions from an earlier round are rejected.
On wider screens, hosting and joining have separate panels, with joining on the right.

### Leaving and invite links

Every room screen has **Quit to menu**, including writing, drawing, generation,
guessing, voting, and results. A guest leaves only their seat; the host's exit
closes the room for everyone. Quitting clears the saved room, drafts, and `join`
URL parameter, so a later reload stays on the main menu. A failed Realtime
notification does not prevent leaving.

Invite links such as `/?join=ABCD` bypass the home menu. A saved nickname joins
the lobby automatically; first-time visitors see a nickname-only entry screen.
An explicit invite takes priority over a different previously saved room.
