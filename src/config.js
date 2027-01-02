/* config.js: every tunable number, name and price in the game. No logic lives here. */
(function (IT) {
  'use strict';

  /* The name of the game, wherever somebody reads it. index.html, the manifest and metadata.json need it before any script runs, and
   * tests/brand.test.js makes sure that they say the same. Names that only machines see stay "island-traders", or old saves would be lost. */
  IT.NAME = 'Khantan';

  IT.RESOURCES = ['timber', 'grain', 'clay', 'ore', 'sheep'];

  IT.RES_INFO = {
    timber: { name: 'Timber', color: '#6eaa68', from: 'Palm groves' },
    grain: { name: 'Grain', color: '#e5b85f', from: 'Golden terraces' },
    clay: { name: 'Clay', color: '#c8703f', from: 'Red pits' },
    ore: { name: 'Ore', color: '#8c8b94', from: 'Grey peaks' },
    sheep: { name: 'Sheep', color: '#d2eaa6', from: 'Green pastures' }
  };

  IT.TERRAIN_NAMES = {
    timber: 'Palm grove', grain: 'Golden terrace', clay: 'Red pit',
    ore: 'Grey peak', sheep: 'Green pasture', barrens: 'The Barrens'
  };

  /* How many tiles of each terrain make up the 19-tile island. board.js keeps these shares on other sizes. */
  IT.TERRAIN_COUNTS = { timber: 4, grain: 4, sheep: 4, clay: 3, ore: 3, barrens: 1 };
  /* One production number for each tile except the Barrens. 7 is the raider's number. */
  IT.TOKENS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

  IT.COSTS = {
    road: { timber: 1, clay: 1 },
    outpost: { timber: 1, clay: 1, grain: 1, sheep: 1 },
    haven: { ore: 3, grain: 2 },
    card: { ore: 1, grain: 1, sheep: 1 }
  };

  IT.PIECES = { road: 15, outpost: 5, haven: 4 };
  IT.SUPPLY_PER_RESOURCE = 19;
  IT.HAND_LIMIT = 7;            // above this, a raider roll costs you half your hand
  IT.WIN_POINTS = 10;           // the usual goal. Ask state.limits.goal about a game
  IT.GOALS = [10, 12, 15, 20];
  IT.TIMERS = [0, 30, 60, 90, 120];      // seconds for a turn, 0 for no limit
  IT.LONGEST_ROAD_MIN = 5;
  IT.NETWORK_MIN = 5;           // trade links needed to hold Largest Trading Network
  IT.MARKET_RATE = 4;
  IT.MARKET_RATE_LINKED = 3;    // better rate once you have enough trade links
  IT.LINKS_FOR_RATE = 3;
  IT.GUARD_ROUNDS = 2;

  /* Sizes of the island. `seats` is for how many players each is meant. settings.map is one of these keys, or
   * 'auto' for the one that suits the number of players, or 'custom' for settings.tiles. */
  IT.MAPS = {
    small: { name: 'Small', tiles: 19, seats: [2, 3] },
    standard: { name: 'Standard', tiles: 19, seats: [3, 4] },
    large: { name: 'Large', tiles: 37, seats: [4, 5] },
    huge: { name: 'Huge', tiles: 61, seats: [5, 6] },
    massive: { name: 'Massive', tiles: 91, seats: [6, 7] }
  };
  IT.TILES = { least: 19, most: 91 };
  IT.SUITS = { 2: 'small', 3: 'standard', 4: 'standard', 5: 'large', 6: 'huge', 7: 'massive' };

  /* Five named places on the Resource Abundance slider, which goes from 0 to 100. */
  IT.ABUNDANCE = [[0, 'Scarce'], [25, 'Classic'], [50, 'Abundant'], [75, 'Frenzy'], [100, 'Crazy']];

  /* A port that takes anything, and one that takes a single resource. */
  IT.PORT_RATE = { any: 3, own: 2 };

  /* Development cards. `phases` lists the turn phases in which a card may be played. */
  IT.CARDS = {
    scout: {
      name: 'Scout', count: 8, phases: ['roll', 'main'],
      short: 'Move the raider and take a card',
      text: 'Move the raider to any other tile, then take one random card from a rival beside it.'
    },
    builder: {
      name: 'Builder', count: 4, phases: ['main'],
      short: 'Place two roads for free',
      text: 'Place up to two roads this turn for free.'
    },
    surge: {
      name: 'Resource Surge', count: 4, phases: ['main'],
      short: 'Take any two resources',
      text: 'Take any two resources from the supply.'
    },
    guard: {
      name: 'Raider Guard', count: 4, phases: ['roll', 'main'],
      short: 'Two rounds safe from raids',
      text: 'For two full rounds nobody can steal from you, you skip raider losses, and a raided tile still pays you.'
    },
    marketday: {
      name: 'Market Day', count: 3, phases: ['main'],
      short: 'Market trades 2 for 1 this turn',
      text: 'For the rest of this turn the market trades with you at 2 for 1.'
    },
    cache: {
      name: 'Hidden Cache', count: 4, phases: [],
      short: 'Kept secret from rivals',
      text: 'Worth 1 victory point. It counts from the moment you buy it and stays secret from rivals.'
    }
  };

  /* How well a computer player plays. ai.js knows what sets the levels apart. */
  IT.LEVELS = ['easy', 'normal', 'hard'];

  /* You sit in seat 0 and the computer plays the others. In an online game these names go to
   * computer players only. Colours were picked to stay distinct on every terrain, and from each other with every
   * kind of colour vision: tests/colors.test.js knows. `ink` is for letters on the colour. */
  IT.SEATS = [
    { name: 'You', color: '#cf463f', ink: '#ffffff', colorName: 'red' },
    { name: 'Mako', color: '#3561c9', ink: '#ffffff', colorName: 'blue' },
    { name: 'Tansy', color: '#fffdf7', ink: '#213c3d', colorName: 'white' },
    { name: 'Sable', color: '#2b2d36', ink: '#ffffff', colorName: 'black' },
    { name: 'Briar', color: '#b487f0', ink: '#22123f', colorName: 'lilac' },
    { name: 'Finch', color: '#f0871e', ink: '#2b1a05', colorName: 'orange' },
    { name: 'Lark', color: '#2dc3a5', ink: '#0b2f2a', colorName: 'turquoise' }
  ];

  /* What the players can choose from. The first seven are those above. The others are easy to tell from all of them with
   * usual colour vision, but not always without it, which is one reason for the marks in themes.js. */
  IT.COLORS = [
    ...IT.SEATS.map(({ colorName, color, ink }) => ({ name: colorName, color, ink })),
    { name: 'yellow', color: '#f5d90a', ink: '#2b2405' },
    { name: 'pink', color: '#ff9ec7', ink: '#47102a' },
    { name: 'sky', color: '#8fd0ff', ink: '#0d2c44' },
    { name: 'plum', color: '#8a1f6a', ink: '#ffffff' },
    { name: 'brown', color: '#7a4a1f', ink: '#ffffff' }
  ];

  IT.DEFAULT_SETTINGS = {
    players: 4,            // 2 to 7, including the human
    levels: ['easy', 'easy', 'easy', 'easy', 'easy', 'easy'],      // one for each rival, from IT.LEVELS. Easy is a fair first game.
    map: 'auto',           // auto | custom | a key of IT.MAPS
    tiles: 37,             // land tiles of a custom map, see IT.TILES
    board: 'shuffled',     // shuffled | charted. The charted island is always the same, and has 19 tiles
    abundance: 25,         // 0 to 100, see IT.ABUNDANCE
    apart: true,           // no 6 or 8 next to another 6 or 8
    fair: true,            // no resource gets much better numbers than the others
    wrecks: false,         // Shipwreck Traders
    goal: 10,              // points to win, from IT.GOALS
    timer: 0,              // seconds for a turn, from IT.TIMERS
    opening: 'choose',     // choose | quick
    pace: 'normal',        // relaxed | normal | fast
    offers: true,          // may rivals interrupt with trade offers?
    sound: true,
    slim: false,           // on a desk: a narrow dashboard, and more room for the map
    minimap: true,         // show the small map on large islands
    confirm: true,         // on a touch screen, show the piece first and place it with a second tap
    theme: 'classic',      // how the island looks, a key of IT.Themes.THEMES
    contrast: false,       // stronger edges and letters
    bigLabels: false,      // larger numbers and signs on the board
    chatNews: true,        // what is said in the room pops up on the map
    cues: true,            // a call of its own when it is your turn, and when somebody offers you a trade
    colors: null,          // seven names from IT.COLORS, one per seat, or null for the usual ones
    keys: true             // single-key shortcuts such as R to roll
  };
})(globalThis.IT = globalThis.IT || {});
