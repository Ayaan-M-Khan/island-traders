/* table.test.js: rooms whose games run in the server. The real server, and people who talk to it like src/net.js does,
 * only without a browser. So they see every message as it comes, and can send whatever they like.
 *
 *   node --test tests/table.test.js
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create } = require('../server.js');
const IT = require('./load.js').load();

const { State: S, RESOURCES: RES } = IT;
const SHORT = { beat: 200, quiet: 2000, seal: 40, joins: 5000, opens: 5000 };
const SECRET = 'a secret that is only for this test';
const sleep = ms => new Promise(done => setTimeout(done, ms));
async function until(what, test, most = 15000) {
  for (const end = Date.now() + most; Date.now() < end; await sleep(10)) {
    const found = await test();
    if (found) return found;
  }
  assert.fail('waited in vain for ' + what);
}

const stops = [];
after(() => { for (const stop of stops) stop(); });
async function serve(options) {
  const server = create({ ...SHORT, ...options });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  server.url = `http://127.0.0.1:${server.address().port}/`;
  server.stop = () => { server.close(); server.closeAllConnections(); };
  stops.push(server.stop);
  return server;
}
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-'));
  stops.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const game = (server, code) => server.rooms.get(code).table.IT;      // what runs in the server

/* ---- Somebody in a room ---- */

let made = 0;
const LETTERS = 'CDFGHJKMNPQRTVWXY';
const newCode = () => 'T' + [2197, 169, 13, 1].map(n => LETTERS[Math.floor(made / n) % 13]).join('');

/* `url` can change, because a server that starts again may have another port. */
function person(server, name, { code = (made++, newCode()), token = `token_of_${name}_${++made}`.padEnd(20, '_') } = {}) {
  let line = '', n = 0, got = 0, cut = null, asked = 0;
  const post = (verb, body) => fetch(`${me.url}rooms/${code}/${verb}`, { method: 'POST', body: JSON.stringify({ line, got, ...body }), signal: verb === 'listen' ? cut.signal : undefined });
  const me = {
    url: server.url, name, code, token, heard: [], raw: [], room: null, view: null, rev: 0, seal: null, ended: true,
    /* Opens a line, without a word. Returns the HTTP status. */
    async dial(hello = {}) {
      line = `line${++made}`.padEnd(20, '_');
      n = got = 0;
      cut = new AbortController();
      const answer = await post('listen', { role: 'guest', ...hello });
      me.ended = !answer.ok;
      if (answer.ok) { const mine = line; read(answer.body).catch(() => {}).then(() => { if (mine === line) me.ended = true; }); }
      return answer.status;
    },
    async open(settings = {}, more = {}) {
      assert.equal(await me.dial({ open: token }), 200);
      await me.say({ t: 'hello', v: 3, name, token, open: { settings: { players: 4, board: 'charted', fill: true, wait: 60, ...settings }, pace: 'fast', offers: false, ...more } });
      await until('the room', () => me.room);
      return me;
    },
    async join(more) {
      const status = await me.dial({ seal: me.seal });
      if (status !== 200) return status;
      await me.say({ t: 'hello', v: 3, name, token, ...more });
      await until('an answer', () => me.room || me.heard.some(m => m.t === 'bye'));
      return status;
    },
    say: async (...words) => (await post('send', { n: ++n, out: words.map(w => [0, typeof w === 'string' ? w : JSON.stringify(w)]) })).status,
    order: (t, more) => me.say({ t, n: ++asked, id: `${token}-${asked}-${++made}`, ...more }),
    act: (action, more) => me.say({ t: 'act', n: ++asked, id: `${token}-a${++made}`, rev: me.rev, action, ...more }),
    vanish() { cut.abort(); return post('leave', { n: ++n }); },         // a page that closes
    bye: () => me.say({ t: 'bye' }).then(() => me.vanish()),
    hears: text => until(`${name} to hear "${text}"`, () => me.heard.some(m => [m.text, m.news, m.error, m.reason].includes(text))),
    count: t => me.heard.filter(m => m.t === t).length,
    seat: () => me.room.seat
  };
  async function read(body) {
    let text = '';
    const mine = line;
    for await (const part of body) {
      const events = (text + Buffer.from(part)).split('\n\n');
      text = events.pop();
      for (const e of events) {
        if (!e.startsWith('data: ') || mine !== line) continue;
        const message = JSON.parse(e.slice(6));
        if (message.n) got = message.n;
        if (message.beat) me.say().catch(() => {}); else if (message.text) take(message.text);
      }
    }
  }
  function take(text) {
    const m = JSON.parse(text);
    me.raw.push(text);
    if (m.t === 'seal') { me.seal = m.data; return; }
    if (m.t === 'room') me.room = m;
    if (m.t === 'game') {
      const before = me.view;
      me.rev = m.rev;
      me.paused = m.paused;
      me.view = { ...(before && { tiles: before.tiles, ports: before.ports, limits: before.limits }), ...m.view };
      me.view.log = [...(m.since ? before.log.filter(l => l.id <= m.since) : []), ...m.view.log];
    }
    me.heard.push(m);
  }
  return me;
}
/* A room with these people, and a game in it. */
async function table(server, names, settings, more) {
  const [chair, ...guests] = names.map((name, i) => (i ? null : person(server, name)));
  await chair.open(settings, more);
  const all = [chair];
  for (const name of names.slice(1)) { const p = person(server, name, { code: chair.code }); assert.equal(await p.join(), 200); all.push(p); }
  await until('all seats', () => chair.room.seats.filter(s => s.kind === 'human').length === names.length);
  await chair.order('start');
  await until('the game', () => all.every(p => p.view));
  return all;
}
/* Whoever has to act does what the computer would do. */
function pilot(people, { on = () => true } = {}) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    for (const p of people) {
      if (p.ended || !p.view || p.paused || !on(p) || !S.waitingOn(p.view).includes(p.seat()) || p.waits === p.rev) continue;
      p.waits = p.rev;
      await p.act(IT.AI.next(p.view, p.seat())).catch(() => {});
    }
    busy = false;
  }, 2);
  stops.push(() => clearInterval(timer));
  return () => clearInterval(timer);
}
const total = hand => RES.reduce((n, r) => n + hand[r], 0);
const quick = (server, code) => { game(server, code).AI.random = Math.random; };

/* ---- What may be known ---- */

/* What a message gives away to seat `me`. A game that is over is open to all. */
function leaks({ view, events }, me) {
  if (view.phase === 'over') return [];
  const others = view.players.filter(p => p.id !== me);
  return Object.entries({
    hand: others.some(p => total(p.hand)), cards: others.some(p => p.cards.some(c => c.type !== 'hidden' || c.turn)), deck: view.deck.some(Boolean), seed: view.rng.seed,
    supply: Object.values(view.supply).some(n => n > 2), notes: view.log.some(line => 'alt' in line),
    stolen: events.some(e => e.type === 'steal' && e.player !== me && e.victim !== me && 'res' in e), bought: events.some(e => e.type === 'buyCard' && e.player !== me && 'card' in e)
  }).filter(([, found]) => found).map(([what]) => what);
}

describe('a table in the server', { concurrency: 4 }, () => {
  it('a whole game: nobody, not even who opened the room, gets a message that gives anything away', { timeout: 180000 }, async () => {
    const server = await serve({ secret: SECRET }), all = await table(server, ['Ayla', 'Ben', 'Cleo']), [ayla] = all, stop = pilot(all);
    await until('the end', () => all.every(p => p.view.phase === 'over'), 170000);
    stop();
    for (const p of all) {
      const looks = p.heard.filter(m => m.t === 'game');
      assert.ok(looks.length > 100);
      assert.deepEqual([...new Set(looks.flatMap(m => leaks(m, p.seat())))], []);
      assert.ok(looks.some(m => total(m.view.players[p.seat()].hand)), 'but they see what they have themselves');
      assert.deepEqual([...new Set(p.heard.map(m => m.t))].sort(), ['game', 'room'], 'and no move was refused');
      for (const other of all) if (other !== p) assert.ok(!p.raw.some(text => text.includes(other.token)), 'no token of somebody else');
      assert.ok(p.seal && !/hand|token|deck/.test(Buffer.from(p.seal, 'base64url').toString('latin1')));
    }
    const real = JSON.parse(JSON.stringify(game(server, ayla.code).game.state));
    assert.equal(ayla.view.winner, real.winner);
    assert.deepEqual(ayla.view.buildings, real.buildings);
  });

  it('whoever opened the room leaves, the next one has the chair, and the game goes on', async () => {
    const server = await serve(), [ayla, ben, cleo] = await table(server, ['Ayla', 'Ben', 'Cleo']);
    assert.deepEqual([ayla.room.chair, ben.room.chair], [0, 0]);
    await ben.order('pause', { on: true });
    await ben.hears('Only Ayla can do that.');
    assert.equal(ben.paused, false);
    const stop = pilot([ayla, ben, cleo]);
    await until('the first round', () => ben.view.turn > 2, 60000);
    await ayla.bye();
    for (const p of [ben, cleo]) { await p.hears('Ben is the host now.'); await p.hears('Ayla is away, so the computer plays for them.'); }
    const { turn } = ben.view;
    await until('more turns', () => ben.view.turn > turn + 5, 60000);
    stop();
    await cleo.order('pause', { on: true });
    await cleo.hears('Only Ben can do that.');
    await ben.order('pause', { on: true });
    await until('the pause', () => cleo.paused && cleo.room.pause === 'Ben');

    // Ayla comes back, to the old seat, but not to the chair.
    assert.equal(await ayla.join(), 200);
    await cleo.hears('Ayla is back.');
    assert.deepEqual([ayla.seat(), ayla.room.chair, cleo.view.players[0].human], [0, 1, true]);
  });

  it('whoever looks on sees no hand and no card, can do nothing, and keeps no game going', async () => {
    const server = await serve({ secret: SECRET }), all = await table(server, ['Ayla', 'Ben']), [ayla, ben] = all, dora = person(server, 'Dora', { code: ayla.code });
    assert.equal(await dora.join({ watch: true }), 200);
    await until('the game', () => dora.view);
    const stop = pilot(all);
    await until('some turns', () => dora.view.turn > 8 && dora.view.players.some(p => p.handCount > 2), 60000);
    stop();
    assert.equal(dora.seat(), -1);
    assert.deepEqual([...new Set(dora.heard.filter(m => m.t === 'game').flatMap(m => leaks(m, -1)))], []);
    assert.deepEqual(dora.view.log.filter(l => /\b(you|your)\b/i.test(l.text)), [], 'nobody speaks to them');
    assert.ok(![ayla, ben].some(p => dora.raw.some(text => text.includes(p.token))) && !ayla.raw.some(text => text.includes(dora.token)));
    const { state } = game(server, ayla.code).game;
    let before;
    do { before = JSON.stringify(state); await sleep(700); } while (JSON.stringify(state) !== before);      // until the bots have done what they had to do
    for (const word of [{ t: 'act', n: 1, id: 'x1', rev: dora.rev, action: { type: 'endTurn' } }, { t: 'act', n: 2, action: { type: 'roll', player: 0 } }, { t: 'pause', n: 1, on: true }, { t: 'regroup', n: 2 }, { t: 'vote', yes: true }, { t: 'back' }]) await dora.say(word);
    await sleep(200);
    assert.equal(JSON.stringify(state), before);
    assert.equal(ayla.room.watchers.join(), 'Dora');
    await Promise.all(all.map(p => p.vanish()));
    await until('the pause', () => dora.paused);
  });

  it('only the chair decides about the room', async () => {
    const server = await serve(), ayla = await person(server, 'Ayla').open(), ben = person(server, 'Ben', { code: ayla.code });
    await ben.join();
    const before = JSON.stringify(ben.room.settings);
    for (const [what, more] of [['set', { key: 'players', value: 2 }], ['seed', { seed: 5 }], ['level', { seat: 2, level: 'hard' }], ['bot'], ['free', { seat: 0, name: 'Ayla' }], ['start'], ['again'], ['regroup'],
      ['standin', { seat: 0 }], ['pause', { on: true }], ['goon'], ['option', { key: 'pace', value: 'fast' }]]) await ben.order(what, more);
    await until('twelve answers', () => ben.count('no') === 12);
    assert.deepEqual([JSON.stringify(ben.room.settings), ben.room.status, ben.room.seats[2].level, ben.view], [before, 'lobby', 'easy', null]);

    await ayla.order('set', { key: 'players', value: 3 });
    await ayla.order('set', { key: 'wait', value: 300 });
    await ayla.order('level', { seat: 2, level: 'hard' });
    await until('the changes', () => ben.room.settings.players === 3 && ben.room.settings.wait === 300 && ben.room.seats[2].level === 'hard');
    for (const [key, value] of [['wait', 7], ['wait', '60'], ['constructor', 1], ['__proto__', { x: 1 }], ['players', 99], ['toString', null]]) await ayla.order('set', { key, value });
    await ayla.order('seed', { seed: 77 });
    await until('the seed', () => ben.room.seed === 77);
    assert.deepEqual([ben.room.settings.wait, ben.room.settings.players], [300, 3]);

    await ayla.order('free', { seat: 1, name: 'Ben' });
    await ben.hears('The host has given your seat to somebody else.');
  });

  it('the same request twice acts once, also after the line broke', async () => {
    const server = await serve({ chance: null }), [ayla, ben] = await table(server, ['Ayla', 'Ben']), { game: real } = game(server, ayla.code), p = [ayla, ben][real.state.current];
    Object.assign(real.state, { phase: 'main', turn: 9 });
    const me = real.state.players[p.seat()], spot = real.state.deck.length;
    for (const r of RES) me.hand[r] = 9;
    const buy = { t: 'act', n: 1, id: 'the-same-id', rev: real.state && p.rev, action: { type: 'buyCard' } };
    await p.say(buy);
    await p.say(buy, buy);
    await until('the card', () => p.view.players[p.seat()].cards.length === 1);
    await p.vanish();
    await p.join();
    await p.say({ ...buy, late: true });
    await p.act({ type: 'buyCard' });
    await until('the second card', () => me.cards.length === 2);
    assert.equal(real.state.deck.length, spot - 2);
    assert.equal(p.count('no'), 0);

    // A request that was refused is refused again, and a late one for an older look is not tried at all.
    const wrong = { t: 'act', n: 7, id: 'a-wrong-one', rev: p.rev, action: { type: 'roll' } };
    await p.say(wrong);
    await p.say(wrong);
    await until('two refusals', () => p.count('no') === 2);
    const looks = p.heard.length;
    await p.act({ type: 'buyCard' }, { rev: p.rev - 1, late: true });
    await p.hears('The game has gone on since. Please try again.');
    await p.act({ type: 'buyCard' }, { rev: p.rev + 50 });
    await until('another refusal', () => p.count('no') === 4);
    assert.ok(p.heard.slice(looks).filter(m => m.t === 'game').every(m => m.view.tiles && m.since === 0), 'and whoever is out of step gets the whole view');
    assert.equal(me.cards.length, 2);
    await p.say({ t: 'look' });
    await until('the whole view', () => p.heard.at(-1).t === 'game' && p.heard.at(-1).view.limits);
  });

  it('forged, malformed and oversized messages change nothing', async () => {
    const server = await serve(), [ayla, ben, cleo] = await table(server, ['Ayla', 'Ben', 'Cleo']), { game: real } = game(server, ayla.code);
    const other = [ayla, ben, cleo].find(p => p.seat() !== real.state.current), state = () => JSON.stringify({ ...real.state, rng: 0 }), before = state();
    const moves = [{ type: 'setupOutpost', vertex: 3, player: real.state.current }, { type: 'setupOutpost', vertex: 3 }, { type: 'endTurn', player: real.state.current }, { type: 'constructor' }, { type: '__proto__' },
      { type: ['setupOutpost'] }, { type: 'steal', target: '__proto__' }, { type: 'playCard', card: 'toString' }, 7, null, [], 'endTurn'];
    for (const action of moves) await other.act(action);
    await until('all answers', () => other.count('no') === moves.length);
    await other.say('{', '', 'null', '5', '[]', '"x"', '{"t":"__proto__"}', '{"t":"toString"}', '{"t":["act"]}', '{"__proto__":{"polluted":1},"t":"look","constructor":{"prototype":{"polluted":1}}}',
      '{"t":"act","n":{"a":1},"id":{"b":1},"rev":"x","action":{"__proto__":{"polluted":1},"type":"roll"}}');
    await other.say({ t: 'room', seat: 0, chair: 1 }, { t: 'game', view: {} }, { t: 'seal', data: 'x' });
    await sleep(100);
    assert.equal(state(), before);
    assert.equal({}.polluted, undefined);
    assert.equal(new (Object.getPrototypeOf(real.state).constructor)().polluted, undefined);

    assert.equal(other.ended, false);
    await other.say({ t: 'act', n: 1, action: { type: 'x'.repeat(30000) } });
    await until('the end of that line', () => other.ended);

    // Somebody floods the table. They are out, and the others are not.
    const loud = [ayla, ben, cleo].find(p => p !== other && p !== ayla) || ben;
    await sleep(1100);
    for (let i = 0; i < 10; i++) await loud.say(...Array.from({ length: 30 }, () => ({ t: 'look' }))).catch(() => {});
    await until('the end of the flood', () => loud.ended);
    assert.equal(ayla.ended, false);
    assert.equal(state(), before);
  });

  it('a seat belongs to whoever has its token, and codes cannot be tried out', async () => {
    const server = await serve({ misses: 10 }), [ayla, ben] = await table(server, ['Ayla', 'Ben'], { players: 3, fill: false }), seat = ben.seat();
    await ben.vanish();
    await until('Ben to be gone', () => !ayla.room.seats[seat].connected);
    for (const token of ['', 'guess', '__proto__', null, { a: 1 }]) {
      const thief = person(server, 'Ben', { code: ayla.code });
      await thief.join({ token, again: token });
      assert.ok(thief.heard.some(m => m.t === 'bye') && !thief.view, 'the name alone is not enough');
    }
    const again = person(server, 'Benny', { code: ayla.code });       // a new page in the same browser
    await again.join({ again: ben.token });
    assert.equal(again.seat(), seat);
    const late = person(server, 'Ben', { code: ayla.code });
    await late.join({ again: ben.token });
    assert.ok(late.heard.some(m => m.t === 'bye'), 'not while somebody sits there');

    // The room cannot be taken over from outside, whatever one says.
    assert.equal(await person(server, 'Eve', { code: ayla.code }).dial({ role: 'host', key: 'x' }), 409);
    assert.equal(await person(server, 'Eve', { code: ayla.code }).dial({ open: 'x'.repeat(20) }), 409);

    const tries = [];
    for (let i = 0; i < 12; i++) tries.push(await person(server, 'Eve').dial());
    assert.deepEqual([tries.filter(s => s === 404).length, tries.slice(-2)], [10, [429, 429]]);
    assert.equal(await person(server, 'Dov', { code: ayla.code }).dial(), 200, 'the right code still works');
  });

  it('the game waits for somebody who is away, and then a bot plays until they are back', async () => {
    const server = await serve(), [ayla, ben] = await table(server, ['Ayla', 'Ben'], { wait: 30 }), { Room } = game(server, ayla.code);
    Room.times.wait = 20;                                     // so 30 seconds are 600 milliseconds
    await ben.vanish();
    await until('the pause', () => ayla.paused);
    const s = ayla.room.seats[ben.seat()];
    assert.ok(!s.connected && !s.away && s.left > 200 && s.left <= 600, 'all are told how long');
    await ayla.act({ type: 'setupOutpost', vertex: 3 });
    await ayla.hears('The game is paused.');
    await ben.join();
    await until('the game to go on', () => !ayla.paused && !ben.paused);
    assert.equal(ayla.view.players[ben.seat()].human, true);

    await ben.vanish();
    await until('the bot', () => ayla.room.seats[ben.seat()].away && !ayla.paused);
    await ayla.hears('Ben is away, so the computer plays for them.');
    await ben.join();
    await until('Ben', () => ayla.view.players[ben.seat()].human);

    // With the setting off, nobody has to wait.
    await ayla.order('set', { key: 'wait', value: 0 });
    await until('the setting', () => ben.room.settings.wait === 0);
    await ben.vanish();
    await until('Ben to be gone', () => !ayla.room.seats[ben.seat()].connected);
    assert.equal(ayla.paused, false);
  });

  it('without bots the game stays paused, until they are back or the chair goes on', async () => {
    const server = await serve(), [ayla, ben, cleo] = await table(server, ['Ayla', 'Ben', 'Cleo'], { wait: 30, players: 3, fill: false }), { Room } = game(server, ayla.code);
    Room.times.wait = 5;
    await ben.vanish();
    await until('the time to be over', () => ayla.paused && ayla.room.seats[ben.seat()].left === undefined);
    await sleep(300);
    assert.deepEqual([ayla.paused, ayla.view.players[ben.seat()].human, ayla.room.seats[ben.seat()].away], [true, true, undefined]);
    await ben.join();
    await until('the game to go on', () => !ayla.paused);

    // This time it is the one with the chair. The next one gets it, and decides.
    await ayla.vanish();
    await ben.hears('Ben is the host now.');
    assert.equal(ben.paused, true);
    await cleo.order('goon');
    await cleo.hears('Only Ben can do that.');
    await ben.order('goon');
    await until('the game to go on', () => !cleo.paused && cleo.room.seats[0].away);
  });

  it('when everybody is away nothing moves, and the game can go on later', async () => {
    const server = await serve(), [ayla, ben] = await table(server, ['Ayla', 'Ben'], { wait: 30 }), { Room, game: real } = game(server, ayla.code);
    Room.times.wait = 5;
    await ayla.bye();
    await ben.vanish();
    await sleep(300);
    const { rev } = { rev: real.state.log.length };
    assert.equal(real.paused, true);
    await sleep(300);
    assert.equal(real.state.log.length, rev);
    await ben.join();
    await until('a bot for Ayla', () => ben.room.seats[0].away && !ben.paused);
    assert.equal(ben.room.chair, ben.seat());
  });

  it('a room that nobody has ever entered, or that is too much, does not stay', async () => {
    const server = await serve({ rooms: 2, opens: 3 }), one = await person(server, 'Ayla').open(), two = await person(server, 'Ben').open();
    assert.equal(await person(server, 'Cleo').dial({ open: 'c'.repeat(20) }), 503, 'both are in use');
    await one.vanish();
    await until('one to be empty', () => server.rooms.get(one.code).table.empty);
    assert.equal(await person(server, 'Cleo').dial({ open: 'c'.repeat(20) }), 429, 'that was the fourth in this minute');
    assert.equal(two.ended, false);
  });
});

/* ---- What a review has found ---------------------------------------------------------------------------- */

describe('found by a review', { concurrency: 3 }, () => {
  it('a room with six bots can be opened', async () => {
    const server = await serve(), ayla = await person(server, 'Ayla').open({ players: 7 });
    assert.deepEqual(ayla.room.seats.map(s => s.kind), ['human', ...Array(6).fill('computer')]);
  });

  it('nobody can sit down as the host of a table that is resting, and hear who comes back', async () => {
    for (const keep of [{ dir: folder() }, { secret: SECRET }]) {
      const server = await serve({ ...keep, rooms: 1 }), [ayla] = await table(server, ['Ayla']), { code } = ayla;
      await sleep(400);                                   // for a copy of the game, and not only of the waiting room
      await ayla.vanish();
      await until('an empty table', () => server.rooms.get(code).table.empty);
      await person(server, 'Ben').open();                // there is room for one only, so the first has to make way
      assert.equal(server.rooms.has(code), false);
      server.rooms.values().next().value.table.empty = 1;
      const eve = person(server, 'Eve', { code }), status = await eve.dial({ role: 'host', key: 'e'.repeat(20) });
      assert.equal(status, keep.dir ? 409 : 200);
      const again = person(server, 'Ayla', { code, token: ayla.token });
      assert.equal(await again.dial({ table: true, seal: 'nonsense' }), keep.dir ? 200 : 404);
      if (keep.secret) assert.equal(await again.dial({ table: true, seal: ayla.seal }), 200);
      await again.say({ t: 'hello', v: 3, name: 'Ayla', token: ayla.token });
      await until('the game', () => again.view);
      assert.equal(again.seat(), 0);
      assert.ok(!eve.raw.some(text => text.includes(ayla.token)));
    }
  });

  it('people who look on, and lines that say nothing, leave the players their places', async () => {
    const server = await serve({ mute: 600 }), [ayla] = await table(server, ['Ayla'], { players: 7 }), { code } = ayla, lookers = [];
    for (let i = 0; i < 11; i++) { const p = person(server, 'Looker', { code }); await p.join({ watch: true }); lookers.push(p); }
    assert.ok(lookers[10].heard.some(m => m.t === 'bye'));
    for (let i = 0; i < 12; i++) await person(server, 'Mute', { code }).dial();
    await until('the silent ones to go', () => server.rooms.get(code).guests.size === 11, 5000);
    for (const name of ['Ben', 'Cleo', 'Dov', 'Edda', 'Finn', 'Gus']) { const p = person(server, name, { code }); assert.equal(await p.join(), 200); assert.ok(p.seat() > 0, name); }
  });

  it('whoever looks on and comes back pushes nobody else out', async () => {
    const server = await serve(), [ayla] = await table(server, ['Ayla']), { code } = ayla, [dora, egon] = ['Dora', 'Egon'].map(name => person(server, name, { code }));
    for (const p of [dora, egon]) await p.join({ watch: true });
    await person(server, 'Dora', { code, token: dora.token }).join({ watch: true });
    await sleep(200);
    assert.deepEqual([...ayla.room.watchers].sort(), ['Dora', 'Egon']);
  });

  it('the vote for another game counts again when somebody leaves, and a seat does not keep the vote of whoever had it', async () => {
    const server = await serve(), all = await table(server, ['Ayla', 'Ben', 'Cleo', 'Dana']), [ayla, ben, cleo, dana] = all, { code } = ayla, { game: on, Room } = game(server, code);
    const over = () => { on.state.phase = 'over'; on.state.winner = 0; };
    over();
    for (const p of [ayla, dana]) await p.say({ t: 'vote', yes: true });
    await until('two votes', () => ayla.room.seats.filter(s => s.vote).length === 2);
    await dana.say({ t: 'bye' });
    await dana.vanish();
    const newt = person(server, 'Newt', { code });
    await newt.join();
    assert.ok(!ayla.room.seats[newt.seat()].vote);
    await ben.say({ t: 'vote', yes: true });
    await sleep(200);
    assert.equal(on.state.phase, 'over', 'two of four are not enough');
    await cleo.say({ t: 'bye' });
    await cleo.vanish();
    await until('another game', () => Room.playing() && game(server, code).game.state.phase !== 'over');
  });

  it('a list is no name of a setting', async () => {
    const server = await serve(), ayla = await person(server, 'Ayla').open({ players: 3 }), { code } = ayla;
    for (const name of ['Ben', 'Cleo']) await person(server, name, { code }).join();
    await ayla.order('set', { key: ['players'], value: 2 });
    await sleep(200);
    assert.equal(ayla.room.seats.filter(s => s.kind === 'human').length, 3);
  });

  it('games stay longer than waiting rooms when there are too many', async () => {
    const dir = folder(), server = await serve({ dir }), [ayla] = await table(server, ['Ayla'], { players: 2, map: 'small' });
    const waiting = await person(server, 'Ben').open({ players: 7 });
    await sleep(300);
    server.close();
    await sleep(200);
    const [game, room] = [ayla, waiting].map(p => fs.statSync(path.join(dir, p.code + '.json')).size);
    assert.ok(game > 4000 && room < 2000, `${game} and ${room} bytes`);
    await serve({ dir, files: 1 });
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.json')), [ayla.code + '.json']);
  });
});

/* ---- After a restart --------------------------------------------------------------------------------- */

/* server.js as a program of its own, which can be killed. */
async function program(env) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js'), '--port', String(20000 + Math.floor(Math.random() * 20000))], { env: { ...process.env, DATA_DIR: '', ROOM_SECRET: '', ...env } });
  stops.push(() => child.kill('SIGKILL'));
  let text = '';
  for (const out of [child.stdout, child.stderr]) out.on('data', part => { text += part; });
  const [, url] = await until('the server', () => /(http:\/\/localhost:\d+)/.exec(text));
  return { url: url.replace('localhost', '127.0.0.1') + '/', said: () => text, end: signal => new Promise(done => { child.on('close', done); child.kill(signal); }) };
}
const health = async server => (await fetch(server.url + 'rooms/health')).json();
/* What a player knows of the game, without what belongs to one look at it. */
const known = p => JSON.stringify([p.view.buildings, p.view.roads, p.view.turn, p.view.players.map(x => [x.name, x.hand, x.cards.length, x.handCount])]);

describe('the server starts again', { concurrency: 2 }, () => {
  async function somewhere(server) {
    const all = await table(server, ['Ayla', 'Ben'], { players: 2, map: 'small' }), stop = pilot(all);
    await until('some turns', () => all.every(p => p.view.turn > 6), 60000);
    stop();
    await sleep(500);
    return all;
  }
  async function goesOn([ayla, ben], server) {
    const before = [known(ayla), known(ben)], seats = [ayla.seat(), ben.seat()];
    for (const p of [ayla, ben]) { p.url = server.url; p.room = p.view = p.waits = null; assert.equal(await p.join(), 200); await until('the game', () => p.view); }
    await until('everybody', () => !ayla.paused && ayla.room.seats.every(s => s.connected));
    assert.deepEqual([[known(ayla), known(ben)], [ayla.seat(), ben.seat()], ayla.room.chair], [before, seats, 0]);
    const { turn } = ayla.view, stop = pilot([ayla, ben]);
    await until('more turns', () => ayla.view.turn > turn + 2, 60000);
    stop();
  }

  it('killed without a warning, with a folder: every room is back', { timeout: 120000 }, async () => {
    const dir = folder(), first = await program({ DATA_DIR: dir }), all = await somewhere(first);
    assert.equal((await health(first)).keeps, true);
    await first.end('SIGKILL');
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.json')), [all[0].code + '.json']);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, all[0].code + '.json')).mode & 0o77, 0, 'nobody else on that computer may read it');
    assert.equal(all[0].seal, null);
    const second = await program({ DATA_DIR: dir });
    await goesOn(all, second);
  });

  it('with a secret and no folder: the sealed copies bring the room back', { timeout: 120000 }, async () => {
    const first = await program({ ROOM_SECRET: SECRET }), all = await somewhere(first);
    // Windows cannot ask a program to end, so there the last copy is the one of every three seconds.
    if (process.platform === 'win32') await sleep(3500);
    await first.end(process.platform === 'win32' ? 'SIGKILL' : 'SIGTERM');
    const second = await program({ ROOM_SECRET: SECRET });
    assert.equal(await person(second, 'Eve', { code: all[0].code }).dial(), 404, 'a code alone is not enough');
    await goesOn(all, second);
    // With another secret the copies are worth nothing.
    const third = await program({ ROOM_SECRET: SECRET + '!' });
    all[0].url = third.url;
    assert.equal(await all[0].join(), 404);
  });

  it('with neither of them the room is gone, and the server does not pretend', { timeout: 60000 }, async () => {
    const first = await program({ ROOM_SECRET: 'short', DATA_DIR: path.join(__filename, 'no-folder') }), ayla = await person(first, 'Ayla').open();
    assert.deepEqual([(await health(first)).keeps, ayla.room.keeps], [false, false]);
    assert.match(first.said(), /ROOM_SECRET is too short[\s\S]*|DATA_DIR/);
    await sleep(200);
    assert.equal(ayla.seal, null);
    await first.end('SIGKILL');
    const second = await program({});
    ayla.url = second.url;
    assert.equal(await ayla.join(), 404);
  });

  it('an older copy never replaces a room that goes on, and a newer one only a room in which nothing has happened', async () => {
    const first = await serve({ secret: SECRET }), [ayla, ben] = await table(first, ['Ayla', 'Ben']), { code } = ayla;
    await sleep(100);
    ben.seal = null;                                          // that one may still be from the waiting room
    const moved = pilot([ayla, ben]);
    const old = await until('a copy', () => ben.seal);
    await until('some moves', () => ayla.view.log.length > 8 && ben.seal !== old);
    moved();
    await sleep(300);
    ben.seal = old;
    first.stop();
    const second = await serve({ secret: SECRET }), newer = known(ayla);
    const back = async p => { p.url = second.url; p.room = p.view = null; assert.equal(await p.join(), 200); await until('the game', () => p.view); };
    await back(ben);                                          // the older one comes first
    assert.notEqual(known(ben), newer);
    await back(ayla);
    assert.equal(known(ayla), newer);
    await back(ben);
    assert.equal(ben.view.log.length, ayla.view.log.length, 'both are in the newer one');

    const stop = pilot([ayla, ben]), { length } = ayla.view.log, last = ayla.seal;
    await until('more moves', () => ayla.view.log.length > length + 3);
    stop();
    await sleep(200);
    ben.seal = last;
    const now = second.rooms.get(code).table;
    await ben.vanish();
    await back(ben);
    assert.equal(second.rooms.get(code).table, now);

    // Somebody has changed a copy, or brings it to another room.
    second.stop();
    const third = await serve({ secret: SECRET }), broken = Buffer.from(ayla.seal, 'base64url');
    broken[40] ^= 1;
    for (const seal of [broken.toString('base64url'), ayla.seal.slice(0, 50), '', 'x', 5, {}, null]) assert.equal(await person(third, 'Eve', { code }).dial({ seal }), 404);
    assert.equal(await person(third, 'Eve').dial({ seal: ayla.seal }), 404);
    assert.equal(await person(third, 'Eve', { code }).dial({ seal: ayla.seal }), 200);
  });

  it('old files go, damaged ones do no harm, and other files stay', async () => {
    const dir = folder(), put = (name, text, days = 0) => { fs.writeFileSync(path.join(dir, name), text); const at = Date.now() / 1000 - days * 86400; fs.utimesSync(path.join(dir, name), at, at); };
    put('CCCCC.json', '{}', 20);
    put('DDDDD.json', '{"code":"DDDDD","number":5,"at":9e15,"room":"{\\"role\\":\\"host\\",\\"code\\":\\"DDDDD\\"}"}');
    put('FFFFF.json', 'not JSON');
    put('notes.txt', 'mine', 90);
    const server = await serve({ dir });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['DDDDD.json', 'FFFFF.json', 'notes.txt']);
    for (const code of ['CCCCC', 'DDDDD', 'FFFFF']) assert.equal(await person(server, 'Ayla', { code }).dial(), 404);
    assert.equal((await fetch(server.url + 'server/table.js')).status, 404);
  });
});
