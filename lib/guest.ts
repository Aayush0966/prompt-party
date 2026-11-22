// Guest Star categories and term banks. Every category carries 100+
// drawable terms: when a game starts, each player is dealt one term
// from the chosen category to draw. Terms are concrete and visual —
// if you can't sketch it in 30 seconds, it doesn't belong here.
export interface GuestCategory {
  key: string;
  name: string;
  icon: string;
  terms: string[];
  // Optional per-term reference pictures, sent privately to the
  // player who has to draw the term so they can copy it. Only the
  // Memes category carries these: famous memes are specific images,
  // and the references are the original pictures hosted on the web
  // (Know Your Meme / imgflip CDNs) — never AI-generated.
  refs?: Record<string, string>;
}

export const GUEST_CATEGORIES: GuestCategory[] = [
  {
    key: 'animals',
    name: 'Animals',
    icon: '🐾',
    terms: [
      'cat', 'dog', 'tiger', 'lion', 'elephant', 'giraffe', 'zebra', 'panda', 'red panda', 'koala',
      'kangaroo', 'monkey', 'gorilla', 'chimpanzee', 'bear', 'polar bear', 'wolf', 'fox', 'deer', 'rabbit',
      'squirrel', 'raccoon', 'skunk', 'otter', 'beaver', 'hedgehog', 'porcupine', 'bat', 'mouse', 'rat',
      'hamster', 'guinea pig', 'horse', 'cow', 'pig', 'sheep', 'goat', 'donkey', 'camel', 'llama',
      'alpaca', 'buffalo', 'rhino', 'hippo', 'crocodile', 'alligator', 'snake', 'python', 'cobra', 'frog',
      'toad', 'turtle', 'tortoise', 'lizard', 'chameleon', 'gecko', 'shark', 'whale', 'dolphin', 'octopus',
      'squid', 'jellyfish', 'starfish', 'crab', 'lobster', 'shrimp', 'snail', 'spider', 'scorpion', 'ant',
      'bee', 'wasp', 'butterfly', 'moth', 'dragonfly', 'ladybug', 'beetle', 'grasshopper', 'cricket', 'worm',
      'caterpillar', 'penguin', 'owl', 'eagle', 'hawk', 'falcon', 'parrot', 'flamingo', 'peacock', 'swan',
      'duck', 'goose', 'chicken', 'rooster', 'turkey', 'ostrich', 'toucan', 'pelican', 'seagull', 'pigeon',
      'crow', 'sparrow', 'woodpecker', 'hummingbird', 'moose', 'bison', 'cheetah', 'leopard', 'jaguar', 'hyena',
      'meerkat', 'sloth', 'armadillo', 'platypus', 'wombat', 'walrus', 'seal', 'sea lion', 'narwhal', 'axolotl',
    ],
  },
  {
    key: 'movies',
    name: 'Movies',
    icon: '🎬',
    terms: [
      'Titanic', 'Spider-Man', 'Batman', 'Superman', 'Iron Man', 'Hulk', 'Thor', 'Wonder Woman', 'The Joker', 'Darth Vader',
      'Yoda', 'Harry Potter', 'Hermione', 'Dumbledore', 'Gandalf', 'Frodo', 'Gollum', 'Simba', 'Nemo', 'Dory',
      'Woody', 'Buzz Lightyear', 'Shrek', 'Minions', 'Sonic', 'Mario', 'Elsa', 'Olaf', 'Snow White', 'Cinderella',
      'Rapunzel', 'Moana', 'Stitch', 'Winnie the Pooh', 'Kung Fu Panda', 'E.T.', 'King Kong', 'Godzilla', 'T-Rex', 'Jaws',
      'Ghostbusters', 'The Terminator', 'RoboCop', 'Alien', 'Predator', 'Pennywise', 'Chucky', 'The Grinch', 'Jack Sparrow', 'Avatar',
      'Batmobile', 'lightsaber', 'Hogwarts', 'pirate ship', 'The One Ring', 'Peter Pan', 'Tinker Bell', 'Aladdin', 'Genie', 'Jasmine',
      'Mulan', 'Pocahontas', 'Tarzan', 'Hercules', 'Zeus', 'Aquaman', 'The Flash', 'Black Panther', 'Doctor Strange', 'Ant-Man',
      'Wolverine', 'Deadpool', 'Venom', 'Thanos', 'Loki', 'Captain America shield', 'Mjolnir hammer', 'Infinity Gauntlet', 'Bumblebee', 'Optimus Prime',
      'Jurassic Park', 'Indiana Jones', 'James Bond', 'Mission Impossible', 'John Wick', 'Rocky', 'Rambo', 'The Matrix', 'Neo', 'Avatar Aang',
      'Zootopia', 'Inside Out', 'Coco', 'Encanto', 'Frozen', 'Tangled', 'Brave', 'Ratatouille', 'WALL-E', 'Up',
      'Toy Story', 'Finding Nemo', 'Cars', 'Lightning McQueen', 'Despicable Me', 'Madagascar', 'Ice Age', 'Scrat', 'Dracula', 'Frankenstein',
    ],
  },
  {
    key: 'memes',
    name: 'Memes',
    icon: '😂',
    terms: [
      'Doge', 'Pepe the Frog', 'Distracted Boyfriend', 'Drake', 'This Is Fine',
      'Grumpy Cat', 'Woman Yelling at a Cat', 'Disaster Girl', 'Success Kid', 'Surprised Pikachu',
      'Bernie Sanders Mittens', 'Hide the Pain Harold', 'Two Buttons', 'Trollface', 'Nyan Cat',
      'Rickroll', 'Gigachad', 'Wojak', 'Mocking SpongeBob', 'Coffin Dance',
    ],
    refs: {
      'Doge': 'https://i.kym-cdn.com/photos/images/newsfeed/000/698/160/5b0.jpg',
      'Pepe the Frog': 'https://i.kym-cdn.com/photos/images/original/002/165/977/616.png',
      'Distracted Boyfriend': 'https://i.imgflip.com/1ur9b0.jpg',
      'Drake': 'https://i.imgflip.com/30b1gx.jpg',
      'This Is Fine': 'https://i.imgflip.com/wxica.jpg',
      'Grumpy Cat': 'https://i.imgflip.com/jxp1v.jpg',
      'Woman Yelling at a Cat': 'https://i.imgflip.com/345v97.jpg',
      'Disaster Girl': 'https://i.imgflip.com/23ls.jpg',
      'Success Kid': 'https://i.imgflip.com/87ehcq.jpg',
      'Surprised Pikachu': 'https://i.imgflip.com/2kbn1e.jpg',
      'Bernie Sanders Mittens': 'https://i.imgflip.com/50ckin.png',
      'Hide the Pain Harold': 'https://i.imgflip.com/gk5el.jpg',
      'Two Buttons': 'https://i.imgflip.com/1g8my4.jpg',
      'Trollface': 'https://media.slid.es/uploads/616587/images/5268636/troll.png',
      'Nyan Cat': 'https://i.kym-cdn.com/photos/images/original/000/123/626/12c.jpg',
      'Rickroll': 'https://i.imgflip.com/68sn6f.jpg',
      'Gigachad': 'https://i.kym-cdn.com/photos/images/original/001/896/259/9f7.jpg',
      'Wojak': 'https://i.imgflip.com/77cw8q.jpg',
      'Mocking SpongeBob': 'https://i.imgflip.com/1otk96.jpg',
      'Coffin Dance': 'https://cdn.memes.com/up/14783921588137496/i/1588221221989.jpg',
    }
  },
  {
    key: 'food',
    name: 'Food & Drink',
    icon: '🍔',
    terms: [
      'pizza', 'burger', 'hot dog', 'sandwich', 'taco', 'burrito', 'sushi', 'ramen', 'spaghetti', 'pancake',
      'waffle', 'donut', 'croissant', 'bagel', 'pretzel', 'popcorn', 'french fries', 'fried chicken', 'steak', 'bacon',
      'sausage', 'meatball', 'kebab', 'curry', 'salad', 'soup', 'bread', 'cheese', 'butter', 'omelette',
      'fried egg', 'cake', 'birthday cake', 'cupcake', 'muffin', 'cookie', 'brownie', 'pie', 'apple pie', 'ice cream',
      'sundae', 'milkshake', 'chocolate', 'candy', 'lollipop', 'gummy bear', 'jelly', 'honey', 'jam', 'peanut butter',
      'avocado toast', 'toast', 'cereal', 'rice', 'noodles', 'dumpling', 'spring roll', 'samosa', 'falafel', 'hummus',
      'guacamole', 'nachos', 'quesadilla', 'lasagna', 'mac and cheese', 'mashed potato', 'baked potato', 'corn', 'coffee', 'espresso',
      'cappuccino', 'latte', 'tea', 'bubble tea', 'lemonade', 'orange juice', 'smoothie', 'soda', 'cola', 'beer',
      'wine', 'champagne', 'cocktail', 'milk', 'hot chocolate', 'apple', 'banana', 'watermelon', 'pineapple', 'strawberry',
      'grapes', 'mango', 'peach', 'pear', 'cherry', 'lemon', 'orange', 'coconut', 'kiwi', 'avocado',
      'tomato', 'potato', 'carrot', 'broccoli', 'cucumber', 'pumpkin', 'mushroom', 'onion', 'garlic', 'chilli pepper',
    ],
  },
  {
    key: 'sports',
    name: 'Sports',
    icon: '⚽',
    terms: [
      'football', 'basketball', 'tennis', 'cricket', 'rugby', 'baseball', 'volleyball', 'badminton', 'table tennis', 'golf',
      'hockey', 'ice hockey', 'boxing', 'wrestling', 'judo', 'karate', 'taekwondo', 'fencing', 'archery', 'swimming',
      'diving', 'surfing', 'skateboarding', 'snowboarding', 'skiing', 'ice skating', 'figure skating', 'cycling', 'running', 'marathon',
      'sprinting', 'hurdles', 'long jump', 'high jump', 'pole vault', 'javelin', 'shot put', 'discus', 'weightlifting', 'gymnastics',
      'trampoline', 'rowing', 'kayaking', 'canoeing', 'sailing', 'fishing', 'rock climbing', 'bowling', 'billiards', 'snooker',
      'darts', 'chess', 'formula 1', 'motocross', 'horse racing', 'polo', 'lacrosse', 'handball', 'water polo', 'triathlon',
      'sumo', 'kickboxing', 'mma', 'muay thai', 'goalkeeper', 'penalty kick', 'slam dunk', 'home run', 'knockout', 'trophy',
      'gold medal', 'olympic torch', 'referee whistle', 'scoreboard', 'stadium', 'race car', 'helmet', 'boxing glove', 'tennis racket', 'golf club',
      'surfboard', 'skateboard', 'bicycle', 'dumbbell', 'kettlebell', 'yoga', 'push up', 'pull up bar', 'treadmill', 'punching bag',
      'american football', 'cheerleading', 'ballet', 'breakdancing', 'parkour', 'bungee jumping', 'skydiving', 'paragliding', 'scuba diving', 'snorkelling',
    ],
  },
  {
    key: 'places',
    name: 'Famous Places',
    icon: '🗼',
    terms: [
      'Eiffel Tower', 'Statue of Liberty', 'Big Ben', 'Tower Bridge', 'Taj Mahal', 'Great Wall of China', 'Pyramids of Giza', 'Sphinx', 'Colosseum', 'Leaning Tower of Pisa',
      'Sydney Opera House', 'Golden Gate Bridge', 'Empire State Building', 'Mount Everest', 'Niagara Falls', 'Grand Canyon', 'Mount Fuji', 'Burj Khalifa', 'Christ the Redeemer', 'Machu Picchu',
      'Stonehenge', 'Moai statues', 'Acropolis', 'Parthenon', 'Blue Mosque', 'St Basil Cathedral', 'Buckingham Palace', 'London Eye', 'CN Tower', 'Space Needle',
      'Hollywood Sign', 'Times Square', 'Brooklyn Bridge', 'White House', 'Mount Rushmore', 'Santorini', 'Venice canal', 'Sagrada Familia', 'Neuschwanstein Castle', 'Brandenburg Gate',
      'Arc de Triomphe', 'Louvre Pyramid', 'Notre Dame', 'Matterhorn', 'Northern Lights', 'Sahara Desert', 'Victoria Falls', 'Forbidden City', 'Terracotta Army', 'Tokyo Tower',
      'Angkor Wat', 'Merlion', 'Taipei 101', 'Boudhanath Stupa', 'Swayambhunath', 'Pashupatinath Temple', 'Phewa Lake', 'Uluru', 'Great Barrier Reef', 'Iguazu Falls',
      'Dead Sea', 'Amazon Rainforest', 'Yellowstone geyser', 'Alcatraz', 'Las Vegas sign', 'Walk of Fame star', 'Chrysler Building', 'Flatiron Building', 'One World Trade Center', 'Pentagon',
      'Area 51 sign', 'Route 66 sign', 'Mount Kilimanjaro', 'Table Mountain', 'Serengeti', 'Madagascar baobab', 'Bora Bora', 'Maldives island', 'Hawaii volcano', 'Santorini dome',
      'Mykonos windmill', 'Plitvice Lakes', 'Hallstatt', 'Giethoorn canal', 'Tulip fields', 'Windmill', 'Anne Frank House', 'Atomium', 'Manneken Pis', 'Bruges canal',
      'Prague Castle', 'Charles Bridge', 'Vienna Ferris wheel', 'Budapest Parliament', 'Dubrovnik walls', 'Blue Cave', 'Meteora monastery', 'Delphi', 'Mount Olympus', 'Crete palace',
    ],
  },
];

export const GUEST_CATEGORY_KEYS = GUEST_CATEGORIES.map((c) => c.key);
export const DEFAULT_GUEST_CATEGORY = 'animals';

// "Nearly matching" for typed guesses: close enough that the
// guesser deserves a private nudge. Compares squashed forms
// (case/spacing/punctuation ignored): a small edit distance, or —
// for multi-word stars — matching every word but one.
export function isCloseGuestGuess(guess: string, term: string): boolean {
  const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const a = squash(guess), b = squash(term);
  if (!a || !b || a === b) return false;
  const dist = levenshtein(a, b);
  if (dist <= (b.length <= 5 ? 1 : 2)) return true;
  const aw = guess.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const bw = term.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (bw.length >= 2 && aw.length >= bw.length - 1) {
    const missing = bw.filter((w) => !aw.includes(w));
    if (missing.length <= 1 && aw.every((w) => bw.includes(w) || levenshtein(w, bw.find((x) => !aw.includes(x)) ?? '') <= 1)) return true;
  }
  return false;
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export function guestCategory(key: string): GuestCategory {
  return GUEST_CATEGORIES.find((c) => c.key === key) ?? GUEST_CATEGORIES[0];
}
