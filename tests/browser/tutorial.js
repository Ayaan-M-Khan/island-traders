/* tutorial.js: the tutorial from its first step to its last, in a real browser.
 *
 *   node --test tests/browser/tutorial.js
 *
 * It needs Playwright with Chromium. Without them every test is skipped, and says so. With LOOK set to a folder, every step leaves
 * a picture there.
 */
'use strict';

const { it, after } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { launch, open, watched } = require('./page.js');

const browser = launch();
function test(name, options, play) {
  it(name, { timeout: 90000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    try { await watched(name, () => [g.page], () => play(g)); } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}
after(async () => { const b = await browser; if (b.close) await b.close(); });

const LAPTOP = {}, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const ASIDE = { ...PHONE, viewport: { width: 844, height: 390 } }, SMALL = { ...PHONE, viewport: { width: 375, height: 553 } };

const saved = g => g.page.evaluate(() => localStorage.getItem('island-traders-game'));
const title = g => g.page.evaluate(() => { const h = document.querySelector('.coach h2'); return h && h.textContent; });
const reached = (g, name) => g.page.waitForFunction(name => { const h = document.querySelector('.coach h2'); return !!h && h.textContent === name; }, name).catch(async () => assert.equal(await title(g), name));
const start = g => g.page.evaluate(() => IT.Tutorial.start());

/* What is wrong with the card now? It has to be in sight, and must not lie on what it points at. */
const flaws = g => g.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
  const found = [], card = document.querySelector('.coach').getBoundingClientRect(), mark = document.querySelector('[data-coach]'), ring = document.querySelector('.coach-ring:not([hidden])');
  if (card.left < 0 || card.top < 0 || card.right > innerWidth || card.bottom > innerHeight) found.push(`the card is out of sight: ${[card.left, card.top, card.right, card.bottom].map(Math.round)}`);
  for (const node of [mark, ring].filter(Boolean)) {
    const r = node.getBoundingClientRect(), [x, y] = [r.left + r.width / 2, r.top + r.height / 2], there = document.elementFromPoint(x, y);
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) found.push('what it points at is out of sight');
    else if (there && there.closest('.coach')) found.push('the card covers what it points at');
  }
  const last = document.querySelector('.coach-next:not([hidden])');
  if (last && !last.checkVisibility()) found.push('there is no way on');
  done(found);
}))));

/* Everything that a player does, by pressing what is marked. */
async function play(g, name, device) {
  const looks = async step => {
    await reached(g, step);
    await g.page.waitForTimeout(60);
    assert.deepEqual(await flaws(g), [], step);
    if (process.env.LOOK) { await g.page.waitForTimeout(500); await g.page.screenshot({ path: join(process.env.LOOK, `${name} ${String(shot++).padStart(2, '0')}.png`) }); }
  };
  let shot = 1;
  const go = () => (device.hasTouch ? g.page.tap('.coach-next') : g.page.click('.coach-next')), only = async () => { const spots = await g.offered(); assert.equal(spots.length, 1, 'one place glows'); return spots[0]; };
  const build = async (step, command, kind) => {
    await looks(step);
    if (device.hasTouch) {        // there it is in a sheet
      await g.press('build');
      await looks(step);
    }
    await g.press(command);
    await looks(step);
    await g.place(kind, await only());
  };
  await looks('Learn by playing');
  await go();
  await looks('Place an outpost');
  await g.place('vertex', await only());
  await looks('Add a road');
  await g.place('edge', await only());
  await looks('Roll the dice');
  await g.press('roll');
  await looks('You collect');
  await go();
  await build('Build a road', 'road', 'edge');
  await build('Build an outpost', 'outpost', 'vertex');
  await looks('This port is yours');
  await go();
  await looks('Trade at the port');
  await g.press('trade');
  await looks('Trade at the port');
  await g.pick('give', 'sheep');
  await looks('Trade at the port');
  await g.pick('take', 'ore');
  await looks('Trade at the port');
  await g.press('market');
  await looks('Your first trade link');
  await go();
  await looks('End your turn');
  await g.press('end');
  await looks('Roll again');
  await g.press('roll');
  await looks('A 7: the raider');
  await g.place('hex', (await g.offered())[0]);
  await looks('You took an ore');
  await go();
  await build('Build a haven', 'haven', 'vertex');
  await looks('You win!');
  assert.deepEqual(await g.page.evaluate(() => [IT.game.state.winner, IT.State.score(IT.game.state, 0).total]), [0, 4]);
  await go();
  assert.equal(await g.page.locator('.coach, .coach-ring, [data-coach]').count(), 0, 'nothing of it stays');
}

for (const [name, device] of Object.entries({ laptop: LAPTOP, phone: PHONE, 'phone on its side': ASIDE, 'small phone': SMALL })) {
  test(`from the first step to the last: ${name}`, device, async g => {
    // A game of one's own has begun. Neither what is saved nor what is on the table may change.
    for (const kind of ['vertex', 'edge']) await g.place(kind, (await g.offered())[0]);
    await g.until(s => s.current === 0 && s.setup.index > 2);
    const before = await saved(g), table = await g.page.evaluate(() => JSON.stringify(IT.game.state));
    await g.press('menu');
    await g.press('tutorial');
    assert.equal(await g.page.evaluate(() => IT.game.state.lesson), true);
    await play(g, name, device);
    assert.equal(await saved(g), before, 'the saved game');
    assert.equal(await g.page.evaluate(() => JSON.stringify(IT.game.state)), table, 'the game on the table');
    assert.equal(await g.title(), 'Khantan', 'back in the menu, where it began');
    await g.press('close');
    await g.page.reload();
    assert.equal(await g.page.evaluate(() => JSON.stringify(IT.game.state)), table, 'and after a reload');
    await g.place('vertex', (await g.offered())[0]);
    assert.notEqual(await saved(g), before, 'from here on it is saved again');
  });
}

test('with the keyboard alone', {}, async g => {
  const { page } = g, enter = async step => { await reached(g, step); await page.waitForTimeout(400); await g.key('Enter'); };      // two presses within a moment count as one
  const before = await saved(g);
  await g.key('Tab');
  await g.press('menu');
  await page.focus('[data-do="tutorial"]');
  await g.key('Enter');
  for (const step of ['Learn by playing', 'Place an outpost', 'Add a road', 'Roll the dice', 'You collect']) await enter(step);
  for (const step of ['Build a road', 'Build an outpost']) { await enter(step); await page.waitForTimeout(400); await g.key('Enter'); }
  await enter('This port is yours');
  await reached(g, 'Trade at the port');
  await g.key('t');
  await page.waitForSelector('dialog .coach');
  await page.focus('input[name="give"][value="sheep"]');
  await g.key('Space');
  await page.focus('input[name="take"][value="ore"]');
  await g.key('Space');
  await page.focus('dialog [data-do="market"]');
  for (const step of ['Trade at the port', 'Your first trade link', 'End your turn', 'Roll again', 'A 7: the raider', 'You took an ore', 'Build a haven']) await enter(step);
  await page.waitForTimeout(400);
  await g.key('Enter');
  await enter('You win!');
  assert.equal(await g.title(), 'Khantan');
  assert.equal(await saved(g), before);
});

test('leaving at any time, and nothing else gets in the way meanwhile', {}, async g => {
  const before = await saved(g), seed = await g.page.evaluate(() => IT.game.state.boardSeed);
  await start(g);
  await g.page.click('.coach-next');
  for (const command of ['new', 'restart', 'pause', 'online']) assert.equal(await g.why(command), 'Leave the tutorial first.', command);
  assert.equal(await g.why('roll'), 'Not in this step of the tutorial.');
  await g.place('vertex', (await g.offered())[0]);
  await reached(g, 'Add a road');
  // The settings are the player's own, also now. But there is no new game behind them.
  await g.press('settings');
  await g.page.waitForSelector('.coach', { state: 'hidden', timeout: 3000 });      // it waits while something is read
  assert.equal(await g.page.locator('dialog [data-do="new"]').count(), 0);
  await g.pick('pace', 'fast');
  await g.press('close');
  await g.page.waitForSelector('.coach');
  await g.page.evaluate(() => { IT.game.newGame(); IT.game.restart(); });
  assert.equal(await title(g), 'Add a road');
  await g.page.click('.coach [data-coach-do="leave"]');
  assert.deepEqual(await g.page.evaluate(() => [IT.game.state.boardSeed, IT.game.state.lesson, IT.game.state.settings.pace, document.querySelectorAll('.coach').length]), [seed, undefined, 'fast', 0]);
  assert.equal(await g.title(), null, 'it began on the board, so it ends there');
  assert.equal(await saved(g), before);
  // And a reload in the middle of it.
  await start(g);
  await g.page.click('.coach-next');
  await g.place('vertex', (await g.offered())[0]);
  await g.page.reload();
  assert.deepEqual(await g.page.evaluate(() => [IT.game.state.boardSeed, document.querySelectorAll('.coach').length]), [seed, 0]);
});

test('another trade than the one that is needed is refused, and the dialog says why', {}, async g => {
  await start(g);
  await g.page.evaluate(() => {
    const { act, seat } = IT.game, next = () => document.querySelector('.coach-next').click(), ids = () => IT.Tutorial.STEPS.find(s => s.title === document.querySelector('.coach h2').textContent);
    const step = () => new Promise(requestAnimationFrame), move = action => { const { ok, error } = act({ player: seat, ...action }); if (!ok) throw new Error(error); return step(); };
    return (async () => {
      next(); await step();
      await move({ type: 'setupOutpost', vertex: ids().ids(IT.game.state)[0] });
      await move({ type: 'setupRoad', edge: ids().ids(IT.game.state)[0] });
      await move({ type: 'roll' });
      next(); await step();
      await move({ type: 'buildRoad', edge: ids().ids(IT.game.state)[0] });
      await move({ type: 'buildOutpost', vertex: ids().ids(IT.game.state)[0] });
      next(); await step();
    })();
  });
  await g.press('trade');
  await g.pick('give', 'sheep');
  await g.pick('take', 'clay');
  await g.press('market');
  assert.match(await g.text('.deal-note.news'), /take ore this time/);
  assert.equal(await g.page.evaluate(() => IT.game.state.players[0].hand.sheep), 2);
});

test('a newcomer gets the offer once, and the More sheet always has it', { ...PHONE }, async g => {
  const fresh = await g.page.context().browser().newContext(PHONE), page = await fresh.newPage();
  try {
    await page.goto(g.page.url());
    assert.equal(await page.textContent('.menu [data-do="tutorial"]'), 'New here? Tutorial');
    await page.reload();
    assert.equal(await page.locator('.menu').count(), 0);
    await page.tap('.brand button');
    assert.equal(await page.textContent('.menu [data-do="tutorial"]'), 'Tutorial');
  } finally { await fresh.close(); }
  await g.press('tutorial');
  assert.equal(await title(g), 'Learn by playing');
});
