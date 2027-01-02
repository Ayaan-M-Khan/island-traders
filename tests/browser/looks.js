/* looks.js: statistics, finished games, calls, themes, colours and easier reading, in a real browser.
 *
 *   node --test tests/browser/looks.js
 *
 * Each of these is used as a player would, and the page is asked what has become of it. With SHOTS=folder it leaves a
 * picture of the result and of every theme there.
 */
'use strict';

const { it, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { IT, launch, open, watched, scene } = require('./page.js');
const { playGame } = require('../load.js');
const { missing } = require('./engines.js');

const { State: S, Rules: R } = IT, { SHOTS } = process.env;
const browser = launch(), PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

function test(name, options, play) {
  it(name, { timeout: 60000 }, async t => {
    const b = await browser;
    if (typeof b === 'string' || missing(options.needs)) return t.skip(missing(options.needs) || b);
    const g = await open(b, options);
    try { await watched(name, () => [g.page], () => play(g)); } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}
after(async () => { const b = await browser; if (b.close) await b.close(); });

const shot = (g, name) => SHOTS && g.page.screenshot({ path: path.join(SHOTS, `looks-${name}.png`) });
const show = (g, name) => g.page.evaluate(name => IT.Dialogs.open(name), name);
const setting = (g, key) => g.page.evaluate(key => JSON.parse(localStorage.getItem('island-traders-settings'))[key], key);
const games = g => g.page.evaluate(() => JSON.parse(localStorage.getItem('island-traders-history')) || []);

/* A game between computers that stops in front of the winning move, which the person in seat 0 then makes. */
function nearlyWon(players = 4, seed = 3) {
  for (; ; seed++) {
    let before = null, last = null;
    const { state } = playGame(IT, { players, seed, onMove(s, a) { if (s.phase === 'over') last = a; else before = JSON.stringify(s); } });
    if (state.winner !== 0 || !last) continue;
    const s = JSON.parse(before);
    s.players[0].human = true;
    return { s, last };
  }
}
const inside = g => g.page.evaluate(() => {
  const box = [...document.querySelectorAll('dialog')].pop(), body = box.querySelector('.dialog-body'), wide = body.getBoundingClientRect();
  const out = [...body.querySelectorAll('.paper, .chart, table, th, td, .fold')].filter(n => n.checkVisibility()).filter(n => { const r = n.getBoundingClientRect(); return r.width && (r.left < wide.left - 1 || r.right > wide.right + 1); });
  return { scroll: body.scrollWidth > body.clientWidth, out: out.map(n => n.className || n.textContent), cut: [...body.querySelectorAll('.charts thead th')].filter(n => n.checkVisibility() && n.scrollWidth > n.clientWidth).map(n => n.textContent) };
});
const NEAT = { scroll: false, out: [], cut: [] };

for (const [where, device] of [['a laptop', {}], ['a phone', PHONE]]) {
  test(`a game that is won shows its statistics and stays in the list: ${where}`, device, async g => {
    const { s, last } = nearlyWon();
    await g.stage(s);
    await g.page.evaluate(() => { const { now } = Date; Date.now = () => now() + 60000; for (let i = 0; i < 20; i++) { const last = Date.now; Date.now = () => last() + 60000; IT.game.setPaused(false); } });
    await g.rival(last);                 // an ordinary move, through the controller
    await g.page.waitForSelector('#result-title');
    assert.equal(await g.title(), 'You win the island!');
    assert.match(await g.text('#result-text'), /Played for 20 min\./);
    const end = await g.page.evaluate(() => IT.game.state), cells = (await g.texts('.charts .six tbody td')).map(Number);
    assert.deepEqual(end.players.map((p, id) => cells.slice(id * 6, id * 6 + 6)), end.stats.players.map(({ got }) => [...Object.values(got), Object.values(got).reduce((a, b) => a + b)]));
    assert.deepEqual((await g.texts('.chart .chart-value')).map(Number), end.stats.rolls);
    assert.deepEqual(await inside(g), NEAT);
    await shot(g, device === PHONE ? 'result-phone' : 'result');
    // The numbers of the charts are there as tables too, for the keyboard and for screen readers.
    const summary = g.page.locator('.chart-table summary').first();
    await summary.focus();
    await g.key('Enter');
    assert.equal((await g.texts('.chart-table[open] tbody tr')).length, 11);
    assert.deepEqual((await g.texts('.chart-table[open] tbody td:nth-child(2)')).map(Number), end.stats.rolls);
    await g.page.locator('.chart-table summary').nth(1).click();
    const totals = await g.texts('.charts .paper:nth-child(2) tbody tr:last-child td');
    assert.deepEqual(totals.map(Number), end.players.map(p => S.score(end, p.id).total));
    assert.deepEqual(await inside(g), NEAT);

    const [entry, ...more] = await games(g);
    assert.equal(more.length, 0);
    assert.deepEqual([entry.winner, entry.turns, entry.players.map(p => p.points)], [0, end.turn, end.players.map(p => S.score(end, p.id).total)]);
    await g.press('close');
    await g.page.reload();
    await show(g, 'history');
    assert.match((await g.texts('.played'))[0], /You won.*20 min.*tiles.*turns/);
    await g.press('played:0');
    assert.deepEqual((await g.texts('.played-stats .chart-value')).map(Number), end.stats.rolls);
    assert.deepEqual(await inside(g), NEAT);
    await g.press('forget-ask');
    assert.equal((await games(g)).length, 1, 'it asks first');
    await g.press('forget');
    assert.equal((await games(g)).length, 0);
    assert.match(await g.text('.games-none'), /No finished game yet/);
  });
}

test('the list keeps the last thirty games, each of them once, and survives rubbish', {}, async g => {
  const { s } = nearlyWon();
  const sizes = await g.page.evaluate(s => {
    const KEY = 'island-traders-history', size = () => IT.History.list().length, seen = [];
    Object.assign(s, { phase: 'over', winner: 0 });
    for (let i = 0; i < 40; i++) { s.boardSeed = i; IT.History.add(s, 0); IT.History.add(s, 0); if (i === 4) seen.push(size()); }
    seen.push(size(), IT.History.list()[0].id.startsWith('39-'));
    const all = JSON.parse(localStorage.getItem(KEY));
    all[0].players[0].color = 'red;background:url(x)'; all[1].stats.rolls = 'many'; all[2] = null; all[3].players[1].name = '<img src=x>';
    localStorage.setItem(KEY, JSON.stringify(all));
    seen.push(size());
    IT.Dialogs.open('history');
    seen.push(document.querySelectorAll('dialog img').length);
    localStorage.setItem(KEY, '{"a":');
    return [...seen, size()];
  }, s);
  assert.deepEqual(sizes, [5, 30, true, 27, 0, 0]);
});

test('only the time that is played counts', { speed: 1 }, async g => {
  const time = () => g.page.evaluate(() => IT.game.played);
  await g.stage(scene([{ timber: 4 }, {}, {}, {}], { boardSeed: await g.page.evaluate(() => IT.game.state.boardSeed) }));      // on the island that is being played
  // A clock that the test moves by hand. setPaused() and every move look at it.
  await g.page.evaluate(() => { const start = Date.now(); window.add = 0; Date.now = () => start + add; IT.game.setPaused(false); });
  const pass = ms => g.page.evaluate(ms => { add += ms; }, ms), move = () => g.rival({ type: 'marketTrade', player: 0, give: 'timber', get: 'ore' });
  const before = await time();
  await pass(30000);
  await g.page.evaluate(() => IT.game.setPaused(true));
  await pass(50000);                                                 // a pause
  await g.page.evaluate(() => IT.game.setPaused(false));
  await pass(10000);
  await show(g, 'rules');
  await pass(50000);                                                 // reading the rules holds the game
  await g.press('close');
  await move();
  const played = await time() - before;
  assert.ok(played >= 40000 && played < 46000, played + ' ms');
  await pass(3600000);                                               // the computer was asleep for an hour
  await g.page.evaluate(() => IT.game.setPaused(true));
  const slept = await time() - before - played;
  assert.ok(slept <= 65000, slept + ' ms');
  const saved = await time();
  await g.page.reload();
  const again = await time();
  assert.ok(again >= saved && again - saved < 2000, `it is kept when the page closes, and the time in between does not count: ${saved}, ${again}`);
  await g.page.evaluate(() => IT.game.newGame());
  assert.ok(await time() < 2000, 'a new game begins at zero');
});

test('a game from an older version opens, goes on, and says what is missing', {}, async g => {
  const { s, last } = nearlyWon();
  delete s.stats;
  await g.page.evaluate(() => { IT.game.hold(true); });
  await g.page.evaluate(s => { addEventListener('pagehide', () => localStorage.setItem('island-traders-game', JSON.stringify(s))); }, s);
  await g.page.reload();
  assert.equal(await g.page.evaluate(() => IT.game.state.turn), s.turn, 'the old game is on the table');
  await g.rival(last);
  await g.page.waitForSelector('#result-title');
  assert.match(await g.text('.late'), new RegExp(`before turn ${s.turn} is missing`));
});

test('calls for your turn and for an offer, only with sound and only if wanted', { needs: 'sound' }, async g => {
  await g.page.evaluate(() => { window.heard = []; const { playCue, play } = IT.Audio; IT.Audio.playCue = (...a) => { const cue = IT.AudioConfig.planCue(...a); if (cue) heard.push(cue.sound); return playCue(...a); }; });
  const heard = () => g.page.evaluate(() => heard.splice(0)), played = () => g.page.evaluate(() => IT.Audio.getDebugInfo().recentSounds.map(s => s.name).filter(n => n.startsWith('cue')));
  const offer = async () => {
    const s = scene([{ ore: 1 }, { timber: 2 }, {}, {}], { current: 1 });
    await g.stage(s);
    await g.rival({ type: 'proposeTrade', player: 1, give: { timber: 1 }, get: { ore: 1 }, to: [0] });
  };
  await offer();
  assert.deepEqual(await heard(), ['cueOffer']);
  await g.page.waitForTimeout(100);
  assert.deepEqual(await played(), [], 'the sound is off, so nothing is played');
  await g.page.evaluate(() => IT.game.setSetting('sound', true));
  await g.press('decline');
  await offer();
  await g.page.waitForFunction(() => IT.Audio.getDebugInfo().recentSounds.some(s => s.name === 'cueOffer'));
  await g.press('decline');
  await g.stage(scene([{}, {}, {}, {}], { current: 3 }));
  await g.rival({ type: 'endTurn', player: 3 });
  await g.page.waitForFunction(() => IT.Audio.getDebugInfo().recentSounds.some(s => s.name === 'cueTurn'));
  assert.equal(await g.page.evaluate(() => IT.Audio.getDebugInfo().errors), 0, 'both can really be played');

  await heard();
  await show(g, 'settings');
  await g.pick('cues');
  assert.equal(await setting(g, 'cues'), false);
  await g.press('close');
  await offer();
  assert.deepEqual(await heard(), [], 'the switch is off');
});

test('a theme changes the island at once, is remembered, and leaves the view alone', {}, async g => {
  const { state: s } = playGame(IT, { seed: 8, maxTurns: 50, human: false });
  s.players[0].human = true;
  while (s.proposal || s.phase !== 'roll' || s.current) R.perform(s, IT.AI.next(s, S.waitingOn(s)[0]));
  await g.stage(s);
  await g.page.evaluate(() => IT.game.hold(true));
  const look = () => g.page.evaluate(() => ({
    sea: getComputedStyle(document.documentElement).getPropertyValue('--ocean-lo').trim(), tile: document.querySelector('.ba-tile-timber use').getAttribute('fill'),
    picture: document.querySelector('#map-pictures image').getAttribute('href').length > 0 && document.querySelector('#map-pictures image').getAttribute('href'), view: document.getElementById('board-map').getAttribute('viewBox'),
    pieces: document.querySelectorAll('.map-roads > *, .map-buildings > *').length, card: IT.RES_INFO.timber.color
  }));
  const classic = await look(), seen = new Set([classic.tile]);
  for (const theme of ['ember', 'frost', 'moon']) {
    await show(g, 'settings');
    await g.pick('theme', theme);
    await g.press('close');
    const now = await look();
    assert.ok(!seen.has(now.tile));
    seen.add(now.tile);
    assert.notEqual(now.picture, classic.picture);
    assert.notEqual(now.sea, classic.sea);
    assert.equal(now.card, now.tile, 'the cards have the colour of the land');
    assert.deepEqual([now.view, now.pieces], [classic.view, classic.pieces]);
    await g.state();
    await g.page.waitForTimeout(250);
    await shot(g, theme);
  }
  await g.page.reload();
  assert.equal(await g.page.evaluate(() => document.documentElement.dataset.theme), 'moon');
  assert.equal(await setting(g, 'theme'), 'moon');
  await g.page.evaluate(() => IT.game.setSetting('theme', 'classic'));
  assert.deepEqual({ ...await look(), view: 0, picture: 0 }, { ...classic, view: 0, picture: 0 });
});

test('everybody can have another colour, two people swap, and the marks stay', {}, async g => {
  await g.stage(scene([{}, {}, {}, {}]));
  const colors = () => g.page.evaluate(() => ({
    seats: IT.SEATS.slice(0, 4).map(s => s.colorName), plaques: [...document.querySelectorAll('.plaque')].map(p => p.style.getPropertyValue('--pc')),
    marks: [...document.querySelectorAll('.plaque')].map(p => decodeURIComponent(getComputedStyle(p).getPropertyValue('--badge')).match(/<path d='?"?([^'"]+)/)[1]),
    board: IT.SEATS.slice(0, 4).map(s => document.querySelector('.map-buildings').innerHTML.includes(s.color))
  }));
  const before = await colors();
  assert.equal(new Set(before.marks).size, 4);
  await show(g, 'settings');
  await g.press('colors');
  await g.pick('color-0', 'yellow');
  await g.pick('color-2', 'blue');
  const now = await colors();
  assert.deepEqual(now.seats, ['yellow', 'white', 'blue', 'black']);
  assert.deepEqual(now.marks, before.marks);
  assert.deepEqual(now.board, [true, true, true, true], 'the pieces have changed too');
  assert.equal(now.plaques[0], '#f5d90a');
  assert.match(await g.page.getAttribute('#color-1-blue', 'aria-label'), /blue, now Tansy’s/);
  await g.state();
  await g.page.reload();
  assert.deepEqual((await colors()).seats, now.seats, 'remembered');
  await show(g, 'setup');
  await g.press('colors');
  await g.press('usual');
  assert.deepEqual((await colors()).seats, before.seats);
});

test('a room can send the colours along', {}, async g => {
  const all = ['pink', 'sky', 'brown', 'plum', 'red', 'blue', 'white'];
  const got = await g.page.evaluate(all => {
    const bad = IT.game.house({ colors: ['red', 'red'] }).colors;
    const house = IT.game.house({ players: 3, colors: all });
    IT.Room.isHost = () => true; IT.Room.isGuest = () => false; IT.Room.share = () => {};
    IT.game.beginOnline(house, ['Ana', 'Ben', 'Cleo'].map(name => ({ name, human: true, level: 'normal' })), 5);
    const online = IT.SEATS.map(s => s.colorName), view = IT.State.viewFor(IT.game.state, 1).settings.colors, can = IT.game.canSet('colors');
    IT.game.goSolo();
    return { bad, same: house.colors === all, online, view, can, solo: IT.SEATS.map(s => s.colorName)[0] };
  }, all);
  assert.deepEqual(got, { bad: null, same: true, online: all, view: all, can: false, solo: 'red' });
});

test('a guest keeps the finished game as well, with everything that was counted', {}, async g => {
  let before = null;
  const seats = ['Ana', 'Ben', 'Cleo'].map(name => ({ name, human: true, level: 'normal' }));
  const { state: end } = playGame(IT, { seats, seed: 21, onMove(s) { if (s.phase !== 'over') before = S.viewFor(s, 1); } });
  await g.page.evaluate(([before, end]) => {
    IT.Room.isHost = () => false; IT.Room.isGuest = () => true;
    IT.game.enter(before, 1);
    IT.game.receive(end, [{ type: 'win', player: end.winner }], null);
    IT.game.receive(structuredClone(end), [], null);          // the same once more, as after a reload
  }, [before, S.viewFor(end, 1)]);
  const [entry, ...more] = await games(g);
  assert.equal(more.length, 0);
  assert.deepEqual([entry.online, entry.seat, entry.winner, entry.stats], [true, 1, end.winner, end.stats]);
  await g.page.waitForSelector('#result-title');
  assert.deepEqual((await g.texts('.chart .chart-value')).map(Number), end.stats.rolls);
});

test('large labels and high contrast work at once, and are remembered', {}, async g => {
  await g.stage(scene([{}, {}, {}, {}]));
  const size = () => g.page.evaluate(() => ({ number: document.querySelector('.ba-token text').getBoundingClientRect().height, sign: document.querySelector('.seat-sign').getBoundingClientRect().height,
    ink: getComputedStyle(document.body).color, ring: getComputedStyle(document.querySelector('.ba-token circle')).stroke }));
  const before = await size();
  await show(g, 'settings');
  await g.pick('bigLabels');
  await g.pick('contrast');
  await g.page.waitForFunction(h => document.querySelector('.ba-token text').getBoundingClientRect().height > h * 1.25, before.number).catch(() => { /* the next line says what is wrong */ });
  const now = await size();
  assert.ok(now.number > before.number * 1.25 && now.sign > before.sign * 1.25, JSON.stringify([before, now]));
  assert.notEqual(now.ink, before.ink);
  assert.equal(now.ring, 'rgb(0, 0, 0)');
  await g.press('close');
  await shot(g, 'contrast');
  await g.page.reload();
  assert.deepEqual(await g.page.evaluate(() => ['high-contrast', 'big-labels'].map(c => document.documentElement.classList.contains(c))), [true, true]);
  // The numbers do not run into the pieces at the corners of their tile.
  assert.deepEqual(await g.clashes(), []);
});
