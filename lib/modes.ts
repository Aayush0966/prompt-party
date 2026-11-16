import type { GameMode } from './types';
import { shuffle } from './util';

export const MODES: Record<GameMode, { name: string; icon: string; description: string; rules: string }> = {
  classic: { name: 'Classic', icon: '🎨', description: 'Write a prompt. Guess who wrote it.', rules: '3 rounds. Needs 3+ players. 60 seconds to write. Fast correct guesses earn 100–150 points; fooling a friend earns 40.' },
  sabotage: { name: 'Sabotage Party', icon: '😈', description: 'Secretly curse a friend’s prompt.', rules: '3 rounds. Needs 3+ players. Write for 60 seconds, then pick a prompt and add a twist in 25 seconds. Guess the saboteur for 100–150 points. An undetected sabotage earns 100.' },
  draw: { name: 'Draw Bad, AI Ruins It', icon: '✏️', description: '20 seconds to doodle. Let AI ruin it.', rules: '3 rounds. Draw your secret subject in 20 seconds. Guess each AI makeover’s subject for 100–150 points. A drawing nobody guesses earns 100.' },
  impostor: { name: 'The Impostor', icon: '🕵️', description: 'One secret word doesn’t belong.', rules: '3 rounds with a new impostor. Needs 3+ players. Write for 60 seconds, discuss all images for 30, then vote in 20. Catch the impostor: the team earns 200 each. Otherwise the impostor earns 300. Ties mean survival.' },
};
export const TWISTS = ['made of cheese', 'on fire', 'with tiny legs', 'underwater', 'haunted', 'wearing a tutu', 'made of spaghetti', 'in space'];

// Draw subjects, grouped by what they are. The groups do two jobs:
//  - variety: ~100 subjects, so the same ones stop coming up every game;
//  - similar MCQ options: distractors come from the same group as the answer,
//    so the four choices actually look alike instead of being trivially different.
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

// Distractors for a draw-mode MCQ: same-group subjects first, so the four
// options look alike and the guess is a real choice; topped up with random
// other subjects when the group is too small.
export function similarSubjects(subject: string, n: number): string[] {
  const group = SUBJECT_GROUPS.find((g) => g.items.includes(subject));
  const same = shuffle((group?.items ?? []).filter((s) => s !== subject));
  const others = shuffle(SUBJECTS.filter((s) => s !== subject && !group?.items.includes(s)));
  return [...same, ...others].slice(0, n);
}

// How the AI ruins a sketch in draw mode: each ruined image gets one random
// ruin flavour, so the makeover goes wrong in a different way every time.
export const RUIN_STYLES = [
  'melted and drooping, with the wrong number of limbs and eyes',
  'drawn by a very confused toddler, lopsided and scribbled',
  'terrifyingly wrong proportions, giant head, tiny body',
  'turned into jelly, wobbling and half-collapsed',
  'upside down and inside out, parts in the wrong places',
  'cursed and haunted, with too many teeth',
  'squashed flat like a pancake, stretched sideways',
  'made of spaghetti, tangled and falling apart',
];

export const WORD_PAIRS = [['cat', 'tiger'], ['dog', 'wolf'], ['moon', 'sun'], ['pizza', 'cake'], ['beach', 'desert'], ['dragon', 'dinosaur'], ['robot', 'astronaut'], ['library', 'school'], ['coffee', 'tea'], ['guitar', 'violin'], ['ocean', 'lake'], ['king', 'queen'], ['horse', 'zebra'], ['train', 'bus'], ['castle', 'palace'], ['bread', 'croissant'], ['apple', 'orange'], ['lion', 'leopard']];
