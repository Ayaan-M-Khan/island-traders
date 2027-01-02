/* ports.test.js: where ports and shipwrecks lie, who may trade there, and at which rate.
 *
 * As in engine.test.js the expected numbers are written out on purpose.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load, playGame } = require('./load.js');

const IT = load();
const { State: S, Rules: R, Board: B, RESOURCES: RES } = IT;
const KINDS = ['any', ...RES], count = (list, test) => list.filter(test).length;

const house = more => ({ ...IT.DEFAULT_SETTINGS, apart: false, fair: false, ...more });
const island = (tiles, seed, more) => B.generate(house({ map: 'custom', tiles, wrecks: true, ...more }), seed);

/* A game past the opening on the charted island: player 0 is in the main phase, with nothing but the ports and wrecks
 * that a test puts there. */
function scene({ ports = [], wrecks = [], players = 3, seats, ...more } = {}) {
  const s = S.create(house({ players, board: 'charted' }), 1, 1, seats);
  return Object.assign(s, { phase: 'main', turn: 9, ports, wrecks, ...more });
}
function give(s, id, cards) { for (const r in cards) { s.players[id].hand[r] += cards[r]; s.supply[r] -= cards[r]; } }
const shore = B.topo.coast, ends = edge => { const { a, b } = B.topo.edges[edge]; return [a, b]; };
const wreck = (edge, give, n, get, m, done = []) => ({ edge, give: { res: give, n }, get: { res: get, n: m }, done });
const cards = s => RES.map(r => s.supply[r] + s.players.reduce((n, p) => n + p.hand[r], 0));

function ok(s, action) {
  const before = cards(s), result = R.perform(s, { player: 0, ...action });
  assert.equal(result.error, null);
  assert.deepEqual(cards(s), before, 'cards only change hands');
  return result.events;
}
function no(s, why, action) {
  const before = JSON.stringify(s), result = R.perform(s, { player: 0, ...action });
  assert.equal(result.ok, false);
  assert.match(result.error, why);
  assert.equal(JSON.stringify(s), before, 'a refused action must not change anything');
}

/* ---- Where they are --------------------------------------------------------------------------- */

test('islands of every size have ports all along the shore, at real corners, and no two share one', () => {
  const expected = { 19: 9, 37: 12, 61: 16, 91: 20 };
  for (let tiles = 19; tiles <= 91; tiles++) {
    const topo = B.topoFor(tiles), { coast } = topo;
    for (let seed = 1; seed <= 12; seed++) {
      const { ports, wrecks } = island(tiles, seed), all = [...ports, ...wrecks], where = `${tiles} tiles, seed ${seed}`;
      if (expected[tiles]) assert.equal(ports.length, expected[tiles], where);
      assert.ok(ports.every(p => KINDS.includes(p.kind)), where);
      const corners = all.flatMap(({ edge }) => [topo.edges[edge].a, topo.edges[edge].b]);
      assert.equal(new Set(corners).size, 2 * all.length, `${where}: nobody has two at once`);
      assert.ok(all.every(({ edge }) => topo.edges[edge].hexes.length === 1), `${where}: on the shore`);
      // A ship has a piece of sea of its own, with no land in it.
      const waters = all.map(({ edge }) => IT.Ports.water(topo, edge));
      assert.equal(new Set(waters.map(w => `${Math.round(w.x)},${Math.round(w.y)}`)).size, all.length, where);
      assert.ok(waters.every(w => topo.hexes.every(h => Math.hypot(h.x - w.x, h.y - w.y) > 100)), `${where}: not on land`);
      // Evenly spread: never more than three free paths between two ports.
      const places = ports.map(p => coast.indexOf(p.edge)).sort((a, b) => a - b);
      const gaps = places.map((p, i) => (places[(i + 1) % places.length] - p + coast.length) % coast.length);
      assert.ok(gaps.every(gap => gap === 3 || gap === 4), `${where}: ${gaps}`);
      assert.ok(wrecks.length >= 2 && wrecks.length <= 5, where);
    }
  }
});

test('19 tiles have four ports for anything and one for each resource, and larger islands share them out evenly', () => {
  for (const tiles of [19, 37, 61, 91]) {
    for (let seed = 1; seed <= 20; seed++) {
      const { ports } = island(tiles, seed), n = Object.fromEntries(KINDS.map(k => [k, count(ports, p => p.kind === k)]));
      const own = RES.map(r => n[r]);
      assert.ok(Math.max(...own) - Math.min(...own) <= 1 && Math.min(...own) >= 1, JSON.stringify(n));
      if (tiles === 19) assert.deepEqual([n.any, ...own], [4, 1, 1, 1, 1, 1]);
    }
  }
});

test('a port for one resource seldom lies at good tiles of that resource', () => {
  let rich = 0, all = 0;
  for (const tiles of [19, 37, 61, 91]) {
    const topo = B.topoFor(tiles);
    for (let seed = 1; seed <= 40; seed++) {
      const board = island(tiles, seed);
      for (const { edge, kind } of board.ports.filter(p => p.kind !== 'any')) {
        const { a, b } = topo.edges[edge], around = [...new Set([...topo.vertices[a].hexes, ...topo.vertices[b].hexes])];
        all++;
        if (around.some(h => board.tiles[h].terrain === kind && B.pips(board.tiles[h].token) >= 4)) rich++;
      }
    }
  }
  assert.ok(rich / all < .06, `${rich} of ${all}`);      // by chance it would be one of six
});

test('a seed always gives the same ports, other seeds give others, and wrecks change nothing about them', () => {
  const at = ({ ports }) => ports.map(p => p.edge + p.kind).join();
  assert.deepEqual(island(37, 5), island(37, 5));
  assert.ok(new Set([...Array(30)].map((_, seed) => at(island(19, seed)))).size >= 29);
  const without = island(37, 5, { wrecks: false });
  assert.deepEqual(without.wrecks, []);
  assert.equal(at(without), at(island(37, 5)));
  const charted = seed => B.generate(house({ board: 'charted', wrecks: true }), seed);
  assert.deepEqual(charted(1), charted(2));
  assert.equal(charted(1).ports.length, 9);
});

/* ---- Who may use a port, and at which rate ------------------------------------------------------- */

test('each kind of port gives its rate to whoever has an outpost or a haven at one of its two corners', () => {
  for (const kind of KINDS) {
    for (const end of [0, 1]) for (const type of ['outpost', 'haven']) {
      const edge = shore[4], s = scene({ ports: [{ edge, kind }] });
      assert.deepEqual(RES.map(r => S.marketRate(s, 0, r)), [4, 4, 4, 4, 4]);
      s.buildings[ends(edge)[end]] = { player: 0, type };
      assert.deepEqual(RES.map(r => S.marketRate(s, 0, r)), RES.map(r => (kind === 'any' ? 3 : r === kind ? 2 : 4)), kind);
      assert.deepEqual(RES.map(r => S.marketRate(s, 1, r)), [4, 4, 4, 4, 4], 'a rival has nothing of it');
      assert.deepEqual([S.portsOf(s, 0), S.portsOf(s, 1)], [[0], []]);
      assert.equal(S.marketRate(s, 0), kind === 'any' ? 3 : 4, 'what it wants of any kind');
    }
  }
});

test('roads alone, and buildings one corner further, do not open a port', () => {
  const edge = shore[4], s = scene({ ports: [{ edge, kind: 'any' }] });
  s.roads[edge] = 0;
  for (const v of ends(edge)) for (const next of B.topo.vertices[v].adj) if (!ends(edge).includes(next)) s.buildings[next] = { player: 0, type: 'haven' };
  assert.deepEqual(S.portsOf(s, 0), []);
  assert.equal(S.marketRate(s, 0, 'ore'), 4);
});

test('a trade at every rate moves exactly those cards, and says where it was', () => {
  for (const kind of KINDS) {
    for (const res of RES) {
      const edge = shore[4], s = scene({ ports: [{ edge, kind }] }), get = RES.find(r => r !== res);
      const rate = kind === 'any' ? 3 : kind === res ? 2 : 4, at = rate === 4 ? 'market' : kind === 'any' ? 'trading port' : `${kind} port`;
      s.buildings[ends(edge)[0]] = { player: 0, type: 'outpost' };
      give(s, 0, { [res]: rate - 1 });
      no(s, new RegExp(`wants ${rate} ${res}`), { type: 'marketTrade', give: res, get });
      give(s, 0, { [res]: 1 });
      const events = ok(s, { type: 'marketTrade', give: res, get });
      assert.deepEqual(events.find(e => e.type === 'trade'), { type: 'trade', player: 0, ...(rate < 4 ? { port: 0 } : {}) });
      assert.deepEqual([s.players[0].hand[res], s.players[0].hand[get], s.players[0].links], [0, 1, 1]);
      assert.match(s.log.at(-1).text, new RegExp(`^You traded ${rate} ${res} for 1 ${get} at the ${at}\\.$`));
    }
  }
});

test('of several ports, trade links and Market Day the best rate counts', () => {
  const [one, two] = [shore[4], shore[12]], s = scene({ ports: [{ edge: one, kind: 'any' }, { edge: two, kind: 'ore' }] });
  s.buildings[ends(two)[0]] = { player: 0, type: 'outpost' };
  assert.deepEqual([S.marketRate(s, 0, 'ore'), S.marketRate(s, 0, 'clay'), S.marketRate(s, 0)], [2, 4, 4]);
  s.players[0].links = 3;
  assert.deepEqual([S.marketRate(s, 0, 'ore'), S.marketRate(s, 0, 'clay'), S.marketRate(s, 0)], [2, 3, 3]);
  s.players[0].links = 0;
  s.buildings[ends(one)[0]] = { player: 0, type: 'outpost' };
  assert.deepEqual([S.marketRate(s, 0, 'ore'), S.marketRate(s, 0, 'clay'), S.marketRate(s, 0)], [2, 3, 3]);
  s.marketDay = true;
  assert.deepEqual([S.marketRate(s, 0, 'ore'), S.marketRate(s, 0, 'clay'), S.marketRate(s, 0)], [2, 2, 2]);
});

test('an outpost that is built during the game opens the port at once', () => {
  const edge = shore[4], [corner] = ends(edge), s = scene({ ports: [{ edge, kind: 'timber' }] });
  s.roads[B.topo.vertices[corner].edges.find(e => e !== edge)] = 0;
  give(s, 0, { timber: 3, clay: 1, grain: 1, sheep: 1 });
  no(s, /wants 4/, { type: 'marketTrade', give: 'timber', get: 'ore' });
  ok(s, { type: 'buildOutpost', vertex: corner });
  ok(s, { type: 'marketTrade', give: 'timber', get: 'ore' });
});

/* ---- Shipwrecks ------------------------------------------------------------------------------------- */

test('a road or a building at one of its corners reaches a wreck, for several players at once', () => {
  const edge = shore[4], [a, b] = ends(edge), s = scene({ wrecks: [wreck(edge, 'ore', 2, 'clay', 1)] });
  assert.deepEqual(s.players.map(p => S.wrecksOf(s, p.id)), [[], [], []]);
  s.buildings[a] = { player: 1, type: 'outpost' };
  s.roads[B.topo.vertices[b].edges.find(e => e !== edge)] = 2;
  assert.deepEqual(s.players.map(p => S.wrecksOf(s, p.id)), [[], [0], [0]]);
});

/* Player 0 and player 1 both reach this one. */
function wrecked(more) {
  const edge = shore[4], [a, b] = ends(edge), s = scene({ wrecks: [wreck(edge, 'ore', 3, 'clay', 2), wreck(shore[12], 'ore', 1, 'clay', 1)], ...more });
  s.buildings[a] = { player: 0, type: 'outpost' };
  s.roads[B.topo.vertices[b].edges.find(e => e !== edge)] = 1;
  return s;
}

test('a wreck gives what it says, once per player and round, and counts as a market trade', () => {
  const s = wrecked();
  give(s, 0, { ore: 7 });
  const events = ok(s, { type: 'wreckTrade', wreck: 0 });
  assert.deepEqual(events, [{ type: 'trade', player: 0, wreck: 0 }]);
  assert.deepEqual([s.players[0].hand.ore, s.players[0].hand.clay, s.players[0].links, s.players[0].stats.trades], [4, 2, 1, 1]);
  assert.equal(s.log.at(-1).text, 'You traded 3 ore for 2 clay at a shipwreck.');
  no(s, /in this round/, { type: 'wreckTrade', wreck: 0 });
  ok(s, { type: 'marketTrade', give: 'ore', get: 'grain' });
  assert.equal(s.players[0].links, 1, 'no second link from the market in one turn');
  give(s, 1, { ore: 3 });
  ok(s, { type: 'endTurn' });
  s.phase = 'main';
  ok(s, { type: 'wreckTrade', wreck: 0, player: 1 });
  assert.deepEqual(s.wrecks[0].done, [0, 1]);
});

test('a wreck refuses whoever may not trade there, and everything that is no wreck', () => {
  const s = wrecked();
  no(s, /1 more ore|3 more ore/, { type: 'wreckTrade', wreck: 0 });
  give(s, 0, { ore: 3 });
  no(s, /corners/, { type: 'wreckTrade', wreck: 1 });
  no(s, /not your turn/, { type: 'wreckTrade', wreck: 0, player: 1 });
  for (const junk of [undefined, null, -1, 2, .5, NaN, '0', [0], {}, 'length', '__proto__', true]) no(s, /no such/, { type: 'wreckTrade', wreck: junk });
  // What an action says about the offer does not matter.
  const t = JSON.parse(JSON.stringify(s));
  ok(t, { type: 'wreckTrade', wreck: 0, give: { res: 'ore', n: 0 }, get: { res: 'sheep', n: 19 } });
  assert.deepEqual([t.players[0].hand.ore, t.players[0].hand.clay, t.players[0].hand.sheep], [0, 2, 0]);
  s.supply.clay = 1;
  no(s, /not enough clay/, { type: 'wreckTrade', wreck: 0 });
  s.supply.clay = 19;
  s.phase = 'roll';
  no(s, /Roll/, { type: 'wreckTrade', wreck: 0 });
  Object.assign(s, { phase: 'main', proposal: { from: 0, to: [1], give: { ore: 1 }, get: { clay: 1 }, replies: {} } });
  no(s, /open trade offer/, { type: 'wreckTrade', wreck: 0 });
});

test('every round brings new offers, and only the secret dice know them', () => {
  const s = wrecked(), offers = () => JSON.stringify(s.wrecks.map(w => [w.give, w.get])), seen = new Set(), before = offers();
  for (let turn = 0; turn < 90; turn++) {
    const was = offers(), round = (s.current + 1) % 3 === 0;
    s.wrecks[0].done = [1];
    ok(s, { type: 'endTurn', player: s.current });
    s.phase = 'main';
    if (round) seen.add(offers()); else assert.equal(offers(), was, 'within a round nothing changes');
    assert.deepEqual(s.wrecks[0].done, round ? [] : [1]);
  }
  assert.ok(seen.size > 25 && !seen.has(before));
  assert.deepEqual(s.wrecks.map(w => w.edge), [shore[4], shore[12]], 'the wrecks stay where they are');
  const one = scene({ wrecks: wrecked().wrecks, current: 2 }), other = JSON.parse(JSON.stringify(one));
  other.rng.seed++;
  ok(one, { type: 'endTurn', player: 2 });
  ok(other, { type: 'endTurn', player: 2 });
  assert.notDeepEqual(one.wrecks, other.wrecks);
  const none = scene({ current: 2 }), { seed } = none.rng;
  ok(none, { type: 'endTurn', player: 2 });
  assert.equal(none.rng.seed, seed, 'a game without wrecks has the same dice as ever');
});

test('no offer creates cards, all are between fair and tempting, and every resource comes up', () => {
  const rng = { seed: 3 }, rates = new Set(), wanted = new Set(), given = new Set();
  let wrecks = [0, 1, 2, 3, 4].map(edge => ({ edge }));
  for (let i = 0; i < 400; i++) {
    wrecks = IT.Ports.tide(wrecks, rng);
    for (const { give, get, done } of wrecks) {
      assert.ok(give.res !== get.res && give.n >= get.n && get.n >= 1 && get.n <= 2 && give.n <= 3 * get.n, JSON.stringify([give, get]));
      assert.deepEqual(done, []);
      rates.add(give.n / get.n);
      wanted.add(give.res);
      given.add(get.res);
    }
    assert.equal(new Set(wrecks.map(w => w.give.res)).size, 5, 'each wants something else');
  }
  assert.deepEqual([...rates].sort(), [1, 1.5, 2, 3]);
  assert.deepEqual([wanted.size, given.size], [5, 5]);
});

/* ---- Whole games, other browsers and saves ------------------------------------------------------------- */

test('computer players settle at ports and trade there by the rules, on every size of island', () => {
  let atPorts = 0, settled = 0;
  for (const [players, map] of [[2, 'small'], [4, 'standard'], [5, 'large'], [7, 'massive']]) for (let seed = 1; seed <= 3; seed++) {
    const { state } = playGame(load(), { players, seed, maxTurns: 120, settings: { map, wrecks: true }, onMove(s, action, events) {
      for (const e of events) if (e.type === 'trade' && e.port !== undefined) {
        atPorts++;
        assert.ok(S.portsOf(s, e.player).includes(e.port));
      }
    } });
    settled += state.players.reduce((n, p) => n + S.portsOf(state, p.id).length, 0);
  }
  assert.ok(settled > 3, `${settled} ports in use`);
  assert.ok(atPorts > 3, `${atPorts} trades`);
});

test('another browser sees the same ports and offers, and refuses and allows the same', () => {
  const seats = ['Ayla', 'Ben', 'Cleo'].map(name => ({ name, human: true })), s = wrecked({ seats });
  give(s, 0, { ore: 3 });
  give(s, 1, { ore: 3 });
  for (let i = 0; i < 2; i++) {
    for (const { id } of s.players) {
      const view = S.viewFor(s, id);
      assert.deepEqual([view.ports, view.wrecks], [s.ports, s.wrecks]);
      assert.equal(view.rng.seed, 0);
      assert.deepEqual(S.wrecksOf(view, id), S.wrecksOf(s, id));
      for (const wreck of [0, 1]) assert.equal(R.validate(view, { type: 'wreckTrade', player: id, wreck }), R.validate(s, { type: 'wreckTrade', player: id, wreck }));
    }
    ok(s, { type: 'wreckTrade', wreck: 0, player: i });
    assert.equal(S.viewFor(s, 2).log.at(-1).text, `${['Ayla', 'Ben'][i]} traded 3 ore for 2 clay at a shipwreck.`);
    ok(s, { type: 'endTurn', player: i });
    s.phase = 'main';
  }
});

test('a game from elsewhere must have proper ports and wrecks', () => {
  const s = S.create(house({ wrecks: true, players: 3 }), 5, 5), sound = change => { const t = JSON.parse(JSON.stringify(s)); change(t); return IT.Ports.sound(t); };
  assert.ok(sound(() => {}));
  assert.ok(sound(t => { t.ports = []; t.wrecks = []; }), 'an old game has none');
  const inland = B.topo.edges.find(e => e.hexes.length === 2).id;
  for (const change of [t => { delete t.ports; }, t => { t.wrecks = {}; }, t => { t.ports[0] = null; }, t => { t.ports[0].edge = 999; }, t => { t.ports[0].edge = inland; },
    t => { t.ports[0].kind = '<img>'; }, t => { t.ports[0].kind = 'constructor'; }, t => { t.wrecks[0].give.res = 'gold'; }, t => { t.wrecks[0].give.n = '<b>'; }, t => { t.wrecks[0].get = null; },
    t => { t.wrecks[0].get.n = 1e9; }, t => { t.wrecks[0].done = [7]; }, t => { delete t.wrecks[0].done; }]) assert.equal(sound(change), false, String(change));
});
