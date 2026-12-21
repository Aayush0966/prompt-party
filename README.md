<div align="center">
  <img src="public/cover.webp" alt="Prompt Party" width="640" />

# Prompt Party

**Live:** https://promptparty.lowkeybuilds.dev

A party game with AI pictures, in the spirit of Gartic Phone. Everyone writes or draws,<br />
the AI makes the pictures, and the room guesses, votes and laughs.

**[Play it →](https://prompt-party-nu.vercel.app)**

</div>

## How to play

1. The host creates a room and picks a mode. Friends join with the 4-letter code or the invite link, using only a nickname.
2. 2 to 8 players, 3 rounds, everyone on their own device.
3. Each round the AI turns everyone's words or sketches into pictures, then the room guesses or votes. A leaderboard tracks the points and the winner gets confetti.

## Modes

| Mode | In short |
| --- | --- |
| **Copy the Picture** | Everyone studies the same target picture and writes a prompt to recreate it. Vote for the closest copy. |
| **Sabotage Party** | Everyone writes on a theme. The AI secretly rewrites one prompt. Discuss, then vote for the sabotaged picture. |
| **Draw Bad, AI Ruins It** | Doodle a secret subject in 30 seconds. The AI makes it realistic without knowing the word; the others guess from four lookalike options. |
| **The Impostor** | Everyone gets the same secret word except the impostor. Write, compare pictures, discuss and vote. |
| **Guest Star** | Pick a category, draw one of your four stars, and the others type their guesses as letters are slowly revealed. |

## Tech stack

Next.js (App Router), React 19, TypeScript, Tailwind CSS, Upstash Redis (REST) for rooms, and Cloudflare Workers AI for images (`flux-1-schnell` for prompts, `flux-2-klein-4b` for sketches) and game words.

## How it works

- **The host's browser runs the game.** `lib/engine.ts` owns timers, scoring and secrets. Guests send actions; the room API (`app/api/room`) only accepts game state from the host and gives private words and notes only to the player they belong to.
- **Rooms live in Redis** under `pp:room:<code>` and expire after 3 hours. Writes take a short room lease, so two updates never overwrite each other.
- **Polling, not sockets.** Tabs poll the room every 2–4 seconds while visible and stop when hidden, which keeps the free Redis tier comfortable.
- **Refresh-safe.** The host checkpoints the game in session storage and players rejoin automatically after a reload.
- **AI limits are honest.** `/api/generate` is rate limited per IP (20 per minute). When the daily Workers AI allowance runs out, the game says so instead of showing fake pictures. Game words come from a text model, falling back to the built-in word banks.

## Getting started

Requires Node.js 22 and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/Aayush0966/prompt-party.git
cd prompt-party
pnpm install
cp .env.example .env.local   # then fill it in
pnpm dev
```

Open http://localhost:3000. To play alone, open a second browser window and join with the room code.

| Variable | Needed for |
| --- | --- |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Rooms (required). `KV_REST_API_URL` and `KV_REST_API_TOKEN` also work. Server-only: never expose them to the browser. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | AI pictures and game words. The token needs the "Workers AI" permission. |

## Scripts

| Command | Does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm test` | Engine, room API and route tests, with a simulated clock and mocked AI (never calls paid APIs) |
| `pnpm typecheck` | TypeScript |

## Project structure

```
app/            Page, layout and API routes (generate, room, words)
components/     One component per screen: lobby, write, draw, guess, vote, scores, final
lib/engine.ts   Game state machine that runs on the host
lib/modes.ts    Mode rules, word banks and lookalike groups
lib/room-*.ts   Room protocol, Redis store and client
tests/          node:test suites for the engine, API routes and UI helpers
```

## License

[MIT](LICENSE) © Aayush Budhathoki
