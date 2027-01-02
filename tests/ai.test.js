/* ai.test.js: the computer players on large islands, with ports, wrecks, many rivals and other goals.
 *
 * Whole games by the rules, fairness and manners are tested in engine.test.js. This file asks
 * whether the bots see what is new, and whether they stay quick and apart in strength.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, seeded, playGame } = require('./load.js');

const IT = load();
const { State: S, Rules: R, Board: B, AI, RESOURCES: RES } = IT;

/* ---- Setting a scene ---------------------------------------------------------------------- */

/* A game past the opening on an island of grain with the number 3 and nothing else, so that each test adds
 * what it is about. Player 0 is a hard bot in the main phase. */
function scene({ players = 4, map = 'standard', goal = 10, phase = 'main' } = {}) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players, map, goal }, 1, 1);
  s.tiles.forEach((t, h) => { s.tiles[h] = { terrain: 'grain', token: 3 }; });
  for (const p of s.players) Object.assign(p, { human: false, level: 'hard' });
  AI.random = seeded(IT, 1);
  return Object.assign(s, { phase, turn: 9, raider: 0, ports: [], wrecks: [] });
}

function give(s, id, cards) {
  for (const r in cards) { s.players[id].hand[r] += cards[r]; s.supply[r] -= cards[r]; }
}
const place = (s, id, vertex, type = 'outpost') => { s.buildings[vertex] = { player: id, type }; };
const topoOf = B.topoOf;
const land = (s, v, kinds) => topoOf(s).vertices[v].hexes.forEach((h, i) => { s.tiles[h] = { terrain: kinds[i % kinds.length], token: 8 }; });

/* Corners inside the island that do not share a tile. */
function inland(s, n) {
  const list = [], used = new Set();
  for (const v of topoOf(s).vertices) {
    if (list.length < n && v.hexes.length === 3 && !v.hexes.some(h => used.has(h))) {
      list.push(v.id);
      v.hexes.forEach(h => used.add(h));
    }
  }
  return list;
}

const CONFIGS = [[7, 'massive', 20, 25], [7, 'massive', 10, 100], [6, 'huge', 15, 50], [5, 'large', 12, 0], [7, 'small', 10, 25], [2, 'massive', 12, 75]];

/* ---- Ports -------------------------------------------------------------------------------- */

test('each resource is traded at its own rate', () => {
  const s = scene();
  const { edge } = { edge: topoOf(s).coast[0] }, { a } = topoOf(s).edges[edge];
  s.ports = [{ edge, kind: 'sheep' }];
  place(s, 0, a);
  give(s, 0, { ore: 2, grain: 2, sheep: 2 });     // a haven is one ore away
  assert.deepEqual(AI.next(s, 0), { type: 'marketTrade', player: 0, give: 'sheep', get: 'ore' });
  s.ports = [{ edge, kind: 'timber' }];
  assert.notEqual(AI.next(s, 0).type, 'marketTrade', 'this port does not take sheep');
  s.ports = [{ edge, kind: 'any' }];
  give(s, 0, { sheep: 1 });
  assert.deepEqual(AI.next(s, 0), { type: 'marketTrade', player: 0, give: 'sheep', get: 'ore' });
});

test('among equal places for the first outpost, a port decides', () => {
  const s = scene({ phase: 'setup' }), topo = topoOf(s), shore = new Set(topo.coast);
  Object.assign(s, { current: 0, raider: 9 });
  s.tiles.forEach((t, h) => { s.tiles[h] = topo.hexes[h].edges.some(e => shore.has(e)) ? { terrain: 'sheep', token: 8 } : { terrain: 'barrens', token: null }; });
  const between = v => topo.vertices[v].hexes.length === 2;
  for (const edge of topo.coast.filter(e => between(topo.edges[e].a) || between(topo.edges[e].b))) {
    const { a, b } = topo.edges[edge];
    for (const kind of ['any', 'sheep']) {
      s.ports = [{ edge, kind }];
      assert.ok([a, b].includes(AI.next(s, 0).vertex), `${kind} at ${edge}`);
    }
  }
});

test('a port for what it has plenty of is worth more than one for what it lacks', () => {
  const s = scene({ phase: 'setup' });
  s.current = 0;
  s.tiles.forEach((t, h) => { s.tiles[h] = { terrain: 'sheep', token: 8 }; });
  const [home] = inland(s, 1), corners = topoOf(s).coast.filter(e => {
    const { a, b } = topoOf(s).edges[e];
    return [a, b].every(v => topoOf(s).vertices[v].adj.concat(v).every(w => w !== home)) && [a, b].some(v => topoOf(s).vertices[v].hexes.length === 2);
  });
  place(s, 0, home);
  s.ports = [{ edge: corners[0], kind: 'ore' }, { edge: corners[corners.length >> 1], kind: 'sheep' }];
  s.tiles.forEach((t, h) => { if (!topoOf(s).hexes[h].edges.some(e => topoOf(s).coast.includes(e))) t.token = 2; });
  const at = i => { const { a, b } = topoOf(s).edges[s.ports[i].edge]; return [a, b]; };
  assert.ok(at(1).includes(AI.next(s, 0).vertex));
});

/* ---- Wrecks ------------------------------------------------------------------------------- */

const noWrecks = R.actions.wreckTrade ? false : 'the action wreckTrade is not there yet';

test('a wreck is used when its offer helps, and left alone otherwise', { skip: noWrecks }, () => {
  const s = scene(), edge = topoOf(s).coast[0];
  place(s, 0, topoOf(s).edges[edge].a);
  give(s, 0, { ore: 2, grain: 2, sheep: 1 });
  s.wrecks = [{ edge: topoOf(s).coast[15], give: { res: 'sheep', n: 1 }, get: { res: 'ore', n: 2 }, done: [] },
    { edge, give: { res: 'sheep', n: 1 }, get: { res: 'ore', n: 1 }, done: [] }];
  assert.deepEqual(AI.next(s, 0), { type: 'wreckTrade', player: 0, wreck: 1 }, 'the other one is out of reach');
  s.wrecks[1].done = [0];
  assert.notEqual(AI.next(s, 0).type, 'wreckTrade', 'once a round');
  s.wrecks[1] = { ...s.wrecks[1], done: [], give: { res: 'ore', n: 2 }, get: { res: 'sheep', n: 1 } };
  assert.notEqual(AI.next(s, 0).type, 'wreckTrade', 'a bad bargain');
});

test('without the action, a wreck is only scenery', () => {
  const s = scene(), edge = topoOf(s).coast[0], { wreckTrade } = R.actions;
  place(s, 0, topoOf(s).edges[edge].a);
  give(s, 0, { ore: 2, grain: 2, sheep: 1 });
  s.wrecks = [{ edge, give: { res: 'sheep', n: 1 }, get: { res: 'ore', n: 1 }, done: [] }];
  delete R.actions.wreckTrade;
  assert.equal(R.validate(s, AI.next(s, 0)), null);
  if (wreckTrade) R.actions.wreckTrade = wreckTrade;
});

/* ---- Six rivals --------------------------------------------------------------------------- */

test('the raider goes for the leader among six rivals, and takes a card there', () => {
  const s = scene({ players: 7, map: 'massive', goal: 15, phase: 'raider' }), corners = inland(s, 7);
  corners.forEach((v, id) => { place(s, id, v, id === 4 ? 'haven' : 'outpost'); land(s, v, ['ore', 'clay', 'sheep']); give(s, id, { ore: 2 }); });
  s.longestRoad = { player: 4, length: 5 };
  const a = AI.next(s, 0);
  assert.ok(topoOf(s).vertices[corners[4]].hexes.includes(a.hex));
  Object.assign(s, { phase: 'steal', stealFrom: [1, 2, 4, 6] });
  assert.deepEqual(AI.next(s, 0), { type: 'steal', player: 0, target: 4 });
});

test('nobody trades with a rival who is about to win, whatever the goal is', () => {
  for (const goal of [10, 20]) {
    const s = scene({ players: 7, map: 'massive', goal }), corners = inland(s, 12);
    place(s, 1, corners[0]);
    give(s, 1, { ore: 2, grain: 2, sheep: 3 }); give(s, 0, { ore: 2 });
    s.proposal = { from: 0, give: { ore: 1 }, get: { sheep: 1 }, to: [1], replies: {} };
    assert.equal(AI.next(s, 1).accept, true, 'this trade finishes a haven');
    corners.slice(1, 1 + goal * 0.4).forEach(v => place(s, 0, v, 'haven'));
    assert.equal(AI.next(s, 1).accept, false, `${goal * 0.8} of ${goal} points`);
    s.limits.goal = 2 * goal;
    assert.equal(AI.next(s, 1).accept, true, 'the same points are not dangerous when the goal is far');
  }
});

test('of several who agreed, the weakest gets the trade', () => {
  const s = scene({ players: 7, map: 'massive' }), corners = inland(s, 7);
  [1, 2, 3].forEach((id, i) => { place(s, id, corners[i], id === 2 ? 'outpost' : 'haven'); land(s, corners[i], id === 2 ? ['sheep'] : ['ore', 'clay', 'timber']); give(s, id, { ore: 1 }); });
  give(s, 0, { sheep: 1 });
  s.proposal = { from: 0, give: { sheep: 1 }, get: { ore: 1 }, to: [1, 2, 3], replies: { 1: true, 2: true, 3: true } };
  assert.deepEqual(AI.next(s, 0), { type: 'closeTrade', player: 0, with: 2 });
});

/* ---- When the time is over ---------------------------------------------------------------- */

test('timeout is legal at every moment and brings any turn to its end', () => {
  const game = load(), seen = new Set();
  let longest = 0;
  for (const [i, [players, map, goal, abundance]] of CONFIGS.entries()) {
    let n = 0;
    playGame(game, {
      players, seed: 70 + i, levels: i % 2 ? 'easy' : 'hard', maxTurns: 70, settings: { map, goal, abundance },
      onMove(real) {
        for (const p of real.players) if (!game.State.waitingOn(real).includes(p.id) && real.proposal?.from !== p.id) assert.equal(game.AI.timeout(real, p.id), null);
        if (n++ % 40 && real.phase !== 'steal' && !(real.phase === 'setup' && n % 5 === 0)) return;
        const s = structuredClone(real), { turn } = s, started = s.phase === 'setup' ? s.setup.index : -1;
        let steps = 0;
        while (s.phase !== 'over' && s.turn === turn && (s.phase !== 'setup' || s.setup.index === started)) {
          const id = game.State.waitingOn(s)[0], a = game.AI.timeout(s, id);
          seen.add(s.proposal ? (s.proposal.from === id ? 'own offer' : 'offer') : s.phase === 'setup' ? s.setup.need : s.phase);
          assert.equal(game.Rules.perform(s, a).error, null, JSON.stringify(a));
          assert.ok(!['proposeTrade', 'marketTrade', 'playCard', 'buyCard', 'buildRoad'].includes(a.type), 'nothing new is begun');
          steps++;
        }
        longest = Math.max(longest, steps - players);
      }
    });
  }
  assert.ok(longest <= 6, longest + ' steps more than one for each player');
  assert.deepEqual([...seen].sort(), ['discard', 'main', 'offer', 'outpost', 'own offer', 'raider', 'road', 'roll', 'steal']);
  assert.equal(game.AI.misfires, 0);
});

test('whoever made an offer can take it back while others still think', () => {
  const s = scene();
  give(s, 0, { ore: 1 }); give(s, 1, { clay: 1 });
  s.proposal = { from: 0, give: { ore: 1 }, get: { clay: 1 }, to: [1, 2], replies: { 1: true } };
  assert.deepEqual(AI.timeout(s, 2), { type: 'replyTrade', player: 2, accept: false });
  assert.deepEqual(AI.timeout(s, 0), { type: 'cancelTrade', player: 0 });
  assert.equal(AI.timeout(s, 1), null, 'has answered');
});

/* ---- Whole games -------------------------------------------------------------------------- */

test('a decision is quick on every island, and none is a misfire', () => {
  const game = load(), think = game.AI.next;
  let count = 0, sum = 0;
  const slow = [];
  game.AI.next = (s, id) => {
    const began = performance.now(), a = think(s, id), took = performance.now() - began;
    count++; sum += took;
    if (took > 200) slow.push(`${took.toFixed(0)} ms in ${s.phase}`);
    return a;
  };
  for (const [i, [players, map, goal, abundance]] of CONFIGS.entries()) {
    playGame(game, { players, seed: 30 + i, levels: 'hard', maxTurns: 150, settings: { map, goal, abundance, wrecks: i % 2 === 0 } });
  }
  assert.ok(sum / count < 30, `${(sum / count).toFixed(1)} ms on average`);
  assert.ok(slow.length <= 1, slow.join(', '));      // one may be the computer that runs the test
  assert.equal(game.AI.misfires, 0);
});

test('with seven players too, each level beats the one below it', () => {
  const game = load();
  for (const [strong, weak, least] of [['hard', 'easy', 11], ['normal', 'easy', 10]]) {
    let wins = 0;
    for (let seed = 1; seed <= 14; seed++) {
      // Three strong ones and four weak ones: by luck alone they would win 6 of 14.
      const levels = Array.from({ length: 7 }, (_, id) => ((id + seed) % 7 % 2 ? strong : weak));
      if (levels[playGame(game, { players: 7, levels, seed, settings: { map: 'large' } }).winner] === strong) wins++;
    }
    assert.ok(wins >= least, `${strong} won ${wins} of 14 against ${weak}`);
  }
});
