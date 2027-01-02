/* engine.test.js: the rules, one by one, and then whole games between computer players.
 *
 * Run with: node --test tests/
 * Expected numbers are written out on purpose instead of being read from config.js, so that
 * changing a rule by accident makes a test fail.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, seeded, randomMove, playGame } = require('./load.js');

const IT = load();
const { State: S, Rules: R, Board: B, RESOURCES: RES } = IT;
const { topo } = B;

/* ---- Setting a scene ---------------------------------------------------------------------- */

/* A game past the opening: player 0 is in the main phase and the map is still empty. Ports have tests of their own. */
function scene({ players = 4, phase = 'main', turn = 9, seats, settings } = {}) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players, board: 'charted', ...settings }, 1, 1, seats);
  return Object.assign(s, { phase, turn, ports: [] });
}

/* The seats of an online game. The computer plays for the names with a star. */
const table = (...names) => names.map(name => ({ name: name.replace('*', ''), human: !name.endsWith('*') }));

/* Hand out cards from the supply, so that the totals stay right. */
function give(s, id, cards) {
  for (const r in cards) { s.players[id].hand[r] += cards[r]; s.supply[r] -= cards[r]; }
}

const place = (s, id, vertex, type = 'outpost') => { s.buildings[vertex] = { player: id, type }; };
const pave = (s, id, edges) => edges.forEach(e => { s.roads[e] = id; });
/* Take a card from the deck and give it to a player, as if bought on that turn. */
function hold(s, id, type, turn = 1) {
  s.deck.splice(s.deck.indexOf(type), 1);
  s.players[id].cards.push({ type, turn });
}
const hand = (s, id) => Object.fromEntries(RES.filter(r => s.players[id].hand[r]).map(r => [r, s.players[id].hand[r]]));

/* Perform an action that has to work. */
function ok(s, type, more, player = 0) {
  const result = R.perform(s, { type, player, ...more });
  assert.equal(result.error, null, type);
  return result.events;
}

/* Try an action that has to be refused, for the right reason and without side effects. */
function no(s, why, type, more, player = 0) {
  const before = JSON.stringify(s), result = R.perform(s, { type, player, ...more });
  assert.equal(result.ok, false, type + ' should be refused');
  assert.match(result.error, why);
  assert.equal(JSON.stringify(s), before, 'a refused action must not change anything');
}

const pickFrom = (list, random) => list[Math.floor(random() * list.length)];

const edgeBetween = (a, b) => topo.vertices[a].edges.find(e => topo.vertices[b].edges.includes(e));

/* A chain of n paths that never crosses itself and stays off the intersections in `avoid`. */
function trail(n, avoid = new Set()) {
  const walk = (seen, edges) => {
    if (edges.length === n) return { vertices: seen, edges };
    const here = seen[seen.length - 1];
    for (const next of topo.vertices[here].adj) {
      if (seen.includes(next) || avoid.has(next)) continue;
      const found = walk([...seen, next], [...edges, edgeBetween(here, next)]);
      if (found) return found;
    }
    return null;
  };
  for (const v of topo.vertices) {
    const found = avoid.has(v.id) ? null : walk([v.id], []);
    if (found) return found;
  }
  throw new Error('no such trail');
}

const COAST = new Set(topo.vertices.filter(v => v.edges.length === 2).map(v => v.id));

/* Put n buildings wherever there is room. */
function settle(s, id, n, type) {
  for (const v of topo.vertices) {
    if (!n) return;
    if (S.spacingOk(s, v.id)) { place(s, id, v.id, type); n--; }
  }
}

/* One swap between two players on a turn of `from`. Each of them earns a trade link. */
function barter(s, from, rival) {
  Object.assign(s, { current: from, phase: 'main', tradedThisTurn: {} });
  give(s, from, { timber: 1 }); give(s, rival, { ore: 1 });
  ok(s, 'proposeTrade', { give: { timber: 1 }, get: { ore: 1 }, to: [rival] }, from);
  ok(s, 'replyTrade', { accept: true }, rival);
  ok(s, 'closeTrade', { with: rival }, from);
}

/* Load the dice: find a seed whose next two dice add up to the total we want. */
function rig(s, total) {
  for (let seed = 1; ; seed++) {
    const rng = { seed }, die = () => 1 + Math.floor(B.nextRandom(rng) * 6);
    if (die() + die() === total) { s.rng.seed = seed; return; }
  }
}

/* One tile that pays ore on an 8, and nothing else on the whole map. */
function oreTile(s, hex = 9) {
  s.tiles.forEach((t, h) => { s.tiles[h] = { terrain: h === hex ? 'ore' : 'sheep', token: h === hex ? 8 : null }; });
  s.raider = hex === 0 ? 1 : 0;
  return topo.hexes[hex].vertices;
}

/* What has to be true at every moment of every game. */
function checkState(s) {
  for (const r of RES) {
    const inHands = s.players.reduce((n, p) => n + p.hand[r], 0);
    assert.equal(s.supply[r] + inHands, s.limits.supply, 'there are always as many ' + r);
    assert.ok(s.supply[r] >= 0 && s.players.every(p => p.hand[r] >= 0), 'nobody owes ' + r);
  }
  assert.equal(s.deck.length + s.players.reduce((n, p) => n + p.cards.length + p.played.length, 0), Object.values(s.limits.deck).reduce((a, b) => a + b), 'no card is lost');
  for (const p of s.players) {
    const left = S.piecesLeft(s, p.id);
    assert.ok(left.road >= 0 && left.outpost >= 0 && left.haven >= 0, 'nobody has more pieces than the box holds');
  }
  for (const v in s.buildings) assert.ok(B.topoOf(s).vertices[v].adj.every(n => !s.buildings[n]), 'buildings keep their distance');

  const lengths = s.players.map(p => S.roadLength(s, p.id)), longest = Math.max(...lengths), road = s.longestRoad;
  if (road.player === null) assert.ok(longest < 5 || lengths.filter(n => n === longest).length > 1, 'a clear leader holds the longest road');
  else assert.ok(longest >= 5 && lengths[road.player] === longest && road.length === longest, 'the holder has the longest road');
  const links = s.players.map(p => p.links), most = Math.max(...links), net = s.network;
  if (net.player === null) assert.ok(most < 5);
  else assert.ok(most >= 5 && links[net.player] === most && net.links === most, 'the holder has the most trade links');

  if (s.phase === 'over') {
    assert.equal(s.winner, s.current);
    assert.ok(S.score(s, s.winner).total >= s.limits.goal);
    assert.deepEqual(S.waitingOn(s), []);
  } else {
    assert.ok(S.waitingOn(s).length, 'somebody can always act');
    if (s.phase !== 'setup') assert.ok(S.score(s, s.current).total < s.limits.goal, 'enough points on your own turn end the game');
  }
}

/* The same table as far as this player can tell: everything hidden from them is dealt anew. */
function disguise(s, id, random) {
  const copy = { ...structuredClone({ ...s, log: [] }), log: s.log }, rivals = copy.players.filter(p => p.id !== id), anew = list => B.shuffle(list, { seed: Math.floor(random() * 1e9) });
  const cards = anew(rivals.flatMap(p => RES.flatMap(r => Array(p.hand[r]).fill(r))));
  const secrets = anew([...copy.deck, ...rivals.flatMap(p => p.cards.map(c => c.type))]);
  for (const p of rivals) {
    const n = S.handSize(p);
    p.hand = S.emptyHand();
    for (let i = 0; i < n; i++) p.hand[cards.pop()]++;
    for (const c of p.cards) c.type = secrets.pop();
  }
  copy.deck = secrets;
  copy.rng.seed = Math.floor(random() * 1e9);
  return copy;
}

/* ---- The board ------------------------------------------------------------------------------ */

test('the island has 19 tiles, 54 intersections and 72 paths, all linked both ways', () => {
  assert.deepEqual([topo.hexes.length, topo.vertices.length, topo.edges.length], [19, 54, 72]);
  for (const h of topo.hexes) {
    assert.deepEqual([new Set(h.vertices).size, new Set(h.edges).size], [6, 6]);
    assert.ok(h.vertices.every(v => topo.vertices[v].hexes.includes(h.id)));
    assert.ok(h.neighbors.every(n => topo.hexes[n].neighbors.includes(h.id)));
  }
  for (const v of topo.vertices) {
    assert.ok(v.edges.length === v.adj.length && [2, 3].includes(v.edges.length));
    assert.ok(v.adj.every(n => topo.vertices[n].adj.includes(v.id)));
  }
  assert.equal(topo.edges.filter(e => e.hexes.length === 1).length, 30, 'paths along the coast');
});

const WILD = { apart: false, fair: false };
const ISLANDS = { even: IT.DEFAULT_SETTINGS, wild: { ...IT.DEFAULT_SETTINGS, ...WILD }, charted: { ...IT.DEFAULT_SETTINGS, board: 'charted' } };

test('every kind of board deals the same tiles and tokens', () => {
  for (const house of Object.values(ISLANDS)) {
    for (let seed = 1; seed <= 20; seed++) {
      const { tiles } = B.generate(house, seed), count = {};
      for (const t of tiles) count[t.terrain] = (count[t.terrain] || 0) + 1;
      assert.deepEqual(count, { timber: 4, grain: 4, sheep: 4, clay: 3, ore: 3, barrens: 1 });
      assert.equal(tiles.length, 19);
      assert.equal(tiles.find(t => t.terrain === 'barrens').token, null);
      assert.deepEqual(tiles.filter(t => t.token).map(t => t.token).sort((a, b) => a - b),
        [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
    }
  }
  const s = S.create(IT.DEFAULT_SETTINGS, 4, 4);
  assert.equal(s.tiles[s.raider].terrain, 'barrens', 'the raider starts on the Barrens');
});

test('with the switch on, boards never put a 6 or an 8 next to another', () => {
  const hot = t => t.token === 6 || t.token === 8;
  for (let seed = 0; seed < 150; seed++) {
    const { tiles } = B.generate(ISLANDS.even, seed);
    for (const h of topo.hexes) {
      if (hot(tiles[h.id])) assert.ok(h.neighbors.every(n => !hot(tiles[n])), 'seed ' + seed);
    }
  }
});

test('a seed repeats its board, and the charted board never changes', () => {
  assert.deepEqual(B.generate(ISLANDS.wild, 7), B.generate(ISLANDS.wild, 7));
  assert.notDeepEqual(B.generate(ISLANDS.wild, 7), B.generate(ISLANDS.wild, 8));
  assert.deepEqual(B.generate(ISLANDS.charted, 7), B.generate(ISLANDS.charted, 8));
});

/* ---- The opening ------------------------------------------------------------------------------ */

test('the opening goes round and back again, and the second outpost pays out', () => {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players: 3, board: 'charted' }, 1, 1), order = [];
  while (s.phase === 'setup') {
    const id = s.current, second = order.length >= 3, vertex = S.outpostSpots(s, id)[0];
    order.push(id);
    no(s, /Place an outpost first/, 'setupRoad', { edge: 0 }, id);
    no(s, /not your turn/, 'setupOutpost', { vertex }, (id + 1) % 3);
    ok(s, 'setupOutpost', { vertex }, id);
    const expected = {};
    if (second) {
      for (const h of topo.vertices[vertex].hexes) {
        const { terrain } = s.tiles[h];
        if (terrain !== 'barrens') expected[terrain] = (expected[terrain] || 0) + 1;
      }
    }
    assert.deepEqual(hand(s, id), expected);
    assert.equal(s.players[id].stats.collected, S.handSize(s.players[id]));
    no(s, /Place your road first/, 'setupOutpost', { vertex: 50 }, id);
    ok(s, 'setupRoad', { edge: topo.vertices[vertex].edges[0] }, id);
    assert.equal(s.roads[topo.vertices[vertex].edges[0]], id);
    checkState(s);
  }
  assert.deepEqual(order, [0, 1, 2, 2, 1, 0]);
  assert.deepEqual([s.current, s.turn, s.phase], [0, 1, 'roll']);
  no(s, /opening placement is over/, 'setupOutpost', { vertex: 50 });
});

test('opening outposts keep their distance and the road must touch the new outpost', () => {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, board: 'charted' }, 1, 1), v = topo.vertices[20];
  no(s, /not a corner/, 'setupOutpost', { vertex: 54 });
  no(s, /not a corner/, 'setupOutpost', { vertex: '20' });
  ok(s, 'setupOutpost', { vertex: 20 });
  no(s, /must touch the outpost/, 'setupRoad', { edge: topo.edges.find(e => e.a !== 20 && e.b !== 20).id });
  no(s, /not free/, 'setupRoad', { edge: 72 });
  no(s, /not free/, 'setupRoad', { edge: String(v.edges[0]) });
  ok(s, 'setupRoad', { edge: v.edges[0] });
  no(s, /at least one empty corner/, 'setupOutpost', { vertex: 20 }, 1);
  for (const near of v.adj) no(s, /at least one empty corner/, 'setupOutpost', { vertex: near }, 1);
  const next = topo.vertices[v.adj[0]].adj.find(w => w !== 20);
  ok(s, 'setupOutpost', { vertex: next }, 1);
});

test('seven players always find room to land, on islands of every size and however awkwardly they sit', () => {
  const landAs = (tiles, want) => {
    const s = S.create({ ...IT.DEFAULT_SETTINGS, ...WILD, players: 7, map: 'custom', tiles }, tiles, 1), { vertices } = B.topoOf(s), order = [];
    while (s.phase === 'setup') {
      const id = s.current, open = new Set(S.outpostSpots(s, id)), blocks = v => vertices[v].adj.filter(n => open.has(n)).length;
      assert.ok(open.size, `no corner is left for seat ${id} on ${tiles} tiles`);
      const vertex = [...open].reduce((a, b) => (want(blocks(b), blocks(a)) ? b : a)), edge = vertices[vertex].edges.find(e => s.roads[e] === undefined);
      order.push(id);
      ok(s, 'setupOutpost', { vertex }, id);
      ok(s, 'setupRoad', { edge }, id);
    }
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 6, 5, 4, 3, 2, 1, 0]);
    assert.ok(s.players.every(p => S.count(s, p.id, 'outpost') === 2 && S.roadSpots(s, p.id).length), 'everybody can build on');
  };
  for (let tiles = IT.TILES.least; tiles <= IT.TILES.most; tiles++) landAs(tiles, (b, a) => b > a);      // in everybody's way
  for (const tiles of [19, 20, 37, 91]) landAs(tiles, (b, a) => b < a);
});

/* ---- Dice and production ------------------------------------------------------------------------ */

test('a tile pays one card to an outpost and two to a haven', () => {
  const s = scene({ phase: 'roll' }), corners = oreTile(s);
  place(s, 0, corners[0]); place(s, 1, corners[2], 'haven'); place(s, 2, corners[4]);
  rig(s, 8);
  ok(s, 'roll');
  assert.deepEqual(s.players.map(p => p.hand.ore), [1, 2, 1, 0]);
  assert.equal(s.supply.ore, 15);
  assert.equal(s.phase, 'main');
  no(s, /already rolled/, 'roll');
  no(s, /not your turn/, 'roll', {}, 1);
});

test('other numbers pay nothing', () => {
  const s = scene({ phase: 'roll' }), corners = oreTile(s);
  place(s, 0, corners[0]);
  rig(s, 6);
  ok(s, 'roll');
  assert.equal(S.handSize(s.players[0]), 0);
});

test('the raider silences its tile, except for a guarded player', () => {
  const s = scene({ phase: 'roll' }), corners = oreTile(s);
  place(s, 0, corners[0]); place(s, 1, corners[2], 'haven');
  s.raider = 9;
  s.players[1].guardUntil = s.turn + 1;
  rig(s, 8);
  ok(s, 'roll');
  assert.deepEqual(s.players.map(p => p.hand.ore), [0, 2, 0, 0]);
});

test('a short supply pays nobody, unless only one player is owed', () => {
  const both = scene({ phase: 'roll' }), corners = oreTile(both);
  place(both, 0, corners[0]); place(both, 1, corners[2], 'haven');
  give(both, 3, { ore: 17 });
  const alone = structuredClone(both);
  delete alone.buildings[corners[0]];
  give(alone, 3, { ore: 1 });
  const enough = structuredClone(both);
  give(enough, 3, { ore: -1 });
  for (const s of [enough, both, alone]) { rig(s, 8); ok(s, 'roll'); }
  assert.deepEqual(enough.players.map(p => p.hand.ore), [1, 2, 0, 16], 'three are owed and three are left');
  assert.deepEqual(both.players.map(p => p.hand.ore), [0, 0, 0, 17], 'three are owed and two are left');
  assert.equal(both.supply.ore, 2);
  assert.deepEqual(alone.players.map(p => p.hand.ore), [0, 1, 0, 18], 'the only claimant takes the last one');
  // Whoever gets less than the dice promised can read why.
  assert.ok(both.log.some(l => l.text === 'The supply is too low on ore to pay everyone.'));
  assert.ok(alone.log.some(l => l.text === 'The supply has only 1 ore left.'));
  Object.assign(alone, { phase: 'roll' }); rig(alone, 8); ok(alone, 'roll');
  assert.ok(alone.log.some(l => l.text === 'The supply has no ore left.'));
});

test('the produce event says what each building really brings in', () => {
  const s = scene({ phase: 'roll' }), corners = oreTile(s), [a, b, c] = [corners[0], corners[2], corners[4]];
  place(s, 0, a); place(s, 1, b, 'haven'); place(s, 1, c);
  /* Roll an 8, and check that the list and the hands agree. */
  const roll = () => {
    const before = s.players.map(p => p.hand.ore);
    s.phase = 'roll'; rig(s, 8);
    const { hexes, paid } = ok(s, 'roll').find(e => e.type === 'produce'), sums = s.players.map(() => 0);
    for (const x of paid) { assert.ok(x.res === 'ore' && s.buildings[x.vertex].player === x.player); sums[x.player] += x.n; }
    assert.deepEqual(s.players.map((p, i) => p.hand.ore - before[i]), sums, 'the list explains every card');
    return [hexes, paid.map(x => [x.vertex, x.n])];
  };
  assert.deepEqual(roll(), [[9], [[a, 1], [b, 2], [c, 1]]]);
  s.raider = 9; s.players[1].guardUntil = s.turn + 1;
  assert.deepEqual(roll(), [[9], [[b, 2], [c, 1]]], 'a raided tile pays a guarded player only');
  s.players[1].guardUntil = 0;
  assert.deepEqual(roll(), [[], []], 'and otherwise nobody');
  s.raider = 0; give(s, 3, { ore: 9 });
  assert.deepEqual(roll(), [[9], []], 'four are owed to two players and three are left');
  delete s.buildings[a]; give(s, 3, { ore: 1 });
  assert.deepEqual(roll(), [[9], [[b, 2]]], 'a lone claimant is owed three and gets the last two');
  assert.deepEqual(roll(), [[9], []], 'nothing is left');
});

test('the log tells in plain words what a roll did', () => {
  const s = scene({ phase: 'roll' }), corners = oreTile(s), told = () => s.log.splice(0).map(l => l.text);
  place(s, 0, corners[0]); place(s, 1, corners[2], 'haven');
  rig(s, 8); ok(s, 'roll');
  assert.deepEqual(told(), ['You rolled 8.', 'You received 1 ore.', 'Mako received 2 ore.']);
  ok(s, 'endTurn'); rig(s, 6); ok(s, 'roll', {}, 1);
  assert.deepEqual(told(), ['Mako rolled 6.', 'No one collected anything.']);
  ok(s, 'endTurn', {}, 1); rig(s, 7); ok(s, 'roll', {}, 2); ok(s, 'moveRaider', { hex: 9 }, 2); ok(s, 'steal', { target: 0 }, 2);
  assert.deepEqual(told(), ['Tansy rolled 7.', 'The raider is on the move.', 'Tansy sent the raider to a grey peak (8).', 'Tansy took 1 ore from you.']);
  const raid = id => { Object.assign(s, { current: id, phase: 'raider', raider: 0 }); ok(s, 'moveRaider', { hex: 9 }, id); return told().pop(); };
  assert.equal(raid(2), 'Tansy took a card from Mako.', 'which one is none of your business');
  assert.equal(raid(0), 'You took 1 ore from Mako.');
});

/* ---- The raider --------------------------------------------------------------------------------- */

test('a 7 costs large hands half their cards, rounded down, before the raider moves', () => {
  const s = scene({ phase: 'roll' });
  give(s, 0, { ore: 4, grain: 4 }); give(s, 1, { timber: 7 }); give(s, 2, { clay: 9 }); give(s, 3, { sheep: 13 });
  s.players[2].guardUntil = s.turn + 1;
  rig(s, 7);
  ok(s, 'roll');
  assert.equal(s.phase, 'discard');
  assert.deepEqual(s.discards, { 0: 4, 3: 6 }, 'seven cards are safe, and so is a guarded player');
  assert.deepEqual(S.waitingOn(s), [0, 3]);
  for (const cards of [{ ore: 3 }, { ore: 3.5, grain: 0.5 }, { ore: 5, grain: -1 }, { gold: 4 }, undefined]) no(s, /exactly 4 cards/, 'discard', { cards });
  no(s, /do not hold/, 'discard', { cards: { clay: 4 } });
  no(s, /nothing to hand in/, 'discard', { cards: { timber: 3 } }, 1);
  no(s, /cannot move the raider now/, 'moveRaider', { hex: 1 });
  ok(s, 'discard', { cards: { ore: 2, grain: 2 } });
  assert.equal(s.phase, 'discard');
  ok(s, 'discard', { cards: { sheep: 6 } }, 3);
  assert.equal(s.phase, 'raider');
  assert.deepEqual(s.players.map(S.handSize), [4, 7, 9, 7]);
  checkState(s);
});

test('a 7 with only small hands goes straight to the raider', () => {
  const s = scene({ phase: 'roll' });
  give(s, 0, { ore: 7 });
  rig(s, 7);
  ok(s, 'roll');
  assert.equal(s.phase, 'raider');
});

test('the raider has to move, and robs the only rival beside it', () => {
  const s = scene({ phase: 'raider' }), corners = topo.hexes[9].vertices;
  s.resumePhase = 'main'; s.raider = 0;
  place(s, 0, corners[0]); place(s, 1, corners[2]);
  give(s, 0, { ore: 1 }); give(s, 1, { clay: 1 });
  no(s, /different tile/, 'moveRaider', { hex: 0 });
  no(s, /not a tile/, 'moveRaider', { hex: 19 });
  no(s, /not a tile/, 'moveRaider', { hex: '9' });
  no(s, /cannot move the raider now/, 'moveRaider', { hex: 9 }, 1);
  ok(s, 'moveRaider', { hex: 9 });
  assert.equal(s.raider, 9);
  assert.deepEqual([hand(s, 0), hand(s, 1)], [{ clay: 1, ore: 1 }, {}]);
  assert.equal(s.phase, 'main');
});

test('with several rivals beside the raider you choose, but never a guarded or empty one', () => {
  const s = scene({ phase: 'raider' }), corners = topo.hexes[9].vertices;
  s.resumePhase = 'main'; s.raider = 0;
  place(s, 1, corners[0]); place(s, 2, corners[2]); place(s, 3, corners[4]);
  for (const id of [1, 2, 3]) give(s, id, { grain: 2 });
  const quiet = structuredClone(s);
  s.players[3].guardUntil = s.turn + 1;
  ok(s, 'moveRaider', { hex: 9 });
  assert.equal(s.phase, 'steal');
  assert.deepEqual(s.stealFrom, [1, 2]);
  no(s, /not beside the raider/, 'steal', { target: 3 });
  no(s, /no one to take a card from/, 'steal', { target: 1 }, 2);
  no(s, /cannot do that right now/, 'endTurn');
  ok(s, 'steal', { target: 2 });
  assert.deepEqual(s.players.map(S.handSize), [1, 2, 1, 2]);
  assert.equal(s.phase, 'main');

  for (const id of [1, 2, 3]) { quiet.supply.grain += 2; quiet.players[id].hand.grain = 0; }
  ok(quiet, 'moveRaider', { hex: 9 });
  assert.equal(quiet.phase, 'main', 'nobody has anything to take');
});

/* ---- Building --------------------------------------------------------------------------------------- */

test('a road costs timber and clay and must join your own network', () => {
  const s = scene(), { vertices, edges } = trail(4);
  place(s, 0, vertices[0]);
  no(s, /1 more timber and 1 more clay/, 'buildRoad', { edge: edges[0] });
  give(s, 0, { timber: 3, clay: 3 });
  no(s, /must join your own/, 'buildRoad', { edge: edges[1] });
  ok(s, 'buildRoad', { edge: edges[0] });
  assert.deepEqual(hand(s, 0), { timber: 2, clay: 2 });
  no(s, /must join your own/, 'buildRoad', { edge: edges[0] });
  ok(s, 'buildRoad', { edge: edges[1] });
  place(s, 1, vertices[2]);
  no(s, /must join your own/, 'buildRoad', { edge: edges[2] });
  checkState(s);
});

test('an outpost costs four cards, needs your road and keeps its distance', () => {
  const s = scene(), { vertices, edges } = trail(4);
  place(s, 0, vertices[0]);
  give(s, 0, { timber: 2, clay: 2, grain: 2, sheep: 2 });
  no(s, /Extend a road first/, 'buildOutpost', { vertex: vertices[2] });
  pave(s, 0, edges.slice(0, 3));
  no(s, /must sit on your road/, 'buildOutpost', { vertex: vertices[1] });
  no(s, /must sit on your road/, 'buildOutpost', { vertex: vertices[4] });
  ok(s, 'buildOutpost', { vertex: vertices[2] });
  assert.deepEqual(hand(s, 0), { timber: 1, clay: 1, grain: 1, sheep: 1 });
  no(s, /Extend a road first/, 'buildOutpost', { vertex: vertices[3] });
  checkState(s);
});

test('a haven replaces one of your own outposts for three ore and two grain', () => {
  const s = scene(), { vertices } = trail(4);
  place(s, 0, vertices[0]); place(s, 1, vertices[2]);
  give(s, 0, { ore: 6, grain: 3 });
  no(s, /your own outposts/, 'buildHaven', { vertex: vertices[2] });
  no(s, /your own outposts/, 'buildHaven', { vertex: vertices[4] });
  ok(s, 'buildHaven', { vertex: vertices[0] });
  assert.equal(s.buildings[vertices[0]].type, 'haven');
  assert.deepEqual(hand(s, 0), { grain: 1, ore: 3 });
  assert.deepEqual(S.piecesLeft(s, 0), { road: 15, outpost: 5, haven: 3 }, 'the outpost goes back into the box');
  no(s, /1 more grain/, 'buildHaven', { vertex: vertices[0] });
  give(s, 0, { grain: 1 });
  no(s, /no outpost to upgrade/, 'buildHaven', { vertex: vertices[0] });
});

test('the box holds 15 roads, 5 outposts and 4 havens each', () => {
  const s = scene();
  give(s, 0, { timber: 5, clay: 5, grain: 5, sheep: 5, ore: 5 });
  settle(s, 0, 5, 'outpost'); settle(s, 0, 4, 'haven');
  s.phase = 'main';
  no(s, /no outpost pieces left/, 'buildOutpost', { vertex: 53 });
  no(s, /no haven pieces left/, 'buildHaven', { vertex: 0 });
  pave(s, 0, topo.edges.slice(0, 15).map(e => e.id));
  no(s, /no road pieces left/, 'buildRoad', { edge: 15 });
});

test('the last piece of each kind can still be used', () => {
  const road = scene(), line = trail(15), outpost = scene(), haven = scene();
  pave(road, 0, line.edges.slice(0, 14)); give(road, 0, { timber: 1, clay: 1 });
  ok(road, 'buildRoad', { edge: line.edges[14] });

  settle(outpost, 0, 4, 'outpost'); give(outpost, 0, { timber: 1, clay: 1, grain: 1, sheep: 1 });
  const spot = topo.vertices.find(v => S.spacingOk(outpost, v.id));
  pave(outpost, 0, [spot.edges[0]]);
  ok(outpost, 'buildOutpost', { vertex: spot.id });

  settle(haven, 0, 3, 'haven'); settle(haven, 0, 1, 'outpost'); give(haven, 0, { ore: 3, grain: 2 });
  ok(haven, 'buildHaven', { vertex: S.havenSpots(haven, 0)[0] });
  assert.deepEqual([S.piecesLeft(road, 0).road, S.piecesLeft(outpost, 0).outpost, S.piecesLeft(haven, 0).haven], [0, 0, 0]);
});

test('you build on your own turn, after the dice', () => {
  const s = scene({ phase: 'roll' });
  for (const type of ['buildRoad', 'buildOutpost', 'buildHaven', 'buyCard', 'marketTrade', 'proposeTrade', 'endTurn']) {
    no(s, /Roll the dice first/, type, { edge: 0, vertex: 0 });
  }
  s.phase = 'main';
  no(s, /not your turn/, 'endTurn', {}, 2);
  ok(s, 'endTurn');
  assert.deepEqual([s.current, s.turn, s.phase], [1, 10, 'roll']);
  s.current = 3; s.phase = 'main';
  ok(s, 'endTurn', {}, 3);
  assert.equal(s.current, 0, 'after the last seat comes the first');
});

/* ---- Trading ------------------------------------------------------------------------------------------ */

test('the market takes 4, then 3 once you have three links, and 2 on a Market Day', () => {
  const s = scene();
  give(s, 0, { timber: 4, sheep: 3, ore: 2 });
  no(s, /wants 4 sheep/, 'marketTrade', { give: 'sheep', get: 'ore' });
  ok(s, 'marketTrade', { give: 'timber', get: 'grain' });
  assert.deepEqual(hand(s, 0), { grain: 1, ore: 2, sheep: 3 });
  s.players[0].links = 3;
  ok(s, 'marketTrade', { give: 'sheep', get: 'grain' });
  no(s, /wants 3 ore/, 'marketTrade', { give: 'ore', get: 'clay' });
  hold(s, 0, 'marketday');
  ok(s, 'playCard', { card: 'marketday' });
  ok(s, 'marketTrade', { give: 'ore', get: 'clay' });
  assert.deepEqual(hand(s, 0), { grain: 2, clay: 1 });
  assert.equal(S.marketRate(s, 1), 4, 'rivals get nothing out of it');
  no(s, /two different/, 'marketTrade', { give: 'grain', get: 'grain' });
  no(s, /Choose what/, 'marketTrade', { give: 'grain', get: 'gold' });
  ok(s, 'endTurn');
  assert.deepEqual([S.marketRate(s, 0), S.marketRate(s, 1)], [3, 4], 'Market Day ends with the turn');
  checkState(s);
});

test('the market cannot sell what the supply does not have', () => {
  const s = scene();
  give(s, 0, { timber: 8 }); give(s, 1, { ore: 18 });
  ok(s, 'marketTrade', { give: 'timber', get: 'ore' });
  no(s, /no ore left/, 'marketTrade', { give: 'timber', get: 'ore' });
});

test('an offer is made, answered, and closed with one of those who agreed', () => {
  const s = scene();
  give(s, 0, { timber: 2, grain: 1 }); give(s, 1, { ore: 1 }); give(s, 2, { ore: 1 });
  ok(s, 'proposeTrade', { give: { timber: 2 }, get: { ore: 1 }, to: [1, 2, 3] });
  assert.deepEqual(S.waitingOn(s), [1, 2, 3]);
  no(s, /Settle the open trade offer/, 'endTurn');
  no(s, /has not agreed/, 'closeTrade', { with: 1 });
  no(s, /no offer waiting/, 'replyTrade', { accept: true });
  no(s, /do not hold the cards/, 'replyTrade', { accept: true }, 3);
  no(s, /yes or no/, 'replyTrade', {}, 3);
  ok(s, 'replyTrade', { accept: false }, 3);
  ok(s, 'replyTrade', { accept: true }, 1);
  ok(s, 'replyTrade', { accept: true }, 2);
  no(s, /no offer waiting/, 'replyTrade', { accept: false }, 2);
  assert.deepEqual(S.waitingOn(s), [0]);
  no(s, /has not agreed/, 'closeTrade', { with: 3 });
  no(s, /no open offer/, 'closeTrade', { with: 1 }, 2);
  ok(s, 'closeTrade', { with: 2 });
  assert.deepEqual([hand(s, 0), hand(s, 1), hand(s, 2)], [{ grain: 1, ore: 1 }, { ore: 1 }, { timber: 2 }]);
  assert.deepEqual(s.players.map(p => p.links), [1, 0, 1, 0]);
  assert.equal(s.proposal, null);

  ok(s, 'proposeTrade', { give: { grain: 1 }, get: { ore: 1 }, to: [1] });
  no(s, /no open offer/, 'cancelTrade', {}, 1);
  ok(s, 'cancelTrade');
  assert.equal(s.proposal, null);
  checkState(s);
});

test('an offer needs cards on both sides and a real rival', () => {
  const s = scene(), to = [1];
  give(s, 0, { timber: 1 });
  no(s, /at least one card on each side/, 'proposeTrade', { give: {}, get: { ore: 1 }, to });
  no(s, /at least one card on each side/, 'proposeTrade', { give: { timber: 1 }, get: { ore: 0 }, to });
  no(s, /at least one card on each side/, 'proposeTrade', { give: { timber: 1 }, get: { ore: -1 }, to });
  no(s, /at least one card on each side/, 'proposeTrade', { give: { timber: 0.5 }, get: { ore: 1 }, to });
  no(s, /at least one card on each side/, 'proposeTrade', { give: { timber: 1 }, get: { gold: 1 }, to });
  no(s, /both sides/, 'proposeTrade', { give: { timber: 1 }, get: { timber: 1 }, to });
  no(s, /do not hold/, 'proposeTrade', { give: { clay: 1 }, get: { ore: 1 }, to });
  for (const bad of [[], [0], [4], [1, 1], ['1'], undefined]) {
    no(s, /Choose a rival/, 'proposeTrade', { give: { timber: 1 }, get: { ore: 1 }, to: bad });
  }
});

test('swapping the same cards back and forth does not farm trade links', () => {
  const s = scene();
  give(s, 0, { timber: 12 }); give(s, 1, { ore: 1 }); give(s, 2, { ore: 1 });
  const swap = (rival, out, back) => {
    ok(s, 'proposeTrade', { give: { [out]: 1 }, get: { [back]: 1 }, to: [rival] });
    ok(s, 'replyTrade', { accept: true }, rival);
    ok(s, 'closeTrade', { with: rival });
  };
  swap(1, 'timber', 'ore'); swap(1, 'ore', 'timber'); swap(1, 'timber', 'ore');
  assert.deepEqual(s.players.map(p => p.links), [1, 1, 0, 0], 'one link for each rival in a turn');
  swap(2, 'timber', 'ore');
  assert.deepEqual(s.players.map(p => p.links), [2, 1, 1, 0], 'another rival is another link');
  ok(s, 'marketTrade', { give: 'timber', get: 'clay' }); ok(s, 'marketTrade', { give: 'timber', get: 'clay' });
  assert.equal(s.players[0].links, 3, 'one link for the market in a turn');
  ok(s, 'endTurn');
  Object.assign(s, { current: 0, phase: 'main' });
  swap(1, 'ore', 'timber');
  assert.equal(s.players[0].links, 4, 'a new turn counts again');
});

/* ---- Development cards ---------------------------------------------------------------------------------- */

test('the deck holds 27 cards and runs out', () => {
  const s = scene(), count = {};
  for (const c of s.deck) count[c] = (count[c] || 0) + 1;
  assert.deepEqual(count, { scout: 8, builder: 4, surge: 4, guard: 4, marketday: 3, cache: 4 });
  assert.equal(s.deck.length, 27);
  no(s, /^You need 1 more grain, 1 more ore and 1 more sheep\.$/, 'buyCard');
  give(s, 0, { ore: 2, grain: 2, sheep: 2 });
  ok(s, 'buyCard');
  assert.deepEqual([s.deck.length, s.players[0].cards.length, S.handSize(s.players[0])], [26, 1, 3]);
  s.deck = [];
  no(s, /deck is empty/, 'buyCard');
});

/* ---- How much there is of everything -------------------------------------------------------------------- */

const sum = object => Object.values(object).reduce((a, b) => a + b, 0);

test('up to four players with ten points and no more than Classic have what the box always held', () => {
  const box = { goal: 10, supply: 19, pieces: { road: 15, outpost: 5, haven: 4 }, deck: { scout: 8, builder: 4, surge: 4, guard: 4, marketday: 3, cache: 4 } };
  for (const players of [2, 3, 4]) for (const map of ['auto', ...Object.keys(IT.MAPS)]) for (const abundance of [0, 25]) {
    assert.deepEqual(S.limitsFor({ ...IT.DEFAULT_SETTINGS, players, map, abundance }), box);
  }
  assert.deepEqual(S.limitsFor({}), box);
  for (const old of ['version-1.json', 'version-2.json']) assert.deepEqual(IT.Migrate.game(saved(old)).limits, box, old);
});

test('more players, a higher goal and more abundance have more of everything, within bounds', () => {
  const limits = more => S.limitsFor({ ...IT.DEFAULT_SETTINGS, players: 4, ...more });
  assert.deepEqual([4, 5, 6, 7].map(players => limits({ players }).supply), [19, 24, 29, 34]);
  assert.deepEqual([4, 5, 6, 7].map(players => sum(limits({ players }).deck)), [27, 34, 41, 48]);
  assert.deepEqual([25, 50, 75, 100].map(abundance => limits({ abundance }).supply), [19, 23, 26, 29]);
  assert.deepEqual([10, 12, 15, 20].map(goal => limits({ goal }).pieces),
    [{ road: 15, outpost: 5, haven: 4 }, { road: 17, outpost: 6, haven: 5 }, { road: 20, outpost: 7, haven: 6 }, { road: 25, outpost: 9, haven: 8 }]);
  for (const players of [2, 3, 4, 5, 6, 7]) for (const goal of IT.GOALS) for (const abundance of [0, 25, 100]) for (const map of Object.keys(IT.MAPS)) {
    const { supply, pieces, deck } = limits({ players, goal, abundance, map }), label = [players, goal, abundance, map].join(', ');
    assert.ok(pieces.outpost + 2 * pieces.haven >= goal + 3, 'the pieces are enough without any award: ' + label);
    assert.ok([supply, ...Object.values(pieces), ...Object.values(deck)].every(Number.isInteger), label);
    assert.ok(supply <= 400 && pieces.road <= 25, 'main.js would not open a save with more: ' + label);
    // What a full island brings, two awards and the cards together are enough, or the last corner could end all hope.
    const sites = B.topoFor(B.tilesFor({ map, players })).vertices.length / 3.3 / players;
    if (players > 4 || goal > 10) assert.ok(2 * sites + 3 + deck.cache / players >= goal, 'somebody can always get there: ' + label);
  }
});

test('a bundle may hold as many cards as the largest game has, and no more', () => {
  const s = scene({ players: 7, settings: { goal: 20, abundance: 100 } });
  give(s, 0, { timber: 60 }); give(s, 1, { ore: 1 });
  ok(s, 'proposeTrade', { give: { timber: 60 }, get: { ore: 1 }, to: [1] });
  ok(s, 'replyTrade', { accept: true }, 1);
  ok(s, 'closeTrade', { with: 1 });
  assert.deepEqual([hand(s, 0), hand(s, 1)], [{ ore: 1 }, { timber: 60 }]);
  no(s, /at least one card on each side/, 'proposeTrade', { give: { ore: 1 }, get: { timber: 401 }, to: [1] });
  assert.ok(R.help.bundleSize({ timber: 400 }) === 400 && Number.isNaN(R.help.bundleSize({ timber: 401 })));
});

test('a card waits for your next turn, and you play one per turn', () => {
  const s = scene();
  s.deck.push('guard');
  give(s, 0, { ore: 1, grain: 1, sheep: 1 });
  ok(s, 'buyCard');
  no(s, /from your next turn/, 'playCard', { card: 'guard' });
  no(s, /do not hold/, 'playCard', { card: 'scout' });
  no(s, /Unknown card/, 'playCard', { card: 'knight' });
  s.turn += 4;
  hold(s, 0, 'marketday');
  no(s, /not your turn/, 'playCard', { card: 'guard' }, 1);
  ok(s, 'playCard', { card: 'guard' });
  assert.deepEqual(s.players[0].played, ['guard']);
  no(s, /one card per turn/, 'playCard', { card: 'marketday' });
  hold(s, 1, 'guard');
  ok(s, 'endTurn');
  ok(s, 'playCard', { card: 'guard' }, 1);
});

test('only Scout and Raider Guard can be played before the dice, and nothing while the raider moves', () => {
  for (const card of ['scout', 'guard', 'builder', 'surge', 'marketday']) {
    const s = scene({ phase: 'roll' }), more = { card, take: ['ore', 'ore'] };
    place(s, 0, 0); hold(s, 0, card);
    const moving = Object.assign(structuredClone(s), { phase: 'raider', resumePhase: 'main' });
    no(moving, /cannot play a card right now/, 'playCard', more);
    if (card === 'scout' || card === 'guard') ok(s, 'playCard', more); else no(s, /Roll the dice first/, 'playCard', more);
  }
});

test('of two equal cards only the older one can be played', () => {
  const s = scene();
  hold(s, 0, 'guard', s.turn); hold(s, 0, 'guard', 2);
  ok(s, 'playCard', { card: 'guard' });
  assert.deepEqual(s.players[0].cards, [{ type: 'guard', turn: s.turn }]);
});

test('Scout moves the raider, before the dice or after', () => {
  for (const phase of ['roll', 'main']) {
    const s = scene({ phase }), corners = topo.hexes[9].vertices;
    s.raider = 0;
    place(s, 2, corners[0]); give(s, 2, { ore: 1 }); hold(s, 0, 'scout');
    ok(s, 'playCard', { card: 'scout' });
    assert.equal(s.phase, 'raider');
    ok(s, 'moveRaider', { hex: 9 });
    assert.equal(s.players[0].hand.ore, 1);
    assert.deepEqual([s.phase, s.resumePhase], [phase, null], 'the turn goes on where it was');
  }
});

test('Builder gives two free roads, for this turn only', () => {
  const s = scene({ players: 2 }), { vertices, edges } = trail(3);
  hold(s, 0, 'builder'); hold(s, 0, 'builder');
  no(s, /no free path/, 'playCard', { card: 'builder' });
  place(s, 0, vertices[0]);
  ok(s, 'playCard', { card: 'builder' });
  ok(s, 'buildRoad', { edge: edges[0] }); ok(s, 'buildRoad', { edge: edges[1] });
  no(s, /1 more timber and 1 more clay/, 'buildRoad', { edge: edges[2] });
  Object.assign(s, { turn: s.turn + 2, cardPlayed: false });
  ok(s, 'playCard', { card: 'builder' });
  ok(s, 'endTurn');
  assert.equal(s.freeRoads, 0);
});

test('Builder cannot hand out more roads than the box holds', () => {
  const s = scene();
  pave(s, 0, topo.edges.slice(0, 14).map(e => e.id)); hold(s, 0, 'builder');
  ok(s, 'playCard', { card: 'builder' });
  assert.equal(s.freeRoads, 1);
  pave(s, 0, [20]);
  Object.assign(s, { freeRoads: 0, cardPlayed: false }); hold(s, 0, 'builder');
  no(s, /no road pieces left/, 'playCard', { card: 'builder' });
});

test('Builder ends early when there is no second road to build', () => {
  const s = scene(), [here, there] = trail(1, COAST).vertices, path = edgeBetween(here, there);
  place(s, 0, here); hold(s, 0, 'builder');
  pave(s, 1, [...topo.vertices[here].edges, ...topo.vertices[there].edges].filter(e => e !== path));
  ok(s, 'playCard', { card: 'builder' });
  assert.deepEqual(S.roadSpots(s, 0), [path]);
  ok(s, 'buildRoad', { edge: path });
  assert.equal(s.freeRoads, 0);
});

test('Resource Surge takes any two cards that the supply still has', () => {
  const s = scene();
  hold(s, 0, 'surge'); hold(s, 0, 'surge');
  give(s, 3, { ore: 18 });
  for (const take of [undefined, ['ore'], ['ore', 'gold'], 'ore']) no(s, /Choose two resources/, 'playCard', { card: 'surge', take });
  no(s, /out of ore/, 'playCard', { card: 'surge', take: ['ore', 'ore'] });
  ok(s, 'playCard', { card: 'surge', take: ['ore', 'clay'] });
  assert.deepEqual(hand(s, 0), { clay: 1, ore: 1 });
  s.cardPlayed = false;
  ok(s, 'playCard', { card: 'surge', take: ['sheep', 'sheep'] });
  assert.equal(s.players[0].hand.sheep, 2);
  assert.deepEqual(s.log.slice(-2).map(l => l.text), ['You played Resource Surge.', 'You took 2 sheep from the supply.']);
  checkState(s);
});

test('Raider Guard lasts two full rounds', () => {
  for (const players of [2, 3, 4, 5, 6, 7]) {
    const s = scene({ players, phase: 'roll' });
    hold(s, 0, 'guard');
    ok(s, 'playCard', { card: 'guard' });
    assert.equal(s.phase, 'roll', 'you still have to roll');
    const start = s.turn;
    for (let t = 0; t < 2 * players; t++) { s.turn = start + t; assert.ok(S.isGuarded(s, 0)); }
    s.turn = start + 2 * players;
    assert.ok(!S.isGuarded(s, 0));
  }
});

test('Hidden Cache counts at once, stays secret and is never played', () => {
  const s = scene();
  hold(s, 0, 'cache', s.turn);
  settle(s, 0, 1, 'outpost');
  assert.deepEqual([S.score(s, 0).visible, S.score(s, 0).total], [1, 2]);
  s.turn += 4;
  no(s, /Keep this card/, 'playCard', { card: 'cache' });
});

/* ---- Awards ------------------------------------------------------------------------------------------------ */

test('the longest road counts one unbroken line, loops included', () => {
  const s = scene(), { vertices, edges } = trail(4, COAST);
  pave(s, 0, edges);
  assert.equal(S.roadLength(s, 0), 4);
  pave(s, 0, [topo.vertices[vertices[2]].edges.find(e => !edges.includes(e))]);
  assert.equal(S.roadLength(s, 0), 4, 'a side branch in the middle adds nothing');
  const ring = scene();
  pave(ring, 0, topo.hexes[9].edges);
  assert.equal(S.roadLength(ring, 0), 6);
});

/* The same question asked the slow way: walk every trail from every corner. */
function slowRoadLength(s, id) {
  const { vertices, edges } = B.topoOf(s), used = new Set(), walk = v => Math.max(0, ...vertices[v].edges.filter(e => s.roads[e] === id && !used.has(e)).map(e => {
    const next = edges[e].a === v ? edges[e].b : edges[e].a;
    used.add(e);
    const n = 1 + (s.buildings[next] && s.buildings[next].player !== id ? 0 : walk(next));
    used.delete(e);
    return n;
  }));
  return Math.max(...vertices.map(v => walk(v.id)));
}

test('the quick search for the longest road finds what a walk along every trail finds', () => {
  const random = seeded(IT, 8), seen = new Set();
  for (let round = 0; round < 400; round++) {
    const s = S.create({ ...IT.DEFAULT_SETTINGS, ...WILD, map: round % 2 ? 'large' : 'standard' }, 1, 1), { edges, vertices } = B.topoOf(s), on = new Set([pickFrom(vertices, random).id]);
    // A web that prefers to close rings in some rounds, cut up by buildings of both players.
    for (let n = 1 + Math.floor(random() * 18), tight = random(); n > 0; n--) {
      const open = edges.filter(e => s.roads[e.id] === undefined && (on.has(e.a) || on.has(e.b))), rings = open.filter(e => on.has(e.a) && on.has(e.b));
      const e = pickFrom(random() < tight && rings.length ? rings : open, random);
      s.roads[e.id] = 0; on.add(e.a).add(e.b);
    }
    for (let n = round % 4; n > 0; n--) place(s, n % 2, pickFrom([...on], random));
    const length = S.roadLength(s, 0);
    assert.equal(length, slowRoadLength(s, 0), JSON.stringify([s.roads, s.buildings]));
    seen.add(length);
  }
  assert.ok(seen.size > 10);
});

test('a made-up game with a web of roads cannot keep a page busy', () => {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players: 7, map: 'massive' }, 1, 1), began = process.hrtime.bigint();
  B.topoOf(s).edges.forEach(e => { if (e.id % 11) s.roads[e.id] = 0; });
  const length = S.roadLength(s, 0);
  assert.ok(length > 30 && length < 285, length + ' roads');
  assert.ok(Number(process.hrtime.bigint() - began) / 1e6 < 1000, 'it gives up in time');
  s.roads = { nowhere: 0, 999: 0 };
  assert.equal(S.roadLength(s, 0), 0, 'roads that are not on the map');
});

test('five roads in a row earn the award, a tie keeps it, and a longer road takes it', () => {
  const s = scene(), mine = trail(5), theirs = trail(6, new Set(mine.vertices));
  give(s, 0, { timber: 1, clay: 1 }); give(s, 1, { timber: 2, clay: 2 });
  pave(s, 0, mine.edges.slice(0, 4)); pave(s, 1, theirs.edges.slice(0, 4));
  assert.equal(s.longestRoad.player, null);
  ok(s, 'buildRoad', { edge: mine.edges[4] });
  assert.deepEqual(s.longestRoad, { player: 0, length: 5 });
  assert.equal(S.score(s, 0).visible, 2);
  s.current = 1;
  ok(s, 'buildRoad', { edge: theirs.edges[4] }, 1);
  assert.equal(s.longestRoad.player, 0, 'a tie changes nothing');
  ok(s, 'buildRoad', { edge: theirs.edges[5] }, 1);
  assert.deepEqual(s.longestRoad, { player: 1, length: 6 });
  assert.equal(S.score(s, 0).visible, 0);
});

/* Player 0 holds the award with seven roads. Player 3 may cut them in the middle. */
function cut(rivalRoads) {
  const s = scene(), road = trail(7, COAST), used = new Set(road.vertices);
  pave(s, 0, road.edges);
  rivalRoads.forEach((n, i) => {
    const line = trail(n, used);
    line.vertices.forEach(v => used.add(v));
    pave(s, i + 1, line.edges);
  });
  s.longestRoad = { player: 0, length: 7 };
  const middle = road.vertices[3];
  pave(s, 3, [topo.vertices[middle].edges.find(e => !road.edges.includes(e))]);
  give(s, 3, { timber: 1, clay: 1, grain: 1, sheep: 1 });
  s.current = 3;
  ok(s, 'buildOutpost', { vertex: middle }, 3);
  assert.equal(S.roadLength(s, 0), 4);
  return s;
}

test('a rival outpost breaks a road, and the award moves on', () => {
  assert.deepEqual(cut([]).longestRoad, { player: null, length: 0 }, 'nobody has five');
  assert.deepEqual(cut([5]).longestRoad, { player: 1, length: 5 }, 'the next best takes over');
  assert.deepEqual(cut([5, 5]).longestRoad, { player: null, length: 0 }, 'two rivals tie for it');
});

test('five trade links earn the network award, and only more links take it away', () => {
  const s = scene();
  s.players[2].links = 3; s.players[0].links = 4; s.players[1].links = 4;
  barter(s, 2, 3);
  assert.equal(s.network.player, null, 'four links are not enough');
  barter(s, 2, 3);
  assert.deepEqual(s.network, { player: 2, links: 5 });
  assert.equal(S.score(s, 2).visible, 2);
  // This trade lifts both players at once. Seat 1 draws level with seat 2 and that is all.
  s.players[1].links = 5;
  barter(s, 1, 2);
  assert.deepEqual(s.network, { player: 2, links: 6 }, 'the holder keeps it on a tie, whatever the seat');
  barter(s, 1, 0);
  assert.deepEqual(s.network, { player: 1, links: 7 }, 'one more link takes it');
});

test('if one trade brings two players to the network award, it goes to the one whose turn it is', () => {
  for (const [active, rival] of [[0, 2], [2, 0], [3, 1]]) {
    const s = scene();
    s.players[active].links = 4; s.players[rival].links = 4;
    barter(s, active, rival);
    assert.deepEqual(s.network, { player: active, links: 5 }, 'nobody held it');
    assert.deepEqual([S.score(s, active).network, S.score(s, rival).network], [2, 0]);

    const held = scene(), holder = active === 1 || rival === 1 ? 0 : 1;
    for (const p of held.players) p.links = 6;
    held.network = { player: holder, links: 6 };
    barter(held, active, rival);
    assert.deepEqual(held.network, { player: active, links: 7 }, 'both overtake the holder');
  }
});

/* ---- Victory --------------------------------------------------------------------------------------------------- */

test('ten points win at once, a secret card included', () => {
  const s = scene();
  settle(s, 0, 4, 'haven'); settle(s, 0, 1, 'outpost');
  give(s, 0, { ore: 1, grain: 1, sheep: 1, timber: 4 });
  s.deck.push('cache');
  ok(s, 'marketTrade', { give: 'timber', get: 'clay' });
  assert.deepEqual([S.score(s, 0).total, s.phase], [9, 'main'], 'nine points are not enough');
  const events = ok(s, 'buyCard');
  assert.deepEqual([s.phase, s.winner], ['over', 0]);
  assert.ok(events.some(e => e.type === 'win' && e.player === 0));
  assert.equal(S.score(s, 0).visible, 9);
  no(s, /game is over/, 'endTurn');
  assert.deepEqual(S.waitingOn(s), []);
});

test('with a higher goal the game goes on past ten points', () => {
  for (const goal of [12, 15, 20]) {
    const s = scene({ players: 7, settings: { goal } });
    const { haven } = s.limits.pieces, outposts = goal - 1 - 2 * haven;
    settle(s, 0, haven - Math.max(0, Math.ceil(-outposts / 2)), 'haven');
    settle(s, 0, goal - 1 - S.score(s, 0).total, 'outpost');
    give(s, 0, { ore: 1, grain: 1, sheep: 1, timber: 4 });
    s.deck.push('cache');
    ok(s, 'marketTrade', { give: 'timber', get: 'clay' });
    assert.deepEqual([S.score(s, 0).total, s.phase], [goal - 1, 'main']);
    ok(s, 'buyCard');
    assert.deepEqual([S.score(s, 0).total, s.phase, s.winner], [goal, 'over', 0]);
  }
});

test('nobody wins during the turn of another player', () => {
  const s = scene();
  settle(s, 1, 4, 'haven'); settle(s, 1, 2, 'outpost');
  give(s, 0, { timber: 4 });
  ok(s, 'marketTrade', { give: 'timber', get: 'ore' });
  assert.deepEqual([s.phase, s.winner], ['main', null]);
  ok(s, 'endTurn');
  assert.deepEqual([s.phase, s.winner], ['over', 1], 'the win comes as soon as their own turn starts');
});

test('the result screen can count cards collected, trades made and times robbed', () => {
  const s = scene({ players: 3, phase: 'roll' }), corners = oreTile(s), totals = () => s.players.map(p => Object.values(p.stats));
  place(s, 0, corners[0], 'haven'); place(s, 1, corners[2]);
  hold(s, 0, 'surge'); hold(s, 0, 'scout');
  rig(s, 8);
  ok(s, 'roll');
  assert.deepEqual(totals(), [[2, 0, 0], [1, 0, 0], [0, 0, 0]], 'production');
  ok(s, 'playCard', { card: 'surge', take: ['clay', 'clay'] });
  give(s, 0, { ore: 2 });
  ok(s, 'marketTrade', { give: 'ore', get: 'grain' });
  assert.deepEqual(totals(), [[4, 1, 0], [1, 0, 0], [0, 0, 0]], 'Resource Surge collects, the market trades');
  barter(s, 0, 1);
  assert.deepEqual(totals(), [[4, 2, 0], [1, 1, 0], [0, 0, 0]], 'a swap counts for both');
  s.cardPlayed = false;
  ok(s, 'playCard', { card: 'scout' }); ok(s, 'moveRaider', { hex: 9 });
  assert.deepEqual(totals(), [[4, 2, 0], [1, 1, 1], [0, 0, 0]], 'the victim was robbed, and a stolen card is not collected');
});

test('a saved game goes on exactly as it would have', () => {
  /* The same game twice: once in one go, and once saved and loaded before every single move. */
  const play = reload => {
    const game = load();
    game.AI.random = seeded(game, 3);
    let s = game.State.create({ ...game.DEFAULT_SETTINGS, ...WILD }, 5, 6);
    while (s.phase !== 'over') {
      if (reload) s = JSON.parse(JSON.stringify(s));
      assert.equal(game.Rules.perform(s, game.AI.next(s, game.State.waitingOn(s)[0])).error, null);
    }
    return s;
  };
  assert.deepEqual(play(true), play(false));
});

/* ---- Blind play -------------------------------------------------------------------------------------------------- */

test('blind but legal play never breaks the game, and a computer could take over at any moment', () => {
  const game = load(), moments = new Set();
  for (let seed = 1; seed <= 16; seed++) {
    const s = S.create({ ...IT.DEFAULT_SETTINGS, players: 2 + seed % 3, ...WILD }, seed, seed * 77), random = game.AI.random = seeded(IT, seed);
    for (let i = 0; i < 700 && s.phase !== 'over'; i++) {
      const id = pickFrom(S.waitingOn(s), random), { proposal: o } = s;
      if (i % 3 === 0) {
        assert.equal(R.validate(s, game.AI.next(s, id)), null);
        moments.add(o ? (o.from === id ? 'settle' : 'reply') : s.phase === 'setup' ? s.setup.need : s.freeRoads ? 'free road' : s.phase);
      }
      const result = R.perform(s, randomMove(IT, s, id, random));
      assert.equal(result.error, null);
      checkState(s);
    }
  }
  assert.deepEqual([...moments].sort(), ['discard', 'free road', 'main', 'outpost', 'raider', 'reply', 'road', 'roll', 'settle', 'steal']);
  assert.equal(game.AI.misfires, 0);
});

/* ---- Computer players ---------------------------------------------------------------------------------------------- */

test('computer players finish every kind of game by the rules', () => {
  const game = load(), think = game.AI.next;
  game.AI.next = (s, id) => {
    const before = JSON.stringify(s), action = think(s, id);
    assert.equal(JSON.stringify(s), before, 'thinking must not change the game');
    assert.equal(action.player, id);
    return action;
  };
  let seed = 0;
  for (const players of [2, 3, 4]) {
    for (const levels of ['easy', 'normal', 'hard']) {
      for (const [board, settings] of Object.entries(ISLANDS).map(([name, { board, apart, fair }]) => [name, { board, apart, fair }])) {
        for (let i = 0; i < 2; i++) {
          const g = playGame(game, { players, levels, settings, seed: ++seed, onMove: checkState });
          const label = `${players} players, ${levels}, ${board}, seed ${seed}`;
          assert.notEqual(g.winner, null, 'no winner: ' + label);
          assert.ok(g.turns >= 20 && g.turns <= 300, g.turns + ' turns: ' + label);
          assert.ok(g.busiest <= 60, g.busiest + ' actions in one turn: ' + label);
        }
      }
    }
  }
  assert.equal(game.AI.misfires, 0, 'every first idea was legal');
});

test('a normal game for four takes about 60 to 110 turns', () => {
  const game = load(), turns = [];
  for (let seed = 1; seed <= 41; seed++) turns.push(playGame(game, { seed: 500 + seed }).turns);
  const median = turns.sort((a, b) => a - b)[20];
  assert.ok(median >= 60 && median <= 110, 'median ' + median);
});

test('hard clearly beats easy', () => {
  const game = load();
  let wins = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const levels = [0, 1, 2, 3].map(seat => ((seat + seed) % 2 ? 'hard' : 'easy'));
    if (levels[playGame(game, { levels, seed }).winner] === 'hard') wins++;
  }
  assert.ok(wins >= 30, `hard won ${wins} of 40, and half would be luck`);
});

test('every player has a level of their own', () => {
  const levels = s => s.players.map(p => p.level);
  assert.deepEqual(levels(S.create(IT.DEFAULT_SETTINGS, 1, 1)), ['normal', 'easy', 'easy', 'easy'], 'easy rivals are a fair first game');
  const solo = S.create({ ...IT.DEFAULT_SETTINGS, levels: ['hard', 'easy', 'normal'] }, 1, 1);
  assert.deepEqual(levels(solo), ['normal', 'hard', 'easy', 'normal'], 'for a person it says how the computer stands in');
  assert.ok(!('levels' in solo.settings), 'there is no second list that could say something else');
  const online = S.create(IT.DEFAULT_SETTINGS, 1, 1, [{ name: 'Ana', human: true }, { name: 'Mako', human: false, level: 'hard' }, { name: 'Ben', human: true }]);
  assert.deepEqual(levels(online), ['normal', 'hard', 'normal']);
});

test('one hard rival among three easy ones wins, and an easy one among three hard ones does not', () => {
  const game = load(), wins = { hard: 0, easy: 0 };
  for (let seed = 1; seed <= 32; seed++) {
    const seat = (seed >> 1) % 4, [one, others] = seed % 2 ? ['hard', 'easy'] : ['easy', 'hard'];
    if (playGame(game, { levels: [0, 1, 2, 3].map(id => (id === seat ? one : others)), seed: 40 + seed }).winner === seat) wins[one]++;
  }
  assert.ok(wins.hard >= 12 && wins.easy <= 3, `hard won ${wins.hard} of 16 and easy ${wins.easy} of 16, and 4 would be luck`);
});

test('another level decides otherwise, and how well the others play changes nothing', () => {
  const game = load(), think = game.AI.next, mix = seeded(game, 5), next = level => IT.LEVELS[(IT.LEVELS.indexOf(level) + 1) % 3];
  let same = 0, other = 0;
  game.AI.next = (s, id) => {
    const luck = Math.floor(mix() * 1e9);
    /* The same table and the same luck, but for those who pass the test the level is another one. */
    const decide = test => {
      game.AI.random = seeded(game, luck);
      return think({ ...s, players: s.players.map(p => (test(p) ? { ...p, level: next(p.level) } : p)) }, id);
    };
    const answer = decide(() => false);
    assert.deepEqual(decide(p => p.id !== id), answer, 'the level of somebody else made a difference in phase ' + s.phase);
    if (JSON.stringify(decide(p => p.id === id)) === JSON.stringify(answer)) same++; else other++;
    return answer;
  };
  for (let seed = 1; seed <= 3; seed++) playGame(game, { levels: ['easy', 'normal', 'hard', 'easy'], seed });
  assert.ok(other > 100 && other / (same + other) > 0.1, `${other} decisions of ${same + other} were different`);
});

test('easy rivals play loosely, but they do not pile up cards', () => {
  const game = load();
  let most = 0;
  for (let seed = 1; seed <= 20; seed++) {
    playGame(game, { levels: 'easy', seed, onMove(s, a) { if (a.type === 'endTurn') most = Math.max(most, game.State.handSize(s.players[a.player])); } });
  }
  assert.ok(most <= 14, most + ' cards in hand at the end of a turn');
});

test('computer players decide without looking at hidden cards', () => {
  const game = load(), think = game.AI.next, mix = seeded(game, 99);
  let compared = 0;
  game.AI.next = (s, id) => {
    const luck = Math.floor(mix() * 1e9);
    game.AI.random = seeded(game, luck);
    const answer = think(s, id);
    game.AI.random = seeded(game, luck);
    assert.deepEqual(think(disguise(s, id, mix), id), answer, 'hidden cards changed the decision in phase ' + s.phase);
    compared++;
    return answer;
  };
  for (const levels of ['easy', 'normal', 'hard']) for (let seed = 1; seed <= 2; seed++) playGame(game, { levels, seed });
  assert.ok(compared > 1000);
});

test('every change is announced in the events and told in the log, but secrets stay secret', () => {
  const game = load(), { perform } = game.Rules, seen = new Set(), RESOURCE = new RegExp(RES.join('|'));
  const WORDLESS = ['setupRoad', 'replyTrade', 'cancelTrade', 'endTurn'];
  const pieces = s => [...Object.keys(s.roads).map(e => 'road ' + e), ...Object.keys(s.buildings).map(v => s.buildings[v].type + ' ' + v)];
  game.Rules.perform = (s, a) => {
    const old = structuredClone(s), last = s.log[s.log.length - 1], result = perform(s, a), { events } = result;
    const lines = s.log.slice(s.log.indexOf(last) + 1), of = type => events.filter(e => e.type === type), had = new Set(pieces(old));
    for (const e of events) seen.add(e.type);

    assert.ok(events.length || a.type === 'cancelTrade', a.type + ' went by without an event');
    assert.ok(lines.length || WORDLESS.includes(a.type), a.type + ' is missing from the log');
    assert.deepEqual(of('build').map(e => e.piece + ' ' + (e.edge ?? e.vertex)), pieces(s).filter(p => !had.has(p)), 'new pieces');
    const traded = a.type === 'closeTrade' ? [a.player, a.with] : a.type === 'marketTrade' ? [a.player] : [];
    for (const p of s.players) {
      const change = Object.fromEntries(RES.map(r => [r, p.hand[r] - old.players[p.id].hand[r]]));
      for (const e of of('gain')) if (e.player === p.id) for (const r of RES) change[r] -= e.gains[r];
      for (const e of of('steal')) change[e.res] += e.victim === p.id ? 1 : e.player === p.id ? -1 : 0;
      if (Object.values(change).some(n => n > 0)) assert.ok(traded.includes(p.id), 'cards from nowhere');
    }
    for (const e of of('buyCard')) assert.ok(!lines.some(l => l.text.includes(game.CARDS[e.card].name)), 'a new card is a secret');
    if (of('discard').length) assert.ok(!lines.some(l => RESOURCE.test(l.text)), 'so is a lost one');
    for (const { player, victim, res } of of('steal')) {
      const stolen = lines.find(l => / took /.test(l.text)).text, mine = player === 0 || victim === 0;
      assert.equal(RESOURCE.test(stolen), mine, 'a stolen card is known to two players only');
      if (mine) assert.ok(stolen.includes(' took 1 ' + res + ' from '));
    }
    return result;
  };
  for (let seed = 1; seed <= 3; seed++) playGame(game, { seed, human: true });
  assert.deepEqual([...seen].sort(), ['build', 'buyCard', 'discard', 'gain', 'offer', 'playCard', 'produce', 'raider', 'raiderRoll', 'reply', 'roll', 'steal', 'trade', 'turn', 'win']);
});

test('people are asked politely: once a turn, only for cards they hold, and never if offers are off', () => {
  const game = load(), count = bundle => Object.values(bundle).reduce((n, c) => n + c, 0);
  for (const seats of [undefined, table('Mako*', 'Ana', 'Tansy*', 'Ben'), table('Ana', 'Ben', 'Cleo', 'Mako*')]) {
    const asked = new Set();
    for (const offers of [true, false]) {
      for (let seed = 1; seed <= 3; seed++) {
        let turn = 0, made = [], heard = [];
        playGame(game, {
          human: true, seats, settings: { offers }, levels: seed % 2 ? 'normal' : 'hard', seed,
          onMove(s, a) {
            if (a.type !== 'proposeTrade') return;
            if (s.turn !== turn) { turn = s.turn; made = []; heard = []; }
            const text = JSON.stringify([a.give, a.get]);
            assert.ok(!made.includes(text), 'the same offer twice in a turn');
            made.push(text);
            assert.ok(made.length <= 3, 'too many offers in one turn');
            for (const id of a.to.filter(id => s.players[id].human)) {
              assert.ok(offers, 'offers are switched off');
              assert.ok(!heard.includes(id), 'asked twice in a turn');
              assert.ok(S.canAfford(s.players[id], a.get), 'asked for cards they do not hold');
              assert.ok(count(a.give) >= count(a.get), 'asked for more than was offered');
              heard.push(id);
              asked.add(id);
            }
          }
        });
      }
    }
    assert.deepEqual([...asked].sort(), seats ? seats.flatMap((p, id) => (p.human ? [id] : [])) : [0], 'every one of them gets offers');
  }
});

test('a rival who is asked the same again in one turn gives the same answer', () => {
  const game = load(), random = seeded(game, 11), said = { true: 0, false: 0 };
  const onMove = real => {
    if (real.phase !== 'main' || real.proposal || random() < 0.7) return;
    const s = structuredClone(real), me = s.players[s.current], give = pickFrom(RES.filter(r => me.hand[r]), random), get = pickFrom(RES.filter(r => r !== give), random);
    if (!give) return;
    const ask = () => {
      ok(s, 'proposeTrade', { give: { [give]: 1 }, get: { [get]: 1 }, to: s.players.map(p => p.id).filter(id => id !== me.id) }, me.id);
      while (S.waitingOn(s)[0] !== me.id) { const a = game.AI.next(s, S.waitingOn(s)[0]); ok(s, a.type, a, a.player); }
      const { replies } = s.proposal;
      ok(s, 'cancelTrade', {}, me.id);
      return replies;
    };
    const first = ask(), idea = randomMove(game, s, me.id, random);
    if (/build|buy/.test(idea.type)) ok(s, idea.type, idea, me.id);     // the game may have moved on a little
    if (s.phase !== 'main' || !me.hand[give]) return;
    assert.deepEqual(ask(), first);
    for (const yes of Object.values(first)) said[yes]++;
  };
  for (const levels of ['easy', 'normal', 'hard']) for (let seed = 1; seed <= 3; seed++) playGame(game, { levels, seed, onMove });
  assert.ok(said.true > 50 && said.false > 50, JSON.stringify(said));
});

test('an answer stands until the two have traded or the turn is over', () => {
  const s = scene(), offer = { give: { timber: 1, ore: 0 }, get: { clay: 1 } }, same = { give: { timber: 1 }, get: { sheep: 0, clay: 1 } };
  const ask = accept => { ok(s, 'proposeTrade', { ...offer, to: [1] }); ok(s, 'replyTrade', { accept }, 1); return IT.Trading.answerTo(s, 1, same); };
  give(s, 0, { timber: 2 }); give(s, 1, { clay: 2 });
  assert.equal(IT.Trading.answerTo(s, 1, same), undefined);
  assert.equal(ask(true), true);
  ok(s, 'closeTrade', { with: 1 });
  assert.equal(IT.Trading.answerTo(s, 1, same), undefined, 'the hand is another one now');
  assert.equal(ask(false), false);
  assert.equal(IT.Trading.answerTo(s, 2, same), undefined, 'others have not been asked');
  ok(s, 'cancelTrade');
  ok(s, 'endTurn');
  assert.equal(IT.Trading.answerTo(s, 1, same), undefined);
  const old = scene();
  delete old.answers;                     // a game saved by an older version
  give(old, 0, { timber: 1 }); give(old, 1, { clay: 1 });
  ok(old, 'proposeTrade', { ...offer, to: [1] });
  const a = IT.AI.next(old, 1);
  ok(old, a.type, a, 1);
  assert.equal(IT.Trading.answerTo(old, 1, same), a.accept);
});

test('computer players cope with a rival who plays blindly', () => {
  const game = load();
  for (let seed = 1; seed <= 9; seed++) {
    const g = playGame(game, { players: 2 + seed % 3, levels: ['easy', 'normal', 'hard'][seed % 3], settings: WILD, seed, chaos: true, onMove: checkState });
    assert.notEqual(g.winner, null);
  }
  assert.equal(game.AI.misfires, 0);
});

test('the safety net is legal in every situation', () => {
  const game = load(), think = game.AI.next, validate = game.Rules.validate, caught = new Set();
  game.AI.next = (s, id) => {
    const idea = think(s, id);
    game.Rules.validate = () => 'refused'; // make the computer player believe that its idea was bad
    const action = think(s, id);
    game.Rules.validate = validate;
    assert.equal(validate(s, action), null, JSON.stringify(action));
    caught.add(action.type);
    return idea;
  };
  for (let seed = 1; seed <= 4; seed++) playGame(game, { seed });
  assert.deepEqual([...caught].sort(), ['cancelTrade', 'discard', 'endTurn', 'moveRaider', 'replyTrade', 'roll', 'setupOutpost', 'setupRoad', 'steal']);
});

/* ---- Online games ------------------------------------------------------------------------------------------------- */

test('an online game has the names it was given, and a solo game is as it always was', () => {
  const s = S.create(IT.DEFAULT_SETTINGS, 1, 1, table('Ana', 'Mako*', 'Ben'));
  assert.deepEqual(s.players.map(p => [p.id, p.name, p.human]), [[0, 'Ana', true], [1, 'Mako', false], [2, 'Ben', true]]);
  assert.deepEqual([s.online, s.settings.players, s.setup.order], [true, 3, [0, 1, 2, 2, 1, 0]]);
  const solo = S.create(IT.DEFAULT_SETTINGS, 1, 1);
  assert.deepEqual(solo.players.map(p => [p.id, p.name, p.human]), [[0, 'You', true], [1, 'Mako', false], [2, 'Tansy', false], [3, 'Sable', false]]);
  assert.equal(solo.online, false);
});

test('log entries are numbered, also after the oldest ones are gone', () => {
  const s = scene();
  for (let i = 0; i < 450; i++) R.help.log(s, null, 'Entry ' + (i + 1));
  assert.deepEqual(s.log.map(l => l.id), Array.from({ length: 200 }, (_, i) => 251 + i));
  assert.equal(s.log[199].text, 'Entry 450');
  for (const l of s.log) delete l.id;       // a game saved by an older version
  R.help.log(s, null, 'One more');
  assert.equal(s.log[199].id, 1);
});

test('everyone reads the log in their own words', () => {
  const s = scene({ phase: 'roll', seats: table('Ana', 'Ben', 'Mako*') }), corners = oreTile(s);
  /* The new entries as each seat reads them. */
  const read = () => {
    const all = s.players.map(p => S.viewFor(s, p.id).log.map(l => l.text));
    for (const l of s.log) assert.ok(Object.values(l.alt || {}).every(text => text !== l.text), 'only what differs is kept');
    s.log = [];
    return all;
  };
  place(s, 0, corners[0]); place(s, 1, corners[2], 'haven');
  rig(s, 8); ok(s, 'roll');
  assert.deepEqual(read(), [
    ['You rolled 8.', 'You received 1 ore.', 'Ben received 2 ore.'],
    ['Ana rolled 8.', 'Ana received 1 ore.', 'You received 2 ore.'],
    ['Ana rolled 8.', 'Ana received 1 ore.', 'Ben received 2 ore.']
  ]);

  const offer = { give: { timber: 1, grain: 2, clay: 1 }, get: { ore: 1 } }, cards = '1 timber, 2 grain and 1 clay';
  give(s, 0, { timber: 1, grain: 2, clay: 1 });
  ok(s, 'proposeTrade', { ...offer, to: [1, 2] }); ok(s, 'replyTrade', { accept: false }, 2); ok(s, 'replyTrade', { accept: false }, 1); ok(s, 'cancelTrade');
  assert.deepEqual(read(), ['You', 'Ana', 'Ana'].map(ana => [`${ana} offered ${cards} for 1 ore.`, 'Nobody agreed.']));
  ok(s, 'proposeTrade', { ...offer, to: [1] }); ok(s, 'replyTrade', { accept: false }, 1); ok(s, 'cancelTrade');
  assert.deepEqual(read().map(lines => lines[1]), ['Ben did not agree.', 'You did not agree.', 'Ben did not agree.']);
  ok(s, 'proposeTrade', { ...offer, to: [1, 2] }); ok(s, 'replyTrade', { accept: true }, 1); ok(s, 'replyTrade', { accept: false }, 2); ok(s, 'closeTrade', { with: 1 });
  assert.deepEqual(read().map(lines => lines.slice(1)), [[`You traded ${cards} to Ben for 1 ore.`], [`Ana traded ${cards} to you for 1 ore.`], [`Ana traded ${cards} to Ben for 1 ore.`]]);

  // Seat 1 is Ben's, whoever plays for him at the moment. Later it belongs to somebody else.
  s.players[1].human = false;
  Object.assign(s, { current: 1, phase: 'raider', raider: 0 }); give(s, 0, { ore: -2 }); give(s, 0, { sheep: 1 });
  ok(s, 'moveRaider', { hex: 9 }, 1);
  const raid = ['Ben took 1 sheep from you.', 'You took 1 sheep from Ana.', 'Ben took a card from Ana.'];
  assert.deepEqual(S.eventsFor([{ type: 'steal', player: 1, victim: 0, res: 'sheep' }], 2), [{ type: 'steal', player: 1, victim: 0 }]);
  Object.assign(s.players[1], { name: 'Cleo', human: true });
  s.phase = 'main'; give(s, 1, { ore: 1, grain: 1, sheep: 1 });
  ok(s, 'buyCard', {}, 1);
  assert.deepEqual(read().map(lines => lines.slice(1)), [[raid[0], 'Cleo bought a development card.'], [raid[1], 'You bought a development card.'], [raid[2], 'Cleo bought a development card.']]);

  // The few sentences in the present tense.
  const road = trail(5, COAST);
  pave(s, 1, road.edges.slice(0, 4)); give(s, 1, { timber: 1, clay: 1 }); ok(s, 'buildRoad', { edge: road.edges[4] }, 1);
  assert.deepEqual(read().map(lines => lines[1]), ['Cleo now holds', 'You now hold', 'Cleo now holds'].map(t => t + ' the longest road (+2 points).'));
  assert.ok(playGame(load(), { players: 2, human: true }).state.log.every(l => !l.alt), 'a solo game needs one wording');
});

test('a view shows what a player may know, and a finished game is open to all', () => {
  const s = scene({ seats: table('Ana', 'Ben', 'Mako*') });
  give(s, 0, { ore: 2 }); give(s, 1, { grain: 3, clay: 1 }); give(s, 2, { timber: 18 });
  hold(s, 0, 'guard', 3); hold(s, 1, 'cache', 4); hold(s, 1, 'scout', s.turn);
  const before = JSON.stringify(s), v = S.viewFor(s, 0), hidden = { type: 'hidden', turn: 0 };
  assert.deepEqual(v.players[0], s.players[0], 'your own things are all there');
  assert.deepEqual([v.players[1].hand, v.players[1].handCount, v.players[1].cards], [S.emptyHand(), 4, [hidden, hidden]]);
  assert.deepEqual(v.deck, Array(24).fill(null));
  assert.deepEqual([v.supply, v.rng], [{ timber: 1, grain: 2, clay: 2, ore: 2, sheep: 2 }, { seed: 0 }]);
  assert.deepEqual([v.tiles, v.buildings, v.settings], [s.tiles, s.buildings, s.settings], 'the table is open to all');
  assert.deepEqual([S.score(v, 1).total, S.score(s, 1).total], [0, 1], 'a Hidden Cache stays hidden');
  v.players[0].hand.ore = 9; v.tiles[0].token = 1;
  assert.equal(JSON.stringify(s), before, 'a view is a copy');
  s.phase = 'over';
  assert.deepEqual(S.viewFor(s, 0).players, s.players);
  const buy = { type: 'buyCard', player: 1, card: 'cache' }, steal = { type: 'steal', player: 0, victim: 2, res: 'ore' }, roll = { type: 'roll', player: 0, dice: [1, 2] };
  assert.deepEqual([0, 1, 2].map(seat => S.eventsFor([buy, steal, roll], seat)), [
    [{ type: 'buyCard', player: 1 }, steal, roll], [buy, { type: 'steal', player: 0, victim: 2 }, roll], [{ type: 'buyCard', player: 1 }, steal, roll]
  ]);
  assert.deepEqual([buy.card, steal.res], ['cache', 'ore'], 'the host still knows');
});

/* Something a player might try, legal or not. */
function attempt(s, id, random) {
  const below = n => Math.floor(random() * n), res = () => pickFrom(RES, random), bundle = () => ({ [res()]: below(3), [res()]: 1 });
  const { vertices, edges, hexes } = B.topoOf(s), seats = Math.max(4, s.players.length), type = pickFrom(Object.keys(R.actions), random), side = type === 'proposeTrade' ? bundle : res;
  return {
    type, player: id, vertex: below(vertices.length + 1), edge: below(edges.length + 1), hex: below(hexes.length + 1), target: below(seats), with: below(seats), give: side(), get: side(),
    to: s.players.map(p => p.id).filter(() => random() < 0.5), cards: bundle(), card: pickFrom(Object.keys(IT.CARDS), random), take: [res(), res()], accept: random() < 0.5
  };
}

/* The view v of a player must hide everything that is hidden from them. */
function checkSecrets(s, v, id, random) {
  assert.ok(v.deck.length === s.deck.length && v.deck.every(c => c === null), 'the deck is face down');
  assert.ok(v.rng.seed === 0, 'no seed to look ahead with');
  assert.ok(v.log.every(l => !('alt' in l)), 'nobody reads what was written for others');
  if (s.phase === 'over') return;
  const text = t => JSON.stringify({ ...t, log: null, limits: null }), open = v.players.map(({ played, cards, ...p }) => (p.id === id ? p : { ...p, cards }));
  assert.ok(!/"(scout|builder|surge|guard|marketday|cache)"/.test(text({ ...v, players: open })), 'a hidden card shows');
  assert.ok(v.players.every(p => p.id === id || (RES.every(r => p.hand[r] === 0) && p.cards.every(c => c.type === 'hidden' && !c.turn))), 'a hand shows');
  // Deal everything hidden anew: this player must not see any difference at all.
  assert.equal(text(S.viewFor(disguise(s, id, random), id)), text(v), 'something hidden shines through');
}

/* Everything else in it is true: questions and rules have the same answers as in the real game. */
function checkAnswers(s, v, id, random) {
  const moves = Array.from({ length: 25 }, () => attempt(s, id, random));
  if (S.waitingOn(s).includes(id)) moves.push(randomMove(IT, s, id, random));
  const ask = t => [
    t.players[id],
    S.waitingOn(t), S.roadSpots(t, id), S.outpostSpots(t, id), S.havenSpots(t, id), S.score(t, id), S.victims(t, t.raider, id), S.victims(t, (t.raider + 1) % t.tiles.length, id),
    t.players.map(p => [S.handSize(p), p.cards.length, S.score(t, p.id).visible, S.piecesLeft(t, p.id), S.isGuarded(t, p.id), S.marketRate(t, p.id), S.roadLength(t, p.id)]),
    ['road', 'outpost', 'haven', 'card'].map(piece => [R.buildBlocker(t, id, piece), S.canAfford(t.players[id], IT.COSTS[piece])]),
    Object.keys(IT.CARDS).map(card => IT.Cards.playBlocker(t, { player: id, card })), moves.map(a => R.validate(t, a))
  ];
  assert.deepEqual(ask(v), ask(s), 'the rules see the view differently');
}

/* What happened, told by somebody who was not involved. */
const retold = (text, name) => text.replace(/^You (start|now hold|now run)\b/, 'You $1s').replace(/^You /, name + ' ').replace(/ you( for |\.)/, ` ${name}$1`).replace(/took 1 \w+ from/, 'took a card from');

test('online games with any seats, where people leave and come back at any moment', () => {
  const game = load(), random = seeded(game, 21);
  const tables = [
    table('Ana', 'Mako*'), table('Ana', 'Ben'), table('Ana', 'Mako*', 'Ben'), table('Mako*', 'Ana', 'Tansy*', 'Ben'), table('Ana', 'Mako*', 'Tansy*', 'Sable*'),
    table('Ana', 'Ben', 'Cleo', 'Mako*'), table('Ana', 'Ben', 'Cleo', 'Dov'),
    table('Ana', 'Ben', 'Mako*', 'Cleo', 'Dov', 'Tansy*', 'Zoe')
  ];
  tables.forEach((seats, i) => {
    let last = 0;
    const g = playGame(game, {
      // In every other game the people play blindly, so a computer may have to sort out a mess.
      seats, chaos: i % 2 === 1, levels: ['easy', 'normal', 'hard'][i % 3], seed: 300 + i, settings: WILD,
      onMove(s, action, events) {
        checkState(s);
        const views = s.players.map(p => S.viewFor(s, p.id)), fresh = s.log.filter(l => l.id > last), one = pickFrom(s.players, random).id;
        views.forEach((v, id) => checkSecrets(s, v, id, random));
        if (s.phase !== 'over') checkAnswers(s, views[one], one, random);

        for (const l of fresh) {
          const texts = views.map(v => v.log.find(e => e.id === l.id).text), stories = new Set(texts.map((t, id) => retold(t, seats[id].name)));
          assert.equal(l.id, ++last, 'no number is skipped');
          assert.equal(texts[0], l.text);
          assert.equal(stories.size, 1, 'everyone is told the same: ' + texts.join(' '));
          assert.ok(texts.every((t, id) => !t.includes(seats[id].name)), 'nobody reads their own name');
        }
        for (const e of events.filter(e => e.type === 'steal')) {
          views.forEach((v, id) => {
            const involved = [e.player, e.victim].includes(id), line = v.log.find(l => l.id >= fresh[0].id && / took /.test(l.text)).text;
            assert.equal(line.includes(' took 1 ' + e.res + ' from '), involved);
            assert.equal(S.eventsFor(events, id).find(x => x.type === 'steal').res, involved ? e.res : undefined);
          });
        }
        if (random() < 0.04) { const p = pickFrom(s.players, random); p.human = !p.human; }
      }
    });
    assert.notEqual(g.winner, null, 'table ' + i);
  });
  assert.equal(game.AI.misfires, 0, 'the computer can take over anywhere');
});

/* Every table of two to four seats that a room can have, a person in the first one, and people or bots in the others. Of the
 * larger ones those with only people, with only bots as rivals, and two mixtures. */
const TABLES = [2, 3, 4, 5, 6, 7].flatMap(n => (n < 5 ? Array.from({ length: 2 ** (n - 1) }, (_, mix) => mix) : [0, 127, 0b010101, 0b100110])
  .map(mix => Array.from({ length: n }, (_, id) => id === 0 || !(mix >> (id - 1) & 1))));

test('every mix of people and bots plays whole games, and only those at the table have a part in them', () => {
  const game = load(), NAMES = { true: ['Ana', 'Ben', 'Cleo', 'Dov', 'Eve', 'Finn', 'Gus'], false: IT.SEATS.map(s => s.name) };
  let swaps = 0;
  assert.equal(TABLES.length, 26);
  TABLES.forEach((humans, i) => {
    const seats = humans.map((human, id) => ({ name: NAMES[human][id], human, level: human ? 'normal' : IT.LEVELS[(i + id) % 3] }));
    const all = seats.map((s, id) => id), landed = [], turns = [], label = seats.map(s => s.name).join(', ');
    const inside = (ids, what) => assert.ok(ids.every(id => all.includes(+id)), `${what} for somebody who is not at the table: ${ids} (${label})`);
    const { state: s, winner } = playGame(game, {
      seats, levels: null, seed: 700 + i, settings: WILD,
      onMove(s, a, events) {
        checkState(s);
        assert.deepEqual(s.players.map(({ id, name, human, level }) => ({ id, name, human, level })), seats.map((seat, id) => ({ id, ...seat })));
        if (a.type === 'setupOutpost') landed.push(a.player);
        if (a.type === 'endTurn') turns.push(a.player);
        if (a.type === 'closeTrade') { swaps++; inside([a.player, a.with], 'a trade'); assert.notEqual(a.with, a.player); }
        if (a.type === 'proposeTrade') inside(a.to, 'an offer');
        for (const e of events.filter(e => e.type === 'produce')) inside(e.paid.map(x => x.player), 'resources');
        inside([...Object.values(s.roads), ...Object.values(s.buildings).map(b => b.player)], 'a piece');
        inside([s.current, ...S.waitingOn(s), ...Object.keys(s.discards), ...s.stealFrom], 'a turn');
      }
    });
    assert.deepEqual(landed, [...all, ...[...all].reverse()], 'the landing runs forward and back: ' + label);
    assert.deepEqual(turns, turns.map((_, n) => n % all.length), 'the turns go round: ' + label);
    inside([winner], 'a victory');
    for (const id of all) {
      const mine = Object.values(s.buildings).filter(b => b.player === id), { cards } = s.players[id];
      const points = mine.reduce((n, b) => n + { outpost: 1, haven: 2 }[b.type], 0) + [s.longestRoad, s.network].filter(award => award.player === id).length * 2 +
        cards.filter(c => c.type === 'cache').length;
      assert.equal(S.score(s, id).total, points, `the points of ${seats[id].name} add up: ${label}`);
      assert.ok(mine.length >= 2, `${seats[id].name} has landed: ${label}`);
    }
  });
  assert.ok(swaps > 20, swaps + ' trades between two players');
  assert.equal(game.AI.misfires, 0);
});

/* Values that no honest browser sends. JSON can hold all of them. */
const ODD = [null, true, 0, -1, 0.5, 3, 99, 1e21, Infinity, '', '0', '1', 'ore', 'guard', 'length', 'constructor', 'toString', '__proto__',
  [], [1], ['1'], ['ore', 'ore'], ['roll'], ['guard'], [[1]], {}, { ore: 1 }, { ore: 1e21 }, { ore: '1' }, { ore: [1] }, { ore: -1, clay: 2 }, { length: 1, 0: 1 }, { toString: 1 },
  JSON.parse('{"__proto__": {"ore": 1}}'), JSON.parse('{"__proto__": 1, "ore": 1}'), JSON.parse('{"constructor": {"prototype": {"ore": 1}}}')];

/* Does every value that this action uses exist, and is it of the right kind? */
function wellFormed(s, a) {
  const one = list => n => Number.isInteger(n) && n >= 0 && n < list.length, player = one(s.players);
  const bundle = b => Object.keys(b).every(r => RES.includes(r) && Number.isInteger(b[r]) && b[r] >= 0 && b[r] <= 19);
  const corner = () => one(topo.vertices)(a.vertex), path = () => one(topo.edges)(a.edge), nothing = () => true;
  const needs = {
    setupOutpost: corner, buildOutpost: corner, buildHaven: corner, setupRoad: path, buildRoad: path, moveRaider: () => one(topo.hexes)(a.hex),
    roll: nothing, endTurn: nothing, buyCard: nothing, cancelTrade: nothing, steal: () => player(a.target), closeTrade: () => player(a.with),
    replyTrade: () => typeof a.accept === 'boolean', discard: () => bundle(a.cards), marketTrade: () => RES.includes(a.give) && RES.includes(a.get),
    proposeTrade: () => bundle(a.give) && bundle(a.get) && Array.isArray(a.to) && a.to.every(player) && !a.to.includes(a.player),
    playCard: () => Object.keys(IT.CARDS).includes(a.card) && (a.card !== 'surge' || (Array.isArray(a.take) && a.take.length === 2 && a.take.every(r => RES.includes(r))))
  };
  return Object.keys(needs).includes(a.type) && player(a.player) && needs[a.type]();
}

test('whatever another browser sends, it is a proper move or it changes nothing', () => {
  const game = load(), random = seeded(game, 33), tally = { refused: 0, accepted: 0 };
  /* A move with one or two values replaced by something odd. */
  const spoil = a => {
    for (let n = 1 + Math.floor(random() * 2); n > 0; n--) a = { ...a, [pickFrom([...Object.keys(a), 'extra', '__proto__'], random)]: pickFrom(ODD, random) };
    return a;
  };
  const snapshot = s => JSON.stringify({ ...s, log: s.log.slice(-1) });
  const attack = s => {
    let before = snapshot(s);
    for (let i = 0; i < 10 && s.phase !== 'over'; i++) {
      const id = pickFrom(S.waitingOn(s), random), action = spoil(random() < 0.5 ? attempt(s, id, random) : randomMove(IT, s, id, random));
      const label = JSON.stringify(action), { ok, error } = R.perform(s, action);
      if (ok) {
        assert.ok(wellFormed(s, action), 'slipped through: ' + label);
        checkState(s);
        before = snapshot(s);
        assert.deepEqual(JSON.parse(before), { ...s, log: s.log.slice(-1) }, 'the state is still plain data');
        tally.accepted++;
      } else {
        assert.ok(typeof error === 'string' && error.length > 9, label);
        assert.equal(snapshot(s), before, 'changed by ' + label);
        tally.refused++;
      }
    }
  };
  for (let seed = 1; seed <= 4; seed++) playGame(game, { seed, chaos: seed % 2 === 0, seats: table('Ana', 'Ben', 'Mako*').slice(0, 2 + seed % 2), settings: WILD, onMove: attack });
  const s = scene();
  for (const junk of [undefined, null, 0, 7, true, '', 'roll', [], ['roll'], {}, [{ type: 'endTurn', player: 0 }], { type: 'endTurn' }, { type: 'endTurn', player: '0' }, { type: ['endTurn'], player: 0 }]) {
    assert.equal(R.perform(s, junk).ok, false, JSON.stringify(junk));
  }
  assert.ok(tally.refused > 3000 && tally.accepted > 300, JSON.stringify(tally));
  assert.deepEqual([{}.ore, [].ore, Object.keys(Object.prototype)], [undefined, undefined, []], 'nothing leaked into every object');
});

/* ---- Old saves ------------------------------------------------------------------------------ */

const saved = name => JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'saves', name), 'utf8'));
const OLD_GAME = () => saved('version-1.json');
/* What the tabs of a host and a guest kept for a reload: { lobby, started, guest }. */
const OLD_ROOM = () => saved('room-1.json');

test('a game saved by version 1, with fiber in it, goes on with sheep', () => {
  const old = OLD_GAME(), s = IT.Migrate.game(OLD_GAME()), sheep = t => t.replace(/\bfiber\b/g, 'sheep').replace(/flax meadow/g, 'green pasture');
  assert.match(JSON.stringify(old), /fiber/);
  assert.match(JSON.stringify(old.log), /flax meadow/);
  assert.doesNotMatch(JSON.stringify(s), /fiber|flax/i);
  assert.equal(s.version, IT.Migrate.VERSION);
  assert.deepEqual(s.tiles, old.tiles.map(t => ({ ...t, terrain: sheep(t.terrain) })));
  assert.deepEqual(s.players.map(p => p.hand.sheep), old.players.map(p => p.hand.fiber));
  assert.equal(s.supply.sheep, old.supply.fiber);
  assert.deepEqual([s.proposal.give, s.proposal.get], [{ sheep: 1 }, { grain: 1 }]);
  assert.equal(IT.Trading.answerTo(s, 1, { give: { sheep: 2 }, get: { grain: 1 } }), false, 'who said no to fiber has said no to sheep');
  assert.deepEqual(s.log.map(l => l.text), old.log.map(l => sheep(l.text)));
  for (const r of RES) assert.equal(s.supply[r] + s.players.reduce((n, p) => n + p.hand[r], 0), 19, r);
  // Everything else is as it was, and the game can be played to its end.
  for (const key of ['roads', 'buildings', 'deck', 'rng', 'raider', 'turn', 'phase', 'current', 'longestRoad', 'network']) assert.deepEqual(s[key], old[key], key);
  IT.AI.random = seeded(IT, 4);
  for (let moves = 0; s.phase !== 'over'; moves++) {
    const result = R.perform(s, IT.AI.next(s, S.waitingOn(s)[0]));
    assert.ok(result.ok && moves < 5000, result.error || 'it has to end some day');
  }
  assert.ok(S.score(s, s.winner).total >= 10);
});

test('a game saved by version 2 goes on with the rules it had', () => {
  const old = saved('version-2.json'), s = IT.Migrate.game(saved('version-2.json'));
  assert.deepEqual([s.version, s.ports, s.wrecks, s.limits], [IT.Migrate.VERSION, [], [], { goal: 10, supply: 19, pieces: { road: 15, outpost: 5, haven: 4 }, deck: Object.fromEntries(Object.entries(IT.CARDS).map(([id, c]) => [id, c.count])) }]);
  assert.deepEqual([s.settings.board, s.settings.apart, s.settings.fair], ['shuffled', false, false], 'a random island');
  for (const key of ['tiles', 'roads', 'buildings', 'deck', 'rng', 'raider', 'players', 'log', 'supply', 'turn', 'phase']) assert.deepEqual(s[key], old[key], key);
  IT.AI.random = seeded(IT, 4);
  for (let moves = 0; s.phase !== 'over'; moves++) {
    const result = R.perform(s, IT.AI.next(s, S.waitingOn(s)[0]));
    assert.ok(result.ok && moves < 5000, result.error || 'it has to end some day');
  }
  assert.ok(S.score(s, s.winner).total >= 10);
});

test('islands of every size are in one piece, and the same for everybody', () => {
  const shore = [19, 37, 61, 91].map(n => B.topoFor(n).coast.length);
  assert.deepEqual(shore, [30, 42, 54, 66]);
  for (let tiles = IT.TILES.least; tiles <= IT.TILES.most; tiles++) {
    const t = B.topoFor(tiles), seen = new Set([0]);
    for (const h of seen) t.hexes[h].neighbors.forEach(n => seen.add(n));
    assert.equal(seen.size, tiles);
    assert.equal(t.vertices.length - t.edges.length + t.hexes.length, 1, 'no lake in the middle');
    assert.deepEqual(t.coast.slice().sort((a, b) => a - b), t.edges.filter(e => e.hexes.length === 1).map(e => e.id));
    t.coast.forEach((id, i) => {
      const [e, next] = [t.edges[id], t.edges[t.coast[(i + 1) % t.coast.length]]];
      assert.ok([e.a, e.b].some(v => v === next.a || v === next.b), 'the shore is one walk around');
    });
  }
});

test('every number of players can finish a game on every map', () => {
  const game = load(), maps = Object.keys(IT.MAPS);
  for (const players of [2, 3, 4, 5, 6, 7]) for (const [i, map] of maps.entries()) {
    const abundance = [0, 25, 50, 100][(players + i) % 4], label = `${players} on ${map}, abundance ${abundance}`;
    const { state, winner, turns } = playGame(game, { players, levels: IT.LEVELS[(players + i) % 3], seed: 40 + players, settings: { map, abundance }, onMove: checkState });
    assert.equal(state.tiles.length, IT.MAPS[map].tiles);
    assert.notEqual(winner, null, label);
    assert.ok(turns <= 60 * players, turns + ' turns: ' + label);
  }
  assert.equal(game.AI.misfires, 0);
});

test('every goal can be reached, also by seven players who have filled the smallest island', () => {
  const game = load();
  for (const goal of [12, 15, 20]) for (const [players, map] of [[2, 'small'], [4, 'standard'], [7, 'small'], [7, 'massive']]) {
    const { state, winner, turns } = playGame(game, { players, seed: goal + players, settings: { map, goal }, onMove: checkState }), label = `${goal} points, ${players} on ${map}`;
    assert.notEqual(winner, null, label);
    assert.ok(S.score(state, winner).total >= goal && turns <= 100 * players, turns + ' turns: ' + label);
  }
});

test('what everyone has read in an old online game is brought up to date as well', () => {
  const s = OLD_GAME();
  Object.assign(s, { online: true, log: [{ id: 1, turn: 3, player: 1, kind: 'raider', text: 'Ben took 1 fiber from you.', alt: { 1: 'You took 1 fiber from Fiber.', 2: 'Ben took a card from Fiber.' } }] });
  s.players[0].name = 'Fiber';
  const now = IT.Migrate.game(s);
  assert.deepEqual(now.log[0], { id: 1, turn: 3, player: 1, kind: 'raider', text: 'Ben took 1 sheep from you.', alt: { 1: 'You took 1 sheep from Fiber.', 2: 'Ben took a card from Fiber.' } });
  assert.equal(now.players[0].name, 'Fiber', 'a name is a name');
});

test('whoever had chosen a difficulty in version 1 still has it, in a game and in the settings', () => {
  const old = OLD_GAME(), s = IT.Migrate.game(OLD_GAME());
  assert.equal(old.settings.difficulty, 'hard');
  assert.deepEqual(s.players.map(p => p.level), ['hard', 'hard', 'hard', 'hard'], 'in this game the computer plays for everyone');
  assert.ok(!('difficulty' in s.settings));
  old.players[0].human = true;
  assert.deepEqual(IT.Migrate.game(old).players.map(p => p.level), ['normal', 'hard', 'hard', 'hard']);

  const { difficulty, levels, ...others } = { ...IT.DEFAULT_SETTINGS, ...old.settings, board: 'shuffled' }, now = { ...others, levels: ['hard', 'easy', 'normal'] };
  assert.deepEqual(IT.Migrate.settings({ ...others, board: 'balanced', difficulty }), { ...others, levels: Array(6).fill('hard') });
  assert.equal(IT.Migrate.settings(now), now, 'the settings of today stay as they are');
});

test('a room that a tab has kept since version 1 has the same people, bots and level', () => {
  const { lobby, started, guest } = OLD_ROOM(), waiting = IT.Migrate.room(lobby), playing = IT.Migrate.room(started);
  assert.deepEqual([lobby.settings, lobby.version], [{ players: 3, difficulty: 'hard', board: 'charted' }, undefined]);
  for (const room of [waiting, playing]) {
    assert.deepEqual([room.version, room.role, room.code], [IT.Migrate.VERSION, 'host', lobby.code]);
    assert.deepEqual([room.settings, room.levels], [{ players: 3, board: 'charted', fill: true }, Array(6).fill('hard')], 'the computer took every free seat');
  }
  assert.deepEqual([waiting.state, waiting.seats], [null, lobby.seats]);
  assert.deepEqual(playing.seats.map(s => [s.kind, s.name, s.token, s.place]), [['human', 'Ayla', undefined, undefined], ['human', 'Ben', 'the-token-of-ben', undefined], ['computer', 'Mako', undefined, 0]]);
  assert.deepEqual(playing.state.players.map(p => [p.name, p.human, p.level]), [['Ayla', true, 'normal'], ['Ben', true, 'normal'], ['Mako', false, 'hard']]);
  assert.doesNotMatch(JSON.stringify(playing), /difficulty|fiber/);
  for (const done of [guest, waiting, playing]) assert.equal(IT.Migrate.room(done), done, 'nothing to do for a guest, or a second time');
});

test('a room of version 2 opens with its game, and the island kind becomes two switches', () => {
  const state = saved('version-2.json'), room = IT.Migrate.room({ role: 'host', version: 2, code: 'ABCD', settings: { board: 'balanced', players: 4, fill: true }, levels: ['hard', 'easy', 'normal'], state, seats: [] });
  assert.deepEqual(room, {
    role: 'host', version: IT.Migrate.VERSION, code: 'ABCD', settings: { board: 'shuffled', apart: true, fair: true, players: 4, fill: true }, levels: ['hard', 'easy', 'normal'],
    state: IT.Migrate.game(state), seats: []
  });
});

test('only old games are changed, and nothing that is no game can upset it', () => {
  const s = playGame(load(), { players: 3, maxTurns: 12 }).state, before = JSON.stringify(s);
  assert.equal(IT.Migrate.game(s), s);
  assert.equal(JSON.stringify(s), before);
  assert.equal(s.version, IT.Migrate.VERSION);
  for (const junk of [null, undefined, 7, 'fiber', [], {}, { version: 99 }, { version: '1' }, { version: 1 }, { version: 1, players: [null, {}], tiles: 'none', log: [{}], answers: { 1: null } }]) {
    assert.doesNotThrow(() => { IT.Migrate.game(junk); IT.Migrate.settings(junk); IT.Migrate.room(junk); IT.Migrate.room({ role: 'host', settings: junk, state: junk, seats: [] }); }, JSON.stringify(junk));
  }
});

/* ---- Pictures and colours -------------------------------------------------------------------- */

const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');

/* The files that draw need no page for it, only the names and the map of the game. */
function pictures() {
  const outer = globalThis.IT;
  globalThis.IT = load();
  for (const name of ['icons', 'boardArt', 'scenes']) vm.runInThisContext(read(`src/${name}.js`), { filename: name + '.js' });
  const drawn = globalThis.IT;
  globalThis.IT = outer;
  return drawn;
}

/* A colour in OKLab, where distance is how different two colours look, as seen with each kind of
 * colour vision (Machado, Oliveira and Fernandes, 2009). */
const VISION = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  deuteranopia: [.367322, .860646, -.227968, .280085, .672501, .047413, -.01182, .04294, .968881],
  tritanopia: [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .3039]
};
const times = (m, v) => [0, 3, 6].map(i => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
const light = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
function seen(color, vision) {
  const cones = times([.41222, .53633, .05145, .2119, .6807, .1074, .0883, .28172, .62998], times(VISION[vision], light(color)).map(v => Math.min(1, Math.max(0, v))));
  return times([.21045, .79362, -.00407, 1.978, -2.42859, .45059, .0259, .78277, -.80868], cones.map(Math.cbrt));
}
const apart = (a, b, vision) => Math.hypot(...seen(a, vision).map((v, i) => v - seen(b, vision)[i]));

test('fiber and flax are gone from everything a player gets', () => {
  const files = ['index.html', 'styles.css', ...fs.readdirSync(path.join(ROOT, 'src')).filter(f => f !== 'migrate.js').map(f => 'src/' + f)];
  for (const name of files) assert.doesNotMatch(read(name), /fib(er|re)|flax/i, name);
});

test('every resource has an icon, and every terrain a picture without gaps', () => {
  const { Icons, BoardArt, Scenes } = pictures(), defs = BoardArt.defs();
  for (const r of RES) assert.ok(Icons.names.includes(r), r);
  for (const terrain of Object.keys(IT.TERRAIN_NAMES)) {
    for (const hex of topo.hexes) {
      const tile = BoardArt.tile(terrain, hex);
      assert.doesNotMatch(tile, /undefined|NaN/, terrain);
      for (const [, id] of tile.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) assert.ok(defs.includes(`id="${id}"`), `${terrain} needs ${id}`);
    }
  }
  for (const scene of ['menu', 'harbor', 'victory']) {
    const svg = Scenes[scene]();
    assert.doesNotMatch(svg, /undefined|NaN/, scene);
    for (const [, id] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) assert.ok(svg.includes(`id="${id}"`), `${scene} needs ${id}`);
  }
});

test('the colours of the cards can be read and told apart, also with a colour vision deficiency', () => {
  const colors = RES.map(r => IT.RES_INFO[r].color), lum = c => light(c).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], .05);
  assert.ok(lum(IT.RES_INFO.sheep.color) / lum('#213c3d') > 4.5, 'dark words on a sheep card');
  for (const vision in VISION) {
    for (const [i, a] of colors.entries()) for (const b of colors.slice(i + 1)) {
      // The sheep come last, so b is theirs. The closest of the others are timber and clay, at .054.
      const least = b === IT.RES_INFO.sheep.color ? .1 : .05;
      assert.ok(apart(a, b, vision) > least, `${a} and ${b}, ${vision}: ${apart(a, b, vision).toFixed(3)}`);
    }
  }
});

test('the app icon is there in every size, without transparency', () => {
  assert.match(read('icons/icon.svg'), /viewBox="0 0 512 512"/);
  for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['maskable-512', 512], ['apple-touch-icon', 180]]) {
    const png = fs.readFileSync(path.join(ROOT, 'icons', name + '.png'));
    assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ['PNG', size, size], name);
    assert.ok([2, 3].includes(png[25]) && !png.includes('tRNS'), name + ' is opaque');
    assert.ok(png.length < 60000, name + ' is small');
  }
});
