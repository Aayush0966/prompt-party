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
