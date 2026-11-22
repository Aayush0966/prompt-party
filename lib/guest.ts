// Guest Star categories and term banks. Every category carries 100+
// drawable terms: when a game starts, each player is dealt one term
// from the chosen category to draw. Terms are concrete and visual —
// if you can't sketch it in 30 seconds, it doesn't belong here.
export interface GuestCategory {
  key: string;
  name: string;
  icon: string;
  terms: string[];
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
      'Doge', 'Pepe the Frog', 'Grumpy Cat', 'Nyan Cat', 'Success Kid', 'Disaster Girl', 'Distracted Boyfriend', 'Woman Yelling at a Cat', 'Drake', 'Two Buttons',
      'Bernie Sanders mittens', 'Hide the Pain Harold', 'This Is Fine dog', 'Surprised Pikachu', 'Mocking SpongeBob', 'Change My Mind', 'Stonks', 'Wojak', 'Gigachad', 'Buff Doge',
      'Cheems', 'Crying Jordan', 'Rickroll', 'Trollface', 'Philosoraptor', 'Bad Luck Brian', 'One Does Not Simply', 'Left Exit 12', 'Expanding Brain', 'Panik Kalm',
      'UNO Reverse Card', 'Spider-Man pointing', 'Coffin Dance', 'Among Us crewmate', 'Keyboard Cat', 'Dramatic Chipmunk', 'Double Rainbow', 'Gangnam Style', 'Baby Shark', 'Dabbing',
      'Planking', 'Ice Bucket Challenge', 'Harlem Shake', 'Salt Bae', 'Cash Me Outside', 'OK Boomer', 'Karen', 'Florida Man', 'Area 51 raid', 'Storm Area 51',
      'Baby Yoda', 'Grogu', 'Wednesday dance', 'NPC', 'Sigma', 'Skibidi', 'Rizz', 'Gyatt', 'Fanum Tax', 'Mewing',
      'Ohio final boss', 'Backrooms', 'Liminal space', 'Creepypasta', 'Slender Man', 'Herobrine', 'Creeper', 'Enderman', 'Villager', 'Steve',
      'Pikachu face', 'SpongeBob rainbow', 'Imagination SpongeBob', 'Patrick Star', 'Squidward', 'Mr Krabs money', 'Plankton', 'Gary the Snail', 'Handsome Squidward', 'Caveman SpongeBob',
      'Tom and Jerry', 'Jerry mouse', 'Tom cat screaming', 'Bugs Bunny', 'Big Chungus', 'Shrek onion', 'Donkey waffles', 'Lord Farquaad', 'Pinocchio nose', 'Pinocchio',
      'Winnie the Pooh tuxedo', 'Winnie the Pooh fancy', 'Arthur fist', 'Arthur aardvark', 'Peppa Pig', 'Peppa phone', 'Bluey', 'Bingo', 'Minion banana', 'Banana',
    ],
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

export function guestCategory(key: string): GuestCategory {
  return GUEST_CATEGORIES.find((c) => c.key === key) ?? GUEST_CATEGORIES[0];
}
