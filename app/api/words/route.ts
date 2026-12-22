import { NextResponse } from 'next/server';
import { clientIp, tooManyRequests, wordsLimiter } from '@/lib/rate-limit';

// AI-invented round content: themes (Sabotage), target scenes (Copy),
// word pairs (Impostor) and drawing subjects with lookalikes (Draw).
// A text model invents them so that games don't repeat the built-in banks.
// Providers: Cloudflare Workers AI when configured, else the keyless
// Pollinations text API. Any failure answers 503 and the game falls
// back to its banks — content generation can never break a game.

export const runtime = 'nodejs';
export const maxDuration = 60;

type Kind = 'themes' | 'targets' | 'pairs' | 'subjects';
const KINDS: Kind[] = ['themes', 'targets', 'pairs', 'subjects'];
const TIMEOUT_MS = 25_000;
const CF_TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct';

function promptFor(kind: Kind, count: number, avoid: string[]): string {
  const avoidLine = avoid.length ? ` Do not use any of these (already used): ${avoid.join('; ')}.` : '';
  switch (kind) {
    case 'themes':
      return `Invent ${count} fresh, broad themes for a party drawing game. Each theme is a category players can draw anything from, 1 to 4 words, like "Under the sea" or "Picnic day". Make them varied and unexpected, mixing places, styles, moods and worlds.${avoidLine} Reply with ONLY a JSON array of strings, no other text.`;
    case 'targets':
      return `Invent ${count} vivid scenes for a copy-the-picture party game. Each scene is ONE sentence of 10 to 18 words describing a concrete, drawable picture: a clear main subject, a setting, and one or two memorable details. Vary the settings (nature, city, sea, space, fantasy, everyday life, seasons).${avoidLine} Reply with ONLY a JSON array of strings, no other text.`;
    case 'pairs':
      return `Invent ${count} pairs of related but clearly different everyday words for an impostor guessing game, like ["moon","sun"] or ["coffee","tea"]. Each word is a single common noun of one word. The two words in a pair share a category but are different things.${avoidLine} Reply with ONLY a JSON array of two-string arrays, no other text.`;
    case 'subjects':
      return `Invent ${count} simple things a person can sketch in 30 seconds for a drawing guessing game. Each subject is 1 to 3 words: a concrete animal, food, vehicle, object, place or character. For each subject also give exactly 3 lookalike things that share its rough shape or family when drawn, so guessers must look closely. Avoid the most obvious examples.${avoidLine} Reply with ONLY a JSON array like [{"s":"teapot","like":["kettle","watering can","coffee pot"]}], no other text.`;
  }
}

async function askCloudflare(prompt: string): Promise<string | null> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) return null;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${CF_TEXT_MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: 1500 }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json?.result?.response === 'string' ? json.result.response : null;
  } catch {
    return null;
  }
}

async function askPollinations(prompt: string): Promise<string | null> {
  try {
    const seed = Math.floor(Math.random() * 1e9);
    const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?seed=${seed}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text || null;
  } catch {
    return null;
  }
}

function extractArray(text: string): unknown[] | null {
  const a = text.indexOf('[');
  const b = text.lastIndexOf(']');
  if (a < 0 || b <= a) return null;
  try {
    const value = JSON.parse(text.slice(a, b + 1));
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const clean = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

function validate(kind: Kind, raw: unknown[], avoid: string[]): unknown[] {
  const avoidSet = new Set(avoid.map((a) => a.toLowerCase()));
  const seen = new Set<string>();
  const out: unknown[] = [];
  const fresh = (key: string) => {
    if (!key || seen.has(key) || avoidSet.has(key)) return false;
    seen.add(key);
    return true;
  };
  for (const entry of raw) {
    if (kind === 'themes') {
      const v = clean(entry, 48);
      if (v.length >= 2 && fresh(v.toLowerCase())) out.push(v);
    } else if (kind === 'targets') {
      const v = clean(entry, 240);
      if (v.length >= 30 && fresh(v.toLowerCase())) out.push(v);
    } else if (kind === 'pairs') {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const a = clean(entry[0], 24);
      const b = clean(entry[1], 24);
      if (!a || !b || a.toLowerCase() === b.toLowerCase()) continue;
      if (avoidSet.has(a.toLowerCase()) || avoidSet.has(b.toLowerCase())) continue;
      if (fresh(`${a.toLowerCase()}|${b.toLowerCase()}`)) out.push([a, b]);
    } else {
      const s = clean((entry as { s?: unknown })?.s, 32);
      const likeRaw = (entry as { like?: unknown })?.like;
      if (!s || !Array.isArray(likeRaw)) continue;
      const like: string[] = [];
      for (const l of likeRaw) {
        const v = clean(l, 32);
        if (v && v.toLowerCase() !== s.toLowerCase() && !like.some((x) => x.toLowerCase() === v.toLowerCase())) like.push(v);
      }
      if (like.length >= 3 && fresh(s.toLowerCase())) out.push({ s, like: like.slice(0, 3) });
    }
  }
  return out;
}

export async function POST(req: Request) {
  let kind: Kind = 'themes';
  let count = 6;
  let avoid: string[] = [];
  try {
    const body = await req.json();
    if (!KINDS.includes(body?.kind)) {
      return NextResponse.json({ error: 'Unknown kind.', message: 'Unknown words kind.' }, { status: 400 });
    }
    kind = body.kind;
    const n = Number(body?.count);
    count = Number.isFinite(n) ? Math.min(24, Math.max(1, Math.floor(n))) : 6;
    if (Array.isArray(body?.avoid)) {
      avoid = body.avoid.map((a: unknown) => clean(a, 120)).filter(Boolean).slice(0, 64);
    }
  } catch {
    return NextResponse.json({ error: 'Bad request.', message: 'Bad words request.' }, { status: 400 });
  }

  const retryAfter = wordsLimiter.check(clientIp(req));
  if (retryAfter !== null) return tooManyRequests(retryAfter);

  const prompt = promptFor(kind, count, avoid);
  const need = Math.max(1, Math.ceil(count / 2));
  for (const ask of [askCloudflare, askPollinations]) {
    const text = await ask(prompt);
    if (!text) continue;
    const raw = extractArray(text);
    if (!raw) continue;
    const items = validate(kind, raw, avoid);
    if (items.length >= need) return NextResponse.json({ items });
  }
  return NextResponse.json(
    { error: 'words-unavailable', message: 'No AI words right now; the game uses its built-in banks.' },
    { status: 503 },
  );
}
