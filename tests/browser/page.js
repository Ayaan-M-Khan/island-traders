/* page.js: the eyes and hands of a player, for the tests in this folder.
 *
 * launch() starts a browser, or says why there is none. scene() lays out the middle of a game.
 * open() opens the real page, straight from the folder, in a window with its own storage. What it
 * returns has three kinds of tools:
 *
 *   look    state() reads the game and insists that the screen shows the same. The others read more.
 *   act     press() a button, place() something on the map, pick() and count() in a dialog, hit a key().
 *   set up  stage() a situation and rig() the dice, but never the move that is being tested.
 *
 * The page answers every click at once, so nothing here has to wait, except for the rivals.
 */
'use strict';

const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const IT = require('../load.js').load();

const { State: S, RESOURCES: RES, Board: { topo } } = IT;
const PAGE = pathToFileURL(join(__dirname, '..', '..', 'index.html')).href;

/* ---- The browser ---------------------------------------------------------------------------- */

/* Playwright is not part of the game. It may be installed here, on NODE_PATH, or globally. */
function findPlaywright() {
  const globally = () => join(execSync('npm root -g', { stdio: 'pipe' }).toString().trim(), 'playwright');
  for (const where of [() => 'playwright', globally]) {
    try { return require(where()); } catch (e) { /* look in the next place */ }
  }
  return null;
}

/* A browser, or a sentence that says why there is none. BROWSER chooses the engine. Where the tests have to run, NEED_BROWSER
 * makes a missing browser a failure. */
const ENGINE = process.env.BROWSER || 'chromium';
async function launch() {
  const playwright = findPlaywright(), no = why => { if (process.env.NEED_BROWSER) throw new Error(why); return why; };
  if (!playwright) return no('Playwright is not installed. Get it with: npm install -g playwright');
  try {
    const browser = await playwright[ENGINE].launch(ENGINE === 'firefox' ? { firefoxUserPrefs: FIREFOX } : {});
    return ENGINE === 'chromium' ? browser : adapt(browser);
  } catch (e) {
    if (!/Executable doesn't exist/.test(e.message)) throw e;
    return no('Playwright has no browser yet. Get one with: npx playwright install ' + ENGINE);
  }
}

/* Two pages on one computer may talk to each other, and pages that are not in front do not slow down. */
const FIREFOX = {
  'media.peerconnection.ice.loopback': true, 'media.peerconnection.ice.obfuscate_host_addresses': false, 'dom.min_background_timeout_value': 4,
  'dom.timeout.enable_budget_timer_throttling': false
};
/* Firefox has no mobile mode, and only Chromium has a wire to its insides. What goes over that wire here is keys and
 * fingers. Elsewhere the keys go through Playwright, and the fingers are events made in the page. */
function adapt(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ isMobile, ...options } = {}) => {
    const context = await newContext(ENGINE === 'firefox' ? options : { isMobile, ...options });
    context.newCDPSession = async page => {
      let held = [];
      return {
        async send(what, { type, key, touchPoints = [] }) {
          if (what === 'Input.dispatchKeyEvent') return page.keyboard[type === 'keyUp' ? 'up' : 'down'](key);
          if (what !== 'Input.dispatchTouchEvent') throw new Error(`${ENGINE} cannot do ${what}`);
          const now = touchPoints.map((p, i) => ({ id: p.id || i, x: p.x, y: p.y }));
          await page.evaluate(finger, [type, held, now]);
          held = now;
        }
      };
    };
    return context;
  };
  return browser;
}
/* Runs in the page. */
function finger([type, before, now]) {
  const on = window.fingers || (window.fingers = new Map());
  const fire = (name, { id, x, y }, more) => {
    const node = on.get(id).node;
    node.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, composed: true, pointerId: id + 10, pointerType: 'touch', isPrimary: id === 0, clientX: x, clientY: y, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1, ...more }));
  };
  for (const p of now) {
    if (!on.has(p.id)) { on.set(p.id, { node: document.elementFromPoint(p.x, p.y) || document.body, x: p.x, y: p.y, far: false }); fire('pointerdown', p); continue; }
    const f = on.get(p.id);
    if (Math.hypot(p.x - f.x, p.y - f.y) > 10) f.far = true;
    fire('pointermove', p);
  }
  for (const p of before) {
    if (now.some(q => q.id === p.id)) continue;
    const { node, far } = on.get(p.id);
    fire(type === 'touchCancel' ? 'pointercancel' : 'pointerup', p);
    on.delete(p.id);
    if (!far && type !== 'touchCancel' && before.length === 1) node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y, detail: 1 }));
  }
}

/* Play, and if that goes wrong, take a picture of every window before they close. */
async function watched(name, pages, play) {
  try { return await play(); } catch (e) {
    if (process.env.SHOTS) {
      for (const [i, page] of pages().entries()) {
        const file = join(process.env.SHOTS, `${ENGINE} ${name.replace(/[^\w ]+/g, '').slice(0, 80)}${i ? ' ' + (i + 1) : ''}.png`);
        await page.screenshot({ path: file, timeout: 5000 }).catch(() => { /* it has gone */ });
      }
    }
    throw e;
  }
}

/* ---- Scenes ------------------------------------------------------------------------------------ */

/* The path between two corners. */
const path = (a, b) => topo.edges.find(e => e.a === Math.min(a, b) && e.b === Math.max(a, b)).id;

/* Give out cards. The rest of the 19 of each kind stays in the supply. */
function deal(s, hands) {
  s.players.forEach((p, id) => { p.hand = { ...S.emptyHand(), ...hands[id] }; });
  for (const r of RES) s.supply[r] = 19 - s.players.reduce((n, p) => n + p.hand[r], 0);
}

/* The middle of a game on the charted island, always the same: two outposts and two roads each, the
 * turn of the first player, and only the cards that are handed out here. Places have the numbers of
 * IT.Board.topo. With `seats`, a list of { name, human }, it is an online game. There are no ports, which
 * would change the market rate of whoever lives beside one. ports.js has tests for them. */
const HOMES = [[18, 43], [2, 32], [12, 38], [25, 36]];
const PATHS = [[[18, 9], [43, 44]], [[2, 3], [32, 41]], [[12, 22], [38, 39]], [[25, 26], [36, 37]]];
function scene(hands = [], { seats, players = seats ? seats.length : 4, ...more } = {}) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, board: 'charted', players, offers: false }, 1, 1, seats);
  for (let player = 0; player < players; player++) {
    for (const v of HOMES[player]) s.buildings[v] = { player, type: 'outpost' };
    for (const ends of PATHS[player]) s.roads[path(...ends)] = player;
  }
  deal(s, hands);
  return Object.assign(s, { phase: 'main', turn: 9, dice: [3, 5], ports: [] }, more);
}

/* ---- Inside the page ------------------------------------------------------------------------- */

/* Runs before the game does, and again after a reload. */
function prepare({ speed, seed }) {
  // Short waits get shorter, so that rivals think fast. What is there to be read stays as long as ever.
  // And so does the half second after which a finger holds a button, or every slow tap would be one.
  const { setTimeout } = window;
  window.speed = speed;
  window.setTimeout = (run, ms, ...rest) => setTimeout(run, ms < 1600 && ms !== 500 ? ms * window.speed : ms, ...rest);
  // The same chances every time, so that a test plays the same game every time.
  Math.random = () => (seed = seed * 48271 % 2147483647) / 2147483647;

  /* Tools for the functions below. Buttons and words are looked up in the topmost dialog, if there is one. */
  window.all = (q, box = document.querySelector('dialog:last-of-type') || document) => [...box.querySelectorAll(q)];
  window.words = node => node.textContent.replace(/\s+/g, ' ').trim();
  /* Everything one can point at on the map, where a thing is drawn, and how far apart two things are. */
  window.places = () => {
    const { vertices, hexes, edges } = IT.Board.topo;
    const half = (a, b, axis) => (vertices[a][axis] + vertices[b][axis]) / 2;
    return { vertex: vertices, hex: hexes, edge: edges.map(({ id, a, b }) => ({ id, x: half(a, b, 'x'), y: half(a, b, 'y') })) };
  };
  window.spot = node => { const [x, y] = node.getAttribute('transform').match(/-?[\d.]+/g); return { x: +x, y: +y }; };
  window.apart = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
}

/* The state, and next to it what a player sees, in the same words: numbers in the panels, and on
 * the map every piece with its place and the seat whose colour it has. */
function look() {
  const see = (q, box = document) => all(q, box), number = node => +node.textContent.match(/\d+/)[0];
  const at = (kind, node) => places()[kind].find(p => apart(p, spot(node)) < 20).id;   // tokens stand off centre
  const player = node => IT.SEATS.findIndex(seat => node.innerHTML.includes(seat.color));
  const word = (node, prefix) => node.classList[1].slice(prefix.length);
  const tokens = Object.fromEntries(see('.ba-token').map(t => [at('hex', t), number(t)]));
  return {
    state: IT.game.state,
    seat: IT.game.seat,
    offered: see('.pick').map(p => at(document.querySelector('#board-map').dataset.picks, p)).sort((a, b) => a - b),
    shown: {
      points: number(document.querySelector('.vp') || document.querySelectorAll('.plaque-points')[IT.game.seat]),      // a small screen has only the players
      hand: Object.fromEntries(see('.res-card[data-res]').map(c => [c.dataset.res, number(c)])),
      dice: see('.dice .die').map(d => see('circle', d).length / 2),                   // a pip is two circles
      plaques: see('.plaque').map(p => see('.plaque-points, .plaque-stats li', p).map(number).slice(0, 4)),
      tiles: see('.ba-tile').map((t, h) => ({ terrain: word(t, 'ba-tile-'), token: tokens[h] || null })),
      roads: Object.fromEntries(see('.map-roads > *').map(r => [at('edge', r), player(r)])),
      buildings: Object.fromEntries(see('.map-buildings > *')
        .map(b => [at('vertex', b), { player: player(b), type: word(b, 'ba-') }])),
      raider: at('hex', document.querySelector('.ba-raider'))
    }
  };
}

/* Everything there is to read: words, tooltips and labels, but not the news, which come and go. */
function read() {
  return [...document.querySelectorAll('.game-screen *, dialog *')]
    .filter(node => !node.closest('#toasts, #live, #float-tip, .map-floats'))
    .flatMap(node => [node.dataset.tip, node.getAttribute('aria-label'), node.children.length ? null : words(node)])
    .filter(Boolean).sort();
}

/* What everyone should get for a roll, read off the map as a person would. Each tile and each building
 * says in its tooltip what it is, and a building touches the tiles whose middle is one side, 60, away. */
function owed(total) {
  const hands = IT.game.state.players.map(() => Object.fromEntries(IT.RESOURCES.map(r => [r, 0])));
  for (const tile of all('.map-tips > *')) {
    const [, res, token] = tile.dataset.tip.match(/pays (\w+) on an? (\d+)/) || [];
    if (+token !== total) continue;
    for (const building of all('.map-buildings > *').filter(b => apart(spot(tile), spot(b)) < 61)) {
      const { tip } = building.dataset, owner = IT.SEATS.findIndex(seat => tip.startsWith(seat.name));
      hands[owner][res] += tip.endsWith('haven') ? 2 : 1;
    }
  }
  return hands;
}

/* Where to click for a place on the map. */
function onMap([kind, id]) {
  const { x, y } = places()[kind][id], m = document.querySelector('#board-map').getScreenCTM();
  return [m.a * x + m.e, m.d * y + m.f];
}

/* Where to click for a button or another control: in the middle, and nothing may lie on top of it there. */
function onControl([q, grey]) {
  const target = all(q).filter(node => node.checkVisibility()).pop();
  if (!target) throw new Error('There is no ' + q);
  if (!grey && target.getAttribute('aria-disabled')) throw new Error(q + ' is greyed out');
  target.scrollIntoView({ block: 'nearest' });
  const { x, y, width, height } = target.getBoundingClientRect(), middle = [x + width / 2, y + height / 2];
  if (!target.contains(document.elementFromPoint(...middle))) throw new Error(q + ' is covered');
  return middle;
}

/* On a small screen many buttons are in a sheet. What to press to get to one of them, and then the button
 * itself. A sheet that is open and does not have it is closed first. */
function wayTo(command) {
  const SHEETS = ['build', 'cards', 'hand', 'log', 'players', 'more'], box = document.querySelector('dialog:last-of-type');
  const shows = (name, where) => all(`[data-do="${name}"]`, where).some(node => node.getClientRects().length);
  if (!document.querySelector('.dock') || shows(command)) return [command];
  if (shows('go:' + command)) return ['go:' + command];
  if (box && !SHEETS.includes(box.getAttribute('aria-labelledby').replace('-title', ''))) return [command];
  const away = box ? ['close'] : [];
  if (shows(command, document.querySelector('.game-screen'))) return [...away, command];
  if (['road', 'outpost', 'haven', 'card'].includes(command)) return [...away, 'build', command];
  return command.startsWith('play:') ? [...away, 'cards', command] : [...away, 'more', 'go:' + command];
}

/* Why is a button greyed out? null if it is not. On the dashboard its tooltip has to know. */
function greyed(command) {
  const [button] = all(`[data-do="${command}"]`);
  return button.getAttribute('aria-disabled') ? (button.dataset.tip || 'greyed out').split('|')[0] : null;
}

/* Words that run into other words, in the topmost dialog or on the whole page. Only the part that shows
 * counts, and of each line the middle half, where the letters are. */
function clashes() {
  const box = document.querySelector('dialog:last-of-type') || document.querySelector('.game-screen'), found = [];
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const parent = node.parentElement, range = new Range();
    if (!node.data.trim() || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || parent.closest('svg, .sr-only, #toasts')) continue;
    range.selectNode(node);
    for (const r of range.getClientRects()) {
      let { left, right, top, bottom } = r;
      [top, bottom] = [top + r.height / 4, bottom - r.height / 4];
      for (let a = parent; a !== box; a = a.parentElement) {
        if (getComputedStyle(a).overflow === 'visible') continue;
        const edge = a.getBoundingClientRect();
        [left, right, top, bottom] = [Math.max(left, edge.left), Math.min(right, edge.right), Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
      }
      if (right > left && bottom > top) found.push({ node, left, right, top, bottom, text: node.data.trim().slice(0, 30) });
    }
  }
  const clash = (a, b) => a.node !== b.node && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  return found.flatMap((a, i) => found.slice(i + 1).filter(b => clash(a, b)).map(b => `${a.text} | ${b.text}`));
}

/* ---- A window with the game ---------------------------------------------------------------------- */

const sum = list => list.reduce((n, m) => n + m, 0);

/* What a player has: 1 point for an outpost, 2 for a haven, 2 for each award, and 1 for each Hidden
 * Cache, unless those are still a secret. */
function points(s, id, secret) {
  const built = Object.values(s.buildings).filter(b => b.player === id).map(b => (b.type === 'haven' ? 2 : 1));
  const awards = [s.longestRoad, s.network].filter(award => award.player === id).map(() => 2);
  const caches = s.players[id].cards.filter(c => c.type === 'cache' && !secret).map(() => 1);
  return sum([...built, ...awards, ...caches]);
}

/* settings: what differs from the usual ones, or null for a first visit that changes nothing.
 * speed: how much of a short wait is left. 1 is real time.
 * The rest describes the device: a small laptop, unless something else is asked for. */
async function open(browser, { settings = {}, speed = 0.02, seed = 1, ...more } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce', ...more });
  const page = await context.newPage(), problems = [];
  page.setDefaultTimeout(20000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', e => problems.push(e.stack));
  await page.addInitScript(prepare, { speed, seed });
  await page.goto(PAGE);
  if (await page.evaluate(() => IT.Dialogs.isOpen())) await page.reload();      // the start menu greets newcomers, and only them
  // Not by writing into localStorage in prepare(): on a page from disk, Chromium now and then loses
  // what is stored if that happens before the page itself is there.
  if (settings) {
    await page.evaluate(settings => {
      for (const key in settings) IT.game.setSetting(key, settings[key]);
      IT.game.newGame();
    }, { offers: false, sound: false, ...settings });
  }

  /* The state of the game. The screen has to show the same, whatever a test is about. */
  async function state() {
    const { state: s, seat, shown } = await page.evaluate(look), over = s.phase === 'over';
    assert.deepEqual(shown, {
      points: points(s, seat),
      hand: s.players[seat].hand,
      dice: s.dice || [5, 2],
      plaques: s.players.map(p => [points(s, p.id, p.id !== seat && !over), S.handSize(p), p.cards.length, p.links]),
      tiles: s.tiles, roads: s.roads, buildings: s.buildings, raider: s.raider
    });
    return s;
  }

  // The game takes two taps in the same place as one if they are as quick as a double tap. A fast computer is quicker than that.
  let last = { x: 0, y: 0, at: 0 };
  async function point(x, y) {
    if (!more.hasTouch) return page.mouse.click(x, y);
    const since = Date.now() - last.at;
    if (since < 380 && Math.hypot(x - last.x, y - last.y) < 30) await page.waitForTimeout(380 - since);
    last = { x, y, at: Date.now() };
    return page.touchscreen.tap(x, y);
  }
  const click = async (q, grey) => point(...await page.evaluate(onControl, [q, grey]));
  async function press(command, grey) {
    const way = await page.evaluate(wayTo, command), last = way.pop();
    for (const step of way) await click(`[data-do="${step}"]`);
    await click(`[data-do="${last}"]`, grey);
  }
  /* On a touch screen the first tap only shows the piece, and the bar asks. */
  const tap = async (kind, id) => point(...await page.evaluate(onMap, [kind, id]));
  async function place(kind, id) {
    const [x, y] = await page.evaluate(onMap, [kind, id]);
    await point(x, y);
    if (!more.hasTouch || !await page.isVisible('.aim')) return;
    const button = await page.evaluate(onControl, ['[data-do="aim:yes"]']);
    if (Math.hypot(button[0] - x, button[1] - y) < 24) await page.waitForTimeout(360);      // or it would be a double tap
    await point(...button);
  }
  /* On a phone the market and the rivals are two tabs of the trade dialog. Turn to the one that is needed. */
  async function half(side) {
    const tab = { give: 'market', take: 'market', 'give.': 'rivals', 'get.': 'rivals' }[side];
    if (tab && await page.evaluate(tab => !!document.querySelector(`#tab-${tab}[aria-selected="false"]`), tab)) await click('#tab-' + tab);
  }
  async function count(side, bundle) {
    await half(side + '.');
    for (const r in bundle) for (let n = bundle[r]; n > 0; n--) await click(`.stepper:has([data-key="${side}.${r}"]) .more`);
  }

  /* Put a situation on the table: a whole state, or a change to the one that lies there. Rivals who
   * were about to move forget about it. They wait for go(), or for my next move. */
  async function stage(what) {
    let s = what;
    if (typeof what === 'function') what(s = await state());
    await page.evaluate(([s, fresh]) => {
      IT.game.hold(true);
      IT.game.held = false;
      IT.game.state = s;
      if (fresh) IT.UI.newBoard(); else IT.UI.update([]);
    }, [s, s === what]);
  }

  /* Load the dice: the next roll shows these two numbers. */
  async function rig(a, b) {
    for (let seed = 1; ; seed++) {
      const rng = { seed }, die = () => 1 + Math.floor(IT.Board.nextRandom(rng) * 6);
      if (die() === a && die() === b) return page.evaluate(seed => { IT.game.state.rng.seed = seed; }, seed);
    }
  }

  return {
    page, problems,
    // look
    state,
    offered: async () => (await page.evaluate(look)).offered,
    text: q => page.evaluate(q => words(all(q)[0] || document.querySelector(q)), q),
    texts: q => page.evaluate(q => all(q).map(words), q),
    title: () => page.evaluate(() => (document.querySelector('dialog') ? words(all('h1, h2')[0]) : null)),
    why: command => page.evaluate(greyed, command),
    read: () => page.evaluate(read),
    clashes: () => page.evaluate(clashes),
    owed: total => page.evaluate(owed, total),
    until: test => page.waitForFunction(`(${test})(IT.game.state)`),
    // act
    press,
    poke: command => press(command, true),        // the same, although it is greyed out
    hover: async command => page.mouse.move(...await page.evaluate(onControl, [`[data-do="${command}"]`, true])),
    place, tap, where: (kind, id) => page.evaluate(onMap, [kind, id]),
    async pick(name, value) {
      await half(name);
      await click(`label:has(input[name="${name}"]${value === undefined ? '' : `[value="${value}"]`})`);
    },
    count,
    key: key => page.keyboard.press(key),
    // set up
    stage, rig,
    go: () => page.evaluate(() => IT.game.hold(false)),
    rival: move => page.evaluate(move => { IT.game.act(move); }, move),
    /* These rivals say yes to an offer, and the others no. Apart from that they all think for themselves. */
    agree: (...yes) => page.evaluate(yes => {
      const { next } = IT.AI;
      IT.AI.next = (s, id) => (!s.proposal || s.proposal.from === id ? next(s, id)
        : { type: 'replyTrade', player: id, accept: yes.includes(id) });
    }, yes),
    close: () => context.close()
  };
}

module.exports = { IT, ENGINE, launch, watched, open, points, path, deal, scene, HOMES };
