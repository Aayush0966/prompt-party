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
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Real images. Optional. The token needs the "Workers AI" permission. |

Without the Cloudflare pair, `/api/generate` returns generated demo drawings so the game is still
fully playable. The same fallback is used if a single Workers AI call fails.

No database tables are needed. The game only uses Realtime Broadcast and Presence on public
channels, which Supabase allows by default.

## How a game works

1. The host creates a room. Friends join with the 4-letter code or the invite link, using a nickname only.
2. 2 to 8 players, 3 rounds. Each round everyone writes a prompt for the same challenge in 60 seconds.
   The round ends early once everyone locks in.
3. The host's browser calls `/api/generate` for every prompt in parallel.
4. Pictures appear one at a time and anonymously. Everyone except the author picks who wrote it (15 seconds).
5. Reveal shows the author and the prompt, then points.
6. Round results with a live leaderboard. After round 3, the winner is crowned with confetti.

Scoring: a correct guess earns 100 points plus up to 50 for speed. The author earns 40 for each
player they fooled.

## How it is built

- **Host-authoritative.** The host's browser runs `lib/engine.ts`, which owns the game state, the
  timers and the secrets (who made which picture, and the prompts). It broadcasts state over a
  Supabase Realtime channel. Players send prompts and guesses back to the host. Authors and prompts
  are only included in the state at the reveal.
- **Images** are shrunk to 512px JPEG in the host's browser and sent to everyone in small chunks, to
  stay under Realtime message limits.
- **`lib/useGame.ts`** wires the engine and the channel into React.

## Things to know

- Refreshing the same tab automatically restores the room. Host game state is checkpointed in session storage; returning players rejoin with their existing identity. A temporary disconnect gets a 20-second grace period. Explicit Leave closes the host’s room immediately. There is no host migration.
- Players who lose connection are skipped and can rejoin the same room while the game is running.
- This is built for friends, not for competitive integrity. Because everything travels over the same
  broadcast channel, someone with dev tools open could work out who drew what.
- `/api/generate` has no rate limiting. Add one before putting it on the open internet with a real key.

## Files

```
app/api/generate/route.ts   Workers AI call, with demo fallback
lib/engine.ts               Game state machine (runs on the host)
lib/useGame.ts              Realtime channel + React state
lib/demo.ts                 Demo drawings
components/                 One file per game screen, plus ui.tsx
```

## Party modes

The host selects a mode while creating a room, or changes it in the lobby. The
selection is broadcast to everyone and locks when play begins. All modes use the
same nickname-only rooms, player limits, host timer, leaderboard, three-round
structure, and confetti finish. Classic retains the rules and scoring above.

- **Sabotage Party:** write for 60 seconds, then secretly select another player's
  prompt and add a preset or custom twist (up to 60 characters) in 25 seconds.
  Each player makes one sabotage; multiple players can target the same prompt.
  Every sabotage becomes its own image. The original author, prompt, and twist
  appear before guessing; the saboteur stays hidden until reveal. Correct guesses
  earn 100–150 points; a sabotage nobody identifies earns its saboteur 100.
  Missing prompts and sabotages receive automatic fallbacks when time expires.
- **Draw Bad, AI Ruins It:** each player receives a different secret subject as
  their drawing challenge. Draw on the touch/mouse/pen canvas in 20 seconds, using
  colors, brush sizes, clear, and eraser. The canvas submits automatically at the
  deadline. Others choose the intended subject from four options. Correct guesses
  earn 100–150 points; an unguessed drawing earns its creator 100. Reveal shows
  the subject and original sketch beside the finished image. Blank submissions
  remain playable using mystery demo art.
- **The Impostor:** everyone privately receives one word; one random player gets
  a related but different word. Nobody is told their role. Write for 60 seconds,
  inspect all attributed images and discuss in party chat for 30 seconds, then
  secretly vote for 20 seconds. A unique highest vote catches the impostor only
  if it names them. Ties/no votes let the impostor survive. A successful team
  earns 200 each; a surviving impostor earns 300. Roles rotate without repeats
  until everyone has been impostor; with two players, roles alternate. Incomplete
  votes expire automatically. Rejoining players receive their current secret again.

Sketches are sent as 384px JPEG inputs to Workers AI's
`@cf/black-forest-labs/flux-2-klein-4b`, using multipart `input_image_0` uploads.
Text modes retain `@cf/black-forest-labs/flux-1-schnell`. This follows
[Cloudflare's image editing API](https://developers.cloudflare.com/changelog/39/).
No additional environment variables or Supabase tables are required. Without AI
credentials (or on a provider failure), sketch rounds use a local makeover of the
actual drawing; other rounds use the existing generated demo art. The game labels
fallback art as demo. These local fallbacks make no AI calls.

Private words and prompt selections are delivered only to their intended screen,
not included in public game snapshots. As with Classic, this is a trusted-friends
browser-hosted game: targeted messages still travel over the room's shared
Broadcast channel and can be inspected with developer tools. Keep the host tab open between games; refreshing it is supported.
New modes end early if fewer than two players remain connected at a round boundary.

## Validation

```bash
npm run test       # engine transitions, scoring, privacy, timeouts, API contracts
npm run typecheck
npm run build
```

Tests use a simulated clock and mocked Workers AI; they never send paid AI calls.

### Refresh and sabotage recovery

The host saves room membership, mode, private assignments, prompts, twists,
images, guesses, scores, and absolute timer deadlines after each state change.
Refreshing restores the saved engine and re-arms its current phase. An interrupted
image generation batch is retried. Player tabs remember the room code and nickname
and automatically rejoin. Prompt drafts, sketch drafts, twist choices, guesses,
and votes survive refresh in that same tab. Explicit Leave clears room recovery
and its drafts. This uses browser session storage, so clearing browser storage or
closing the tab ends that tab's recovery session.

Sabotage now preselects a valid target and previews the original prompt with the
chosen twist. Missing private prompt messages are automatically requested again,
with a visible retry button. Sabotage submissions retry until acknowledged by the
host or the phase expires. Late submissions from an earlier round are rejected.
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
