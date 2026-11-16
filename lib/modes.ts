import type { GameMode } from './types';
import { shuffle } from './util';

export const MIN_PLAYERS_BY_MODE: Record<GameMode, number> = { classic: 3, sabotage: 3, draw: 2, impostor: 3 };

export const MODES: Record<GameMode, { name: string; icon: string; description: string; rules: string }> = {
  classic: {
    name: 'Classic',
    icon: '📞',
    description: 'Start a prompt. Describe what you get. Watch the chain.',
    rules: 'Needs 3+ players. N rounds for N players, no points. Write your own prompt, then describe the AI image dealt to you each round. At the end, watch every album’s full prompt → image timeline.',
  },
  sabotage: {
    name: 'Sabotage Party',
    icon: '😈',
    description: 'Secretly curse a friend’s prompt.',
    rules: '3 rounds. Needs 3+ players. Write for 60 seconds, then pick a prompt and add a twist in 25 seconds. Guess the saboteur for 100–150 points. An undetected sabotage earns 100.',
  },
  draw: {
    name: 'Draw Bad, AI Ruins It',
    icon: '✏️',
    description: '30 seconds to doodle. AI makes it realistic.',
    rules: '3 rounds. Draw your secret subject in 30 seconds. AI enhances your sketch into a realistic image without knowing the word. Guess each subject for 100–150 points. A drawing nobody guesses earns 100.',
  },
  impostor: {
    name: 'The Impostor',
    icon: '🕵️',
    description: 'One secret word doesn’t belong.',
    rules: '3 rounds with a new impostor. Needs 3+ players. Write for 60 seconds, discuss all images for 30, then vote in 20. Catch the impostor: the team earns 200 each. Otherwise the impostor earns 300. Ties mean survival.',
  },
};

export const TWISTS = ['made of cheese', 'on fire', 'with tiny legs', 'underwater', 'haunted', 'wearing a tutu', 'made of spaghetti', 'in space'];

export const SUBJECT_GROUPS: { category: string; items: string[] }[] = [
  { category: 'animals', items: ['cat', 'dog', 'octopus', 'dinosaur', 'penguin', 'elephant', 'butterfly', 'crab', 'owl', 'frog', 'snail', 'shark', 'giraffe', 'monkey', 'turtle', 'bat', 'hedgehog', 'llama'] },
  { category: 'food', items: ['pizza', 'cake', 'banana', 'ice cream cone', 'taco', 'hamburger', 'cupcake', 'watermelon', 'pretzel', 'sushi', 'popcorn', 'donut'] },
  { category: 'vehicles', items: ['rocket', 'bicycle', 'helicopter', 'pirate ship', 'hot air balloon', 'train', 'submarine', 'tractor', 'skateboard', 'school bus'] },
  { category: 'fantasy', items: ['dragon', 'mermaid', 'castle', 'wizard', 'ghost', 'unicorn', 'vampire', 'fairy', 'monster', 'zombie', 'witch', 'alien'] },
  { category: 'nature', items: ['cactus', 'volcano', 'snowman', 'lighthouse', 'tree', 'sunflower', 'mountain', 'rainbow', 'lightning cloud', 'waterfall', 'mushroom', 'palm tree'] },
  { category: 'objects', items: ['umbrella', 'guitar', 'toilet', 'lamp', 'teapot', 'crown', 'sunglasses', 'key', 'backpack', 'clock', 'mirror', 'chair'] },
  { category: 'people', items: ['pirate', 'astronaut', 'superhero', 'chef', 'clown', 'santa', 'robot', 'ninja', 'ballerina', 'farmer', 'detective', 'king'] },
  { category: 'places', items: ['igloo', 'tent', 'windmill', 'aquarium', 'circus', 'haunted house', 'treehouse', 'spaceship', 'amusement park', 'library'] },
];

export const SUBJECTS: string[] = SUBJECT_GROUPS.flatMap((g) => g.items);

export function similarSubjects(subject: string, n: number): string[] {
  const group = SUBJECT_GROUPS.find((g) => g.items.includes(subject));
  const same = shuffle((group?.items ?? []).filter((s) => s !== subject));
  const others = shuffle(SUBJECTS.filter((s) => s !== subject && !group?.items.includes(s)));
  return [...same, ...others].slice(0, n);
}

// Keep the prompt unaware of the secret subject so the AI enhances strictly from the drawing.
export const DRAW_ENHANCE_PROMPT =
  'Transform and enhance this rough hand-drawn sketch into a highly detailed, realistic real-world photograph. Preserve the exact layout, shapes, and subject of the drawing with natural lighting, realistic materials and textures, sharp focus, and true-to-life photography. No text, words, or labels.';

const CLASSIC_CREATIVE_DIRECTIONS = [
  'creatively reimagined with inventive background details, expressive character personality and pose, warm cinematic lighting, rich textures, and lively visual storytelling',
  'elevated with imaginative environmental details, dynamic perspective, vibrant color harmony, atmospheric depth, expressive mood, and artful composition',
  'brought to life with playful creative flair, richly detailed surroundings, dramatic lighting, expressive action, intricate textures, and striking framing',
  'expanded into a vivid story-filled scene with imaginative setting details, expressive emotion, moody atmospheric lighting, crisp textures, and bold composition',
] as const;

// Deterministic per prompt so background pre-generation cache keys match final round generation.
export function enhanceClassicPrompt(prompt: string): string {
  const clean = prompt.trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  const direction = CLASSIC_CREATIVE_DIRECTIONS[Math.abs(hash) % CLASSIC_CREATIVE_DIRECTIONS.length];
  return `${clean}, ${direction}`;
}

export const WORD_PAIRS = [['cat', 'tiger'], ['dog', 'wolf'], ['moon', 'sun'], ['pizza', 'cake'], ['beach', 'desert'], ['dragon', 'dinosaur'], ['robot', 'astronaut'], ['library', 'school'], ['coffee', 'tea'], ['guitar', 'violin'], ['ocean', 'lake'], ['king', 'queen'], ['horse', 'zebra'], ['train', 'bus'], ['castle', 'palace'], ['bread', 'croissant'], ['apple', 'orange'], ['lion', 'leopard']];
