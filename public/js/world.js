// The map of the solar system. Shared by the browser and the server.
export const SUN_R = 150;

export const PLANETS = [
  { key: 'clover', name: 'Clover', r: 110, pos: [1080, 20, 393], land: true, air: '#7fd0ff', music: 0,
    hello: 'Clover is green and breezy.' },
  { key: 'button', name: 'Button', r: 46, pos: [1290, 120, 610], land: true, air: null, music: 2, gravity: 0.45,
    hello: 'Button is a tiny moon. You can jump super high here!' },
  { key: 'ember', name: 'Ember', r: 82, pos: [-560, -30, -230], land: true, air: '#ff9a5c', music: 3,
    hello: 'Ember is warm. The lava is bouncy!' },
  { key: 'saffron', name: 'Saffron', r: 100, pos: [-960, 40, 800], land: true, air: '#ffd9a0', music: 5,
    hello: 'Saffron is a sandy world with tall red rocks.' },
  { key: 'taffy', name: 'Taffy', r: 86, pos: [513, -60, -1409], land: true, air: '#ffb3d1', music: 7,
    hello: 'Taffy is made of candy!' },
  { key: 'glimmer', name: 'Glimmer', r: 92, pos: [295, 70, 1674], land: true, air: '#4fd6c8', music: 8,
    hello: 'Glimmer glows in the dark.' },
  { key: 'frostbell', name: 'Frostbell', r: 96, pos: [-890, 90, -1900], land: true, air: '#c9ecff', music: 10,
    hello: 'Frostbell is snowy and quiet.' },
  { key: 'jumbo', name: 'Jumbo', r: 250, pos: [2084, 80, -972], land: false, air: '#ffe0b8', music: 5,
    hello: 'Jumbo is a giant made of clouds. Sky whales live here!' },
  { key: 'sun', name: 'the Sun', short: 'Sun', r: SUN_R, pos: [0, 0, 0], land: true, air: '#ff7a1a', music: 4,
    hello: 'Real suns are much too hot to visit, but this one is friendly. Your suit keeps you cool!' },
];

export const STATION = { key: 'lighthouse', name: 'Lighthouse', pos: [720, 110, 330], r: 45 };
export const SPAWN = [545, 138, 316];
export const BELT = { r: 1890, count: 360 };
export const JUMBO_RING = { inner: 330, outer: 520, tilt: 0.42 };

// Star crystals: 7 on each world you can land on, 6 in Jumbo's rings, 5 in the asteroid belt.
export const PER_WORLD = 7, RING_N = 6, BELT_N = 5;
export const LANDABLE = PLANETS.map((p, i) => (p.land ? i : -1)).filter((i) => i >= 0);
export const CRYSTALS = LANDABLE.length * PER_WORLD + RING_N + BELT_N;
// Crews save crystals and friends by number, so new ones always go at the end: worlds 0-6, rings, belt, then the Sun.
export const SUN = 8;
export const MILESTONES = [15, 30, 45, CRYSTALS];

export const FRIENDS = [
  { planet: 0, name: 'Hopplet', fact: 'Hopplets hop when they are happy.' },
  { planet: 1, name: 'Moonpip', fact: 'Moonpips sleep inside craters.' },
  { planet: 2, name: 'Cinderpup', fact: 'Cinderpups have warm, toasty tails.' },
  { planet: 3, name: 'Domeback', fact: 'Domebacks carry a cozy house everywhere.' },
  { planet: 4, name: 'Swirlsnail', fact: 'Swirlsnails leave a sugary trail.' },
  { planet: 5, name: 'Lanternfly', fact: 'Lanternflies light up to say hello.' },
  { planet: 6, name: 'Snowhoot', fact: 'Snowhoots slide on their bellies.' },
  { planet: 7, name: 'Sky whale', fact: 'Sky whales sing to each other through the clouds.' },
  { planet: 8, name: 'Sunmane', fact: 'Sunmanes have manes made of sunshine.' },
  { planet: 8, name: 'Flarechick', fact: 'Flarechicks hatch from warm golden eggs.' },
];

// Players are named from these lists, so nobody can type a name into the game.
export const NAME_A = ['Cosmic', 'Sunny', 'Speedy', 'Brave', 'Bouncy', 'Sparkly', 'Mighty', 'Giggly', 'Turbo', 'Fuzzy', 'Zippy', 'Lucky'];
export const NAME_B = ['Fox', 'Otter', 'Panda', 'Dino', 'Tiger', 'Robot', 'Penguin', 'Dragon', 'Koala', 'Shark', 'Puppy', 'Owl'];
export const COLORS = ['#ff6b57', '#ffc145', '#4fcf9b', '#45b7f0', '#f58ac0', '#f4f7ee', '#9b6bf2'];
export const SHIPS = ['Bee', 'Frog', 'Red panda', 'Flamingo']; // each ship comes with a matching astronaut
export const PICTURES = ['rocket', 'star', 'moon', 'cat', 'fish', 'flower', 'heart', 'tree', 'cake'];
export const MAX_CREW = 8;
