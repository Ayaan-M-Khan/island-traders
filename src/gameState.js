/* gameState.js: the central state object, plus read-only questions about it.
 *
 * Everything that matters to a game is inside the object returned by create(). It is plain
 * JSON, so saving is JSON.stringify and loading is JSON.parse. Only rules.js, trading.js
 * and cards.js may change it. In an online game the other players get a copy without the
 * secrets, made by viewFor() at the end of this file.
 */
(function (IT) {
  'use strict';

  const { topoOf, topoFor, tilesFor, generate, shuffle } = IT.Board;
  const emptyHand = () => Object.fromEntries(IT.RESOURCES.map(r => [r, 0]));

  const CORNERS_PER_SITE = 3.3;   // on an island that is full. Buildings keep their distance, and never stand perfectly

  /* The goal, and how much there is of everything, for a game with these settings. It is part of the state,
   * so a saved game keeps what it began with. Up to four players with the usual goal and no more than
   * Classic abundance have exactly the numbers in config.js. tests/balance.js shows what the others lead to. */
  function limitsFor(settings) {
    const { players = 4, goal = IT.WIN_POINTS, abundance = 25 } = settings;
    const crowd = Math.max(1, players / 4), far = goal / IT.WIN_POINTS, rich = Math.max(0, abundance - 25) / 75;
    const standard = crowd === 1 && far === 1, more = Math.ceil(goal - IT.WIN_POINTS);
    const deck = {};
    for (const id in IT.CARDS) deck[id] = Math.ceil(IT.CARDS[id].count * crowd * far);
    // On a full island land brings 2 points for each site, and somebody who leads has about 3 more from awards and
    // better land. Hidden Caches have to make up for what is then still missing, or the game might never end.
    const sites = topoFor(tilesFor(settings)).vertices.length / CORNERS_PER_SITE / players;
    if (!standard) deck.cache = Math.max(deck.cache, Math.ceil(players * (goal - 3 - 2 * sites)));
    return {
      goal, deck,
      supply: Math.ceil(IT.SUPPLY_PER_RESOURCE * crowd * Math.sqrt(far) * (1 + 0.5 * rich)),
      // Without any award, a full set of buildings is always worth a little more than the goal.
      pieces: { road: IT.PIECES.road + more, outpost: IT.PIECES.outpost + Math.ceil(more * 0.4), haven: IT.PIECES.haven + Math.ceil(more * 0.4) }
    };
  }

  /* `seats` says who plays in an online game: [{ name, human, level }], one per player. Without it
   * you have seat 0 and computers have the others. Who is not on that list is not in the game at all. */
  function create({ levels = [], ...settings }, boardSeed, gameSeed, seats) {
    const rng = { seed: gameSeed };
    const people = seats || IT.SEATS.slice(0, settings.players).map(({ name }, id) => ({ name, human: id === 0, level: levels[id - 1] }));
    const order = people.map((p, id) => id), house = { ...settings, players: people.length };
    const { tiles, ports, wrecks } = generate(house, boardSeed), limits = limitsFor(house);
    return {
      version: 3,         // migrate.js opens games of earlier versions
      online: Boolean(seats),
      settings: house,
      limits,             // what this game has of everything, see limitsFor()
      boardSeed,
      rng,
      tiles, ports, wrecks,      // see board.js
      raider: tiles.findIndex(t => t.terrain === 'barrens'),
      roads: {},       // edge id -> player id
      buildings: {},   // vertex id -> { player, type: 'outpost' | 'haven' }
      supply: Object.fromEntries(IT.RESOURCES.map(r => [r, limits.supply])),
      deck: shuffle(Object.entries(IT.CARDS).flatMap(([id]) => Array(limits.deck[id]).fill(id)), rng),
      players: people.map(({ name, human, level }, id) => ({
        id, name, human,  // `human` can change during an online game, when a computer stands in
        level: level || 'normal',      // how well the computer plays this seat. For people: while they are away
        hand: emptyHand(),
        cards: [],        // { type, turn } with the turn it was bought
        played: [],       // card types already used
        links: 0,         // trade links, see trading.js
        guardUntil: 0,    // Raider Guard lasts while turn < guardUntil
        stats: { collected: 0, trades: 0, robbed: 0 }   // for the result screen only
      })),
      current: 0,
      turn: 0,
      phase: 'setup',     // setup | roll | discard | raider | steal | main | over
      setup: { order: [...order, ...order.slice().reverse()], index: 0, need: 'outpost', vertex: null },
      dice: null,
      discards: {},       // player id -> cards still to hand in after a raider roll
      resumePhase: null,  // where to go back to once the raider has moved
      stealFrom: [],      // rivals the active player may choose between
      freeRoads: 0,
      marketDay: false,
      cardPlayed: false,
      proposal: null,     // the open player-to-player offer, see trading.js
      proposalsMade: 0,
      answers: {},        // player id -> what they said to each offer this turn, see trading.js
      tradedThisTurn: {}, // keys that already earned a link this turn
      longestRoad: { player: null, length: 0 },
      network: { player: null, links: 0 },
      winner: null,
      stats: IT.Stats.fresh(people.length),      // for the result and the history only, see stats.js
      log: []             // { id, turn, player, text, kind, alt }, see log() in rules.js
    };
  }

  /* ---- Queries ------------------------------------------------------------------ */

  /* In a view for one player, the other hands are only numbers. */
  const handSize = p => p.handCount ?? IT.RESOURCES.reduce((n, r) => n + p.hand[r], 0);
  const canAfford = (p, cost) => Object.keys(cost).every(r => p.hand[r] >= cost[r]);
  const count = (state, id, type) =>
    Object.values(state.buildings).filter(b => b.player === id && b.type === type).length;
  const roadCount = (state, id) => Object.values(state.roads).filter(p => p === id).length;

  function piecesLeft(state, id) {
    return {
      road: state.limits.pieces.road - roadCount(state, id),
      outpost: state.limits.pieces.outpost - count(state, id, 'outpost'),
      haven: state.limits.pieces.haven - count(state, id, 'haven')
    };
  }

  const isGuarded = (state, id) => state.turn < state.players[id].guardUntil;

  /* Where a player's points come from. `cache` is secret, so rivals see `visible`. */
  function score(state, id) {
    const p = state.players[id];
    const s = {
      outposts: count(state, id, 'outpost'),
      havens: 2 * count(state, id, 'haven'),
      road: state.longestRoad.player === id ? 2 : 0,
      network: state.network.player === id ? 2 : 0,
      cache: p.cards.filter(c => c.type === 'cache').length
    };
    s.visible = s.outposts + s.havens + s.road + s.network;
    s.total = s.visible + s.cache;
    return s;
  }

  /* The ports where this player has a building, as places in state.ports. */
  const portsOf = (state, id) => state.ports.flatMap(({ edge }, i) => {
    const { a, b } = topoOf(state).edges[edge];
    return [a, b].some(v => state.buildings[v] && state.buildings[v].player === id) ? [i] : [];
  });

  /* How many cards of `res` the market wants for one other card. Without `res`, what it wants of any kind. */
  function marketRate(state, id, res) {
    if (state.marketDay && state.current === id) return 2;
    const kinds = portsOf(state, id).map(i => state.ports[i].kind);
    if (res && kinds.includes(res)) return IT.PORT_RATE.own;
    if (kinds.includes('any')) return IT.PORT_RATE.any;
    return state.players[id].links >= IT.LINKS_FOR_RATE ? IT.MARKET_RATE_LINKED : IT.MARKET_RATE;
  }

  /* ---- Placement rules ----------------------------------------------------------- */

  /* Can this player's route continue through vertex v? A rival's building stops it. */
  function connects(state, id, v) {
    const b = state.buildings[v];
    if (b) return b.player === id;
    return topoOf(state).vertices[v].edges.some(e => state.roads[e] === id);
  }

  const spacingOk = (state, v) =>
    !state.buildings[v] && topoOf(state).vertices[v].adj.every(n => !state.buildings[n]);

  function roadSpots(state, id) {
    return topoOf(state).edges.filter(e => state.roads[e.id] === undefined &&
      (connects(state, id, e.a) || connects(state, id, e.b))).map(e => e.id);
  }

  function outpostSpots(state, id) {
    return topoOf(state).vertices.filter(v => spacingOk(state, v.id) &&
      (state.phase === 'setup' || v.edges.some(e => state.roads[e] === id))).map(v => v.id);
  }

  const havenSpots = (state, id) => Object.keys(state.buildings).map(Number)
    .filter(v => state.buildings[v].player === id && state.buildings[v].type === 'outpost');

  const SEARCH = 20000;      // paths that one search for a route may try

  /* Longest unbroken route. It runs for everybody after every move, so it only looks where the answer can
   * be: a longest route begins at a corner where an odd number of the player's roads meet, and a group
   * of roads without such a corner is one ring. SEARCH is far above what the pieces of a real game need. It is
   * there for a made-up game with a web of roads, which would otherwise keep a page busy for ever. */
  function roadLength(state, id) {
    const { edges } = topoOf(state), corners = [], at = {}, ends = {};
    const corner = () => corners[corners.push({ roads: [], seen: false }) - 1];
    for (const e in state.roads) {
      if (state.roads[e] !== id || !edges[e]) continue;
      // Each road that reaches a rival's building ends there, in a corner of its own.
      ends[e] = [edges[e].a, edges[e].b].map(v => (state.buildings[v] && state.buildings[v].player !== id ? corner() : at[v] = at[v] || corner()));
      for (const c of ends[e]) c.roads.push(e);
    }

    const used = new Set();
    const other = (e, c) => (ends[e][0] === c ? ends[e][1] : ends[e][0]);
    let best = 0, most = 0, tries = 0;
    function walk(c, length) {
      if (length > best) best = length;
      for (const e of c.roads) {
        if (used.has(e)) continue;
        if (best >= most || ++tries > SEARCH) return;
        used.add(e);
        walk(other(e, c), length + 1);
        used.delete(e);
      }
    }
    for (const first of corners) {
      if (first.seen) continue;
      const group = [first];
      first.seen = true;
      for (const c of group) for (const e of c.roads) {
        const next = other(e, c);
        if (!next.seen) { next.seen = true; group.push(next); }
      }
      const odd = group.filter(c => c.roads.length % 2), all = group.reduce((n, c) => n + c.roads.length, 0) / 2;
      // A route passes an odd corner by leaving out a road. Only its two ends need not.
      most = all - Math.max(0, odd.length / 2 - 1);
      if (!odd.length) best = Math.max(best, all);
      for (const c of odd) walk(c, 0);
    }
    return best;
  }

  /* Rivals with cards on a tile: the people a raider arriving there can rob. */
  function victims(state, hex, thief) {
    const ids = new Set();
    for (const v of topoOf(state).hexes[hex].vertices) {
      const b = state.buildings[v];
      if (b && b.player !== thief && handSize(state.players[b.player]) > 0 &&
        !isGuarded(state, b.player)) ids.add(b.player);
    }
    return [...ids];
  }

  /* Who has to do something before the game can go on? */
  function waitingOn(state) {
    if (state.phase === 'over') return [];
    if (state.proposal) {
      const open = state.proposal.to.filter(p => state.proposal.replies[p] === undefined);
      return open.length ? open : [state.proposal.from];
    }
    if (state.phase === 'discard') return Object.keys(state.discards).map(Number);
    return [state.current];
  }

  /* ---- What one seat may see --------------------------------------------------------- */

  /* A copy of the game to send to the browser of the player in `seat`. Out go the cards that
   * others hold, the deck and the seed of the dice, which would give away every card and roll to come.
   * All questions above, and the rules, still have the same answers for that player. */
  function viewFor(state, seat) {
    const { deck, log, ...table } = state, view = JSON.parse(JSON.stringify(table));
    view.rng.seed = 0;
    view.deck = deck.map(() => null);
    // `text` is for seat 0. Older games have no words for somebody who looks on, and then that line may be a secret.
    view.log = log.filter(e => seat >= 0 || !e.alt || e.alt[seat]).map(({ alt, ...e }) => ({ ...e, text: alt?.[seat] || e.text }));
    // Exact numbers would give away the other hand in a game for two. Nothing ever asks for more than 2.
    for (const r of IT.RESOURCES) view.supply[r] = Math.min(2, view.supply[r]);
    if (state.phase === 'over') return view;   // the result screen shows what everybody had
    for (const p of view.players.filter(p => p.id !== seat)) {
      p.handCount = handSize(p);
      p.hand = emptyHand();
      p.cards = p.cards.map(() => ({ type: 'hidden', turn: 0 }));
    }
    return view;
  }

  /* The same for what happened in a move: who knows which card changed hands? */
  function eventsFor(events, seat) {
    return events.map(({ ...e }) => {
      if (e.type === 'steal' && e.player !== seat && e.victim !== seat) delete e.res;
      if (e.type === 'buyCard' && e.player !== seat) delete e.card;
      return e;
    });
  }

  IT.State = {
    create, limitsFor, emptyHand, handSize, canAfford, count, piecesLeft, isGuarded, score, portsOf, marketRate,
    connects, spacingOk, roadSpots, outpostSpots, havenSpots, roadLength, victims, waitingOn,
    viewFor, eventsFor
  };
})(globalThis.IT = globalThis.IT || {});
