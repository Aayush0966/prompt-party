import type { GameMode } from './types';

export const MODES: Record<GameMode, { name: string; icon: string; description: string; rules: string }> = {
  classic: { name: 'Classic', icon: '🎨', description: 'Write a prompt. Guess who wrote it.', rules: '3 rounds. Needs 3+ players. 60 seconds to write. Fast correct guesses earn 100–150 points; fooling a friend earns 40.' },
  sabotage: { name: 'Sabotage Party', icon: '😈', description: 'Secretly curse a friend’s prompt.', rules: '3 rounds. Needs 3+ players. Write for 60 seconds, then pick a prompt and add a twist in 25 seconds. Guess the saboteur for 100–150 points. An undetected sabotage earns 100.' },
  draw: { name: 'Draw Bad, AI Ruins It', icon: '✏️', description: '20 seconds to doodle. Let AI ruin it.', rules: '3 rounds. Draw your secret subject in 20 seconds. Guess each AI makeover’s subject for 100–150 points. A drawing nobody guesses earns 100.' },
  impostor: { name: 'The Impostor', icon: '🕵️', description: 'One secret word doesn’t belong.', rules: '3 rounds with a new impostor. Needs 3+ players. Write for 60 seconds, discuss all images for 30, then vote in 20. Catch the impostor: the team earns 200 each. Otherwise the impostor earns 300. Ties mean survival.' },
};
export const TWISTS = ['made of cheese', 'on fire', 'with tiny legs', 'underwater', 'haunted', 'wearing a tutu', 'made of spaghetti', 'in space'];
export const SUBJECTS = ['cat', 'dog', 'rocket', 'castle', 'dragon', 'pizza', 'robot', 'bicycle', 'octopus', 'umbrella', 'dinosaur', 'penguin', 'cake', 'pirate ship', 'butterfly', 'snowman', 'guitar', 'elephant', 'helicopter', 'cactus', 'mermaid', 'lighthouse', 'volcano', 'banana'];
export const WORD_PAIRS = [['cat', 'tiger'], ['moon', 'sun'], ['castle', 'prison'], ['pizza', 'cake'], ['beach', 'desert'], ['dragon', 'dinosaur'], ['robot', 'astronaut'], ['library', 'school']];
