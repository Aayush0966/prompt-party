import { shuffle } from './util';

export const CHALLENGES = [
  'Design a house for a dragon',
  'The world\'s worst superhero',
  'A new ice cream flavor nobody asked for',
  'A restaurant on the moon',
  'A pet for an astronaut',
  'The mascot of a cereal that gives you powers',
  'A cursed vending machine',
  'A tourist attraction floating in the clouds',
  'A wedding between two vegetables',
  'The final boss of a grocery store',
  'A museum exhibit about a very old sandwich',
  'A cat\'s dream vacation',
  'A robot\'s first day at school',
  'A hotel for friendly ghosts',
  'A fashion show for pigeons',
  'The most dramatic traffic jam ever',
  'A birthday cake for a giant',
  'A spaceship made entirely of food',
  'The loudest library in the world',
  'A wizard\'s messy bedroom',
  'A theme park for introverts',
  'A superhero\'s day off',
  'Your town as a board game',
  'A very expensive potato',
  'An underwater cafe',
  'A pair of shoes for a centipede',
  'The grumpiest cloud in the sky',
  'A school bus for dinosaurs',
  'The strangest road trip snack',
  'A treehouse built by raccoons',
];

export function pickChallenges(n: number) {
  return shuffle(CHALLENGES).slice(0, n);
}

// Sabotage rounds are themed instead of challenged: one broad theme per
// round, and players may prompt anything related to it.
export const SABOTAGE_THEMES = [
  'Cartoon',
  'Under the sea',
  'Outer space',
  'Food world',
  'Superheroes',
  'Animals with jobs',
  'Magic and wizards',
  'Robots and machines',
  'Pirates and treasure',
  'Dinosaurs',
  'Fairy tales',
  'Sports day',
  'Rock and roll',
  'Winter wonderland',
  'Jungle adventure',
  'Haunted and spooky',
  'Candy land',
  'Time travel',
  'Video games',
  'At the movies',
];

export function pickSabotageThemes(n: number) {
  return shuffle(SABOTAGE_THEMES).slice(0, n);
}

// Copy the Picture targets: rich, specific scenes that are fun to
// study and hard to recreate exactly from memory and words alone.
// One is dealt per round; the prompt itself stays secret until the
// reveal, so players copy what they SEE, not what they read.
export const COPY_TARGETS = [
  'a penguin wearing sunglasses riding a skateboard through a neon-lit city street at night',
  'a red double-decker bus parked beside a giant birthday cake in a sunny park',
  'a sleepy owl reading a newspaper on a crescent moon surrounded by stars',
  'a pirate ship sailing on a sea of orange juice with a rainbow in the sky',
  'a robot serving pancakes in a retro diner, wearing a pink apron',
  'a tiny elephant standing on a giant mushroom in a glowing forest',
  'a cat astronaut floating outside a space station holding a goldfish bowl',
  'a lighthouse on a rocky island during a storm with huge cartoon waves',
  'a hot air balloon shaped like a strawberry floating over patchwork fields',
  'a snowman family building a tiny snow dog in a village square at dusk',
  'a dragon sleeping on a pile of books in a cozy library with a fireplace',
  'a frog prince wearing a golden crown sitting on a lily pad in a misty pond',
  'a vintage train crossing a wooden bridge over a turquoise river in the mountains',
  'a whale flying through a sunset sky carrying a small house on its back',
  'a busy market stall selling glowing potions in a medieval fantasy town',
  'a panda eating noodles at a tiny table under cherry blossom trees',
  'a haunted house on a hill with a full moon and bats flying around it',
  'a surfer riding a giant wave shaped like a horseshoe at golden hour',
  'a castle made of ice on a frozen lake under the northern lights',
  'a marching band of ducks in red uniforms crossing a zebra crossing',
  'a treehouse village connected by rope bridges in a giant jungle tree',
  'a wizard baking a giant pie in a cottage kitchen full of floating utensils',
  'a submarine with round windows exploring a coral reef full of turtles',
  'a rocket launch at dawn watched by a crowd of tiny robots',
];

export function pickCopyTargets(n: number) {
  return shuffle(COPY_TARGETS).slice(0, n);
}
