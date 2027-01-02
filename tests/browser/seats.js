/* seats.js: who plays. People, bots and free seats in the waiting room, and the games that begin there.
 *
 *   node --test tests/browser/seats.js             all of it, in about half a minute
 *
 * The windows, the relay between them and most of the helpers come from online.js. What is said there, about
 * Playwright and what is real, goes for this file as well.
 */
'use strict';

const { describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { IT } = require('./page.js');
const { together } = require('./engines.js');
const { story, text, wire, facts, takeNotes, autopilot } = require('./online.js');

const { State: S } = IT;
const BOTS = ['Mako', 'Tansy', 'Sable'];
const saved = name => JSON.parse(readFileSync(join(__dirname, '..', 'saves', name), 'utf8'));

/* ---- The waiting room on a screen ---------------------------------------------------------------- */

/* Runs in the page. The host has buttons and a switch there, and everybody else reads the same in words. */
function lobby() {
  const all = (q, box = document) => [...box.querySelectorAll(q)], words = node => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
  const row = li => {
    const [chosen] = all('input:checked', li), level = chosen ? chosen.value : (/Level: (\w+)/.exec(words(li)) || ['', ''])[1].toLowerCase();
    return [words(li.querySelector('b')), words(li.querySelector('.kind')), level, li.matches('.gone') ? 'lost' : ''].filter(Boolean).join(' ');
  };
  const told = all('.room-facts dd').map(words), chosen = name => all(`dialog [name="${name}"]:checked`)[0];
  if (!told.length && !chosen('players')) return null;      // another face of the dialog, or none
  return {
    seats: all('.seats li').map(row),
    rules: told.length ? [told[0], told[1], told[2] === 'Charted' ? 'Charted' : 'Shuffled'].join(' ') : [chosen('players').value, chosen('fill') ? 'On' : 'Off', words(chosen('board').nextSibling)].join(' '),
    start: (/\d humans?.*?(no bots|\d bots?)/.exec(words(all('.dialog-foot .progress')[0])) || [''])[0]
  };
}

/* All of these windows show these seats, such as "Ben Human" or "Mako Bot hard". Then the line at the bottom has to
 * fit as well. The rules are the number of seats, whether bots fill them, and the island. */
async function shows(windows, seats, rules = '4 On Shuffled') {
  const count = test => seats.filter(seat => test.test(seat)).length, lost = count(/ Human lost$/), humans = count(/ Human/) - lost;
  const bots = count(/ Bot /) + (rules.includes('On') ? lost : 0);
  const start = humans + bots < 2 ? '' : `${humans} human${humans > 1 ? 's' : ''}${bots ? ` and ${bots} bot${bots > 1 ? 's' : ''}` : ', no bots'}`, want = { seats, rules, start };
  for (const p of windows) {
    await p.until(`JSON.stringify((${lobby})()) === ${JSON.stringify(JSON.stringify(want))}`).catch(() => { /* the next line says what is wrong */ });
    assert.deepEqual(await p.run(lobby), want);
  }
}

/* Somebody opens a room, with the usual settings. */
async function open(visit, name = 'Ayla') {
  const host = await visit();
  await host.press('online');
  await host.run(name => IT.Room.open(name), name);
  await host.is('lobby');
  return host;
}
const again = (p, code, name) => p.run(([code, name]) => IT.Room.join(code, name), [code, name]);
const pick = (p, name, value) => p.page.click(`dialog label:has([name="${name}"]${value ? `[value="${value}"]` : ''})`);
const line = p => p.run(() => document.querySelector('.dialog-foot .progress').textContent);
const focused = p => p.run(() => document.activeElement.id || document.activeElement.dataset.do);
const LATE = 'That game has started, and there is no bot in it to take over from. Try again when it is over.';

/* ---- A game with these seats ------------------------------------------------------------------------- */

const seatsOf = s => s.players.map(p => `${p.name} ${p.human ? 'Human' : 'Bot ' + p.level}`);

/* Everybody in the room is in the same game, and these are its players. */
async function plays(windows, seats) {
  for (const p of windows) {
    await p.is('playing');
    assert.deepEqual(seatsOf(await p.state()), seats);
  }
}

/* Everybody takes their hands off. As soon as the bots have done what they had to do, all windows show the same moment. */
async function rest([host, ...guests]) {
  for (const p of [host, ...guests]) await p.run(() => clearInterval(pilot));
  for (const p of guests) await p.until(() => !IT.Room.info().pending);
  await host.until(() => IT.State.waitingOn(IT.game.state).every(id => IT.game.state.players[id].human));
  const s = await host.state();
  // What the bots remember of earlier answers is of no use to a guest and does not arrive there.
  for (const [i, p] of guests.entries()) {
    const view = { ...S.viewFor(s, i + 1), answers: {} };
    await p.until(view => JSON.stringify({ ...IT.game.state, answers: {} }) === view, JSON.stringify(view)).catch(() => { /* the next line says what is wrong */ });
    assert.deepEqual({ ...await p.state(), answers: {} }, view);
  }
  return s;
}

/* What everybody has seen since they began to take notes is what has really happened. */
async function compare(windows) {
  const real = (await windows[0].run(() => real)).map(s => JSON.parse(s));
  for (const [me, p] of windows.entries()) {
    const [seen, refused] = await p.run(() => [seen, refused]), truth = real.map(s => facts(s, me));
    const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch (e) { return false; } };
    assert.deepEqual(refused, [], 'nobody was refused a move');
    assert.ok(seen.length > 0);
    // A line that broke for a moment on a busy computer comes back with what is true by then. So a few moves may have gone
    // by unseen, or the same look may come twice. But what was seen has to have been true, in this order.
    let at = Math.max(0, real.length - seen.length), passed = 0;
    for (const [i, look] of seen.entries()) {
      let next = (i ? [at + 1, at] : [at]).find(n => n < truth.length && same(look, truth[n])) ?? truth.findIndex((s, n) => (n > at || !i) && same(look, s));
      if (next < 0) { next = Math.min(at + 1, truth.length - 1); assert.deepEqual(look, truth[next], `look ${i} of ${seen.length} at seat ${me}, after move ${at} of ${real.length}`); }
      if (i) passed += Math.max(0, next - at - 1);
      at = next;
    }
    assert.ok(passed < 10, `seat ${me} has missed ${passed} moves`);
    assert.ok(same(seen.at(-1), truth.at(-1)), 'and the last look is the last move');
  }
}

/* The game begins with exactly these seats. After some rounds a guest reloads the page, and it goes on for one more. */
async function playRounds(windows, seats, n = 3) {
  const [host, ben] = windows, rounds = (s, n) => host.until(turn => IT.game.state.turn > turn, s.turn + n * seats.length);
  for (const p of windows) { await p.run(takeNotes); await p.run(autopilot); }
  await host.press('room-start');
  await plays(windows, seats);
  await rounds({ turn: 0 }, n);
  const s = await rest(windows), ids = seats.map((seat, id) => id);
  assert.deepEqual([seatsOf(s), s.setup.order], [seats, [...ids, ...ids.toReversed()]], 'nobody has come or gone');
  await compare(windows);

  const before = await text(ben);
  await ben.page.reload();
  await ben.is('playing');
  assert.equal(await text(ben), before);
  await ben.run(takeNotes);
  for (const p of windows) await p.run(autopilot);
  await rounds(s, 1);
  assert.deepEqual(seatsOf(await rest(windows)), seats);
  await compare(windows);
}

/* ---- The stories ------------------------------------------------------------------------------------------ */

describe('Who plays', { concurrency: together(4) }, () => {
  /* One after the other they come in. Then the host does something about the other seats, `prepare` says what the list shows
   * after that, and those who have a seat play. */
  const table = (name, guests, prepare) => story(`${name}: the same list on every screen, and a game with exactly these seats`, async ({ visit, enter }) => {
    const windows = [await open(visit)], people = ['Ayla Human'], { code } = await windows[0].room();
    const full = () => [...people, ...BOTS.map(name => name + ' Bot easy')].slice(0, 4);
    await shows(windows, full());
    for (const name of guests) {
      windows.push(await enter(code, name));
      people.push(name + ' Human');
      await shows(windows, full());
    }
    const seats = await prepare(windows[0], (...args) => shows(windows, ...args), full());
    await playRounds(windows, seats.filter(seat => seat !== 'Free seat'));
  }, { limit: 180000 });

  table('two humans', ['Ben'], async (ayla, same) => {
    const seats = ['Ayla Human', 'Ben Human', 'Free seat', 'Free seat'];
    await pick(ayla, 'fill');
    await same(seats, '4 Off Shuffled');
    return seats;
  });
  table('two humans and two bots', ['Ben'], async (ayla, same) => {
    const seats = ['Ayla Human', 'Ben Human', 'Mako Bot easy', 'Tansy Bot hard'];
    await pick(ayla, 'level-Tansy', 'hard');
    await same(seats);
    return seats;
  });
  table('three humans', ['Ben', 'Cleo'], async (ayla, same) => {
    const seats = ['Ayla Human', 'Ben Human', 'Cleo Human', 'Free seat'];
    await pick(ayla, 'fill');
    await same(seats, '4 Off Shuffled');
    return seats;
  });
  table('four humans', ['Ben', 'Cleo', 'Dov'], async (ayla, same, full) => full);
  table('two humans, and one bot added by hand', ['Ben'], async (ayla, same) => {
    await pick(ayla, 'fill');
    await same(['Ayla Human', 'Ben Human', 'Free seat', 'Free seat'], '4 Off Shuffled');
    await ayla.press('room-add:2');
    await same(['Ayla Human', 'Ben Human', 'Mako Bot easy', 'Free seat'], '4 Off Shuffled');
    const seats = ['Ayla Human', 'Ben Human', 'Mako Bot hard', 'Free seat'];
    await pick(ayla, 'level-Mako', 'hard');
    await same(seats, '4 Off Shuffled');
    return seats;
  });

  /* ---- Larger tables. Small windows, because there are so many of them ---- */

  const SMALL = { viewport: { width: 1000, height: 560 } }, FRIENDS = ['Ben', 'Cleo', 'Dov', 'Ela', 'Finn', 'Gus'];
  const inRoom = ({ seats }) => seats.map(s => [s.kind === 'open' ? 'Free seat' : s.name, { human: 'Human', computer: 'Bot' }[s.kind], s.level].filter(Boolean).join(' '));
  async function agree(windows, seats) {
    for (const p of windows) {
      await p.until(names => IT.Room.info().seats.map(s => s.name).join() === names, seats.map(seat => (seat === 'Free seat' ? '' : seat.split(' ')[0])).join()).catch(() => {});
      assert.deepEqual(inRoom(await p.room()), seats);
    }
  }
  /* A room with seven seats. The guests press the button at the same moment. */
  async function crowd({ visit, enter }, n, settings = {}) {
    const ayla = await visit('', SMALL);
    await ayla.press('online');
    await ayla.run(settings => { IT.Room.open('Ayla'); for (const key in settings) IT.Room.set(key, settings[key]); }, { players: 7, ...settings });
    await ayla.is('lobby');
    const { code } = await ayla.room(), guests = await Promise.all(FRIENDS.slice(0, n - 1).map(name => enter(code, name, SMALL)));
    const seated = await Promise.all(guests.map(async p => (await p.room()).seat));
    assert.deepEqual(seated.toSorted(), guests.map((p, i) => i + 1), 'everybody has a seat of their own');
    return [ayla, ...guests.map((p, i) => guests[seated.indexOf(i + 1)])];      // in the order of the seats
  }

  story('seven people come in at the same moment, play on the largest island, and each of them gets lost and comes back', async tools => {
    const windows = await crowd(tools, 7), [ayla, ...guests] = windows, { code, seats: list } = await ayla.room();
    const seats = list.map(s => s.name + ' Human');
    assert.deepEqual(list.map(s => s.name).toSorted(), ['Ayla', ...FRIENDS]);
    await agree(windows, seats);
    assert.equal((await (await tools.enter(code, 'Hal', SMALL)).room()).error, 'Every seat in that room is taken.');
    await ayla.run(() => IT.Room.set('players', 6));
    assert.equal((await ayla.room()).settings.players, 7, 'nobody loses a seat to a smaller table');

    await playRounds(windows, seats, 1);
    assert.equal((await ayla.state()).tiles.length, 91);
    // After the first look only what changes is sent. Everybody gets this after every move, so it has to be small. A line
    // that breaks on a busy computer, and is there again at once, begins with another first look.
    for (const p of guests.slice(1)) {
      const views = (await wire(p)).filter(m => m.t === 'game'), whole = views.filter(({ view }) => 'tiles' in view), rest = views.filter(m => !whole.includes(m));
      assert.equal(views[0].view.tiles.length, 91);
      assert.ok(whole.length <= 3 && rest.length > 30, `${whole.length} whole looks, and ${rest.length} others`);
      assert.ok(rest.every(({ view }) => !('ports' in view || 'limits' in view)));
      const longest = Math.max(...rest.map(m => JSON.stringify(m).length));
      assert.ok(longest < 9000, `the longest message has ${longest} characters`);
    }

    // The host and everybody else reload at once. All of them have their seats again, and the same game.
    const before = await Promise.all(windows.map(text));
    await Promise.all(windows.map(p => p.page.reload()));
    await plays(windows, seats);
    await ayla.until(() => IT.Room.info().seats.every(s => s.connected));
    for (const [seat, p] of windows.entries()) {
      assert.equal((await p.room()).seat, seat);
      assert.equal(await text(p), before[seat]);
    }
    const { turn } = await ayla.state();
    for (const p of windows) { await p.run(takeNotes); await p.run(autopilot); }
    await ayla.until(turn => IT.game.state.turn > turn + 3, turn);
    await rest(windows);
    await compare(windows);
  }, { limit: 400000 });

  story('three people and four bots, and then the table gets smaller and larger with people at it', async tools => {
    const windows = await crowd(tools, 3), [ayla] = windows, { code, seats: list } = await ayla.room();
    const people = list.slice(0, 3).map(s => s.name + ' Human'), bots = ['Mako', 'Tansy', 'Sable', 'Briar', 'Finch', 'Lark'].map(name => name + ' Bot easy');
    await agree(windows, [...people, ...bots.slice(0, 4)]);
    const size = async (players, seats) => { await ayla.run(n => IT.Room.set('players', n), players); await agree(windows, seats); };
    await size(5, [...people, ...bots.slice(0, 2)]);
    await size(3, people);
    await size(2, people);
    await size(6, [...people, ...bots.slice(0, 3)]);
    const dov = await tools.enter(code, 'Dov', SMALL);
    await agree([...windows, dov], [...people, 'Dov Human', ...bots.slice(0, 2)]);
    await dov.run(() => IT.Room.leave());
    await agree(windows, [...people, ...bots.slice(0, 3)]);
    await size(7, [...people, ...bots.slice(0, 4)]);
    await ayla.run(() => { IT.Room.setLevel(6, 'hard'); IT.Room.set('map', 'large'); });
    const seats = [...people, ...bots.slice(0, 3), 'Briar Bot hard'];
    await agree(windows, seats);
    await playRounds(windows, seats, 1);
    assert.equal((await ayla.state()).tiles.length, 37);
  }, { limit: 240000 });

  story('one person could be called like every bot, and six bots still have six names', async ({ visit, enter }) => {
    const ayla = await visit('', SMALL);
    await ayla.run(() => { IT.Room.open('Lark'); IT.Room.set('players', 7); });
    await ayla.is('lobby');
    const { code } = await ayla.room(), names = async () => (await ayla.room()).seats.map(s => s.name);
    assert.deepEqual(await names(), ['Lark', 'Mako', 'Tansy', 'Sable', 'Briar', 'Finch', 'Juno']);
    for (const name of ['Mako', 'Juno', 'Pell']) await enter(code, name, SMALL);
    assert.deepEqual([(await names()).slice(0, 4), new Set(await names()).size], [['Lark', 'Mako', 'Juno', 'Pell'], 7]);
  });

  story('one person can begin alone with bots, and a friend who comes later takes over from one', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room();
    await ayla.press('room-start');
    await plays([ayla], ['Ayla Human', 'Mako Bot easy', 'Tansy Bot easy', 'Sable Bot easy']);
    const ben = await enter(code, 'Ben');
    await ben.is('playing');
    await ayla.until(() => IT.game.state.players.filter(p => p.human).length === 2);
    await plays([ayla, ben], (await ayla.state()).players.map(p => `${p.name} ${p.human ? 'Human' : 'Bot ' + p.level}`));
  });

  story('bots take the empty seats, or the host picks them one by one', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room();
    await shows([ayla], ['Ayla Human', 'Mako Bot easy', 'Tansy Bot easy', 'Sable Bot easy']);
    assert.equal(await line(ayla), 'Starts with 1 human and 3 bots.');
    await pick(ayla, 'level-Tansy', 'hard');
    await pick(ayla, 'level-Sable', 'normal');

    // A friend takes the place of the last bot. When the friend leaves it is back, and plays as well as before.
    const ben = await enter(code, 'Ben');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot easy', 'Tansy Bot hard']);
    await ben.press('room-leave');
    await shows([ayla], ['Ayla Human', 'Mako Bot easy', 'Tansy Bot hard', 'Sable Bot normal']);

    // Without one of them the seats are no longer all filled. The others stay, and a line says what happened.
    await ayla.press('room-free:Mako');
    await shows([ayla], ['Ayla Human', 'Tansy Bot hard', 'Sable Bot normal', 'Free seat'], '4 Off Shuffled');
    assert.equal(await ayla.run(() => document.querySelector('.seats-note').textContent), 'You removed Mako, so “Fill empty seats with AI” is off now.');

    // Now a friend gets the free seat, and only the next one the place of a bot.
    await again(ben, code, 'Ben');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Tansy Bot hard', 'Sable Bot normal'], '4 Off Shuffled');
    const cleo = await enter(code, 'Cleo');
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Tansy Bot hard'], '4 Off Shuffled');
    await cleo.press('room-leave');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Tansy Bot hard', 'Free seat'], '4 Off Shuffled');
    await ayla.press('room-add:3');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Tansy Bot hard', 'Mako Bot easy'], '4 Off Shuffled');

    // The switch moves all of them at once.
    await pick(ayla, 'fill');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Tansy Bot hard', 'Mako Bot easy']);
    await pick(ayla, 'fill');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Free seat', 'Free seat'], '4 Off Shuffled');
    assert.equal(await ayla.run(() => document.querySelector('.seats-note').textContent), '', 'this time nobody has to be told why');
    await pick(ayla, 'fill');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot easy', 'Tansy Bot hard']);

    // Fewer seats, but never fewer than people
    await pick(ayla, 'players', 3);
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot easy'], '3 On Shuffled');
    await again(cleo, code, 'Cleo');
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human'], '3 On Shuffled');
    assert.equal(await ayla.run(() => document.querySelector('[name="players"][value="2"]').disabled), true);
    await ayla.run(() => { IT.Room.set('players', 2); IT.Room.addBot(); IT.Room.setLevel(1, 'hard'); IT.Room.setLevel(2, 'godlike'); IT.Room.set('fill', 'maybe'); });
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human'], '3 On Shuffled');
    assert.equal((await (await enter(code, 'Dov')).room()).error, 'Every seat in that room is taken.');
    await ayla.press('room-free:Cleo');
    await cleo.is('failed');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot easy'], '3 On Shuffled');
  });

  story('no bot is called like a person, whoever came first', async ({ visit, enter }) => {
    const host = await open(visit, 'Tansy'), { code } = await host.room();
    await shows([host], ['Tansy Human', 'Mako Bot easy', 'Juno Bot easy', 'Sable Bot easy']);
    await pick(host, 'level-Mako', 'hard');
    await pick(host, 'level-Juno', 'normal');
    const mako = await enter(code, 'mako');
    await shows([host, mako], ['Tansy Human', 'mako Human', 'Pell Bot hard', 'Juno Bot normal']);
    await host.press('room-start');
    await plays([host, mako], ['Tansy Human', 'mako Human', 'Pell Bot hard', 'Juno Bot normal']);
    // The log is full of Juno by then, so now it is the person who gets another name.
    const late = await enter(code, 'Juno');
    await late.is('playing');
    await mako.hears('Juno 2 has joined and takes over from Juno.');
    await plays([host, mako, late], ['Tansy Human', 'mako Human', 'Pell Bot hard', 'Juno 2 Human']);
  });

  story('whoever has lost the connection does not get into the game as a human', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room(), ben = await enter(code, 'Ben'), cleo = await enter(code, 'Cleo'), url = ben.page.url();
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Mako Bot easy']);
    const leave = () => ben.page.goto('about:blank'), back = () => ben.page.goto(url);

    // Ben is gone for a moment, and keeps the seat.
    await leave();
    await shows([ayla, cleo], ['Ayla Human', 'Ben Human lost', 'Cleo Human', 'Mako Bot easy']);
    assert.equal(await line(ayla), 'Starts with 2 humans and 2 bots. Ben has lost the connection, so a bot takes that seat.');
    await back();
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Mako Bot easy']);

    // This time the game begins without waiting. A bot has the seat, until Ben is back.
    await leave();
    await shows([ayla, cleo], ['Ayla Human', 'Ben Human lost', 'Cleo Human', 'Mako Bot easy']);
    await ayla.press('room-start');
    await plays([ayla, cleo], ['Ayla Human', 'Tansy Bot easy', 'Cleo Human', 'Mako Bot easy']);
    await back();
    for (const p of [ayla, cleo]) await p.hears('Ben has joined and takes over from Tansy.');
    await plays([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Mako Bot easy']);

    // Another game, in which nobody takes an empty seat. Ben is left out, and hears why.
    await ayla.run(() => IT.game.newGame());
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Mako Bot easy']);
    await pick(ayla, 'fill');
    await leave();
    await shows([ayla, cleo], ['Ayla Human', 'Ben Human lost', 'Cleo Human', 'Free seat'], '4 Off Shuffled');
    assert.equal(await line(ayla), 'Starts with 2 humans, no bots. Ben has lost the connection and would be left out.');
    await ayla.press('room-start');
    await plays([ayla, cleo], ['Ayla Human', 'Cleo Human']);
    await back();
    await ben.is('failed');
    assert.equal((await ben.room()).error, LATE);

    // And if there is nobody else, it cannot begin.
    await ayla.run(() => IT.game.newGame());
    await again(ben, code, 'Ben');
    await cleo.press('room-leave');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Free seat', 'Free seat'], '4 Off Shuffled');
    await leave();
    await shows([ayla], ['Ayla Human', 'Ben Human lost', 'Free seat', 'Free seat'], '4 Off Shuffled');
    assert.equal(await line(ayla), 'Ben has lost the connection. Add a bot to play alone, or share the code.');
    assert.equal(await ayla.run(() => document.querySelector('[data-do="room-start"]').getAttribute('aria-disabled')), 'true');
    await ayla.run(() => IT.Room.start());
    await ayla.is('lobby');
  });

  story('the seat of somebody who stays away is for the next one', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room(), ben = await enter(code, 'Ben');
    await ayla.run(() => { IT.Room.times.away = 200; });
    await ben.page.close();
    await shows([ayla], ['Ayla Human', 'Mako Bot easy', 'Tansy Bot easy', 'Sable Bot easy']);
    const cleo = await enter(code, 'Cleo');
    await pick(ayla, 'fill');
    await shows([ayla, cleo], ['Ayla Human', 'Cleo Human', 'Free seat', 'Free seat'], '4 Off Shuffled');
    await cleo.page.close();
    await shows([ayla], ['Ayla Human', 'Free seat', 'Free seat', 'Free seat'], '4 Off Shuffled');
  });

  story('without bots a friend who comes late has to wait, but the computer still stands in', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room(), ben = await enter(code, 'Ben'), cleo = await enter(code, 'Cleo');
    await pick(ayla, 'fill');
    await shows([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human', 'Free seat'], '4 Off Shuffled');
    await ayla.press('room-start');
    await plays([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human']);
    const dora = await enter(code, 'Dora');
    assert.equal((await dora.room()).error, LATE);

    // Ben is away, but may be back at any moment. So this is no seat for Dora.
    await ayla.run(() => { IT.Room.times.away = 200; });
    const url = ben.page.url();
    await ben.page.goto('about:blank');
    for (const p of [ayla, cleo]) await p.hears('Ben is away, so the computer plays for them.');
    await plays([ayla, cleo], ['Ayla Human', 'Ben Bot normal', 'Cleo Human']);
    await again(dora, code, 'Dora');
    await dora.until(text => IT.Room.info().error === text, LATE);
    await ben.page.goto(url);
    await cleo.hears('Ben is back.');
    await plays([ayla, ben, cleo], ['Ayla Human', 'Ben Human', 'Cleo Human']);

    // Cleo leaves for good, and that is one.
    await cleo.press('online');
    await cleo.press('room-leave');
    await ben.hears('Cleo is away, so the computer plays for them.');
    await again(dora, code, 'Dora');
    await ben.hears('Dora has joined and takes over from Cleo.');
    await plays([ayla, ben, dora], ['Ayla Human', 'Ben Human', 'Dora Human']);
  });

  story('the same seats again, and then back to the waiting room with everything as it was', async ({ visit, enter }) => {
    const ayla = await open(visit), { code } = await ayla.room(), ben = await enter(code, 'Ben'), both = [ayla, ben];
    await pick(ayla, 'fill');
    await ayla.press('room-add:2');
    await pick(ayla, 'level-Mako', 'hard');
    await shows(both, ['Ayla Human', 'Ben Human', 'Mako Bot hard', 'Free seat'], '4 Off Shuffled');
    await ayla.press('room-start');
    await plays(both, ['Ayla Human', 'Ben Human', 'Mako Bot hard']);

    // The level of a bot can change in the middle of a game, and only the host can do that.
    await ben.press('settings');
    await ben.until(() => document.querySelector('[name="level-2"]:checked').value === 'hard');
    assert.equal(await ben.run(() => [...document.querySelectorAll('[name^="level-"]')].every(input => input.disabled)), true);
    await ayla.press('settings');
    assert.deepEqual(await ayla.run(() => [...document.querySelectorAll('.rival')].map(name => name.textContent)), ['Mako'], 'people have no level');
    await pick(ayla, 'level-2', 'normal');
    await ben.until(() => document.querySelector('[name="level-2"]:checked').value === 'normal');
    await plays(both, ['Ayla Human', 'Ben Human', 'Mako Bot normal']);
    assert.deepEqual(await ayla.run(() => IT.game.settings.levels), Array(6).fill('easy'), 'the rivals of a solo game are others');
    for (const p of both) await p.press('close');

    const { tiles } = await ben.state();
    await ayla.run(() => IT.game.restart());
    await ben.until(() => IT.Room.info() && IT.game.state.phase === 'setup' && !IT.game.state.turn);
    await plays(both, ['Ayla Human', 'Ben Human', 'Mako Bot normal']);
    assert.deepEqual((await ben.state()).tiles, tiles);
    await ayla.run(() => IT.game.newGame());
    await shows(both, ['Ayla Human', 'Ben Human', 'Mako Bot normal', 'Free seat'], '4 Off Shuffled');

    // All of it comes through a reload of the host as well.
    await ayla.page.reload();
    await shows(both, ['Ayla Human', 'Ben Human', 'Mako Bot normal', 'Free seat'], '4 Off Shuffled');
  });

  story('a room, a game and settings from version 1 go on', async ({ visit }) => {
    const { lobby: waiting, started, guest } = saved('room-1.json');
    const keep = async (p, room) => { await p.run(room => sessionStorage.setItem('island-traders-room', JSON.stringify(room)), room); await p.page.reload(); };
    const ayla = await visit(), ben = await visit();
    await keep(ayla, waiting);
    await shows([ayla], ['Ayla Human', 'Ben Human lost', 'Mako Bot hard'], '3 On Charted');
    await keep(ben, guest);
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot hard'], '3 On Charted');
    await ayla.run(() => IT.Room.leave());
    await ben.is('failed');

    await keep(ayla, started);
    await ayla.is('playing');
    await keep(ben, guest);
    await plays([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot hard']);
    assert.equal((await ben.state()).turn, started.state.turn);
    await ayla.run(() => IT.game.newGame());
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Mako Bot hard'], '3 On Charted');

    const out = () => ayla.run(() => IT.Room.leave());       // or the room that is open would be kept once more

    // What makes no sense is left out.
    const human = { kind: 'human', name: 'Ayla' }, odd = { kind: 'computer', name: 'Juno', place: 7 };
    await out();
    await keep(ayla, { ...waiting, version: 3, settings: { players: 99, fill: 'x', board: {} }, levels: ['godlike', 5, 'hard'], seats: [human, odd] });
    await shows([ayla], ['Ayla Human', 'Juno Bot easy', 'Tansy Bot easy', 'Sable Bot hard']);
    await out();
    await keep(ayla, { ...waiting, version: 3, levels: null, seats: [odd] });
    assert.equal(await ayla.room(), null);

    // Alone: the chosen difficulty, and the game that was on the table
    await ayla.run(([game, settings]) => {
      sessionStorage.clear();
      localStorage.setItem('island-traders-game', JSON.stringify(game));
      localStorage.setItem('island-traders-settings', JSON.stringify(settings));
    }, [saved('version-1.json'), { ...saved('version-1.json').settings, players: 3, difficulty: 'normal' }]);
    await ayla.page.reload();
    assert.deepEqual(await ayla.run(() => [IT.game.settings.levels, IT.game.settings.players, 'difficulty' in IT.game.settings]), [Array(6).fill('normal'), 3, false]);
    assert.deepEqual((await ayla.state()).players.map(p => p.level), ['hard', 'hard', 'hard', 'hard'], 'this game was begun with another one');
  });

  story('the keyboard and a screen reader find everything', async ({ visit, enter }) => {
    const ayla = await open(visit), { page } = ayla, { code } = await ayla.room(), key = name => page.keyboard.press(name);
    const levels = name => page.getByRole('radiogroup', { name: 'Level of ' + name, exact: true });
    await levels('Mako').getByRole('radio', { name: 'Easy' }).focus();
    await key('ArrowRight');
    await key('ArrowRight');
    await shows([ayla], ['Ayla Human', 'Mako Bot hard', 'Tansy Bot easy', 'Sable Bot easy']);
    assert.equal(await focused(ayla), 'level-Mako-hard', 'it stays where it was');
    await key('Tab');
    assert.equal(await page.getByRole('button', { name: 'Remove Mako', exact: true }).evaluate(button => button === document.activeElement), true);

    // The row has gone, and the keyboard goes on with the seat that is free now.
    await key('Enter');
    await shows([ayla], ['Ayla Human', 'Tansy Bot easy', 'Sable Bot easy', 'Free seat'], '4 Off Shuffled');
    assert.equal(await page.getByRole('button', { name: 'Add bot to seat 4', exact: true }).evaluate(button => button === document.activeElement), true);
    await page.waitForTimeout(400);      // two presses in no time count as one, see ui.js
    await key('Enter');
    await shows([ayla], ['Ayla Human', 'Tansy Bot easy', 'Sable Bot easy', 'Mako Bot hard'], '4 Off Shuffled');
    assert.equal(await focused(ayla), 'level-Mako-hard');
    await page.getByRole('switch', { name: 'Fill empty seats with AI' }).focus();
    await key('Space');
    await shows([ayla], ['Ayla Human', 'Tansy Bot easy', 'Sable Bot easy', 'Mako Bot hard']);

    // Somebody joins, and the rows move. Whoever was about to choose a level still is.
    await levels('Sable').getByRole('radio', { name: 'Easy' }).focus();
    const ben = await enter(code, 'Ben');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Tansy Bot easy', 'Sable Bot easy']);
    assert.equal(await focused(ayla), 'level-Sable-easy');

    // A double click removes one bot, and not also the next one, which has moved up under the pointer.
    await page.dblclick('[data-do="room-free:Tansy"]');
    await shows([ayla, ben], ['Ayla Human', 'Ben Human', 'Sable Bot easy', 'Free seat'], '4 Off Shuffled');
    assert.equal(await ben.page.locator('.room-cols :is(input, button):not(.chat *)').count(), 0, 'a guest has nothing to press there');
  });
});
