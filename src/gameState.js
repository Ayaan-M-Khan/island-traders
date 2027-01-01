/* gameState.js: the central state object, plus read-only questions about it.
 *
 * Everything that matters to a game is inside the object returned by create(). It is plain
 * JSON, so saving is JSON.stringify and loading is JSON.parse. Only rules.js, trading.js
 * and cards.js may change it.
 */
(function (IT) {
  'use strict';

  const { topo, generate, shuffle } = IT.Board;
  const emptyHand = () => Object.fromEntries(IT.RESOURCES.map(r => [r, 0]));

  function create(settings, boardSeed, gameSeed) {
    const rng = { seed: gameSeed };
    const tiles = generate(settings.board, boardSeed);
    const n = settings.players;
    const seats = [...Array(n).keys()];
    return {
      version: 1,
      settings: { ...settings },
      boardSeed,
      rng,
      tiles,
      raider: tiles.findIndex(t => t.terrain === 'barrens'),
      roads: {},       // edge id -> player id
      buildings: {},   // vertex id -> { player, type: 'outpost' | 'haven' }
      supply: Object.fromEntries(IT.RESOURCES.map(r => [r, IT.SUPPLY_PER_RESOURCE])),
      deck: shuffle(Object.entries(IT.CARDS).flatMap(([id, c]) => Array(c.count).fill(id)), rng),
      players: seats.map(id => ({
        id, name: IT.SEATS[id].name, human: id === 0,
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
      setup: { order: [...seats, ...seats.slice().reverse()], index: 0, need: 'outpost', vertex: null },
      dice: null,
      discards: {},       // player id -> cards still to hand in after a raider roll
      resumePhase: null,  // where to go back to once the raider has moved
      stealFrom: [],      // rivals the active player may choose between
      freeRoads: 0,
      marketDay: false,
      cardPlayed: false,
      proposal: null,     // the open player-to-player offer, see trading.js
      proposalsMade: 0,
      tradedThisTurn: {}, // keys that already earned a link this turn
      longestRoad: { player: null, length: 0 },
      network: { player: null, links: 0 },
      winner: null,
      log: []
    };
  }

  /* ---- Queries ------------------------------------------------------------------ */

  const handSize = p => IT.RESOURCES.reduce((n, r) => n + p.hand[r], 0);
  const canAfford = (p, cost) => Object.keys(cost).every(r => p.hand[r] >= cost[r]);
  const count = (state, id, type) =>
    Object.values(state.buildings).filter(b => b.player === id && b.type === type).length;
  const roadCount = (state, id) => Object.values(state.roads).filter(p => p === id).length;

  function piecesLeft(state, id) {
    return {
      road: IT.PIECES.road - roadCount(state, id),
      outpost: IT.PIECES.outpost - count(state, id, 'outpost'),
      haven: IT.PIECES.haven - count(state, id, 'haven')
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

  function marketRate(state, id) {
    if (state.marketDay && state.current === id) return 2;
    return state.players[id].links >= IT.LINKS_FOR_RATE ? IT.MARKET_RATE_LINKED : IT.MARKET_RATE;
  }

  /* ---- Placement rules ----------------------------------------------------------- */

  /* Can this player's route continue through vertex v? A rival's building stops it. */
  function connects(state, id, v) {
    const b = state.buildings[v];
    if (b) return b.player === id;
    return topo.vertices[v].edges.some(e => state.roads[e] === id);
  }

  const spacingOk = (state, v) =>
    !state.buildings[v] && topo.vertices[v].adj.every(n => !state.buildings[n]);

  function roadSpots(state, id) {
    return topo.edges.filter(e => state.roads[e.id] === undefined &&
      (connects(state, id, e.a) || connects(state, id, e.b))).map(e => e.id);
  }

  function outpostSpots(state, id) {
    return topo.vertices.filter(v => spacingOk(state, v.id) &&
      (state.phase === 'setup' || v.edges.some(e => state.roads[e] === id))).map(v => v.id);
  }

  const havenSpots = (state, id) => Object.keys(state.buildings).map(Number)
    .filter(v => state.buildings[v].player === id && state.buildings[v].type === 'outpost');

  /* Longest unbroken route: walk every trail from every vertex. At most 15 roads, so a
   * plain depth-first search is instant. */
  function roadLength(state, id) {
    const used = new Set();
    const blocked = v => state.buildings[v] && state.buildings[v].player !== id;
    function walk(v) {
      let best = 0;
      for (const e of topo.vertices[v].edges) {
        if (used.has(e) || state.roads[e] !== id) continue;
        const edge = topo.edges[e], next = edge.a === v ? edge.b : edge.a;
        used.add(e);
        best = Math.max(best, 1 + (blocked(next) ? 0 : walk(next)));
        used.delete(e);
      }
      return best;
    }
    return Math.max(0, ...topo.vertices.map(v => walk(v.id)));
  }

  /* Rivals with cards on a tile: the people a raider arriving there can rob. */
  function victims(state, hex, thief) {
    const ids = new Set();
    for (const v of topo.hexes[hex].vertices) {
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

  IT.State = {
    create, emptyHand, handSize, canAfford, count, piecesLeft, isGuarded, score, marketRate,
    connects, spacingOk, roadSpots, outpostSpots, havenSpots, roadLength, victims, waitingOn
  };
})(globalThis.IT = globalThis.IT || {});
