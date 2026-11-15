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

// Deterministic placeholder art used when no Cloudflare key is set or a call fails.
// B3: the prompt (and any sabotage twist appended to it) is NEVER rendered
// in the image — not as caption text, and not even hinted at via a
// prompt-derived emoji. The prompt is only shown at reveal. The prompt
// string is used solely as a hash seed so the art is stable per prompt.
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
  const emoji = FALLBACK_EMOJI[Math.floor(r() * FALLBACK_EMOJI.length)];
  const boxH = 24 + 32;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${bg}"/>` +
    shapes +
    `<text x="256" y="${300 - boxH / 2}" font-size="190" text-anchor="middle">${emoji}</text>` +
    `<rect x="24" y="${512 - boxH - 20}" width="464" height="${boxH}" rx="20" fill="#fff" stroke="#17141F" stroke-width="6"/>` +
    `<text x="256" y="${512 - boxH - 8 + 40}" font-family="Arial, sans-serif" font-weight="700" font-size="24" text-anchor="middle" fill="#17141F">Mystery image</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// A local sketch makeover that preserves the drawing without revealing its subject.
export function demoSketch(sketch: string): string {
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(sketch)) return demoImage('Mystery doodle');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512"><defs><filter id="ink"><feColorMatrix type="matrix" values="0 0 0 0 .72 0 0 0 0 .27 0 0 0 0 .91 -1 -1 -1 0 2.95"/><feGaussianBlur stdDeviation=".6"/></filter></defs><rect width="512" height="512" fill="#FFD21F"/><circle cx="420" cy="80" r="110" fill="#FF5FA2"/><circle cx="65" cy="425" r="100" fill="#31D6A0"/><rect x="30" y="30" width="452" height="452" rx="30" fill="#fff" stroke="#17141F" stroke-width="8"/><image x="46" y="46" width="420" height="420" xlink:href="${sketch}" filter="url(#ink)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
