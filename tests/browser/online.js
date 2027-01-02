/* online.js: people playing together, each of them in a browser window of their own.
 *
 *   node --test tests/browser/online.js            all of it, in about half a minute
 *   SEED=7 node --test tests/browser/online.js     with other dice and cards in the whole game
 *   PEER=/some/folder/node_modules/peer node --test tests/browser/online.js     the other way, see below
 *
 * It needs Playwright with Chromium. Without them every test is skipped, and says so.
 *
 * Everything between the windows is real. The messages run through server.js, people get lost by closing
 * or reloading their page, and questions are answered with the buttons of the dialogs. Only the situation
 * before that may be staged, in the game at the host.
 *
 * In most stories the host is a browser, as on a page without a server. The last ones are about rooms whose games run
 * in the server, where everybody is a guest. Those always go through the server, with PEER as well.
 *
 * Nothing here needs the internet: the public meeting point of net.js is blocked in every window, so what
 * is left is the relay of our own server. With PEER it is the other way round. Then there is no relay, and
 * the messages go straight from browser to browser, like on GitHub Pages. People meet at a PeerServer on
 * this computer, which comes from `npm install peer` in some folder outside of this one.
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create } = require('../../server.js');
const { IT, launch, missing, points, scene, HOMES, watched } = require('./page.js');
const { PATIENCE, together } = require('./engines.js');

const { State: S, RESOURCES: RES } = IT;
const SEED = Number(process.env.SEED) || 5;      // a short game
const SPEED = 0.05;                              // how much is left of every short wait in the pages
const NET = { beat: 400, quiet: 6000, away: 20000 };          // like in net.js, only quicker

/* Starts to listen on a port that is free, and returns its number. */
const listen = server => new Promise(done => server.listen(0, '127.0.0.1', () => done(server.address().port)));

const browser = launch(), server = create({ ...NET, joins: 1000, tables: false });
const address = listen(server).then(port => `http://127.0.0.1:${port}/`);

/* A server that runs the games. It keeps them in a folder, and can start again at the same port. */
async function startHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-')), home = { dir, server: null, url: '' };
  home.start = async () => {
    const { port = 0 } = home.url ? new URL(home.url) : {};
    for (let tries = 0; ; tries++) {
      home.server = create({ ...NET, joins: 1000, opens: 1000, misses: 1000, dir });
      try { await new Promise((done, fail) => home.server.once('error', fail).listen(port, '127.0.0.1', done)); break; } catch (e) { if (tries > 40) throw e; await new Promise(done => setTimeout(done, 100)); }
    }
    home.url = `http://127.0.0.1:${home.server.address().port}/`;
  };
  home.stop = () => new Promise(done => { home.server.close(() => setImmediate(done)); home.server.closeAllConnections(); });
  /* The game of a room as it is in the server. */
  home.at = code => home.server.rooms.get(code).table.IT;
  await home.start();
  return home;
}


/* The meeting point, or null when the relay is used. Without WebRTC there is only the relay. */
const broker = process.env.PEER && !missing('webrtc') ? meetingPoint(require(process.env.PEER)) : null;
async function meetingPoint({ PeerServer }) {
  const place = { host: '127.0.0.1', path: '/' };
  const open = await new Promise(done => PeerServer({ ...place, port: 0, expire_timeout: 600, cleanup_out_msgs: 200 }, done));
  return { ...place, port: open.address().port, secure: false, config: { iceServers: [] } };
}

after(async () => {
  const b = await browser;
  if (b.close) await b.close();
  server.close();
  server.closeAllConnections();
  if (broker) setImmediate(() => process.exit());                       // a PeerServer cannot be closed
});

/* ---- One window ---------------------------------------------------------------------------------- */

/* Runs before the game does, and again after a reload. */
function prepare({ speed, seed, net, fresh, broker }) {
  if (location.protocol === 'about:') return;     // somebody has left the page, and may be back
  // Most people have been here before, so the start menu stays shut.
  if (!fresh && !localStorage.getItem('island-traders-settings')) localStorage.setItem('island-traders-settings', '{"pace":"fast","sound":false}');
  const { setTimeout } = window;
  window.setTimeout = (run, ms, ...rest) => setTimeout(run, ms < 1600 ? ms * speed : ms, ...rest);
  Math.random = () => (seed = seed * 48271 % 2147483647) / 2147483647;

  window.wire = [];                              // every message from the host, just as it came
  window.said = [];                              // every note that popped up
  document.addEventListener('DOMContentLoaded', () => {
    if (location.protocol === 'about:') return;  // in Firefox the first page is an empty one under this address
    // Everything is where it belongs and can be clicked. Only the painting is saved: two thirds of the work.
    document.documentElement.style.opacity = 0;
    Object.assign(IT.Net.times, net);
    IT.Net.broker = broker;
    const { join } = IT.Net;
    IT.Net.join = on => {
      const line = join({ ...on, onMessage(data) { wire.push(JSON.stringify(data)); on.onMessage(data); } });
      return { ...line, async send(data) { await window.held; line.send(data); } };      // see hold()
    };
    new MutationObserver(all => all.forEach(({ addedNodes }) => addedNodes.forEach(note => said.push(note.textContent))))
      .observe(document.querySelector('#toasts'), { childList: true });
  }, { once: true });
}

/* What a person can do in their window, and see there. Whatever has to travel first is waited for. */
function hands(page) {
  const run = (fn, arg) => page.evaluate(fn, arg), until = (fn, arg) => page.waitForFunction(fn, arg, { polling: 25 });
  return {
    page, run, until,
    press: command => page.click(`${command.startsWith('room') || command.includes(':') ? 'dialog ' : ''}[data-do="${command}"]`),
    /* A move, as the page would make it after a click. It has to be allowed, as far as the page knows. */
    async move(action) {
      await until(() => !(IT.Room.info() || {}).pending);       // the host may still be busy with the last one
      const { ok, error } = await run(action => IT.game.act({ player: IT.game.seat, ...action }), action);
      assert.ok(ok, `${action.type}: ${error}`);
    },
    room: () => run(() => IT.Room.info()),
    state: () => run(() => IT.game.state),
    is: status => until(status => (IT.Room.info() || {}).status === status, status),
    /* The title of the dialog on top, or null for an open view of the island. */
    sees: title => until(title => {
      const top = [...document.querySelectorAll('dialog')].pop();
      return (top ? top.querySelector('h1, h2').textContent.trim() : null) === title;
    }, title),
    hears: text => until(text => said.includes(text), text),
    reads: text => until(text => [...document.querySelectorAll('#log-list li')].some(line => line.textContent === text), text),
    prompt: text => until(text => document.querySelector('#prompt-title').textContent === text, text),
    veil: text => until(text => document.querySelector('#veil h2')?.textContent === text, text)
  };
}

/* ---- One test ---------------------------------------------------------------------------------------- */

/* A story with a room of its own, and as many windows as it needs. Nothing may go wrong in any of them,
 * and the console has to stay empty unless `noise` is expected. */
function story(name, play, { noise = false, limit = 90000, table: served = false } = {}) {
  limit *= PATIENCE;
  it(name, { timeout: limit }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const windows = [], problems = [], home = served ? await startHome() : null;

    /* Somebody opens the page, for the first time in their life if they are `fresh`. With `like` it is one
     * more tab in the browser of that person. */
    async function visit(hash = '', { like, fresh, viewport = { width: 1280, height: 720 } } = {}) {
      const context = like ? like.page.context() : await b.newContext({ viewport, reducedMotion: 'reduce' });
      if (!like) {
        windows.push(context);
        const net = { ...NET, dial: 4000, knock: 1700, prove: 1700, open: 12000, search: 15000 };
        await context.addInitScript(prepare, { speed: SPEED, seed: SEED, fresh, net, broker: served ? null : await broker });
        if (broker && !served) await context.route('**/rooms/**', route => route.fulfill({ status: 404 }));
        else await context.routeWebSocket(/peerjs/, ws => ws.close());
      }
      const page = await context.newPage();
      page.setDefaultTimeout(limit / 3);
      // WebKit says this whenever a request breaks off, for instance because a page closes or hangs up. It is not an error
      // of the page, which goes on, but arrives as one.
      page.on('pageerror', e => { if (!/^Fetch API cannot load \S+\/rooms\/\S+ due to access control checks/.test(e.stack || e.message)) problems.push(e.stack); });
      // A refused code is an answer like any other, but Chromium reports it as a resource that is missing.
      // And it remarks on a WebSocket that is no longer wanted before it was open. That is how PeerJS hangs up when a
      // page closes, or has found the host at the relay, while the meeting point still has not answered.
      // Firefox recommends a public helper where a direct line has broken.
      const fine = /^$|^Fetch API cannot load \S+\/rooms\/\S+ due to access control checks|^Failed to load resource|WebSocket is closed before the connection is established|WebRTC: ICE failed, add a STUN server|was interrupted while the page was loading/;
      page.on('console', m => { if (!noise && ['error', 'warning'].includes(m.type()) && !fine.test(m.text())) problems.push(m.text()); });
      await page.goto(await (served ? home.url : address) + hash);
      return hands(page);
    }
    /* Somebody goes into a room that is there already. */
    async function enter(code, name, how) {
      const p = await visit('', how);
      await p.press('online');
      await p.run(([code, name]) => IT.Room.join(code, name), [code, name]);
      await p.until(() => ['lobby', 'playing', 'failed'].includes(IT.Room.info().status));
      return p;
    }
    /* A room with these people in it, in this order. The first one is the host. */
    async function meet(name, ...guests) {
      const host = await visit();
      await host.press('online');
      await host.run(name => { IT.Room.open(name); IT.Room.set('board', 'charted'); }, name);
      await host.is('lobby');
      const { code } = await host.room(), all = [host];
      for (const guest of guests) all.push(await enter(code, guest));
      return all;
    }
    /* The same, with a game on the table already. Bots have the free seats. */
    async function table(...names) {
      const all = await meet(...names);
      await all[0].press('room-start');
      await Promise.all(all.map(p => p.is('playing')));
      return all;
    }

    const note = text => t.diagnostic(text);
    try { await watched(name, () => windows.flatMap(w => w.pages()), () => play({ visit, enter, meet, table, note, home })); } finally {
      await Promise.all(windows.map(w => w.close()));
      if (home) { await home.stop(); fs.rmSync(home.dir, { recursive: true, force: true }); }
    }
    assert.deepEqual(problems, [], 'the console stays empty');
  });
}

/* ---- Setting a scene at the host ------------------------------------------------------------------------ */

const PEOPLE = ['Ayla', 'Ben', 'Cleo', 'Mako'].map((name, i) => ({ name, human: i < 3 }));
const all = n => Object.fromEntries(RES.map(r => [r, n]));
const TWO = [2, 2, 2, 2].map(all);                                    // two of each, for everybody

/* The middle of a game in which `current` is to move. See scene() in page.js. */
const middle = (current, more = {}, cards = TWO, seats = PEOPLE) => scene(cards, { seats, current, ...more });

/* Put it on the table at the host. It is still the same game, so the windows of the others just show it. */
const stage = (host, s) => host.run(s => {
  const { state } = IT.game;
  for (const key in state) delete state[key];
  Object.assign(state, s);
  IT.UI.update([]);
  IT.Room.share([], null);
  IT.game.carryOn();
}, s);

/* A seed with which the next roll is a seven. */
function seven() {
  for (let seed = 1; ; seed++) {
    const rng = { seed }, die = () => 1 + Math.floor(IT.Board.nextRandom(rng) * 6);
    if (die() + die() === 7) return { seed };
  }
}

const total = hand => RES.reduce((n, r) => n + hand[r], 0);
const text = p => p.run(() => JSON.stringify(IT.game.state));
const wire = p => p.run(() => wire.map(line => JSON.parse(line)));

/* ---- What may be known, and what has to be seen -------------------------------------------------------------- */

/* What gives something away in a message to the player in seat `me`. At a real table nobody sees the cards
 * of the others, which card comes next, or what was taken from whom, unless they were part of it. */
function leaks({ view, events }, me) {
  if (view.phase === 'over') return [];          // now everybody may see what everybody had
  const others = view.players.filter(p => p.id !== me);
  return Object.entries({
    hand: others.some(p => total(p.hand)),
    cards: others.some(p => p.cards.some(c => c.type !== 'hidden' || c.turn)),
    deck: view.deck.some(card => card !== null),
    seed: view.rng.seed,                         // the one of the island is no secret
    supply: Object.values(view.supply).some(n => n > 2),        // the exact number tells a lot in a game for two
    notes: view.log.some(line => 'alt' in line),
    stolen: events.some(e => e.type === 'steal' && e.player !== me && e.victim !== me && 'res' in e),
    bought: events.some(e => e.type === 'buyCard' && e.player !== me && 'card' in e)
  }).filter(([, found]) => found).map(([what]) => what);
}

/* What the player in seat `me` has to see, worked out from the real game at the host. */
function facts(s, me) {
  const over = s.phase === 'over';
  return {
    active: over ? -1 : s.current,
    dice: s.dice || [5, 2],                      // how they lie before the first roll
    plaques: s.players.map(p => [p.name, points(s, p.id, p.id !== me && !over), total(p.hand), p.cards.length, p.links]),
    hand: s.players[me].hand,
    roads: s.roads, buildings: s.buildings, raider: s.raider
  };
}

/* Runs in every window before the game begins. From then on the host notes down the real game after
 * every move, and everybody what their screen shows then, in the words of facts(). */
function takeNotes() {
  const all = (q, box = document) => [...box.querySelectorAll(q)], number = node => +node.textContent.match(/\d+/)[0];
  const at = (kind, node) => {
    const topo = IT.Board.topoOf(IT.game.state), [x, y] = node.getAttribute('transform').match(/-?[\d.]+/g), { vertices } = topo;
    const middle = (e, axis) => (vertices[e.a][axis] + vertices[e.b][axis]) / 2;
    const spots = kind === 'edges' ? topo.edges.map(e => ({ id: e.id, x: middle(e, 'x'), y: middle(e, 'y') })) : topo[kind];
    return spots.find(p => Math.hypot(p.x - x, p.y - y) < 20).id;
  };
  const owner = node => IT.SEATS.findIndex(seat => node.innerHTML.includes(seat.color));
  const look = () => ({
    active: all('.plaque').findIndex(p => p.matches('.is-active')),
    dice: all('.dice .die').map(die => all('circle', die).length / 2),             // a pip is two circles
    plaques: all('.plaque').map(p => [all('.plaque-name > span', p)[0].textContent.replace(/^You$/, IT.game.state.players[IT.game.seat].name),
      ...all('.plaque-points, .plaque-stats li', p).map(number).slice(0, 4)]),
    hand: Object.fromEntries(all('.res-card[data-res]').map(card => [card.dataset.res, number(card)])),
    roads: Object.fromEntries(all('.map-roads > *').map(road => [at('edges', road), owner(road)])),
    buildings: Object.fromEntries(all('.map-buildings > *').map(b => [at('vertices', b), { player: owner(b), type: b.classList[1].slice(3) }])),
    raider: at('hexes', document.querySelector('.ba-raider'))
  });

  Object.assign(window, { real: [], seen: [], refused: [] });
  const then = (object, name, what) => {
    const old = object[name];
    object[name] = (...args) => { old(...args); what(); };
  };
  if (IT.Room.isHost()) {
    const { share } = IT.Room;
    IT.Room.share = (...news) => { real.push(JSON.stringify({ ...IT.game.state, log: [] })); share(...news); };
    for (const name of ['update', 'newBoard']) then(IT.UI, name, () => { if (real.length) seen[real.length - 1] = look(); });
  } else for (const name of ['enter', 'receive']) then(IT.game, name, () => { seen.push(look()); });
}

/* Runs in every window: this seat plays by itself from now on, as well as a computer would. */
function autopilot() {
  const { act } = IT.game;
  window.pilot = setInterval(() => {
    const { state, seat } = IT.game;
    if (!state.online || IT.Room.info().pending || !IT.State.waitingOn(state).includes(seat)) return;
    const action = IT.AI.next(state, seat), { ok, error } = act(action);
    // A busy computer may lose a line for a moment. Then nothing was refused, and this seat asks again.
    if (!ok && !/^The connection is gone/.test(error)) refused.push([action, error]);
  }, 5);
}

/* ---- The stories ------------------------------------------------------------------------------------------------ */

/* seats.js tells stories of its own with all of this. */
module.exports = { story, stage, middle, text, wire, facts, takeNotes, autopilot };
if (require.main === module) describe('Playing together', { concurrency: together(4) }, () => {
  story('a whole game for three people and a computer: everybody sees the same, and nobody sees too much', async ({ visit, note }) => {
    // Ayla opens a room. Ben gets the link, and Cleo is told the code.
    const ayla = await visit();
    await ayla.press('online');
    await ayla.page.fill('#room-name', 'Ayla');
    await ayla.press('room-open');
    await ayla.sees('Waiting room');
    const { code, link } = await ayla.room(), ben = await visit(link.slice(link.indexOf('#'))), cleo = await visit();
    await ben.sees(`You are invited to room ${code}`);
    await ben.page.fill('#room-name', 'Ben');
    await ben.press('room-join');
    await ben.sees('Waiting room');
    await cleo.press('online');
    await cleo.page.fill('#room-name', 'Cleo');
    await cleo.page.fill('#room-code', ` ${code.slice(0, 3)} ${code.slice(3)}`.toLowerCase());
    await cleo.press('room-join');
    await cleo.sees('Waiting room');

    const everybody = [ayla, ben, cleo];
    for (const p of everybody) { await p.run(takeNotes); await p.run(autopilot); }
    await ayla.press('room-start');
    for (const p of everybody) await p.until(() => IT.game.state.phase === 'over');

    const real = (await ayla.run(() => real)).map(s => JSON.parse(s)), last = real.at(-1);
    note(`SEED=${SEED}: ${real.length} moves in ${last.turn} turns`);
    assert.deepEqual(last.players.map(p => [p.name, p.human]), [['Ayla', true], ['Ben', true], ['Cleo', true], ['Mako', false]]);
    for (const [me, p] of everybody.entries()) {
      assert.deepEqual(await p.run(() => refused), [], 'nobody was refused a move');
      const seen = await p.run(() => seen);
      for (const [i, s] of real.entries()) assert.deepEqual(seen[i], facts(s, me), `what ${last.players[me].name} sees after move ${i} of ${real.length}`);
      assert.equal(seen.length, real.length, 'one look for every move');
      assert.deepEqual((await p.state()).log, me ? S.viewFor(await ayla.state(), me).log : (await ayla.state()).log, 'the same log, in their words');
      await p.sees(me === last.winner ? 'You win the island!' : `${last.players[last.winner].name} wins the island!`);
    }
    for (const [me, p] of [[1, ben], [2, cleo]]) {
      const messages = await wire(p);
      assert.deepEqual(messages.filter(m => m.t === 'no'), []);
      assert.deepEqual(messages.filter(m => m.t === 'game').flatMap(m => leaks(m, me)), [], 'no message gives anything away');
    }
  }, { limit: 540000 });                 // it takes less than half a minute, unless the computer is busy

  story('an offer goes to several people, and each of them answers', async ({ table }) => {
    const [ayla, ben, cleo] = await table('Ayla', 'Ben', 'Cleo'), one = { give: { ore: 1 }, get: { clay: 1 } };
    const offer = to => ben.move({ type: 'proposeTrade', ...one, to });

    // Both agree, and Ben may choose.
    await stage(ayla, middle(1));
    await ben.prompt('Build, trade or end your turn');
    await offer([0, 2]);
    for (const p of [ayla, cleo]) await p.sees('Ben offers you a trade');
    await ben.prompt('Ayla and Cleo are thinking it over');
    await cleo.press('accept');
    await ayla.press('accept');
    await ben.press('with:2');
    await ayla.hears('Ben traded with Cleo instead');
    await cleo.hears('You traded with Ben');
    await ayla.reads('Ben traded 1 ore to Cleo for 1 clay.');
    await ben.reads('You traded 1 ore to Cleo for 1 clay.');
    await cleo.reads('Ben traded 1 ore to you for 1 clay.');
    for (const p of [ayla, cleo]) await p.sees(null);
    assert.deepEqual((await ayla.state()).players.map(p => [p.hand.ore, p.hand.clay]), [[2, 2], [1, 3], [3, 1], [2, 2]]);

    // Taken back before anybody has answered: the question goes away.
    await offer([0, 2]);
    await cleo.sees('Ben offers you a trade');
    await ben.press('back');
    for (const p of [ayla, cleo]) await p.sees(null);

    // One says no and the other nothing at all. After a while that is a no as well.
    await offer([0, 2]);
    await cleo.sees('Ben offers you a trade');
    await ayla.press('decline');
    await ayla.run(() => { IT.Room.times.offer = 1000; });
    await ben.reads('Nobody agreed.');
    for (const p of [ayla, cleo]) await p.sees(null);
    assert.deepEqual((await ben.state()).proposal.replies, { 0: false, 2: false });
    await ayla.run(() => { IT.Room.times.offer = 30000; });

    // The computer asks as well, and takes the first who agrees.
    await stage(ayla, middle(3, { proposal: { from: 3, ...one, to: [0, 1, 2], replies: {} }, proposalsMade: 1 }));
    for (const p of [ayla, ben, cleo]) await p.sees('Mako offers you a trade');
    await ben.press('accept');
    await cleo.press('decline');
    await ayla.press('decline');
    await ben.hears('You traded with Mako');
    await ayla.reads('Mako traded 1 ore to Ben for 1 clay.');
  });

  story('a seven: everybody hands in cards at once, and only two people know what was stolen', async ({ table }) => {
    const [ayla, ben, cleo] = await table('Ayla', 'Ben', 'Cleo'), everybody = [ayla, ben, cleo];
    // One tile with an outpost of Ayla, Cleo and Mako each. Everybody has ten cards.
    const corners = IT.Board.topo.hexes[3].vertices, outpost = (i, player) => [corners[i], { player, type: 'outpost' }];
    await stage(ayla, middle(1, { phase: 'roll', rng: seven(), roads: {}, buildings: Object.fromEntries([outpost(0, 0), outpost(2, 2), outpost(4, 3)]) }));
    await ben.press('roll');
    for (const p of everybody) await p.sees('Hand in 5 cards');
    const pay = p => p.move({ type: 'discard', cards: { timber: 2, grain: 2, clay: 1 } });
    await Promise.all([pay(ben), pay(cleo)]);
    for (const p of [ben, cleo]) await p.prompt('Ayla is losing cards to the raid');
    await pay(ayla);
    await ben.prompt('Move the raider');
    await ben.move({ type: 'moveRaider', hex: 3 });
    await ben.sees('Choose who to rob');
    await ben.press('rob:2');

    await cleo.until(() => said.some(text => /^Ben took 1 (ore|sheep|clay) from you$/.test(text)));
    const [, card] = (await cleo.run(() => said.join())).match(/Ben took 1 (\w+) from you/);
    await ben.hears(`You took 1 ${card} from Cleo`);
    await ben.reads(`You took 1 ${card} from Cleo.`);
    await cleo.reads(`Ben took 1 ${card} from you.`);
    await ayla.reads('Ben took a card from Cleo.');

    // And now from the computer, which is no business of Cleo's.
    await stage(ayla, middle(1, { phase: 'steal', stealFrom: [3], resumePhase: 'main' }));
    await ben.press('rob:3');
    await cleo.reads('Ben took a card from Mako.');
    await ben.until(() => said.some(text => /^You took 1 \w+ from Mako$/.test(text)));
    const robbed = async p => (await wire(p)).flatMap(m => m.events || []).filter(e => e.type === 'steal').map(e => 'res' in e);
    assert.deepEqual([await robbed(ben), await robbed(cleo)], [[true, true], [true, false]]);
  });

  story('guests drop out and come back, and others come late', async ({ table, enter }) => {
    const [ayla, ben, cleo] = await table('Ayla', 'Ben', 'Cleo'), { code } = await ayla.room();
    await stage(ayla, middle(1));
    await ben.prompt('Build, trade or end your turn');

    await ben.run(() => { IT.game.state.ports = []; });      // like the scene. Hosts send the shore only once

    // A reload in the middle of the turn loses nothing.
    const before = await text(ben);
    await ben.page.reload();
    await ben.is('playing');
    assert.equal(await text(ben), before);
    await ben.prompt('Build, trade or end your turn');
    await cleo.until(() => IT.Room.info().seats[1].connected);
    await ben.move({ type: 'buildRoad', edge: S.roadSpots(await ben.state(), 1)[0] });
    await cleo.until(() => Object.values(IT.game.state.roads).filter(owner => owner === 1).length === 3);

    // No network for so long that the page gives up. When there is one again, Ben is back without a click.
    if (!broker) {                       // from browser to browser, Playwright cannot switch it off
      await ben.run(() => { IT.Net.times.search = 1; });
      await ben.page.context().setOffline(true);
      await ben.sees('Connection lost');
      await ben.run(() => { IT.Net.times.search = 15000; });
      await ben.page.context().setOffline(false);
      await ben.is('playing');
      await ben.sees(null);
      await ben.prompt('Build, trade or end your turn');
      await cleo.until(() => IT.Room.info().seats[1].connected);
    }

    // Gone for longer: the computer finishes the turn, and everybody is told.
    await ayla.run(() => { IT.Room.times.away = 1000; });
    await ben.page.close();
    for (const p of [ayla, cleo]) await p.hears('Ben is away, so the computer plays for them.');
    await cleo.prompt('Roll the dice');
    assert.deepEqual((await cleo.room()).seats[1], { seat: 1, kind: 'human', name: 'Ben', connected: false, away: true, host: false, you: false, vote: false, level: null });

    // Back in another browser, which has never been here. The name is enough to find the seat.
    const again = await enter(code, 'ben');
    await again.is('playing');
    await cleo.hears('Ben is back.');
    assert.equal((await again.room()).seat, 1);
    assert.equal((await ayla.state()).players[1].human, true);

    // Cleo leaves for good, and is back at a game against the computer.
    await cleo.press('online');
    await cleo.press('room-leave');
    await again.hears('Cleo is away, so the computer plays for them.');
    assert.deepEqual([await cleo.room(), (await cleo.state()).online], [null, false]);

    // Latecomers get the seats that the computer plays, until there is none left.
    const dora = await enter(code, 'Dora'), emil = await enter(code, 'Emil'), fay = await enter(code, 'Fay');
    for (const line of ['Dora has joined and takes over from Mako.', 'Emil has joined and takes over from Cleo.']) await again.hears(line);
    for (const [p, seat] of [[dora, 3], [emil, 2]]) { await p.is('playing'); assert.equal((await p.room()).seat, seat); }
    assert.equal((await fay.room()).error, 'That game has started, and there is no bot in it to take over from. Try again when it is over.');
    assert.deepEqual((await ayla.state()).players.map(p => [p.name, p.human]), [['Ayla', true], ['Ben', true], ['Emil', true], ['Dora', true]]);
  });

  story('the host drops out, and the room comes back with everything in it', async ({ meet, visit }) => {
    const [ayla, ben, cleo] = await meet('Ayla', 'Ben', 'Cleo'), everybody = [ayla, ben, cleo];
    const complete = () => IT.Room.info().seats.every(s => s.kind !== 'human' || s.connected);
    async function reload(status, ...others) {
      await Promise.all([ayla, ...others].map(p => p.page.reload()));
      for (const p of everybody) await p.is(status);
      await ayla.until(complete);
    }
    // In the waiting room
    await ayla.run(() => IT.Room.setLevel(3, 'hard'));
    await reload('lobby');
    for (const p of [ayla, ben]) assert.deepEqual((await p.room()).seats.map(s => [s.name, s.level]), [['Ayla', null], ['Ben', null], ['Cleo', null], ['Mako', 'hard']]);
    await ayla.press('room-start');
    for (const p of everybody) await p.is('playing');

    // While people think about an offer
    await stage(ayla, middle(1));
    await ben.prompt('Build, trade or end your turn');
    await ben.move({ type: 'proposeTrade', give: { ore: 1 }, get: { clay: 1 }, to: [0, 2] });
    await cleo.sees('Ben offers you a trade');
    const before = await text(ayla);
    await reload('playing');
    assert.equal(await text(ayla), before);
    for (const p of [ayla, cleo]) await p.sees('Ben offers you a trade');
    await cleo.press('accept');
    await ben.press('with:2');
    await ayla.reads('Ben traded 1 ore to Cleo for 1 clay.');

    // While the computer should move: it does that afterwards. Ben reloads as well, and waits for the room.
    await stage(ayla, middle(3));
    await reload('playing', ben);
    await ben.prompt('Ayla is about to roll');

    // The same room in two tabs: the newer one has it, and the older one gives in.
    const kept = await ayla.run(() => Object.entries(sessionStorage)), other = await visit('', { like: ayla });
    await other.run(kept => { for (const [key, value] of kept) sessionStorage.setItem(key, value); }, kept);
    await other.page.reload();
    await ayla.is('failed');
    assert.equal((await ayla.room()).error, 'You opened this room again in another tab, so it has closed here.');
    for (const p of [other, ben, cleo]) await p.is('playing');
    await other.until(complete);

    // The host ends it, and everybody is back at their own game.
    await other.run(() => IT.Room.leave());
    for (const p of [ben, cleo]) {
      await p.is('failed');
      await p.sees('Play online');
      assert.deepEqual([(await p.room()).error, (await p.state()).online], ['The host has closed the room.', false]);
    }
  });

  story('the waiting room: names, seats and who may do what', async ({ meet, enter, visit }) => {
    const names = async p => (await p.room()).seats.map(s => s.name);
    const [host, bo, sam, sam2] = await meet('You', '<b>Bo</b>\u202e', 'Sam', 'sam'), { code } = await host.room();
    assert.deepEqual(await names(host), ['Host', 'bBob', 'Sam', 'sam 2'], 'nobody is called You, and nobody like somebody else');
    assert.equal((await (await enter(code, 'Eve')).room()).error, 'Every seat in that room is taken.');
    assert.match((await (await enter('K7M2Q', 'Eve')).room()).error, /^There is no open room with this code/);

    // What a guest may not do
    await bo.run(() => {
      const { Room } = IT;
      Room.start(); Room.set('players', 2); Room.set('fill', false); Room.free(2); Room.addBot(); Room.setLevel(2, 'hard'); Room.standIn(2); Room.regroup(); Room.again(5);
    });
    assert.deepEqual([(await bo.room()).status, (await host.room()).status, (await host.room()).settings.players], ['lobby', 'lobby', 4]);

    // Somebody is asked to leave, and the others move up when there are fewer seats.
    await host.press('room-free:bBob');
    await bo.is('failed');
    assert.equal((await bo.room()).error, 'The host has given your seat to somebody else.');
    await host.run(() => IT.Room.set('players', 2));
    assert.equal((await host.room()).settings.players, 4, 'there are three people');
    await host.run(() => IT.Room.set('players', 3));
    for (const [p, seat] of [[sam, 1], [sam2, 2]]) await p.until(seat => IT.Room.info().seat === seat && IT.Room.info().seats.length === 3, seat);
    assert.deepEqual([(await sam.room()).seat, await names(sam2)], [1, ['Host', 'Sam', 'sam 2']]);
    await sam2.page.reload();
    await sam2.is('lobby');
    assert.equal((await sam2.room()).seat, 2, 'a reload keeps the seat');
    await sam.run(() => IT.Room.leave());
    await sam2.until(() => IT.Room.info().seats[2].kind === 'computer');
    assert.deepEqual(await names(sam2), ['Host', 'sam 2', 'Mako'], 'and a bot has the last seat');

    // On a very first visit the menu opens, but a link leads straight to the form.
    const first = await visit('', { fresh: true }), invited = await visit(`#join-${code}`, { fresh: true });
    await first.sees('Khantan');
    await first.page.reload();
    await first.sees(null);
    await invited.sees(`You are invited to room ${code}`);

    // Whoever opens a room of their own instead keeps that one through a reload, although the link is still there.
    await invited.press('room-other');
    await invited.page.fill('#room-name', 'Ivy');
    await invited.press('room-open');
    await invited.is('lobby');
    await invited.page.reload();
    await invited.is('lobby');
    assert.deepEqual([(await invited.room()).role, (await names(invited))[0]], ['host', 'Ivy']);
    await invited.page.evaluate(code => { location.hash = `join-${code}`.toLowerCase(); }, code);
    await invited.until(() => said.some(text => /^You are in room \w+ already/.test(text)));
  });

  story('the host runs the game: pause, settings, an idle guest, the same island again, and a second game', async ({ table }) => {
    const [ayla, ben, cleo] = await table('Ayla', 'Ben', 'Cleo'), everybody = [ayla, ben, cleo];
    await stage(ayla, middle(1));
    await ben.prompt('Build, trade or end your turn');
    await ayla.press('pause');
    await ben.veil('Ayla has paused the game');
    await ben.run(() => { IT.game.setPaused(false); IT.game.newGame(); IT.game.restart(); });
    assert.equal((await ben.run(() => IT.game.act({ type: 'endTurn', player: 1 }))).error, 'The game is paused.');
    await ayla.press('pause');
    await ben.until(() => document.querySelector('#veil').hidden);

    // The bot gets better for everybody at once. What belongs to the start of a game stays as it is.
    const levels = async p => (await p.state()).players.map(player => player.level), HARD = ['normal', 'normal', 'normal', 'hard'];
    await ayla.run(() => { for (const [key, value] of [['levels', ['easy', 'easy', 'easy']], ['players', 2], ['board', 'charted']]) IT.game.setSetting(key, value); });
    await ayla.press('settings');
    await ayla.page.click('label:has([name="level-3"][value="hard"])');
    await ayla.press('close');
    await ben.until(() => IT.game.state.players[3].level === 'hard');
    await ben.run(() => { IT.Room.setLevel(3, 'easy'); IT.game.setSetting('levels', ['easy', 'easy', 'easy']); });
    const { players, board } = (await ayla.state()).settings;
    assert.deepEqual([await levels(ayla), players, board, await ayla.run(() => IT.game.settings.players)], [HARD, 4, 'charted', 4]);

    // Ben does nothing, so the computer gets that seat until Ben asks for it.
    await ayla.press('online');
    await ayla.press('room-standin:1');
    await ben.veil('The computer plays for you');
    await cleo.hears('Ben is away, so the computer plays for them.');
    await ben.press('back');
    await cleo.hears('Ben is back.');
    await ben.until(() => document.querySelector('#veil').hidden);

    // The same people on the same island
    const { tiles } = await ayla.state();
    await ayla.run(() => IT.game.restart());
    for (const p of everybody) await p.until(() => IT.game.state.phase === 'setup' && !IT.game.state.turn);
    assert.deepEqual([(await cleo.state()).tiles, await levels(cleo)], [tiles, HARD]);

    // Back to the waiting room together, and into a second game without a bot
    await ayla.run(() => IT.game.newGame());
    for (const p of everybody) await p.sees('Waiting room');
    assert.deepEqual([(await ben.state()).online, (await ben.room()).seats[3].level], [false, 'hard']);
    await ayla.run(() => IT.Room.set('players', 3));
    await ayla.press('room-start');
    for (const p of everybody) { await p.is('playing'); await p.sees(null); }
    assert.deepEqual((await ben.state()).players.map(p => [p.name, p.human]), [['Ayla', true], ['Ben', true], ['Cleo', true]]);
    for (const p of [ayla, ayla, ben, ben]) {
      await p.until(() => IT.State.waitingOn(IT.game.state).includes(IT.game.seat) && !IT.Room.info().pending);
      await p.move(await p.run(() => IT.AI.next(IT.game.state, IT.game.seat)));
    }
    const pieces = kind => document.querySelectorAll(`.map-${kind} > *`).length;
    for (const p of everybody) for (const kind of ['buildings', 'roads']) await p.until(`(${pieces})('${kind}') === 2`);
  });

  story('the game against the computer waits behind the room, and comes back exactly as it was', async ({ visit }) => {
    const ayla = await visit(), ben = await visit(), saved = p => p.run(() => localStorage.getItem('island-traders-game'));
    for (const p of [ayla, ben]) {
      await p.run(s => { Object.assign(IT.game.state, s); IT.UI.newBoard(); IT.game.setSetting('pace', 'relaxed'); }, { ...scene(TWO), turn: p === ben ? 41 : 9 });
      await p.press('online');
    }
    await ayla.press('room-open');
    await ayla.is('lobby');
    await ben.run(code => IT.Room.join(code, 'Ben'), (await ayla.room()).code);
    await ben.is('lobby');

    // Ben passes the time with it.
    await ben.press('close');
    await ben.move({ type: 'buildRoad', edge: S.roadSpots(await ben.state(), 0)[0] });
    const alone = [await text(ayla), await text(ben)];
    assert.deepEqual([await saved(ayla), await saved(ben)], alone);

    await ayla.press('room-start');
    for (const p of [ayla, ben]) { await p.is('playing'); assert.equal((await p.state()).online, true); }
    await ayla.move({ type: 'setupOutpost', vertex: HOMES[0][0] });
    await ben.page.reload();
    await ben.is('playing');
    await ayla.page.reload();
    for (const p of [ayla, ben]) await p.is('playing');
    assert.deepEqual([await saved(ayla), await saved(ben)], alone, 'an online game never goes where the other one is kept');

    for (const [i, p] of [ayla, ben].entries()) {
      await p.run(() => IT.Room.leave());
      assert.deepEqual([await p.room(), await p.run(() => IT.game.seat), await text(p)], [null, 0, alone[i]]);
      await p.page.reload();
      assert.deepEqual([await p.room(), await text(p)], [null, alone[i]]);
    }
  });

  story('one move at a time, and never too late', async ({ table }) => {
    const [ayla, ben] = await table('Ayla', 'Ben'), plenty = [3, 3, 3, 3].map(all);
    const cards = async () => (await ayla.state()).players[1].cards.length, free = () => ben.until(() => !IT.Room.info().pending);
    const buy = { type: 'buyCard', player: 1 };
    /* From now on nothing that Ben sends gets out, until letGo(). */
    const hold = () => ben.run(() => {
      window.held = new Promise(go => { window.letGo = go; });
      wire.length = 0;
    });
    await stage(ayla, middle(1, {}, plenty));
    await ben.prompt('Build, trade or end your turn');

    // Two clicks before the host has answered are one move.
    assert.deepEqual(await ben.run(buy => [IT.game.act(buy), IT.game.act(buy), IT.game.act({ type: 'endTurn', player: 1 })].map(a => [a.ok, a.error]), buy),
      [[true, null], [false, ''], [false, '']]);
    await free();
    assert.equal(await cards(), 1);

    // A move on its way is not over because somebody else has done something.
    await hold();
    await ben.move(buy);
    await ayla.run(() => IT.game.setSetting('offers', false));
    await ben.until(() => wire.length > 0);
    assert.equal((await ben.room()).pending, true);
    await ben.run(() => letGo());
    await free();
    assert.equal(await cards(), 2);

    // The turn has ended before the move arrives.
    await hold();
    await ben.move(buy);
    await ayla.run(() => IT.game.act({ type: 'endTurn', player: 1 }));
    await ben.run(() => letGo());
    await ben.hears('It is not your turn.');
    await free();
    assert.equal(await cards(), 2);

    // A browser puts the timers of a hidden tab to sleep. If that is the host's, the computers still move,
    // because every sign of life from the network gives them a push.
    await stage(ayla, middle(3, { phase: 'roll', turn: 20 }));
    await ayla.run(() => { window.setTimeout = () => 0; IT.game.carryOn(); });
    await ben.until(() => IT.game.state.turn > 20);
  });

  story('the host decides about the island and the rules: everybody gets the same, and the next room begins like that', async ({ meet, visit }) => {
    const [ayla, ben, cleo] = await meet('Ayla', 'Ben', 'Cleo'), everybody = [ayla, ben, cleo];
    const choices = {
      players: 7, map: 'custom', tiles: 50, board: 'shuffled', abundance: 83, apart: false, fair: false, wrecks: true, goal: 15, timer: 90, colors: null, fill: true
    };
    const settled = (p, { settings, seed }) => p.until(want => JSON.stringify([IT.Room.info().settings, IT.Room.info().seed]) === want, JSON.stringify([settings, seed]));
    for (const [key, value] of Object.entries(choices)) await ayla.run(([key, value]) => IT.Room.set(key, value), [key, value]);
    assert.deepEqual((await ayla.room()).settings, choices);
    for (const p of [ben, cleo]) await settled(p, await ayla.room());
    assert.deepEqual((await cleo.room()).seats.map(s => s.name), ['Ayla', 'Ben', 'Cleo', 'Mako', 'Tansy', 'Sable', 'Briar']);

    // What makes no sense changes nothing, and a guest changes nothing at all.
    const odd = [['players', 8], ['players', '5'], ['players', 2], ['map', 'moon'], ['tiles', 92], ['tiles', 20.5], ['abundance', 101], ['abundance', NaN], ['goal', 11],
      ['timer', 1], ['apart', 1], ['wrecks', null], ['pace', 'fast'], ['constructor', 1], ['levels', []]];
    const before = await ayla.room();
    await ayla.run(odd => odd.forEach(([key, value]) => IT.Room.set(key, value)), odd);
    await ben.run(() => { IT.Room.set('goal', 20); IT.Room.reseed(); });
    assert.deepEqual(await ayla.room(), before);
    for (const p of [ben, cleo]) await settled(p, before);

    // A slider on its way from one end to the other. The guests need to hear only where it has stopped.
    await ben.run(() => { wire.length = 0; });
    await ayla.run(() => { for (let n = 0; n <= 100; n++) IT.Room.set('abundance', n); });
    for (const p of [ben, cleo]) await settled(p, await ayla.room());
    assert.ok((await wire(ben)).length < 10);

    // Another island, and another one. The one that everybody has seen last is the one they play on, also after a reload.
    await ayla.run(() => IT.Room.reseed());
    const { seed } = await ayla.room();
    assert.notEqual(seed, before.seed);
    await ayla.page.reload();
    await ayla.until(() => IT.Room.info().seats.filter(s => s.kind === 'human' && s.connected).length === 3);
    const shown = await ayla.room();
    assert.equal(shown.seed, seed);
    for (const p of [ben, cleo]) await settled(p, shown);
    const island = await ben.run(() => IT.Board.generate(IT.Room.info().settings, IT.Room.info().seed));
    await ayla.press('room-start');
    for (const p of everybody) {
      await p.is('playing');
      const { tiles, ports, limits, settings, boardSeed, players } = await p.state();
      assert.deepEqual({ tiles, ports }, { tiles: island.tiles, ports: island.ports });
      assert.deepEqual([tiles.length, limits.goal, settings.timer, settings.abundance, boardSeed, players.length], [50, 15, 90, 100, seed, 7]);
    }

    // The next game in this room has the same rules, and another island.
    await ayla.run(() => IT.game.newGame());
    for (const p of everybody) await p.is('lobby');
    const next = await ayla.room();
    assert.deepEqual([next.settings, next.seed === seed], [shown.settings, false]);
    await settled(ben, next);

    // With free seats the size that suits the number of seats stays, because that is the island everybody has seen.
    await ayla.run(() => { for (const [key, value] of [['map', 'auto'], ['fill', false], ['wrecks', false]]) IT.Room.set(key, value); });
    await settled(ben, await ayla.room());
    const seven = await ben.run(() => IT.Board.generate(IT.Room.info().settings, IT.Room.info().seed));
    await ayla.press('room-start');
    await ben.is('playing');
    const played = await ben.state();
    assert.deepEqual([played.tiles, played.tiles.length, played.players.length], [seven.tiles, 91, 3]);

    // The same host opens another room later on, and finds all of it again. For a game alone nothing has changed.
    await ayla.run(() => IT.Room.leave());
    const later = await visit('', { like: ayla });
    await later.run(() => IT.Room.open('Ayla'));
    assert.deepEqual((await later.room()).settings, { ...choices, map: 'auto', abundance: 100, wrecks: false, fill: false });
    assert.deepEqual(await later.run(() => [IT.game.settings.players, IT.game.settings.goal, IT.game.settings.abundance]), [4, 10, 25]);
  });

  story('the clock: whoever takes too long is moved for, and everybody sees the same time', async ({ table }) => {
    const [ayla, ben, cleo] = await table('Ayla', 'Ben', 'Cleo'), everybody = [ayla, ben, cleo];
    const clock = p => p.run(() => IT.Clock.info()), TIMED = { settings: { ...middle(1).settings, timer: 60 } };
    const shows = (p, want) => p.until(([seat, total]) => { const c = IT.Clock.info(); return c && c.seat === seat && c.total === total; }, want);
    /* From now on a second of the game is so many milliseconds. */
    const second = ms => ayla.run(ms => { IT.Clock.times.second = ms; }, ms);
    assert.equal(await clock(ben), null, 'a usual game has no limit');

    await stage(ayla, middle(1, TIMED));
    for (const p of everybody) await shows(p, [1, 60000]);
    await ayla.page.waitForTimeout(700);
    const times = await Promise.all(everybody.map(clock));
    for (const { left } of times) assert.ok(left < 59800 && left > 30000, `it runs: ${left}`);
    assert.ok(Math.max(...times.map(c => c.left)) - Math.min(...times.map(c => c.left)) < 2500, 'about the same for everybody');

    // It rests during a pause, and goes on from there.
    await ayla.press('pause');
    await ben.veil('Ayla has paused the game');
    const paused = await Promise.all([ayla, ben].map(clock));
    await ayla.page.waitForTimeout(600);
    assert.deepEqual(await Promise.all([ayla, ben].map(clock)), paused);
    await ayla.press('pause');
    await ben.until(left => IT.Clock.info().left < left, paused[1].left);

    // An offer has a time of its own. Meanwhile the turn has all the time that is left.
    await ben.move({ type: 'proposeTrade', give: { ore: 1 }, get: { clay: 1 }, to: [0, 2] });
    await shows(ayla, [0, 30000]);
    await shows(cleo, [2, 30000]);
    await shows(ben, [0, 30000]);
    for (const p of [ayla, cleo]) await p.press('decline');
    await shows(ben, [1, 60000]);
    assert.ok((await clock(ben)).left < paused[1].left, 'it did not begin again');

    // Nobody gains time with a reload, and the host loses none while the page was not there.
    const { left } = await clock(ayla);
    await ben.page.reload();
    await ben.is('playing');
    await shows(ben, [1, 60000]);
    await ayla.page.reload();
    for (const p of everybody) await p.is('playing');
    await ayla.until(() => IT.Room.info().seats.every(s => s.connected));
    for (const p of everybody) await shows(p, [1, 60000]);
    assert.ok((await clock(ayla)).left <= left && (await clock(ayla)).left > left - 20000);

    // While the browser of the host sleeps, nobody could have played. So that does not count, and everybody hears about it.
    await ayla.run(() => { const { now } = Date; Date.now = () => now.call(Date) + 3600000; });
    await ayla.page.waitForTimeout(300);
    assert.ok((await clock(ayla)).left > left - 30000, 'an hour of sleep costs nothing');

    // The time is over. The turn passes, and everybody reads why.
    await second(1);
    await ayla.until(() => IT.game.state.current !== 1 && !IT.game.state.proposal);
    await second(1000);
    await ben.reads('Time is up for you.');
    await cleo.reads('Time is up for Ben.');
    assert.equal(await ben.run(() => IT.game.state.log.filter(line => /^Time is up for you/.test(line.text)).length), 1, 'once is enough');

    // Cards to hand in. Who has done it waits, and for the others it is done.
    await stage(ayla, middle(1, { ...TIMED, turn: 30, phase: 'discard', resumePhase: 'main', discards: { 1: 4, 2: 4 } }));
    await shows(ben, [1, 30000]);
    await shows(cleo, [2, 30000]);
    await shows(ayla, [1, 30000]);
    await cleo.move({ type: 'discard', cards: { ore: 2, clay: 2 } });
    await shows(cleo, [1, 30000]);
    await ayla.run(() => { IT.Clock.times.second = 10; });
    await cleo.until(() => IT.game.state.phase !== 'discard');
    await second(1000);
    assert.equal(total((await ayla.state()).players[2].hand), 6);

    // A line that is down stops the clock, until the computer stands in. And computers have none.
    await stage(ayla, middle(2, { ...TIMED, turn: 40 }));
    await shows(ben, [2, 60000]);
    await cleo.page.close();
    await ben.until(() => !IT.Room.info().seats[2].connected);
    const rest = await clock(ben);
    await ben.page.waitForTimeout(300);
    assert.deepEqual(await clock(ben), rest);
    await stage(ayla, middle(3, { ...TIMED, turn: 50 }));
    await ayla.until(() => !IT.State.waitingOn(IT.game.state).includes(3));
  });

  story('the clock, the next island and an old island in a game against the computer', async ({ visit }) => {
    const ayla = await visit(), clock = () => ayla.run(() => IT.Clock.info());
    // The next island can be seen before, and it stays the same until it is used.
    const seed = await ayla.run(() => IT.game.nextSeed), again = () => ayla.run(() => IT.game.nextSeed);
    await ayla.page.reload();
    assert.equal(await again(), seed);
    await ayla.run(() => IT.game.reseed());
    const other = await again();
    assert.notEqual(other, seed);
    await ayla.run(() => { for (const [key, value] of [['players', 5], ['timer', 30], ['offers', false]]) IT.game.setSetting(key, value); IT.game.newGame(); });
    const s = await ayla.state();
    assert.deepEqual([s.boardSeed, s.tiles], [other, IT.Board.generate(s.settings, other).tiles]);
    assert.notEqual(await again(), other, 'and the one after that is another');

    // It runs for me and not for the computer, and it rests while a menu covers the board.
    assert.deepEqual([(await clock()).seat, (await clock()).total], [0, 30000]);
    await ayla.press('menu');
    const { left } = await clock();
    await ayla.page.waitForTimeout(300);
    assert.equal((await clock()).left, left);
    await ayla.page.keyboard.press('Escape');
    await ayla.until(left => IT.Clock.info().left < left, left);
    const before = (await clock()).left;
    await ayla.page.reload();
    assert.ok((await clock()).left <= before, 'a reload gives no more time');

    // Time is up again and again, and the opening goes on without me.
    await ayla.run(() => { IT.Clock.times.second = 1; });
    await ayla.until(() => IT.game.state.turn > 5);
    const { buildings, roads } = await ayla.state(), mine = Object.values(buildings).filter(b => b.player === 0).length;
    assert.ok(mine >= 2 && Object.values(roads).filter(owner => owner === 0).length >= 2);

    // The same island once more is the same one, also if it is from a version that made others.
    await ayla.run(() => { const { state } = IT.game; state.tiles.reverse(); state.ports = []; IT.game.restart(); });
    assert.deepEqual([(await ayla.state()).tiles, (await ayla.state()).ports], [s.tiles.toReversed(), []]);
  });

  story('a hostile guest gets nowhere', async ({ meet, visit }) => {
    const [ayla, ben] = await meet('Ayla', 'Ben'), { code } = await ayla.room(), evil = await visit();
    // Somebody who does not use our page, but talks to the host in words of their own
    await evil.run(code => new Promise(open => {
      window.got = [];
      window.line = IT.Net.join({ code, onStatus(status) { if (status === 'open') open(); }, onMessage(m) { got.push(m); } });
    }), code);
    const say = (...words) => evil.run(words => words.forEach(w => line.send(w)), words);
    const answers = n => evil.until(n => got.filter(m => m.t === 'no').length === n, n);

    // Nonsense instead of a greeting, and then a greeting for every seat in the room
    await say(null, 5, 'x', [], {}, { t: 'act' }, { t: 'back' }, { t: 'bye' }, { t: 'constructor' }, { t: ['hello'], v: 3 });
    await say({ t: 'hello', v: 3, name: { toString: 'x' }, token: 'evil' }, { t: 'hello', v: 3, name: 'A', token: 'a' }, { t: 'hello', v: 3, name: 'B', token: 'b' });
    await say({ t: 'act', n: 1, action: { type: 'roll' } });
    await answers(1);
    assert.deepEqual((await ayla.room()).seats.map(s => s.name), ['Ayla', 'Ben', 'Guest', 'Mako']);

    // Only the host decides about seats, bots and levels. There is no message for any of that.
    const room = await ayla.room(), fewer = { ...room.settings, players: 2, fill: false };
    await say({ t: 'set', key: 'players', value: 2 }, { t: 'set', key: 'fill', value: false }, { t: 'free', seat: 1 }, { t: 'addBot' }, { t: 'setLevel', seat: 3, level: 'hard' });
    await say({ t: 'start' }, { t: 'room', seat: 0, status: 'lobby', code, settings: fewer, seats: [] }, { t: 'act', n: 1, action: { type: 'setLevel', level: 'hard' } });
    await answers(2);
    assert.deepEqual(await ayla.room(), room, 'nothing of this has changed the room');

    // Moves for somebody else, out of turn, and of kinds that do not exist
    await ayla.press('room-start');
    await ben.is('playing');
    await stage(ayla, middle(1));
    const before = await text(ayla), moves = [
      { type: 'endTurn' }, { type: 'endTurn', player: 1 }, { type: 'marketTrade', player: 1, give: 'ore', get: 'clay' }, { type: 'buildRoad', edge: 5 },
      { type: 'moveRaider', hex: 3 }, { type: 'steal', target: 0 }, { type: 'setupOutpost', vertex: 3 }, { type: 'discard', cards: { ore: 1 } },
      { type: 'replyTrade', accept: true }, { type: 'proposeTrade', give: { ore: 1 }, get: { clay: 1 }, to: [0] }, { type: 'playCard', card: { toString: 1 } },
      { type: 'constructor' }, { type: { a: 1 } }, 7, 'endTurn', [], null
    ];
    await ayla.page.waitForTimeout(1100);      // the host counts what somebody says in a second
    await say(...moves.map((action, i) => ({ t: 'act', n: i + 2, action })));
    await answers(2 + moves.length);
    await evil.run(() => {
      let deep = {};
      for (let i = 0; i < 3000; i++) deep = { deep };
      for (const more of [deep, 'x'.repeat(500000)]) line.send({ t: 'act', n: 99, action: { type: 'endTurn', player: 1, more } });
    });
    await answers(4 + moves.length);
    assert.equal(await text(ayla), before, 'nothing of this has changed the game');

    // More than anybody could say in a second: the host hangs up, and the others play on.
    await evil.run(() => { for (let i = 0; i < 2000; i++) line.send({ t: 'act', n: i, action: { type: 'endTurn', player: 1 } }); });
    await ben.until(() => !IT.Room.info().seats[2].connected);
    assert.equal(await text(ayla), before);
    await ben.move({ type: 'endTurn' });
    await ayla.until(() => IT.game.state.turn === 10);
  });

  story('a hostile host cannot do any harm in the page of a guest', async ({ visit }) => {
    const evil = await visit(), vic = await visit(), img = '<img src=x onerror="window.hit = 1">';
    const room = { t: 'room', seat: 1, status: 'lobby', settings: { players: 4 }, seats: ['Eve', 'Vic', '', ''].map(name => ({ kind: name ? 'human' : 'open', name, connected: true })) };
    const view = S.viewFor(middle(1), 1), game = (more, message) => ({ t: 'game', id: 'a', done: 0, view: { ...view, ...more }, events: [], ...message });
    const ben = more => ({ players: view.players.map(p => (p.id === 1 ? { ...p, ...more } : p)) }), hand = ore => ben({ hand: { ...all(2), ore } });
    const { coast, edges } = IT.Board.topo, inland = edges.find(e => e.hexes.length === 2).id;
    const wreck = { edge: coast[3], give: { res: 'ore', n: 2 }, get: { res: 'clay', n: 1 }, done: [] };
    const cases = {
      // These can be shown, if only as plain text.
      'markup in names': [{ ...room, seats: room.seats.map(s => ({ ...s, name: img })) }, game({ players: view.players.map(p => ({ ...p, name: img })) })],
      'markup in the log': [room, game({ log: [{ id: 1, turn: 0, player: 0, kind: '"><img src=x>', text: img }] }, { news: img })],
      'an unknown phase': [room, game({ phase: img, dice: [img, 9], freeRoads: 1e9 })],
      'a debt of a billion cards': [room, game({ phase: 'discard', discards: { 1: 1e9 } })],
      'a seat that is not there': [{ ...room, seat: 9 }, game()],
      'strange settings in the game': [room, game({ settings: { players: 1e9, goal: img, timer: 1e9, abundance: -5, map: [img], minimap: { a: 1 }, toString: 5 } })],
      'a strange clock and seed': [{ ...room, seed: img, clock: 5 }, game({}, { clock: { left: 1e300, total: img, on: img } }), game({}, { clock: { left: -1, total: 1e300 } })],
      'a room with a thousand seats': [{ ...room, seats: Array(1000).fill(room.seats[0]), settings: { players: 7, map: 'custom', tiles: 1e9, abundance: 1e9, goal: 1e9, timer: img } }, game()],
      'settings and bots of another kind': [{ ...room, settings: { players: 9, fill: img, board: [img] }, seats: [...room.seats.slice(0, 2), { kind: img, name: img }, { kind: 'computer', name: img, level: img }] }, game()],

      // These cannot, so the guest gets out and is told why.
      'no seats': [{ ...room, seats: [null, null] }],
      'no view': [room, { t: 'game', id: 'a' }],
      'an empty view': [room, game({}, { view: {} })],
      'a view of text': [room, game({}, { view: img })],
      'a game that is not online': [room, game({ online: false })],
      'a million cards': [room, game(hand(1e6))],
      'negative cards': [room, game(hand(-4))],
      'an unknown level': [room, game(ben({ level: 'godlike' }))],
      'an unknown landscape': [room, game({ tiles: view.tiles.map(t => ({ ...t, terrain: 'lava' })) })],
      'nobody’s turn': [room, game({ current: 7 })],
      'pieces of a tenth player': [room, game({ buildings: { 5: { player: 9, type: 'outpost' } } })],
      'pieces outside of the map': [room, game({ buildings: { 999: { player: 1, type: 'outpost' } } })],
      'the raider at sea': [room, game({ raider: 77 })],
      'no log': [room, game({ log: null })],
      'an offer to nobody': [room, game({ proposal: { from: 9, to: 'x' } })],
      'an end without a winner': [room, game({ phase: 'over' })],
      'strange events': [room, game(), game({}, { events: [null, 5, { type: 'build', piece: 'road', edge: 900 }] })],
      // This is what version 3 has added. None of it may even get as far as the map.
      'an island without tiles': [room, game({ tiles: [] })],
      'an island of a thousand tiles': [room, game({ tiles: Array(1000).fill(view.tiles[0]) })],
      'a port in the middle of the land': [room, game({ ports: [{ edge: inland, kind: 'any' }] })],
      'a port for gold': [room, game({ ports: [{ edge: coast[0], kind: img }] })],
      'two ports at one place': [room, game({ ports: [{ edge: coast[0], kind: 'any' }, { edge: coast[0], kind: 'ore' }] })],
      'ports of another kind': [room, game({ ports: 7 })],
      'a wreck that gives a billion cards': [room, game({ wrecks: [{ ...wreck, get: { res: 'ore', n: 1e9 } }] })],
      'a wreck without an offer': [room, game({ wrecks: [{ edge: coast[3], done: [] }] })],
      'a wreck that strangers have used': [room, game({ wrecks: [{ ...wreck, done: [12] }] })],
      'limits that are none': [room, game({ limits: { ...view.limits, supply: 1e9, pieces: { road: 1e9, outpost: 5, haven: 4 } } })],
      'no limits': [room, game({ limits: null })],
      'a billion points to win': [room, game({ limits: { ...view.limits, goal: 1e9 } })],
      'more roads than there are': [room, game({ roads: Object.fromEntries(view.tiles.map((t, edge) => [edge, 1])) })],
      'the rest of a game that never began': [room, game({ tiles: undefined, ports: undefined, limits: undefined }, { since: 5 })],
      'a strange goodbye': [room, { t: 'bye', reason: { a: 1 } }]
    };
    const code = await evil.run(() => new Promise(open => {
      const code = IT.Net.makeCode(), line = IT.Net.host({
        code, onLeave() {},
        onStatus(status) { if (status === 'open') open(code); },
        onMessage(guest, m) { if (m.t === 'hello') messages.forEach(x => line.send(guest, x)); }
      });
    }));
    const alone = await text(vic), names = Object.keys(cases), added = names.slice(names.indexOf('an island without tiles'), names.indexOf('a strange goodbye'));
    for (const [name, messages] of Object.entries(cases)) {
      await evil.run(messages => { window.messages = messages; }, messages);
      await vic.run(code => { wire.length = 0; IT.Room.join(code, 'Vic'); }, code);
      await vic.until(n => wire.length === n || IT.Room.info().status === 'failed', messages.length);
      // Whatever it is now, the page can still be used.
      const after = await vic.run(() => {
        for (const command of ['log', 'rules', 'roll', 'trade', 'road', 'online', 'menu', 'log']) IT.UI.run(command);
        const { status, error } = IT.Room.info();
        IT.Clock.info();
        IT.Board.generate(IT.Room.info().settings, IT.Room.info().seed);      // the picture of the island in the waiting room
        return { status, error, online: IT.game.state.online, hit: window.hit, images: document.images.length };
      });
      assert.deepEqual([after.hit, after.images], [undefined, 0], name);
      assert.equal(after.status === 'playing', after.online, name);
      if (added.includes(name)) assert.equal(after.status, 'failed', name);
      if (after.status !== 'playing') assert.match(after.error, /^The host’s page has sent something|^The host has closed the room/, name);
      await vic.run(() => IT.Room.leave());
      while (await vic.run(() => IT.Dialogs.isOpen())) await vic.page.keyboard.press('Escape');
      assert.equal(await text(vic), alone, name + ': back at the game against the computer');
    }
  }, { noise: true });

  /* ---- Rooms whose games run in the server ---- */

  const SERVED = { table: true };
  const sameNews = (a, b) => JSON.stringify(a) === JSON.stringify(b), once = list => list.filter((x, i) => !i || !sameNews(x, list[i - 1]));
  /* The game goes on with this situation. */
  function put(home, code, s) {
    const { game, Room } = home.at(code);
    for (const key in game.state) delete game.state[key];
    Object.assign(game.state, JSON.parse(JSON.stringify(s)));
    Room.share([], null);
    game.carryOn();
  }

  story('at a table in the server: a whole game, where every window shows what the server has', async ({ meet, note, home }) => {
    const all = await meet('Ayla', 'Ben', 'Cleo'), [ayla] = all, { code, table, role } = await ayla.room(), { Room, game } = home.at(code), real = [];
    assert.deepEqual([table, role, (await all[1].room()).role, (await ayla.room()).settings.board], [true, 'host', 'guest', 'charted']);
    const { share } = Room;
    Room.share = (...news) => { real.push(JSON.parse(JSON.stringify({ ...game.state, log: [] }))); share(...news); };
    for (const p of all) { await p.run(takeNotes); await p.run(autopilot); }
    await ayla.press('room-start');
    for (const p of all) await p.until(() => IT.game.state.phase === 'over');
    note(`${real.length} looks in ${real.at(-1).turn} turns`);
    for (const [me, p] of all.entries()) {
      assert.deepEqual(await p.run(() => refused), []);
      assert.deepEqual(once(await p.run(() => seen)), once(real.map(s => facts(s, me))), 'every look');
      assert.deepEqual((await wire(p)).filter(m => m.t === 'game').flatMap(m => leaks(m, me)), [], 'also the one who opened the room is told nothing');
      await p.sees(me === real.at(-1).winner ? 'You win the island!' : `${real.at(-1).players[real.at(-1).winner].name} wins the island!`);
    }
    // Ayla decides about the next one.
    await ayla.page.click('dialog [data-do="new"]');
    for (const p of all) await p.is('lobby');
  }, { ...SERVED, limit: 540000 });

  story('at a table in the server: the one who opened the room goes, the game does not, and the way back is on the online screen', async ({ meet, visit, home }) => {
    const [ayla, ben, cleo] = await meet('Ayla', 'Ben', 'Cleo'), { code } = await ayla.room();
    await ayla.page.click('label:has([name="wait"][value="120"])');
    await ben.until(() => IT.Room.info().settings.wait === 120);
    await ayla.press('room-start');
    for (const p of [ayla, ben, cleo]) await p.is('playing');
    put(home, code, middle(1));
    await ben.prompt('Build, trade or end your turn');

    // A second tab stays open in that browser, with nothing in it. The page with the game is closed.
    const other = await visit('', { like: ayla });
    await ayla.page.close();
    for (const p of [ben, cleo]) await p.veil('Waiting for Ayla');
    const words = await ben.run(() => document.querySelector('#veil').textContent);
    assert.match(words, /The game waits for them\. Then a bot plays until Ayla is back\.(1:\d\d|2:00)$/);
    assert.equal((await ben.run(() => IT.game.act({ type: 'endTurn', player: 1 }))).error, 'The game is paused.');

    // The time is over: a bot plays, and Ben is the host.
    const { Room } = home.at(code);
    Room.times.wait = 1;
    Room.set('wait', 30);
    const seat = Room.info().seats[0];
    assert.equal(seat.connected, false);
    await cleo.veil('Waiting for Ayla');
    await other.press('online');
    await other.sees('Play online');
    assert.match(await other.run(() => document.querySelector('.kept-rooms').textContent.replace(/\s+/g, ' ')), new RegExp(`${code} Ayla, Ben, Cleo and Mako ?Last played just now`));
    await other.press('room-continue:' + code);
    await other.is('playing');
    assert.deepEqual([(await other.room()).seat, (await other.room()).role], [0, 'host'], 'back in time, with everything');
    await ben.until(() => document.querySelector('#veil').hidden);

    await other.page.close();
    await ben.hears('Ben is the host now.');
    await cleo.hears('Ayla is away, so the computer plays for them.');
    await ben.prompt('Build, trade or end your turn');
    await ben.press('pause');
    await cleo.veil('Ben has paused the game');
    await ben.press('pause');
    await cleo.until(() => document.querySelector('#veil').hidden);
    await ben.move({ type: 'endTurn' });
    await cleo.prompt('Roll the dice');
    assert.equal(await cleo.run(() => IT.UI.run('pause') || IT.Room.isGuest()), true);
  }, SERVED);

  /* The same three things in both kinds of rooms: talking, looking on, and once more. */
  for (const served of [false, true]) {
    story(`${served ? 'at a table in the server: ' : ''}people talk, somebody looks on, and after the game most of them want another one`, async ({ meet, visit, home }) => {
      const [ayla, ben, cleo] = await meet('Ayla', 'Ben', 'Cleo'), { code } = await ayla.room();
      const said = p => p.run(() => [...document.querySelectorAll('.chat-lines li')].map(li => li.textContent.trim()));
      const heard = (p, lines) => p.until(lines => JSON.stringify([...document.querySelectorAll('.chat-lines li')].map(li => li.textContent.trim())) === JSON.stringify(lines), lines);
      await ben.page.fill('#chat-text', 'Hello, 1 < 2 <b>you</b>');
      await ben.page.keyboard.press('Enter');
      await heard(ayla, ['Ben Hello, 1 2 byou/b']);
      await ayla.press('chat-face:luck');
      for (const [p, who] of [[ayla, 'You'], [ben, 'Ayla'], [cleo, 'Ayla']]) await p.until(text => document.querySelector('.chat-lines li:last-child').textContent.trim() === text, `${who} Good luck!`);
      assert.equal(await ben.page.inputValue('#chat-text'), '', 'sent, and ready for the next one');

      // Dora only watches. She hears what was said before, and everybody sees that she is there.
      const dora = await visit();
      await dora.press('online');
      await dora.page.fill('#room-name', 'Ben');
      await dora.page.fill('#room-code', code);
      await dora.press('room-watch');
      await dora.is('lobby');
      await heard(dora, ['Ben Hello, 1 2 byou/b', 'Ayla Good luck!']);
      for (const p of [ayla, ben, cleo, dora]) await p.until(() => /Looking on: Ben 2$/.test((document.querySelector('.lookers') || {}).textContent));
      assert.deepEqual([(await dora.room()).watching, (await dora.room()).seats.some(s => s.you), (await ayla.room()).seats.filter(s => s.kind === 'human').length], [true, false, 3]);
      await ayla.press('room-start');
      for (const p of [ayla, ben, cleo, dora]) await p.is('playing');
      const real = middle(1);
      if (served) put(home, code, real); else await stage(ayla, real);
      await dora.prompt('Ben is making plans');
      const seen = await dora.state();
      assert.ok(seen.players.length === 4 && seen.players.every(p => p.handCount === 10 && !Object.values(p.hand).some(Boolean) && p.cards.every(c => c.type === 'hidden')), 'no hand, and no card');
      assert.match(await dora.run(() => document.querySelector('#dashboard').textContent), /You are looking on/);
      assert.equal((await dora.run(() => IT.game.act({ type: 'endTurn', player: 1 }))).ok, false);
      await ben.move({ type: 'endTurn' });
      await dora.prompt('Cleo is about to roll');

      // What is said while the dialog is closed pops up, and is counted.
      await dora.run(() => IT.Room.say({ text: 'What a game' }));
      await ben.hears('Ben 2: What a game');
      assert.equal(await ben.run(() => document.querySelector('.topbar [data-do="online"]').dataset.unread), '1');
      await ben.press('online');
      await ben.until(() => !document.querySelector('.topbar [data-do="online"]').dataset.unread);
      for (let i = 0; i < 9; i++) await dora.run(i => IT.Room.say({ text: 'again ' + i }), i);
      await dora.hears('One moment, please. That was a lot at once.');
      assert.equal((await said(ben)).filter(text => /again/.test(text)).length, 5, 'nobody can flood the room');
      await ben.press('close');

      // The game is over. Two of three want another one, so it begins.
      const last = middle(1);
      Object.assign(last, { phase: 'over', winner: 1 });
      if (served) put(home, code, last); else await stage(ayla, last);
      for (const p of [ben, cleo, dora]) await p.page.waitForSelector('#result-title');
      assert.equal(await dora.page.locator('[data-do="room-vote"]').count(), 0, 'who looks on has no vote');
      await ben.press('room-vote');
      await ayla.until(() => /Ben wants to play again \(1 of 3\)/.test(document.querySelector('dialog .dialog-foot').textContent));
      await ben.press('room-vote');
      await ayla.until(() => !/play again/.test(document.querySelector('dialog .dialog-foot').textContent));
      await ben.press('room-vote');
      await cleo.press('room-vote');
      for (const p of [ayla, ben, cleo, dora]) await p.until(() => IT.game.state.phase === 'setup' && !document.querySelector('#result-title'));
      assert.ok((await ayla.room()).seats.every(s => !s.vote));

      // Dora takes the seat of a bot.
      await dora.press('online');
      await dora.press('room-sit');
      await dora.until(() => IT.Room.info().seat === 3 && IT.game.seat === 3 && !IT.Room.info().watching);
      await ayla.until(() => !IT.Room.info().watchers.length);
    }, { table: served, limit: 120000 });
  }

  story('at a table in the server: without bots the game waits, and the host can go on', async ({ meet, home }) => {
    const [ayla, ben, cleo] = await meet('Ayla', 'Ben', 'Cleo'), { code } = await ayla.room(), { Room } = home.at(code);
    await ayla.page.click('label:has([name="fill"])');
    await ayla.page.click('label:has([name="wait"][value="30"])');
    await ben.until(() => IT.Room.info().settings.wait === 30 && IT.Room.info().seats[3].kind === 'open');
    Room.times.wait = 10;
    await ayla.press('room-start');
    await ben.is('playing');
    const url = ben.page.url();
    await ben.page.goto('about:blank');
    await ayla.veil('Waiting for Ben');
    await cleo.until(() => /stays paused until they are back, or until Ayla goes on without them/.test(document.querySelector('#veil').textContent));
    assert.equal(await cleo.run(() => !!document.querySelector('#veil button')), false);
    await ben.page.goto(url);
    await ben.is('playing');
    await ayla.until(() => document.querySelector('#veil').hidden);
    await ben.page.goto('about:blank');
    await ayla.veil('Waiting for Ben');
    await ayla.press('goon');
    for (const p of [ayla, cleo]) { await p.hears('Ben is away, so the computer plays for them.'); await p.until(() => document.querySelector('#veil').hidden); }
    // The seat can be given to somebody else.
    await ayla.press('online');
    await ayla.press('room-free:Ben');
    await ayla.until(() => IT.Room.info().seats[1].away);
  }, SERVED);

  story('at a table in the server: the server starts again, and everybody is back without a click', async ({ meet, visit, home }) => {
    const all = await meet('Ayla', 'Ben'), [ayla, ben] = all, { code } = await ayla.room();
    await ayla.press('room-start');
    for (const p of all) await p.is('playing');
    put(home, code, middle(1, {}, TWO, PEOPLE.map((p, i) => ({ ...p, human: i < 2 }))));
    await ben.prompt('Build, trade or end your turn');
    await ben.move({ type: 'buildRoad', edge: S.roadSpots(await ben.state(), 1)[0] });
    await ayla.until(() => Object.values(IT.game.state.roads).filter(owner => owner === 1).length === 3);
    const before = await Promise.all(all.map(p => p.run(() => JSON.stringify([IT.game.state.players, IT.game.state.roads]))));
    await home.stop();
    await ben.veil('Reconnecting…');
    await home.start();
    for (const p of all) { await p.is('playing'); await p.until(() => document.querySelector('#veil').hidden); }
    assert.deepEqual(await Promise.all(all.map(p => p.run(() => JSON.stringify([IT.game.state.players, IT.game.state.roads])))), before);
    await ben.prompt('Build, trade or end your turn');
    await ben.move({ type: 'buildRoad', edge: S.roadSpots(await ben.state(), 1)[0] });

    // Everybody goes home, and on another day Ben goes on.
    const later = await visit('', { like: ben });
    for (const p of all) await p.page.close();
    await later.press('online');
    await later.press('room-continue:' + code);
    await later.is('playing');
    assert.equal((await later.room()).seat, 1);
    await later.run(() => IT.Room.leave());

    // A game that the server does not have any more: it says so, and the list forgets it.
    await until(() => !home.server.rooms.get(code).table.lines.size);
    await home.stop();
    fs.rmSync(path.join(home.dir, code + '.json'), { force: true });
    await home.start();
    await later.press('online');
    await later.press('room-continue:' + code);
    await later.until(() => /does not have this game any more/.test(document.querySelector('dialog').textContent));
    assert.equal(await later.run(() => IT.Room.games().length), 0);
  }, { ...SERVED, noise: true });
  const until = async test => { while (!test()) await new Promise(done => setTimeout(done, 20)); };
});
