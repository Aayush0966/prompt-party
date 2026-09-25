const EMOJI_KEYS: [RegExp, string][] = [
  [/dragon/i, '🐉'],
  [/house|home|castle|hotel|library|museum|treehouse/i, '🏠'],
  [/cat|kitten/i, '🐱'],
  [/dog|puppy/i, '🐶'],
  [/space|astronaut|moon|rocket|planet/i, '🚀'],
  [/pizza|sandwich|cake|food|cereal|ice cream|potato|snack|cafe|restaurant/i, '🍕'],
  [/robot/i, '🤖'],
  [/ghost|haunted|cursed/i, '👻'],
  [/wizard|magic/i, '🧙'],
  [/fish|underwater|ocean|sea/i, '🐠'],
  [/dinosaur/i, '🦖'],
  [/car|bus|road|traffic/i, '🚗'],
  [/cloud|rain/i, '☁️'],
  [/superhero|hero/i, '🦸'],
  [/pigeon|bird/i, '🐦'],
  [/shoe|fashion/i, '👟'],
  [/raccoon/i, '🦝'],
];
const FALLBACK_EMOJI = ['🎨', '🌈', '🦄', '🍩', '🪐', '🐙', '🎈', '🍄'];

const PALETTES = [
  ['#FFD21F', '#FF5FA2', '#3DB8FF', '#31D6A0'],
  ['#3DB8FF', '#FFD21F', '#FF8A3D', '#B99BFF'],
  ['#FF5FA2', '#FFD21F', '#31D6A0', '#FFFFFF'],
  ['#31D6A0', '#FF4D4D', '#FFD21F', '#3DB8FF'],
  ['#B99BFF', '#FF8A3D', '#31D6A0', '#FFD21F'],
];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function wrap(text: string, max = 26, maxLines = 3) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max) {
      if (line) lines.push(line);
      line = w.slice(0, max);
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '') + '...';
  }
  return lines;
}

// Deterministic placeholder art used when no Cloudflare key is set or a call fails.
export function demoImage(prompt: string): string {
  const r = rng(hash(prompt));
  const pal = PALETTES[Math.floor(r() * PALETTES.length)];
  const [bg, ...rest] = pal;
  let shapes = '';
  for (let i = 0; i < 8; i++) {
    const fill = rest[Math.floor(r() * rest.length)];
    const x = Math.round(r() * 512);
    const y = Math.round(r() * 400);
    const size = 40 + Math.round(r() * 90);
    if (r() > 0.5) {
      shapes += `<circle cx="${x}" cy="${y}" r="${size}" fill="${fill}" stroke="#17141F" stroke-width="6"/>`;
    } else {
      const rot = Math.round(r() * 90);
      shapes += `<rect x="${x - size}" y="${y - size}" width="${size * 1.6}" height="${size * 1.6}" rx="18" fill="${fill}" stroke="#17141F" stroke-width="6" transform="rotate(${rot} ${x} ${y})"/>`;
    }
  }
  const hit = EMOJI_KEYS.find(([re]) => re.test(prompt));
  const emoji = hit ? hit[1] : FALLBACK_EMOJI[Math.floor(r() * FALLBACK_EMOJI.length)];
  const lines = wrap(prompt);
  const boxH = 24 + lines.length * 32;
  const caption = lines
    .map((l, i) => `<text x="256" y="${512 - boxH - 8 + 40 + i * 32}" font-family="Arial, sans-serif" font-weight="700" font-size="24" text-anchor="middle" fill="#17141F">${esc(l)}</text>`)
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${bg}"/>` +
    shapes +
    `<text x="256" y="${300 - boxH / 2}" font-size="190" text-anchor="middle">${emoji}</text>` +
    `<rect x="24" y="${512 - boxH - 20}" width="464" height="${boxH}" rx="20" fill="#fff" stroke="#17141F" stroke-width="6"/>` +
    caption +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// A local sketch makeover that preserves the drawing without revealing its subject.
export function demoSketch(sketch: string): string {
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(sketch)) return demoImage('Mystery doodle');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512"><defs><filter id="ink"><feColorMatrix type="matrix" values="0 0 0 0 .72 0 0 0 0 .27 0 0 0 0 .91 -1 -1 -1 0 2.95"/><feGaussianBlur stdDeviation=".6"/></filter></defs><rect width="512" height="512" fill="#FFD21F"/><circle cx="420" cy="80" r="110" fill="#FF5FA2"/><circle cx="65" cy="425" r="100" fill="#31D6A0"/><rect x="30" y="30" width="452" height="452" rx="30" fill="#fff" stroke="#17141F" stroke-width="8"/><image x="46" y="46" width="420" height="420" xlink:href="${sketch}" filter="url(#ink)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
