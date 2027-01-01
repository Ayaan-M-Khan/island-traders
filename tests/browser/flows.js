/* flows.js: everything a player does, tried in a real browser on the real page.
 *
 *   node --test tests/browser/flows.js              all of it, in about a quarter of a minute
 *   SEED=7 node --test tests/browser/flows.js       with another whole game in flow 11
 *
 * It needs Playwright with Chromium. Without them every test is skipped, and says so.
 *
 * The move under test is always made with the buttons, the map, the dialogs or the keyboard. Only the
 * situation before it may be staged. g.state() reads the state of the game and insists that the screen
 * shows the same, so whatever is asserted about the state has been seen on the screen as well.
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { seeded } = require('../load.js');
const { IT, launch, open, points } = require('./page.js');

const { State: S, Rules: R, RESOURCES: RES, Board: { topo } } = IT;
const SEED = Number(process.env.SEED) || 6;        // a short game in which I make almost every kind of move
const browser = launch(), problems = [];

/* One flow is one test, in a window of its own. Whatever it is about, the console has to stay empty. */
function flow(name, options, play) {
  it(name, { timeout: 60000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    try { await play(g); } finally { problems.push(...g.problems); await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}

/* ---- Setting a scene ------------------------------------------------------------------------- */

const path = (a, b) => topo.edges.find(e => e.a === Math.min(a, b) && e.b === Math.max(a, b)).id;
const hand = (s, id) => Object.fromEntries(RES.filter(r => s.players[id].hand[r]).map(r => [r, s.players[id].hand[r]]));
const sizes = s => s.players.map(S.handSize);
const total = list => list.reduce((n, m) => n + m, 0);
const myTurn = s => s.current === 0 && s.phase === 'roll';
/* Everybody else has answered, and the game waits for me alone. */
const mine = s => String(S.waitingOn(s)) === '0';

/* Give out cards. The rest of the 19 of each kind stays in the supply. */
function deal(s, hands) {
  s.players.forEach((p, id) => { p.hand = { ...S.emptyHand(), ...hands[id] }; });
  for (const r of RES) s.supply[r] = 19 - s.players.reduce((n, p) => n + p.hand[r], 0);
}

/* The middle of a game on the charted island, always the same: two outposts and two roads each, my
 * turn, and only the cards that are handed out here. Places have the numbers of IT.Board.topo. */
const HOMES = [[18, 43], [2, 32], [12, 38], [25, 36]];
const PATHS = [[[18, 9], [43, 44]], [[2, 3], [32, 41]], [[12, 22], [38, 39]], [[25, 26], [36, 37]]];
function scene(hands = [], { players = 4, ...more } = {}) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, board: 'charted', players, offers: false }, 1, 1);
  for (let player = 0; player < players; player++) {
    for (const v of HOMES[player]) s.buildings[v] = { player, type: 'outpost' };
    for (const ends of PATHS[player]) s.roads[path(...ends)] = player;
  }
  deal(s, hands);
  return Object.assign(s, { phase: 'main', turn: 9, dice: [3, 5] }, more);
}

/* ---- The rules of the map, once more ------------------------------------------------------------ */

/* Worked out here from the pieces alone, so that the game is not its own judge. */
const clear = (s, v) => [v.id, ...v.adj].every(near => !s.buildings[near]);
const onMyRoad = (s, v) => v.edges.some(e => s.roads[e] === 0);
const linked = (s, v) => (s.buildings[v] ? s.buildings[v].player === 0 : onMyRoad(s, topo.vertices[v]));
const where = (places, legal) => places.filter(legal).map(place => place.id);
const LEGAL = {
  landing: s => where(topo.vertices, v => clear(s, v)),
  firstRoad: s => where(topo.edges, e => [e.a, e.b].includes(s.setup.vertex)),
  road: s => where(topo.edges, e => s.roads[e.id] === undefined && (linked(s, e.a) || linked(s, e.b))),
  outpost: s => where(topo.vertices, v => clear(s, v) && onMyRoad(s, v)),
  haven: s => where(topo.vertices, ({ id }) => (s.buildings[id] || {}).type === 'outpost' && s.buildings[id].player === 0),
  raider: s => where(topo.hexes, h => h.id !== s.raider)
};

/* The map offers every legal place and no other, and clicking on the others does nothing. */
async function onlyLegal(g, what) {
  const before = await g.state(), legal = LEGAL[what](before);
  const kind = { road: 'edge', firstRoad: 'edge', raider: 'hex' }[what] || 'vertex';
  assert.deepEqual(await g.offered(), legal);
  for (const { id } of { vertex: topo.vertices, edge: topo.edges, hex: topo.hexes }[kind]) {
    if (!legal.includes(id)) await g.place(kind, id);
  }
  assert.deepEqual(await g.state(), before);
  assert.deepEqual(await g.offered(), legal);
  return legal;
}

/* ---- Making a move ---------------------------------------------------------------------------- */

/* A trade leaves its dialog open for the next one, unless it has won the game. */
const leaveTrade = async g => { if (await g.title() === 'Trade') await g.press('close'); };

/* Every move there is, made the way a person makes it. */
const MOVES = {
  setupOutpost: (g, m) => g.place('vertex', m.vertex),
  setupRoad: (g, m) => g.place('edge', m.edge),
  roll: g => g.key('r'),
  async discard(g, m) { await g.count('cards', m.cards); await g.press('discard'); },
  moveRaider: (g, m) => g.place('hex', m.hex),
  steal: (g, m) => g.press('rob:' + m.target),
  async buildRoad(g, m, s) { if (!s.freeRoads) await g.press('road'); await g.place('edge', m.edge); },
  async buildOutpost(g, m) { await g.press('outpost'); await g.place('vertex', m.vertex); },
  async buildHaven(g, m) { await g.press('haven'); await g.place('vertex', m.vertex); },
  buyCard: g => g.press('card'),
  async playCard(g, m) {
    await g.press('play:' + m.card);
    if (m.card !== 'surge') return;
    for (const r of m.take) await g.count('cards', { [r]: 1 });
    await g.press('surge');
  },
  async marketTrade(g, m) {
    await g.press('trade');
    await g.pick('give', m.give);
    await g.pick('take', m.get);
    await g.press('market');
    await leaveTrade(g);
  },
  async proposeTrade(g, m) {
    await g.press('trade');
    await g.count('give', m.give);
    await g.count('get', m.get);
    await g.press('ask');
  },
  replyTrade: (g, m) => g.press(m.accept ? 'accept' : 'decline'),
  async closeTrade(g, m) { await g.press('with:' + m.with); await leaveTrade(g); },
  async cancelTrade(g) { await g.press('back'); await leaveTrade(g); },
  endTurn: g => g.key('e')
};

/* The final scores, a row for each player: name, outposts, havens, road, network, caches and total. */
async function scores(g) {
  const cells = await g.texts('.score-table tbody :is(th, td)'), rows = [];
  while (cells.length) rows.push(cells.splice(0, 7));
  return rows;
}

/* ---- The flows ------------------------------------------------------------------------------------- */

describe('Island Traders in a browser', { concurrency: 4 }, () => {
  flow('1. a new game asks first, a restart keeps the island, and the settings count', { settings: null }, async g => {
    // A first visit: the usual settings, and everything still to come.
    const first = await g.state();
    assert.deepEqual([first.phase, first.players.length, first.settings], ['setup', 4, IT.DEFAULT_SETTINGS]);
    assert.equal(await g.text('#prompt-title'), 'Place your first outpost');
    assert.equal((await g.offered()).length, 54);

    await g.place('vertex', 18);
    const begun = await g.state();
    await g.press('new');
    assert.equal(await g.title(), 'Start a new game?');
    await g.press('close');                                     // Keep This Game
    assert.equal(await g.title(), null);
    assert.deepEqual(await g.state(), begun);
    await g.press('new');
    await g.press('start');
    const second = await g.state();
    assert.notDeepEqual(second.tiles, first.tiles);
    assert.deepEqual([second.buildings, second.phase, await g.title()], [{}, 'setup', null]);

    await g.place('vertex', 18);
    await g.press('restart');
    assert.equal(await g.title(), 'Restart this game?');
    await g.press('restart');
    const again = await g.state();
    assert.deepEqual([again.tiles, again.buildings, again.phase], [second.tiles, {}, 'setup']);
    assert.notDeepEqual(again.deck, second.deck, 'with fresh cards');
    assert.notEqual(again.rng.seed, second.rng.seed, 'and fresh dice');

    // Players, island and opening wait for the next game. Difficulty and the rest count at once.
    await g.place('vertex', 18);
    await g.press('settings');
    const wishes = { board: 'charted', opening: 'quick', difficulty: 'hard', pace: 'fast' };
    for (const name in wishes) await g.pick(name, wishes[name]);
    await g.pick('offers');
    const { settings } = await g.state();
    assert.deepEqual(settings, { ...IT.DEFAULT_SETTINGS, difficulty: 'hard', pace: 'fast', offers: false });
    for (const players of [2, 3, 4]) {
      await g.pick('players', players);
      await g.press('new');
      assert.match(await g.text('#confirmNew-text'), new RegExp(`The new one has ${players} players on the charted island`));
      await g.press('start');
      const s = await g.state();
      assert.deepEqual([s.players.length, s.phase, s.settings.difficulty], [players, 'roll', 'hard']);
      assert.deepEqual(s.tiles, IT.Board.generate('charted'));
      for (const p of s.players) assert.deepEqual(S.piecesLeft(s, p.id), { road: 13, outpost: 3, haven: 4 });
      await g.press('settings');
    }
  });

  flow('2. the dice roll once per turn', {}, async g => {
    await g.stage(scene([], { phase: 'roll', dice: null }));
    assert.equal(await g.text('.dash-turn p'), 'No rolls yet');
    const buttons = ['roll', 'end', 'road', 'outpost', 'haven', 'card', 'trade'];
    const states = () => Promise.all(buttons.map(g.why));
    // First with the mouse, then from the keyboard.
    for (const [dice, roll, end] of [
      [[3, 5], () => g.press('roll'), () => g.press('end')],
      [[6, 4], () => g.key('r'), () => g.key('e')]
    ]) {
      assert.deepEqual(await states(), [null, ...Array(6).fill('Roll the dice first.')]);
      await g.rig(...dice);
      await roll();
      const rolled = await g.state();                          // its dice are those on the screen
      assert.deepEqual([rolled.dice, rolled.phase], [dice, 'main']);
      assert.equal(await g.text('.dash-turn p'), 'You rolled ' + total(dice));
      assert.deepEqual((await states()).slice(0, 2), ['You have already rolled this turn.', null]);
      await g.poke('roll');
      await g.key('r');
      assert.deepEqual(await g.state(), rolled);
      assert.equal(await g.text('.toast.bad'), 'You have already rolled this turn.');
      await end();
      await g.until(myTurn);
    }
    // While a rival plays, nothing here works.
    await g.stage(s => { s.current = 1; });
    assert.deepEqual(await states(), Array(7).fill('It is Mako’s turn.'));
  });

  flow('3. every tile pays what it says: double to havens, nothing under the raider', {}, async g => {
    // Everyone has an outpost and a haven. First the raider is on the Barrens, then on a tile that would pay.
    const s = scene();
    for (const homes of HOMES) s.buildings[homes[1]].type = 'haven';
    await g.stage(s);
    const rolls = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(roll => [roll, 9]).concat([[4, 14], [6, 4], [8, 12]]);
    for (const [roll, raider] of rolls) {
      await g.stage(s => { deal(s, []); Object.assign(s, { phase: 'roll', raider }); });
      await g.rig(Math.ceil(roll / 2), Math.floor(roll / 2));
      const owed = await g.owed(roll);
      await g.press('roll');
      const paid = await g.state();
      assert.deepEqual(paid.players.map(p => p.hand), owed, `a ${roll} with the raider on ${raider}`);
      // The log starts with the roll and everyone's share, and little labels on the map add up to all of it.
      const lines = paid.players.filter(S.handSize).map(p => `${p.name} received ${R.help.listCards(owed[p.id])}.`);
      const told = [`You rolled ${roll}.`, ...(lines.length ? lines : ['No one collected anything.'])];
      assert.deepEqual((await g.texts('#log-list li')).slice(0, told.length), told);
      assert.equal(total((await g.texts('.gain')).map(Number)), total(sizes(paid)));
    }
  });

  flow('4. roads and outposts go only where the rules allow, for their price', {
    settings: { board: 'charted', players: 3 }
  }, async g => {
    // The landing: an open corner, then a path beside it. The second outpost brings in its first cards.
    for (const round of ['first', 'second']) {
      assert.equal(await g.text('#prompt-title'), `Place your ${round} outpost`);
      const corner = (await onlyLegal(g, 'landing'))[18];
      await g.place('vertex', corner);
      const [edge] = await onlyLegal(g, 'firstRoad');
      await g.place('edge', edge);
      const s = await g.state();
      assert.deepEqual([s.buildings[corner], s.roads[edge]], [{ player: 0, type: 'outpost' }, 0]);
      const around = topo.vertices[corner].hexes.map(h => s.tiles[h].terrain).filter(t => t !== 'barrens');
      assert.deepEqual(RES.flatMap(r => Array(s.players[0].hand[r]).fill(r)).sort(), round === 'first' ? [] : around.sort());
      await g.until(s => IT.State.waitingOn(s).includes(0));
    }
    assert.ok(myTurn(await g.state()), 'everyone is ashore');

    // Without cards the buttons are greyed out, say what is missing, and lead nowhere.
    await g.stage(scene());
    assert.equal(await g.why('outpost'), 'You need 1 more timber, 1 more grain, 1 more clay and 1 more fiber.');
    await g.hover('road');
    assert.equal(await g.text('#float-tip b'), 'You need 1 more timber and 1 more clay.');
    await g.poke('road');
    assert.equal(await g.text('.toast.bad'), 'You need 1 more timber and 1 more clay.');
    assert.deepEqual(await g.offered(), []);

    // My road runs from 18 over 9 to Mako's outpost on 2, where it has to stop.
    await g.stage(s => { s.roads[path(9, 2)] = 0; deal(s, [{ timber: 2, clay: 2, grain: 1, fiber: 1 }]); });
    assert.equal(await g.why('outpost'), 'None of your roads reach an open corner. Extend a road first.');
    await g.press('road');
    assert.equal(await g.text('[data-do=road] .build-name'), 'Cancel');
    await onlyLegal(g, 'road');
    await g.key('Escape');
    assert.deepEqual(await g.offered(), []);
    await g.key('1');
    await g.place('edge', path(9, 8));
    let s = await g.state();
    assert.equal(s.roads[path(9, 8)], 0);
    assert.deepEqual([hand(s, 0), s.supply.timber, s.supply.clay], [{ timber: 1, grain: 1, clay: 1, fiber: 1 }, 18, 18]);
    assert.equal(await g.text('[data-do=road] .bay'), '11 left');
    assert.deepEqual(await g.offered(), [], 'one road for one press');

    await g.press('outpost');
    assert.deepEqual(await onlyLegal(g, 'outpost'), [8]);
    await g.place('vertex', 8);
    s = await g.state();
    assert.deepEqual([s.buildings[8], hand(s, 0)], [{ player: 0, type: 'outpost' }, {}]);
    assert.deepEqual([await g.text('.vp'), await g.text('[data-do=outpost] .bay')], ['3 / 10 points', '2 left']);
  });

  flow('5. an outpost becomes a haven, which pays double', {}, async g => {
    await g.stage(scene([{ ore: 3, grain: 1 }]));
    assert.equal(await g.why('haven'), 'You need 1 more grain.');
    await g.stage(s => deal(s, [{ ore: 3, grain: 2 }]));
    await g.press('haven');
    assert.deepEqual(await onlyLegal(g, 'haven'), [18, 43]);
    await g.place('vertex', 43);
    let s = await g.state();
    assert.deepEqual([s.buildings[43], hand(s, 0)], [{ player: 0, type: 'haven' }, {}]);
    assert.deepEqual([s.supply.ore, s.supply.grain], [19, 19]);
    assert.equal(await g.text('.vp'), '3 / 10 points');
    assert.deepEqual([await g.text('[data-do=haven] .bay'), await g.text('[data-do=outpost] .bay')], ['3 left', '4 left']);

    // A 4 pays the haven 2 grain and the outpost 1 fiber.
    await g.stage(s => { s.phase = 'roll'; });
    await g.rig(1, 3);
    await g.press('roll');
    assert.deepEqual(hand(await g.state(), 0), { grain: 2, fiber: 1 });

    // The other outpost, from the keyboard. Then nothing is left to upgrade.
    await g.stage(s => deal(s, [{ ore: 6, grain: 4 }]));
    await g.key('3');
    await g.key('Enter');
    s = await g.state();
    assert.deepEqual([s.buildings[18].type, hand(s, 0)], ['haven', { ore: 3, grain: 2 }]);
    assert.equal(await g.why('haven'), 'You have no outpost to upgrade.');
  });

  flow('6. cards change hands at the market and with rivals, whoever asks', {}, async g => {
    // The market: four of a kind for one, or three for those with three trade links.
    await g.stage(scene([{ timber: 4, fiber: 3 }]));
    await g.press('trade');
    await g.pick('give', 'timber');
    await g.pick('take', 'ore');
    assert.equal(await g.text('[data-do=market]'), 'Trade 4 timber for 1 ore');
    await g.press('market');
    let s = await g.state();
    assert.deepEqual([hand(s, 0), s.supply.timber, s.supply.ore, s.players[0].links], [{ ore: 1, fiber: 3 }, 19, 18, 1]);
    assert.equal(await g.text('.deal-note'), 'You took 1 ore and earned a trade link.');
    assert.ok(await g.why('market'), 'three fiber are not enough');
    await g.press('close');
    await g.stage(s => { s.players[0].links = 3; });
    assert.equal(await g.text('[data-do=trade] .cost'), 'Market rate 3 for 1');
    await g.press('trade');
    await g.pick('give', 'fiber');
    await g.pick('take', 'clay');
    await g.press('market');
    assert.deepEqual(hand(await g.state(), 0), { clay: 1, ore: 1 });
    await g.press('close');

    // An offer to all rivals. Only Tansy says yes.
    await g.stage(scene([{ timber: 3 }, { ore: 1 }, { ore: 2 }, { grain: 1 }]));
    await g.press('trade');
    await g.count('give', { timber: 2 });
    assert.ok(await g.why('ask'), 'an offer has two sides');
    await g.count('get', { ore: 1 });
    await g.agree(2);
    await g.press('ask');
    await g.until(s => IT.State.waitingOn(s)[0] === 0);
    assert.deepEqual(await g.texts('.answers li > :last-child'), ['No, thanks', 'Trade with Tansy', 'No, thanks']);
    await g.press('with:2');
    s = await g.state();
    assert.deepEqual([hand(s, 0), hand(s, 1), hand(s, 2)], [{ timber: 1, ore: 1 }, { ore: 1 }, { timber: 2, ore: 1 }]);
    assert.deepEqual(s.players.map(p => p.links), [1, 0, 1, 0]);

    // Another one, which nobody wants.
    await g.count('give', { timber: 1 });
    await g.count('get', { grain: 1 });
    await g.agree();
    await g.press('ask');
    await g.until(s => IT.State.waitingOn(s)[0] === 0);
    assert.equal(await g.text('.deal:last-child .deal-note'), 'Everyone said no. Offer more, or ask for something else.');
    await g.press('back');
    await g.press('close');
    s = await g.state();
    assert.deepEqual([hand(s, 0), s.proposal], [{ timber: 1, ore: 1 }, null]);

    // An offer from Mako: two grain for a fiber.
    for (const answer of ['accept', 'decline']) {
      await g.stage(scene([{ ore: 1, fiber: 1 }, { grain: 2 }], { players: 2, current: 1 }));
      await g.rival({ type: 'proposeTrade', player: 1, give: { grain: 2 }, get: { fiber: 1 }, to: [0] });
      assert.equal(await g.title(), 'Mako offers you a trade');
      assert.deepEqual(await g.texts('.hands td.changed'), ['2 (+2)', '0 (−1)']);
      await g.press(answer);
      await g.until(myTurn);
      s = await g.state();
      assert.deepEqual([hand(s, 0), s.players[0].links, s.players[1].links],
        answer === 'accept' ? [{ grain: 2, ore: 1 }, 1, 1] : [{ ore: 1, fiber: 1 }, 0, 0]);
    }
  });

  flow('7. each of the six cards waits a turn and then does what it says, one per turn', {}, async g => {
    /* Buy a card of this kind. It has to wait, so nothing happens until a round has gone by. */
    async function buy(card, ...hands) {
      const s = scene([{ grain: 1, ore: 1, fiber: 1 }, ...hands]);
      s.deck.push(...s.deck.splice(s.deck.indexOf(card), 1));
      await g.stage(s);
      await g.press('card');
      const bought = await g.state();
      assert.deepEqual([hand(bought, 0), bought.players[0].cards, bought.deck.length], [{}, [{ type: card, turn: 9 }], 26]);
      assert.equal(await g.text('.toast.good'), 'You drew ' + IT.CARDS[card].name);
      assert.equal(await g.why('play:' + card),
        card === 'cache' ? 'Keep this card. Its point already counts.' : 'You can play this card from your next turn.');
      await g.poke('play:' + card);
      assert.deepEqual(await g.state(), bought);
      await g.stage(s => { s.turn += 4; });
    }

    await buy('scout', { clay: 1 });
    await g.press('play:scout');
    await g.place('hex', 0);                                    // where only Mako lives
    let s = await g.state();
    assert.deepEqual([s.raider, s.phase, hand(s, 0), hand(s, 1)], [0, 'main', { clay: 1 }, {}]);

    await buy('builder');
    await g.press('play:builder');
    for (const [left, ends] of [['2 free roads', [9, 8]], ['1 free road', [8, 13]]]) {
      assert.equal(await g.text('#prompt-hint'), left + ' left. Pick a glowing path.');
      await g.place('edge', path(...ends));
    }
    s = await g.state();
    assert.deepEqual([S.piecesLeft(s, 0).road, hand(s, 0), await g.offered()], [11, {}, []]);

    await buy('surge');
    await g.press('play:surge');
    await g.count('cards', { clay: 1 });
    assert.ok(await g.why('surge'), 'two cards, not one');
    await g.count('cards', { ore: 1 });
    assert.equal(await g.text('[data-do=surge]'), 'Take 1 clay and 1 ore');
    await g.press('surge');
    assert.deepEqual(hand(await g.state(), 0), { clay: 1, ore: 1 });

    // Raider Guard: a 7 costs me nothing, and a raided tile still pays me.
    await buy('guard');
    await g.press('play:guard');
    await g.stage(s => { deal(s, [{ timber: 9 }]); s.phase = 'roll'; });
    await g.rig(3, 4);
    await g.press('roll');
    assert.equal(await g.title(), null);
    await g.place('hex', 5);
    await g.stage(s => { deal(s, []); s.phase = 'roll'; });
    await g.rig(1, 3);
    await g.press('roll');
    assert.deepEqual(hand(await g.state(), 0), { grain: 1, fiber: 1 });

    // Market Day: two for one, but not on my next turn any more.
    await buy('marketday');
    await g.press('play:marketday');
    await g.stage(s => deal(s, [{ timber: 2 }]));
    assert.equal(await g.text('[data-do=trade] .cost'), 'Market rate 2 for 1');
    await g.press('trade');
    await g.pick('take', 'ore');
    await g.press('market');
    await g.press('close');
    assert.deepEqual(hand(await g.state(), 0), { ore: 1 });
    await g.press('end');
    await g.until(myTurn);
    assert.equal(await g.text('[data-do=trade] .cost'), 'Market rate 4 for 1');

    // Hidden Cache: a point for its owner at once. What a rival has of them stays a secret.
    await buy('cache');
    assert.equal(await g.text('.vp'), '3 / 10 points');
    await g.stage(s => { s.players[1].cards.push({ type: 'cache', turn: 1 }); });
    assert.deepEqual((await g.texts('.plaque-points')).slice(0, 2), ['Points: 3', 'Points: 2']);

    // Two cards are ready, but one has to wait for the next turn.
    await g.stage(s => { s.players[0].cards = ['guard', 'marketday'].map(type => ({ type, turn: 1 })); });
    await g.press('play:guard');
    assert.equal(await g.why('play:marketday'), 'You can play one card per turn.');
    await g.press('end');
    await g.until(myTurn);
    await g.rig(3, 5);
    await g.press('roll');
    assert.equal(await g.why('play:marketday'), null);
  });

  flow('8. a seven halves large hands, and the raider moves, blocks and robs', {}, async g => {
    await g.stage(scene([{ timber: 4, grain: 3, ore: 2 }, { clay: 8 }, { fiber: 2 }, { fiber: 7 }], { phase: 'roll' }));
    await g.rig(3, 4);
    await g.press('roll');
    // Nine cards cost me four. There is no way round it.
    assert.equal(await g.title(), 'Hand in 4 cards');
    await g.key('Escape');
    await g.count('cards', { timber: 3 });
    assert.deepEqual([await g.text('.progress'), await g.why('discard')], ['3 of 4 chosen', 'greyed out']);
    await g.count('cards', { ore: 1 });
    await g.press('discard');
    await g.until(s => s.phase === 'raider');                   // Mako hands in four of his eight by himself
    let s = await g.state();
    assert.deepEqual([hand(s, 0), sizes(s)], [{ timber: 1, grain: 3, ore: 1 }, [5, 4, 2, 7]]);

    // To any tile but its own. Two rivals live around number 13, so I choose who is robbed.
    await onlyLegal(g, 'raider');
    await g.place('hex', 13);
    assert.equal(await g.title(), 'Choose who to rob');
    assert.deepEqual(await g.texts('.victims b'), ['Mako', 'Tansy']);
    await g.press('rob:2');
    s = await g.state();
    assert.deepEqual([s.raider, s.phase, hand(s, 0).fiber, sizes(s)], [13, 'main', 1, [6, 4, 1, 7]]);
    const tip = await g.page.evaluate(() => all('.map-tips > *')[13].dataset.tip);
    assert.equal(tip, 'The raider is here: this tile pays nothing');

    // Around 0 there is only Mako and around 4 Mako and me, so nobody has to ask. Around 17 there is nobody.
    for (const [hex, loot] of [[0, { clay: 1 }], [4, { clay: 1 }], [17, {}]]) {
      await g.stage(scene([{}, { clay: 2 }], { phase: 'raider', resumePhase: 'main' }));
      await g.place('hex', hex);
      s = await g.state();
      assert.deepEqual([s.raider, s.phase, hand(s, 0), await g.title()], [hex, 'main', loot, null]);
    }

    // A Scout before the dice: the raider moves, and then I roll as usual.
    await g.stage(scene([{}, { clay: 1 }], { phase: 'roll' }));
    await g.stage(s => { s.players[0].cards = [{ type: 'scout', turn: 1 }]; });
    await g.press('play:scout');
    assert.equal(await g.why('roll'), 'Move the raider first.');
    await g.place('hex', 0);
    s = await g.state();
    assert.deepEqual([s.raider, s.phase, hand(s, 0), await g.why('roll')], [0, 'roll', { clay: 1 }, null]);

    // A rival's seven costs me cards as well, and then the rival moves the raider without my help.
    await g.stage(scene([{ grain: 8 }], { players: 2, current: 1, phase: 'roll' }));
    await g.rig(3, 4);
    await g.go();
    await g.until(s => s.phase === 'discard');
    assert.match(await g.text('#discard-text'), /^Mako rolled a 7\. You hold 8 cards/);
    await g.count('cards', { grain: 4 });
    await g.press('discard');
    await g.until(myTurn);
    s = await g.state();
    assert.ok(s.raider !== 9 && S.handSize(s.players[0]) === 4 - s.players[0].stats.robbed);
  });

  flow('9. rivals take whole, legal turns in order, and a pause holds them', { speed: 0.1 }, async g => {
    // Write down every move that reaches the engine, and whose turn it is on the screen.
    await g.page.evaluate(() => {
      const { perform } = IT.Rules;
      window.moves = [];
      IT.Rules.perform = (s, move) => {
        moves.push({ ...move, pill: words(all('#turn-pill')[0]) });
        return perform(s, move);
      };
    });
    for (const [difficulty, stop, go] of [['easy', 'pause', 'pause'], ['normal', 'rules', 'close'], ['hard']]) {
      const s = scene([{}, { timber: 2, clay: 2, grain: 2 }, { ore: 3, grain: 2, fiber: 1 }, { timber: 5, ore: 1 }]);
      s.settings.difficulty = difficulty;
      await g.stage(s);
      await g.press('end');
      if (stop) {                                               // nothing moves during a pause, or while I read
        await g.press(stop);
        const before = await g.state();
        if (stop === 'pause') assert.equal(await g.text('#prompt-title'), 'Game paused');
        await g.page.waitForTimeout(300);                       // longer than any rival thinks
        assert.deepEqual(await g.state(), before);
        await g.press(go);
      }
      await g.until(myTurn);
      // Played again by the engine, the same moves are all legal and lead to the same game.
      const moves = await g.page.evaluate(() => moves.splice(0));
      for (const move of moves) assert.equal(R.perform(s, move).error, null);
      assert.deepEqual(await g.state(), JSON.parse(JSON.stringify(s)));
      const who = type => moves.filter(m => m.type === type).map(m => m.player);
      assert.deepEqual([who('roll'), who('endTurn')], [[1, 2, 3], [0, 1, 2, 3]]);
      assert.deepEqual([...new Set(moves.map(m => m.pill))],
        ['Your turn', 'Mako’s turn', 'Tansy’s turn', 'Sable’s turn'].map(turn => turn + ', round 3'));
    }
    assert.equal(await g.page.evaluate(() => IT.AI.misfires), 0);
  });

  flow('10. the tenth point wins, for me and for a rival', {}, async g => {
    /* Nine points: three havens and three other things, and the cards for a fourth haven. */
    const nine = (id, outposts, more) => {
      const s = scene([], more);
      deal(s, s.players.map(p => (p.id === id ? { ore: 3, grain: 2 } : {})));
      for (const v of [...HOMES[id], 5]) s.buildings[v] = { player: id, type: 'haven' };
      for (const v of outposts) s.buildings[v] = { player: id, type: 'outpost' };
      return s;
    };
    await g.stage(nine(0, [10, 48, 53]));
    assert.equal(await g.text('.vp'), '9 / 10 points');
    await g.press('haven');
    await g.place('vertex', 10);
    let s = await g.state();
    assert.deepEqual([s.phase, s.winner], ['over', 0]);
    await g.page.waitForSelector('dialog.result');
    assert.equal(await g.title(), 'You win the island!');
    assert.equal(await g.text('#result-text'), '10 points in round 3, from 4 havens and 2 outposts.');
    assert.deepEqual(await scores(g), [['You', '2', '8', '0', '0', '0', '10'],
      ...['Mako', 'Tansy', 'Sable'].map(name => [name, '2', '0', '0', '0', '0', '2'])]);

    // Look at the board, where the game stands still, come back, go to the menu and start again.
    await g.press('close');
    assert.deepEqual([await g.title(), await g.text('#turn-pill')], [null, 'Game over']);
    assert.deepEqual(await g.state(), s);
    await g.press('result');
    await g.press('menu');
    assert.equal(await g.title(), 'Island Traders');
    await g.press('new');
    assert.deepEqual([(await g.state()).phase, await g.title()], ['setup', null]);

    // Mako needs the same haven, and nobody has to help him. One of his nine points is a secret until he has won.
    s = nine(1, [10, 48], { current: 1 });
    s.settings.difficulty = 'hard';
    s.players[1].cards = [{ type: 'cache', turn: 1 }];
    await g.stage(s);
    await g.go();
    await g.page.waitForSelector('dialog.result');
    assert.equal((await g.state()).winner, 1);
    assert.equal(await g.title(), 'Mako wins the island!');
    assert.deepEqual((await scores(g))[0], ['Mako', '1', '8', '0', '0', '1', '10']);
    await g.press('new');
    assert.equal((await g.state()).phase, 'setup');
  });

  flow('11. a whole game on a tablet, from the landing to the victory', {
    settings: { offers: true }, speed: 0, seed: SEED, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true
  }, async g => {
    IT.AI.random = seeded(IT, SEED);
    let s = await g.state();
    while (s.phase !== 'over') {
      if (mine(s)) {
        // A computer player gives the advice, my hands do the work, and the engine knows what should come of it.
        const move = IT.AI.next(s, 0);
        await MOVES[move.type](g, move, s);
        assert.equal(R.perform(s, move).error, null);
        if (mine(s)) assert.deepEqual(await g.state(), s, move.type);
      } else {
        await g.until(s => ['0', ''].includes(String(IT.State.waitingOn(s))));
      }
      s = await g.state();
    }
    // Whoever has ten points in the own turn has won. The table counts the same points as I do, and starts with the winner.
    await g.page.waitForSelector('dialog.result');
    const { name } = s.players[s.current], rows = (await scores(g)).map(row => [row[0], Number(row[6])]);
    assert.equal(await g.title(), name === 'You' ? 'You win the island!' : name + ' wins the island!');
    assert.deepEqual(Object.fromEntries(rows), Object.fromEntries(s.players.map(p => [p.name, points(s, p.id)])));
    assert.ok(rows[0][0] === name && rows[0][1] >= 10);
    assert.equal(await g.page.evaluate(() => IT.AI.misfires), 0);
  });
});

/* This one comes last, when the others have had their chance to complain. The rivals are very slow, so that
 * nothing changes between two looks. */
flow('12. nobody reported an error, and a reload resumes the game exactly', {
  settings: { board: 'charted' }, speed: 100
}, async g => {
  const seen = async () => [await g.state(), await g.read(), await g.offered()];
  const seven = async hands => { await g.stage(scene(hands, { phase: 'roll' })); await g.rig(3, 4); await g.press('roll'); };
  const moments = {
    landing: () => g.place('vertex', 18),
    discarding: () => seven([{ timber: 9 }]),
    raiding: () => seven([{}, { clay: 1 }, { ore: 1 }]),
    robbing: () => g.place('hex', 13),
    async building() {
      await g.stage(scene([{ timber: 1, clay: 1 }]));
      await MOVES.buildRoad(g, { edge: path(9, 8) }, {});
    },
    async offering() {
      await g.stage(scene([{ timber: 1 }, { ore: 1 }]));
      await MOVES.proposeTrade(g, { give: { timber: 1 }, get: { ore: 1 } });
    },
    async answering() {
      await g.stage(scene([{ ore: 1 }, { clay: 1 }], { players: 2, current: 1 }));
      await g.rival({ type: 'proposeTrade', player: 1, give: { clay: 1 }, get: { ore: 1 }, to: [0] });
    },
    waiting: () => g.press('decline')
  };
  for (const moment in moments) {
    await moments[moment]();
    const before = await seen();
    await g.page.reload();
    assert.deepEqual(await seen(), before, moment);
  }
  // Mako picks up where he was.
  await g.page.evaluate(() => { speed = 0.02; });
  await g.go();
  await g.until(myTurn);
  assert.deepEqual(problems, []);
});

after(async () => { const b = await browser; if (b.close) await b.close(); });
