import type { GameMode } from './types';
import { shuffle } from './util';

export const MIN_PLAYERS_BY_MODE: Record<GameMode, number> = { copy: 2, sabotage: 2, draw: 2, impostor: 2, guest: 2 };

export const MODES: Record<GameMode, { name: string; icon: string; description: string; rules: string }> = {
  copy: {
    name: 'Copy the Picture',
    icon: '🖼️',
    description: 'See the picture. Write it. Match it.',
    rules: '3 rounds. Needs 2+ players. Everyone studies the same target picture and writes a prompt to recreate it. The AI redraws everyone’s words, then you vote for the copy that matches the target best. Every vote your copy gets earns 50 points; the best copy takes a 100 bonus.',
  },
  sabotage: {
    name: 'Sabotage Party',
    icon: '😈',
    description: 'The AI sabotages one image. Vote it out.',
    rules: '3 rounds. Needs 2+ players. Each round deals a theme and everyone writes a prompt on it. The AI then secretly picks one prompt completely at random, rewrites it in its own way and recreates that image — every other image is exactly as prompted. Discuss the images, then vote Among Us-style for whose image was sabotaged. If the sabotaged player is the unique top vote, every correct voter earns 200; a miss or a tie earns the sabotaged player 300.',
  },
  draw: {
    name: 'Draw Bad, AI Ruins It',
    icon: '✏️',
    description: '30 seconds to doodle. AI makes it clear and realistic.',
    rules: '3 rounds. Draw your secret subject in 30 seconds. AI turns your sketch into a clear, realistic image without knowing the word, and all four guess options look alike. Guess each subject for 100–150 points. A drawing nobody guesses earns 100.',
  },
  impostor: {
    name: 'The Impostor',
    icon: '🕵️',
    description: 'One secret word doesn’t belong.',
    rules: '3 rounds with a new impostor. Needs 2+ players. Write for 60 seconds, discuss all images for 30, then vote — the vote ends when everyone has voted, there is no vote timer. Catch the impostor: the team earns 200 each. Otherwise the impostor earns 300. Ties mean survival. With 6 or more players there are two impostors, and they know each other.',
  },
  guest: {
    name: 'Guest Star',
    icon: '🌟',
    description: 'Pick a category. Draw your star. Type the guess.',
    rules: '3 rounds. Needs 2+ players. The host picks a category — Animals, Movies, Memes and more — and everyone is dealt 4 stars and picks one to draw. The AI redraws each sketch as a loose lookalike: similar, never exact. Pictures are shown one by one: you get 60 seconds to type what it is, with no multiple choice, and a nearly-right guess earns you alone a private “close” nudge. The answer hides behind dashes up top, and after 30 seconds a random letter is revealed every 5 seconds. Correct guesses earn 100 plus a speed bonus; a drawing nobody names earns its maker 100.',
  },
};

// The AI's secret alterations for Sabotage Party: one is picked at random
// and appended to the randomly selected player's prompt, so the AI
// recreates that one image from its own rewritten prompt.
// Sabotage alterations: detail-level changes to the player's own
// on-theme prompt, never genre, mood or material changes - the
// sabotaged image must blend into the set, not scream out of it.
export const TWISTS = [
  'but the main subject is a different color than usual',
  'but the main subject is a cute baby version',
  'but there are two of the main subject instead of one',
  'but the main subject is facing away, seen from behind',
  'but the main subject is fast asleep',
  'but the main subject is very small in a wide scene',
  'but the main subject is wearing a cozy scarf',
  'but the main subject has big round spots',
  'but the main subject is jumping in mid-air',
  'but the main subject is wearing a tiny crown',
];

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

// Tight lookalike clusters for the Draw Bad MCQ.
//
// The old picker took 3 random subjects from the answer's broad category
// (e.g. any animal for a cat). That made 3 options common / plausible for
// the picture and 1 odd one out — and the odd one was the answer about as
// often as it was a decoy, so "pick the odd one" became a tell and a trap.
//
// Every cluster below is a set of subjects that share a silhouette /
// shape, a habitat or function, and a similar level of familiarity, so a
// picture of one could plausibly be any of them. similarSubjects
// now draws ALL distractors from a single cluster containing the answer:
// all 4 options are similar to each other and equally common, so no
// option stands out as the odd one and oddness alone gives nothing away.
export const SUBJECT_CLUSTERS: string[][] = [
  // animals — small furry land animals / big land animals / winged / shore / water
  ['cat', 'dog', 'monkey', 'hedgehog'],
  ['elephant', 'giraffe', 'llama', 'dinosaur'],
  ['penguin', 'owl', 'bat', 'butterfly'],
  ['octopus', 'crab', 'snail', 'turtle'],
  ['shark', 'frog', 'turtle', 'crab'],
  ['frog', 'snail', 'hedgehog', 'turtle'],
  // food — savoury meals / sweet desserts / round sliced foods / small snacks
  ['pizza', 'hamburger', 'taco', 'sushi'],
  ['cake', 'cupcake', 'donut', 'ice cream cone'],
  ['watermelon', 'pizza', 'cake', 'donut'],
  ['banana', 'watermelon', 'popcorn', 'pretzel'],
  ['cupcake', 'donut', 'pretzel', 'popcorn'],
  // vehicles — air / wheeled land / large long transport
  ['rocket', 'helicopter', 'hot air balloon', 'spaceship'],
  ['bicycle', 'skateboard', 'tractor', 'school bus'],
  ['pirate ship', 'submarine', 'train', 'school bus'],
  ['train', 'school bus', 'tractor', 'pirate ship'],
  // fantasy — large magical creatures / spooky figures / floating beings / scary creatures / buildings
  ['dragon', 'unicorn', 'monster', 'dinosaur'],
  ['wizard', 'witch', 'vampire', 'ghost'],
  ['mermaid', 'fairy', 'ghost', 'alien'],
  ['zombie', 'monster', 'vampire', 'alien'],
  ['castle', 'haunted house', 'treehouse', 'library'],
  // nature — tall plants / tall outdoor landmarks / upright garden shapes / sky & water scenes
  ['cactus', 'tree', 'palm tree', 'sunflower'],
  ['volcano', 'mountain', 'lighthouse', 'snowman'],
  ['snowman', 'mushroom', 'cactus', 'sunflower'],
  ['rainbow', 'lightning cloud', 'waterfall', 'mountain'],
  ['sunflower', 'mushroom', 'palm tree', 'tree'],
  // objects — canopy on a stem / everyday household / indoor fixtures / personal items / round-faced items
  ['umbrella', 'lamp', 'mushroom', 'sunflower'],
  ['guitar', 'backpack', 'chair', 'lamp'],
  ['toilet', 'chair', 'lamp', 'teapot'],
  ['crown', 'sunglasses', 'key', 'backpack'],
  ['clock', 'mirror', 'lamp', 'sunglasses'],
  // people — costumed figures / hat-wearing roles / colourful figures / covered-face figures
  ['pirate', 'astronaut', 'superhero', 'robot'],
  ['chef', 'farmer', 'detective', 'king'],
  ['clown', 'santa', 'ballerina', 'superhero'],
  ['ninja', 'detective', 'robot', 'astronaut'],
  // places — small shelters / public attractions / tall structures
  ['igloo', 'tent', 'treehouse', 'haunted house'],
  ['aquarium', 'library', 'circus', 'amusement park'],
  ['windmill', 'lighthouse', 'castle', 'treehouse'],
];

export function similarSubjects(subject: string, n: number): string[] {
  const clusters = SUBJECT_CLUSTERS.filter((c) => c.includes(subject));
  if (!clusters.length) {
    // Unknown subject: any distinct subjects will do.
    return shuffle(SUBJECTS.filter((s) => s !== subject)).slice(0, n);
  }
  // Pick one cluster, then take every distractor from that same cluster so
  // the 4 options are mutually similar — never a mix from different clusters.
  const cluster = shuffle(clusters)[0];
  const fromCluster = shuffle(cluster.filter((s) => s !== subject));
  if (fromCluster.length >= n) return fromCluster.slice(0, n);
  // Cluster too small (should not happen — every cluster has 4+ members):
  // top up first from other clusters containing the subject, then its broad
  // group, then any subject, keeping the closest matches first.
  const seen = new Set([subject, ...fromCluster]);
  const topUp = (pool: string[]) => {
    for (const s of shuffle(pool)) {
      if (fromCluster.length >= n) break;
      if (!seen.has(s)) {
        seen.add(s);
        fromCluster.push(s);
      }
    }
  };
  topUp(clusters.flatMap((c) => c));
  const group = SUBJECT_GROUPS.find((g) => g.items.includes(subject));
  if (group) topUp(group.items);
  topUp(SUBJECTS);
  return fromCluster.slice(0, n);
}

// Keep the prompt unaware of the secret subject so the AI works strictly
// from the drawing. The image must be CLEAR: a sharp, highly detailed
// render guessers can actually make out. (An earlier version asked for a
// vague / soft-focus / blurred image — players reported the generated
// pictures were coming back blurred and unguessable, so do not re-add
// blur, haze, soft focus or obscuring language here.)
export const DRAW_ENHANCE_PROMPT =
  'Transform and enhance this rough hand-drawn sketch into a clear, highly detailed, realistic real-world photograph. Preserve the exact layout, shapes, and subject of the drawing with natural lighting, realistic materials and textures, sharp focus, crisp edges, and true-to-life photography. The main subject must be large, centred, fully visible and easy to make out — no blur, no haze, no fog, no soft focus, and nothing obscuring the subject. No text, words, or labels.';

// Same clear treatment for the no-sketch fallback in engine.ts, where the
// subject is known (there is no drawing to work from).
export function clearSubjectImagePrompt(subject: string): string {
  return `A clear, highly detailed, realistic real-world photograph of ${subject}, natural lighting, realistic materials and textures, sharp focus and crisp edges, with the subject large, centred, fully visible and easy to make out — no blur, no haze, no soft focus, and nothing obscuring it. No text, words, or labels.`;
}

// Guest Star plays differently on purpose: the picture should be
// guessable, never a giveaway. The AI draws something SIMILAR to the
// star — same family, shapes and vibe — but deliberately not an exact,
// instantly nameable depiction, so the room has to think (and the
// letter hints matter).
export const GUEST_ENHANCE_PROMPT =
  'Turn this rough hand-drawn sketch into a finished, colourful picture that stays similar in spirit to what was drawn — same general shapes, layout and vibe — but deliberately loose and a little off-model: stylised rather than photorealistic, imperfect rather than polished, hinting at the subject instead of showing an exact, instantly recognisable depiction of it. Keep it clearly readable as a drawing of something, just not a perfect portrait. No text, words, or labels.';

export function guestImagePrompt(subject: string): string {
  return `A colourful, stylised illustration inspired by ${subject}: capture its general shapes, colours and vibe so it is clearly related to ${subject}, but do NOT depict ${subject} exactly or literally — draw a loose lookalike, a near cousin of the idea, slightly off-model and imperfect, so viewers have to think before they can name it. No text, words, or labels.`;
}

export const WORD_PAIRS = [['cat', 'tiger'], ['dog', 'wolf'], ['moon', 'sun'], ['pizza', 'cake'], ['beach', 'desert'], ['dragon', 'dinosaur'], ['robot', 'astronaut'], ['library', 'school'], ['coffee', 'tea'], ['guitar', 'violin'], ['ocean', 'lake'], ['king', 'queen'], ['horse', 'zebra'], ['train', 'bus'], ['castle', 'palace'], ['bread', 'croissant'], ['apple', 'orange'], ['lion', 'leopard']];
