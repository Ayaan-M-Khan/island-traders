/* app.js: the page as an app on a phone. Installing, starting without a network, updates, sound, and phones that sleep.
 *
 *   node --test tests/browser/app.js
 *   PEER=/some/folder/node_modules/peer node --test tests/browser/app.js      phones that sleep, over direct connections too
 *
 * It needs Playwright with Chromium. Without them every test is skipped, and says so.
 *
 * The pages come from server.js. Where a new version is published, that happens in a copy of the site in the
 * temporary folder. It is served as http://game.localhost/island-traders/, because on plain localhost sw.js
 * shows every change at once, for those who work on the game.
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { create, PUBLIC } = require('../../server.js');
const { launch, missing, watched } = require('./page.js');
const { ENGINE, mortal } = require('./engines.js');

const ROOT = path.join(__dirname, '..', '..');
const sleep = ms => new Promise(done => setTimeout(done, ms));
const browser = launch(), servers = [];

after(async () => {
  const b = await browser;
  if (b.close) await b.close();
  for (const server of servers) { server.close(); if (server.closeAllConnections) server.closeAllConnections(); }
  if (process.env.PEER) setImmediate(() => process.exit());               // a PeerServer cannot be closed
});

const listen = (server, port = 0) => new Promise(done => server.listen(port, '127.0.0.1', () => { servers.push(server); done(server.address().port); }));

/* A test with a browser. Whatever the pages that it opens have to complain about ends up in `problems`. `needs` is something
 * that not every engine has: see engines.js. */
function test(name, play, { noise = false, needs } = {}) {
  it(name, { timeout: 90000 }, async t => {
    const b = await browser;
    if (typeof b === 'string' || missing(needs)) return t.skip(missing(needs) || b);
    const contexts = [], problems = [];
    async function visit(url, options = {}) {
      const context = options.context || await b.newContext(options);
      if (!contexts.includes(context)) contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror', e => problems.push(e.stack));
      // Inside a page of somebody else, Chromium does not let a dialog take the keyboard, and says so.
      // And when the relay no longer knows somebody, that is an answer and not a failure. Firefox has an opinion about
      // the way in which these tests put a page to sleep.
      page.on('console', m => {
        // Firefox also writes down that a page which was reloaded had a connection.
        const text = `${m.text()} ${m.location().url}`;
        if (['error', 'warning'].includes(m.type()) && !/focus-without-user-activation|404 .*\/rooms\/|Synchronous XMLHttpRequest|was interrupted while the page was loading/.test(text)) problems.push(text);
      });
      if (options.before) await page.addInitScript(options.before);
      if (url) await page.goto(url);
      return page;
    }
    try { await watched(name, () => contexts.flatMap(c => c.pages()), () => play({ visit, t })); } finally { await Promise.all(contexts.map(c => Promise.race([c.close(), sleep(5000)]))); }        // one that is still asleep does not answer
    if (!noise) assert.deepEqual(problems, [], 'the console stays empty');
  });
}

/* ---- A site of its own, where a new version can be published ------------------------------------------------ */

async function publishSite(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'island-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  for (const name of [...PUBLIC, 'server.js', 'server']) fs.cpSync(path.join(ROOT, name), path.join(folder, name), { recursive: true });
  const game = require(path.join(folder, 'server.js')).create();
  const site = { asked: [], refuse: () => false, server: null };
  async function open(port) {
    site.server = http.createServer((req, res) => {
      site.asked.push(`${req.method} ${req.url}`);
      if (!req.url.startsWith('/island-traders/') || site.refuse(req.url)) return req.socket.destroy();
      req.url = req.url.slice('/island-traders'.length);
      game.emit('request', req, res);
    });
    return listen(site.server, port);
  }
  const port = await open(0), marked = ['src/config.js', 'src/scenes.js', 'src/main.js'];
  t.after(() => game.close());
  return Object.assign(site, {
    url: `http://game.localhost:${port}/island-traders/`,
    change(name, edit) { const file = path.join(folder, name); fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8'))); },
    /* A new version: it says its number in several files. */
    publish(n, files = marked) {
      for (const name of files) site.change(name, text => `${text.replace(/\n\(globalThis\.parts.*\n$/, '')}\n(globalThis.parts ||= {})['${name}'] = ${n};\n`);
    },
    version: page => page.evaluate(() => [...new Set(Object.values(window.parts))].join(' and ')),
    stop() { site.server.close(); site.server.closeAllConnections(); },
    again: () => open(port)
  });
}

/* The copies that sw.js has, as { name: complete? }. */
const copies = page => page.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async name =>
  [name.split(' ').pop(), (await (await caches.open(name)).keys()).some(({ url }) => url.endsWith('?complete'))]))));
async function until(what, check, most = 15000) {
  for (const end = Date.now() + most; Date.now() < end; await sleep(50)) if (await check()) return;
  assert.fail('waited in vain for ' + what);
}
const hasCopies = (page, wanted) => until('the copies ' + JSON.stringify(wanted), async () => JSON.stringify(await copies(page)) === JSON.stringify(wanted));

/* ---- 1. Installing --------------------------------------------------------------------------------------------- */

describe('the page as an app', () => {
  test('the browser finds everything it needs to install the game', async ({ visit, t }) => {
    const site = await publishSite(t), page = await visit(site.url), cdp = await page.context().newCDPSession(page);
    const { url, errors, data } = await cdp.send('Page.getAppManifest');
    assert.deepEqual([url, errors], [site.url + 'manifest.webmanifest', []]);
    assert.equal(JSON.parse(data).display, 'standalone');
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);      // every test window is one
  }, { needs: 'installing' });

  test('the start menu offers to install the game, as long as that is possible', async ({ visit, t }) => {
    const site = await publishSite(t), page = await visit(site.url), button = page.locator('[data-do="install"]');
    await page.waitForSelector('.menu');
    assert.equal(await button.count(), 0);
    const offer = () => page.evaluate(() => dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt() { window.asked = (window.asked || 0) + 1; } })));
    await offer();
    await button.click();
    assert.deepEqual([await page.evaluate(() => window.asked), await button.count()], [1, 0]);
    await offer();
    assert.equal(await button.count(), 1);
    await page.evaluate(() => dispatchEvent(new Event('appinstalled')));
    assert.equal(await button.count(), 0);
  });

  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
  test('an iPhone is told how, unless the game runs from the Home Screen', async ({ visit, t }) => {
    const site = await publishSite(t), phone = { userAgent: IPHONE, viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true };
    const hint = async options => (await visit(site.url, options)).evaluate(() => document.querySelector('.menu .menu-hint')?.textContent ?? null);
    assert.match(await hint(phone), /Share, then Add to Home Screen/);
    assert.equal(await hint({ ...phone, before: () => { navigator.standalone = true; } }), null);
    assert.equal(await hint({ ...phone, userAgent: IPHONE.replace('Version/26.0', 'CriOS/140.0') }), null);
    assert.equal(await hint({}), null);
  });

  test('from a folder and inside another page nothing of this happens, and nothing goes wrong', async ({ visit, t }) => {
    const site = await publishSite(t), nothing = () => [document.querySelectorAll('link[rel="manifest"]').length, !!IT.game.state, IT.Device.offer()];
    assert.deepEqual(await (await visit(pathToFileURL(path.join(ROOT, 'index.html')).href)).evaluate(nothing), [0, true, '']);
    const around = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!DOCTYPE html><link rel="icon" href="data:,"><iframe src="${site.url}"></iframe>`));
    for (const sandbox of ['', ' sandbox="allow-scripts"']) {
      const port = await listen(around.listening ? http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' })
        .end(`<!DOCTYPE html><link rel="icon" href="data:,"><iframe${sandbox} src="${site.url}"></iframe>`)) : around);
      const page = await visit(`http://127.0.0.1:${port}/`), [, frame] = page.frames();
      await frame.waitForFunction(() => window.IT?.game?.state);
      assert.deepEqual(await frame.evaluate(nothing), [0, true, ''], sandbox);
    }
    await sleep(300);
    assert.ok(!site.asked.some(line => /sw\.js|webmanifest/.test(line)));
  });
});

/* ---- 2. Offline --------------------------------------------------------------------------------------------------- */

describe('without a network, and with a new version', () => {
  test('after one visit the game starts without a network, and says that rooms need one', async ({ visit, t }) => {
    const site = await publishSite(t), page = await visit(site.url);
    await hasCopies(page, { 1: true });
    site.stop();
    // Playwright's WebKit loads nothing at all while it is offline, not even what the service worker has. But the
    // server is gone, so it is enough if the page believes that the network is as well.
    if (ENGINE === 'webkit') await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { value: false }));
    else await page.context().setOffline(true);
    for (const address of ['', 'index.html', '?x=1']) {
      await page.goto(site.url + address);
      await page.waitForFunction(() => IT.game.state);
      assert.ok(await page.evaluate(() => document.fonts.ready && getComputedStyle(document.body).margin === '0px'), 'with its styles');
    }
    await page.evaluate(() => { IT.game.newGame(); IT.Dialogs.open('online'); IT.Room.open('Ayla'); });
    await page.waitForFunction(() => IT.Room.info().status === 'failed', null, { timeout: 1000 });
    assert.match(await page.evaluate(() => IT.Room.info().error), /You seem to be offline/);
  }, { noise: true });

  test('a new version comes with the next start, whole, and never in the middle of a game', async ({ visit, t }) => {
    const site = await publishSite(t);
    site.publish(1);
    const page = await visit(site.url);
    await hasCopies(page, { 1: true });
    await page.reload();
    assert.equal(await site.version(page), '1');
    await sleep(2500);
    assert.deepEqual(await copies(page), { 1: true }, 'nothing new, no new copy');

    site.publish(2);
    await page.reload();
    assert.equal(await site.version(page), '1', 'this start does not wait');
    await hasCopies(page, { 1: true, 2: true });
    assert.equal(await site.version(page), '1', 'and is not interrupted');
    await page.reload();
    assert.equal(await site.version(page), '2');
    await hasCopies(page, { 2: true });

    // Whoever reloads before the new copy is complete waits for it.
    site.publish(3);
    await page.reload();
    await hasCopies(page, { 2: true, 3: false });
    await page.reload();
    assert.equal(await site.version(page), '3');

    // New dates, but the same content. GitHub Pages does that.
    site.change('src/config.js', text => text);
    await page.reload();
    await sleep(2500);
    assert.deepEqual(Object.keys(await copies(page)), ['3']);
  });

  test('an update that breaks off leaves the old version whole, with and without a network', async ({ visit, t }) => {
    const site = await publishSite(t);
    site.publish(1);
    const page = await visit(site.url);
    await hasCopies(page, { 1: true });
    site.publish(2);
    site.refuse = url => url.includes('scenes.js');
    await page.reload();
    await sleep(2500);
    assert.deepEqual([await site.version(page), await copies(page)], ['1', { 1: true }]);

    // Cut off between the two looks: this time there is half a copy.
    site.refuse = () => false;
    await page.reload();
    await hasCopies(page, { 1: true, 2: false });
    site.stop();
    await sleep(2000);
    await page.reload();
    assert.equal(await site.version(page), '1');
    await site.again();
    await page.reload();
    assert.equal(await site.version(page), '2', 'the other half was worth waiting for');
  }, { noise: true });

  test('a site that changes file by file is never taken half', async ({ visit, t }) => {
    const site = await publishSite(t);
    site.publish(1);
    const page = await visit(site.url);
    await hasCopies(page, { 1: true });
    site.publish(2, ['src/config.js']);
    await page.reload();
    await hasCopies(page, { 1: true, 2: false });
    await sleep(700);
    site.publish(2);
    await hasCopies(page, { 1: true, 2: true });
    await page.reload();
    assert.equal(await site.version(page), '2');
  });

  test('what belongs to the rooms goes straight to the server', async ({ visit, t }) => {
    const site = await publishSite(t), page = await visit(site.url);
    await hasCopies(page, { 1: true });
    await page.reload();
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
    const seen = [];
    page.on('response', answer => seen.push([new URL(answer.url()).pathname.split('/island-traders/')[1], answer.fromServiceWorker()]));
    await page.evaluate(async () => {
      await fetch('rooms/health');
      await fetch('rooms/health?copy=1', { method: 'POST' });
      await fetch('index.html', { method: 'HEAD' });
      await fetch('styles.css');
    });
    assert.deepEqual(seen, [['rooms/health', false], ['rooms/health', false], ['index.html', false], ['styles.css', false]]);
    assert.ok(!(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => r.url)))).flat())).some(url => url.includes('rooms')));
  }, { noise: true });

  test('the way out: one word in sw.js, and every browser forgets it', async ({ visit, t }) => {
    const site = await publishSite(t), page = await visit(site.url);
    await hasCopies(page, { 1: true });
    site.change('sw.js', text => text.replace('const OFF = false', 'const OFF = true'));
    await page.reload();
    await until('the end of the service worker', () => page.evaluate(async () => !(await navigator.serviceWorker.getRegistrations()).length && !(await caches.keys()).length));
    await page.reload();
    await page.waitForFunction(() => IT.game.state);
  });

  test('who works on the game at localhost sees every change at once', async ({ visit, t }) => {
    const site = await publishSite(t);
    site.publish(1);
    const page = await visit(site.url.replace('game.localhost', '127.0.0.1'));
    await hasCopies(page, { 1: true });
    site.publish(2);
    await page.reload();
    assert.equal(await site.version(page), '2');
  });
});

/* ---- 3. Sound ----------------------------------------------------------------------------------------------------------- */

describe('sound', () => {
  /* Keeps every AudioContext, and the number of tones and knocks that were started. */
  const listenIn = () => {
    window.made = [];
    window.started = 0;
    const { AudioContext, AudioScheduledSourceNode: { prototype } } = window;
    window.AudioContext = class extends AudioContext { constructor() { super(); made.push(this); } };
    for (const kind of [OscillatorNode, AudioBufferSourceNode]) {
      const { start = prototype.start } = kind.prototype;
      kind.prototype.start = function (...args) { started++; return start.apply(this, args); };
    }
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
  };
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, before: listenIn };
  const PAGE = pathToFileURL(path.join(ROOT, 'index.html')).href;
  const running = page => page.waitForFunction(() => made.length && made.at(-1).state === 'running' && made.at(-1).currentTime > 0);

  test('it begins with the first touch, makes way for music, and is heard with that same touch', async ({ visit }) => {
    const page = await visit(PAGE, phone);
    await page.evaluate(() => IT.Audio.play('turn'));
    assert.deepEqual(await page.evaluate(() => [made.length, started]), [0, 0], 'nothing before that');
    await page.evaluate(() => document.addEventListener('click', () => IT.Audio.play('click'), { once: true }));
    await page.touchscreen.tap(195, 60);
    await running(page);
    await page.waitForFunction(() => started > 0);
    assert.deepEqual(await page.evaluate(() => [made.length, navigator.audioSession.type]), [1, 'ambient']);
    await page.evaluate(() => IT.Audio.setEnabled(false));
    await page.touchscreen.tap(195, 60);
    assert.deepEqual(await page.evaluate(() => [made.length, made[0].state, IT.Audio.isEnabled()]), [1, 'closed', false]);
  }, { needs: 'sound' });

  test('after a phone call it goes on with the next touch, and nothing is made up for', async ({ visit }) => {
    const page = await visit(PAGE, phone);
    await page.touchscreen.tap(195, 60);
    await running(page);
    await sleep(500);                    // the first touch is over
    await page.evaluate(() => made[0].suspend());
    await page.evaluate(() => { for (let i = 0; i < 5; i++) IT.Audio.play('win'); });
    await sleep(800);
    await page.evaluate(() => IT.Audio.resetDebug());
    await page.touchscreen.tap(195, 60);
    await running(page);
    await sleep(600);
    assert.deepEqual(await page.evaluate(() => [made.length, IT.Audio.getDebugInfo().recentSounds.filter(s => s.name === 'win').length]), [1, 0]);

    // It cannot be resumed, or it says that it runs and does not. Either way there is a new one.
    for (const broken of [() => { const c = made.at(-1); c.resume = () => new Promise(() => {}); return c.suspend(); },
      () => Object.defineProperty(made.at(-1), 'currentTime', { value: 5 })]) {
      const before = await page.evaluate(() => made.length);
      await page.evaluate(broken);
      await page.touchscreen.tap(195, 60);
      await page.waitForFunction(n => made.length === n + 1, before);
      await running(page);
    }
    await page.evaluate(() => IT.Audio.play('click', { bypassThrottle: true }));
    assert.ok(await page.evaluate(() => started) > 0);
  }, { needs: 'sound' });

  test('every sound can be heard and none is distorted', async ({ visit }) => {
    const page = await visit(PAGE);
    const loud = await page.evaluate(async () => {
      let context;
      window.AudioContext = function () {
        context = new OfflineAudioContext(1, 44100 * 3, 44100);
        return Object.defineProperties(context, { state: { value: 'running' }, close: { value: async () => {} } });
      };
      const all = {};
      IT.Audio.setVolume('master', 1);
      for (const name in IT.AudioConfig.SOUND_META) {
        IT.Audio.setEnabled(false);
        IT.Audio.setEnabled(true);
        dispatchEvent(new Event('click'));
        IT.Audio.play(name, { bypassThrottle: true });
        all[name] = (await context.startRendering()).getChannelData(0).reduce((most, x) => Math.max(most, Math.abs(x)), 0);
      }
      return { all, errors: IT.Audio.getDebugInfo().errors };
    });
    assert.ok(Object.keys(loud.all).length > 40);
    assert.equal(loud.errors, 0);
    for (const [name, peak] of Object.entries(loud.all)) assert.ok(peak <= 1 && peak > 0.0003, `${name}: ${peak}`);
  });
});

/* ---- 4. Phones that sleep ------------------------------------------------------------------------------------- */

/* Like in net.js, only quicker. A short nap is over before anybody gives up, a long one is not. */
const NET = { beat: 250, quiet: 2500, prove: 400, dial: 4000, knock: 1500 }, SHORT = 1200, LONG = 12000;
const PEER = process.env.PEER;

/* A phone with its own way to the server. While it sleeps its page stands still, and every connection that
 * it had is dead afterwards without a word, which is what happens to phones. (Chromium can freeze a page, but
 * not one that Playwright looks at. So the page waits for an answer that only comes when it is to wake up. In
 * Firefox such a page still hears from others. There each phone is a browser of its own, and all of it stands still.) */
async function phones({ visit, t }, direct) {
  const nights = new Map();              // for each phone, { up, say }
  const beds = http.createServer((req, res) => {
    const night = nights.get(req.url), say = word => { clearTimeout(timer); if (!res.writableEnded) res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' }).end(word); };
    // WebKit waits ten seconds for an answer and then gives up. So the phone is told to sleep on, and asks again at once.
    const timer = setTimeout(say, 4000, 'sleep on');
    night.say = say;
    if (night.up) say('get up');
    night.asleep();
  });
  const dormitory = `http://127.0.0.1:${await listen(beds)}`;
  const game = create({ ...NET, away: 60000, joins: 1000, tables: false }), port = await listen(game);
  let broker = null;
  if (direct) {
    const { PeerServer } = require(PEER);
    // Nobody is called dead here before PeerJS has greeted once, and that is every five seconds.
    broker = (await new Promise(done => PeerServer({ host: '127.0.0.1', port: 0, path: '/', alive_timeout: 7000, expire_timeout: 600, cleanup_out_msgs: 200 }, done))).address().port;
  }

  async function tunnel(to) {
    const pairs = new Set(), dead = new Set();
    const server = net.createServer(near => {
      const far = net.connect(to, '127.0.0.1'), pair = [near, far];
      pairs.add(pair);
      near.on('data', data => { if (!dead.has(pair)) far.write(data); });
      far.on('data', data => { if (!dead.has(pair)) near.write(data); });
      pair.forEach((end, i) => end.on('error', () => {}).on('close', () => { pairs.delete(pair); if (!dead.has(pair)) pair[1 - i].destroy(); }));
    });
    t.after(() => pairs.forEach(pair => pair.forEach(end => end.destroy())));
    return { port: await listen(server), kill: () => pairs.forEach(pair => dead.add(pair)) };
  }

  return async function phone() {
    const ways = [await tunnel(port), ...(direct ? [await tunnel(broker)] : [])];
    const own = ENGINE === 'firefox' && await mortal();
    if (own) t.after(() => own.kill());
    const page = await visit(null, own ? { context: await own.browser.newContext() } : {});
    await page.addInitScript(({ times, broker }) => {
      localStorage.setItem('island-traders-settings', '{"pace":"fast","sound":false}');
      window.locks = [];
      Object.defineProperty(navigator, 'wakeLock', { value: {
        async request() {
          const lock = Object.assign(new EventTarget(), { released: false, async release() { lock.released = true; lock.dispatchEvent(new Event('release')); } });
          locks.push(lock);
          return lock;
        }
      } });
      document.addEventListener('DOMContentLoaded', () => {
        Object.assign(IT.Net.times, times);
        IT.Room.times.away = 1500;
        IT.Net.broker = broker && { host: '127.0.0.1', port: broker, path: '/', secure: false, config: { iceServers: [] } };
      });
    }, { times: NET, broker: direct ? ways[1].port : null });
    if (direct) await page.route('**/rooms/**', route => route.fulfill({ status: 404 }));
    else await page.routeWebSocket(/peerjs/, ws => ws.close());
    await page.goto(`http://127.0.0.1:${ways[0].port}/`);

    const bed = '/' + nights.size, night = { up: true, say() {}, asleep() {} };
    nights.set(bed, night);
    const run = (fn, arg) => page.evaluate(fn, arg);
    return {
      page, run,
      room: () => run(() => IT.Room.info()),
      is: (status, most) => until(status, async () => (await run(() => (IT.Room.info() || {}).status)) === status, most),
      until: (fn, arg, most) => until(String(fn), () => run(fn, arg), most),
      async fallAsleep() {
        if (own) { own.freeze(); return ways.forEach(way => way.kill()); }
        const asleep = new Promise(done => { Object.assign(night, { up: false, asleep: done }); });
        await run(bed => {
          setTimeout(() => {
            for (let word = 'sleep on'; word === 'sleep on';) { const wait = new XMLHttpRequest(); wait.open('GET', bed, false); wait.send(); word = wait.responseText; }
          });
        }, dormitory + bed);
        await asleep;
        ways.forEach(way => way.kill());
      },
      wakeUp() { if (own) return own.thaw(); night.up = true; night.say('get up'); }
    };
  };
}
const same = async (a, b) => assert.equal(await a.run(() => JSON.stringify(IT.game.state.buildings)), await b.run(() => JSON.stringify(IT.game.state.buildings)));

for (const direct of [false, true]) {
  describe(`phones that sleep, ${direct ? 'from browser to browser' : 'through the relay'}`, { skip: direct && !PEER && 'PEER does not say where the peer package is' }, () => {
    const needs = direct ? 'webrtc' : undefined;
    async function room(tools) {
      const phone = await phones(tools, direct), ayla = await phone(), ben = await phone();
      await ayla.run(() => IT.Room.open('Ayla'));
      await ayla.is('lobby');
      const { code } = await ayla.room();
      await ben.run(code => IT.Room.join(code, 'Ben'), code);
      await ben.is('lobby');
      return { phone, ayla, ben, code };
    }
    const here = (p, seat) => p.until(seat => IT.Room.info().seats[seat].connected, seat, 8000);

    test('the host sends the code to a friend, and is back in the same room', async tools => {
      const { phone, ayla, ben, code } = await room(tools);
      for (const nap of [SHORT, LONG]) {
        await ayla.fallAsleep();
        await sleep(nap / 2);
        // Somebody tries the code while nobody is there to open.
        const friend = nap === LONG && await phone();
        if (friend) {
          await friend.run(code => IT.Room.join(code, 'Cleo'), code);
          await friend.until(() => IT.Room.info().asleep || /as soon as they are back/.test(IT.Room.info().error));
        }
        await sleep(nap / 2);
        assert.notEqual((await ben.room()).status, 'failed');
        await ayla.wakeUp();
        await ayla.is('lobby', 3000);
        assert.equal((await ayla.room()).code, code);
        await here(ayla, 1);
        await ben.is('lobby', 8000);
        if (friend) { await friend.is('lobby', 10000); await here(ayla, 2); }
      }
      await ayla.run(() => IT.Room.start());
      await ben.is('playing');
      await same(ayla, ben);
    }, { needs });

    test('the host sleeps in the middle of a game, and it goes on', async tools => {
      const { ayla, ben } = await room(tools);
      await ayla.run(() => IT.Room.start());
      await ben.is('playing');
      await ayla.fallAsleep();
      await sleep(LONG);
      assert.equal((await ben.room()).status, 'reconnecting');
      await ayla.wakeUp();
      await ben.is('playing', 8000);
      await here(ayla, 1);
      await same(ayla, ben);
    }, { needs });

    test('a guest is back in the seat within two seconds, whatever the computer did in the meantime', async tools => {
      const { ayla, ben } = await room(tools);
      await ayla.run(() => IT.Room.start());
      await ben.is('playing');
      for (const nap of [SHORT, LONG]) {
        await ben.fallAsleep();
        await sleep(nap);
        if (nap === LONG) assert.equal((await ayla.room()).seats[1].away, true, 'the computer has taken over');
        const woken = Date.now();
        await ben.wakeUp();
        await ben.until(() => IT.Room.info().status === 'playing' && IT.game.state.players[1].human);
        await ayla.until(() => { const { connected, away } = IT.Room.info().seats[1]; return connected && !away && IT.game.state.players[1].human; });
        assert.ok(Date.now() - woken < 2500, `after ${nap} ms it took ${Date.now() - woken} ms`);
        await same(ayla, ben);
      }
    }, { needs });
  });
}

describe('an online game on a phone', () => {
  test('keeps the screen on, also after a look at another app, and lets go at the end', async tools => {
    const p = await (await phones(tools, false))();
    const locks = () => p.run(() => window.locks.map(lock => !lock.released));
    const look = hidden => p.run(hidden => {
      Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      if (hidden) window.locks.forEach(lock => lock.release());          // the browser does that
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    assert.deepEqual(await locks(), []);
    await p.run(() => IT.Room.open('Ayla'));
    await p.is('lobby');
    await until('the lock', async () => (await locks()).join() === 'true');
    await look(true);
    assert.deepEqual(await locks(), [false]);
    await look(false);
    await until('the lock again', async () => (await locks()).join() === 'false,true');
    await p.run(() => IT.Room.leave());
    await until('the end', async () => (await locks()).join() === 'false,false');
  });

  test('comes back out of the memory of the browser, where pages wait for the way back', async tools => {
    const p = await (await phones(tools, false))();
    await p.run(() => IT.Room.open('Ayla'));
    await p.is('lobby');
    const { code } = await p.room();
    await p.run(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await sleep(300);
    await p.run(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await sleep(300);
    await p.is('lobby', 5000);
    assert.equal((await p.room()).code, code);
  });
});
