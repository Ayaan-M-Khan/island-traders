/* engines.js: Chromium, Firefox and WebKit, made to look alike for the tests. BROWSER says which one it is.
 *
 * Playwright drives all three, but only Chromium has a wire (CDP) to its insides, and the suites use it for fingers,
 * for the edges that a phone keeps for itself, and for keys that are pressed by the clock. Here is how the other
 * two do the same:
 *
 *   a tap             a real one, from Playwright.
 *   a moving finger   events made in the page, in the order and with the capture that browsers have. They are not
 *                     real, so nothing scrolls by itself, and a test about that cannot run there.
 *   the edges         env(safe-area-inset-*) in styles.css becomes a variable, and everything else stays as it is.
 *   a dying browser   its process is killed.
 *
 * What an engine cannot do at all stands in MISSING, with the reason. A test that needs it is not run there.
 * tools/browser-tests.js counts and names every one of them, and never as passed.
 */
'use strict';

const { execSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const ENGINE = process.env.BROWSER || 'chromium';
const MISSING = {
  firefox: {
    scrolling: 'a test cannot scroll with a finger here, because Playwright has no moving finger for Firefox',
    installing: 'only Chromium tells a test if a page can be installed',
    moments: 'this is about tenths of a second, and Playwright reaches Firefox later than that',
    sound: 'Firefox starts no sound on a computer without a sound card, such as the ones of GitHub'
  },
  webkit: {
    offline: 'the WebKit that Playwright brings still reaches this computer when a test takes away its network before the first call',
    webrtc: 'the WebKit that Playwright brings has no WebRTC. Safari has',
    scrolling: 'a test cannot scroll with a finger here, because Playwright has no moving finger for WebKit',
    installing: 'only Chromium tells a test if a page can be installed'
  }
};
/* Why a test that needs this does not run in this engine, or null if it does. */
const missing = what => { const why = what && (MISSING[ENGINE] || {})[what]; return why ? `not run on ${ENGINE}: ${why}` : null; };

/* How many windows of one suite may play at the same time. In Firefox only one of them has the keyboard, and in the
 * others Tab and Enter do nothing. */
const together = many => (ENGINE === 'firefox' ? 1 : ENGINE === 'webkit' ? Math.min(2, many) : many);

/* Playwright's WebKit draws without a graphics card, and takes about three times as long for the same game. What it has to
 * show stays the same, only the patience grows. */
const PATIENCE = ENGINE === 'webkit' ? 3 : 1;

/* ---- Starting one --------------------------------------------------------------------------------- */

/* Playwright is not part of the game. It may be installed here, on NODE_PATH, or globally. */
function findPlaywright() {
  const globally = () => join(execSync('npm root -g', { stdio: 'pipe' }).toString().trim(), 'playwright');
  for (const where of [() => 'playwright', globally]) {
    try { return require(where()); } catch (e) { /* look in the next place */ }
  }
  return null;
}

/* Two pages on one computer may talk to each other, pages that are not in front do not slow down, and a test
 * may read the clipboard and hear the sound. */
const FIREFOX = {
  'media.peerconnection.ice.loopback': true, 'media.peerconnection.ice.obfuscate_host_addresses': false, 'dom.min_background_timeout_value': 4,
  'dom.timeout.enable_budget_timer_throttling': false, 'dom.events.testing.asyncClipboard': true,
  'media.autoplay.default': 0             // a tap from Playwright is no gesture for Firefox, and so it allows no sound
};
const options = ENGINE === 'firefox' ? { firefoxUserPrefs: FIREFOX } : {};

/* A browser, or a sentence that says why there is none. Where the tests have to run, NEED_BROWSER makes a missing
 * browser a failure. */
async function launch() {
  const playwright = findPlaywright(), no = why => { if (process.env.NEED_BROWSER) throw new Error(why); return why; };
  if (!playwright) return no('Playwright is not installed. Get it with: npm install -g playwright');
  try {
    return adapt(await playwright[ENGINE].launch(options));
  } catch (e) {
    if (!/Executable doesn't exist/.test(e.message)) throw e;
    return no('Playwright has no browser yet. Get one with: npx playwright install ' + ENGINE);
  }
}
/* A browser of its own, which can die, and stand still like a phone that is asleep. */
async function mortal() {
  const playwright = findPlaywright(), server = await playwright[ENGINE].launchServer(options), signal = name => process.kill(-server.process().pid, name);
  return { browser: adapt(await playwright[ENGINE].connect(server.wsEndpoint())), kill: () => server.kill(), freeze: () => signal('SIGSTOP'), thaw: () => signal('SIGCONT') };
}

/* ---- Making them alike -------------------------------------------------------------------------------- */

const pause = ms => new Promise(done => setTimeout(done, ms));
/* Two frames later the page has dealt with whatever came in. A page that is just leaving does not answer. */
const settle = page => Promise.race([page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))).catch(() => {}), pause(1000)]);

function adapt(browser) {
  if (ENGINE === 'chromium') return browser;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ isMobile, permissions, ...options } = {}) => {
    // Firefox has no mobile mode, and each has its own idea of who may read the clipboard.
    if (ENGINE === 'webkit') Object.assign(options, { isMobile }, permissions && { permissions: permissions.filter(p => p !== 'clipboard-write') });
    const context = await newContext(options), newPage = context.newPage.bind(context);
    context.newPage = async () => patient(await newPage());
    context.newCDPSession = async page => wire(page);
    return context;
  };
  return browser;
}

/* Both say that a window has its new size before the page knows. And Firefox answers before the page has
 * heard of a key or a click. */
function patient(page) {
  const wait = (object, names) => {
    for (const name of names) {
      const act = object[name].bind(object);
      object[name] = async (...args) => { const result = await act(...args); await settle(page); return result; };
    }
  };
  wait(page, ['setViewportSize']);
  if (ENGINE !== 'firefox') return page;
  wait(page, ['click', 'dblclick', 'tap', 'hover']);
  wait(page.mouse, ['click', 'move', 'down', 'up']);
  wait(page.keyboard, ['press', 'down', 'up', 'type']);
  wait(page.touchscreen, ['tap']);
  return page;
}

/* ---- The wire --------------------------------------------------------------------------------------------- */

/* What the suites send along Chromium's wire, done in another way. */
function wire(page) {
  let held = [], waiting = null;
  const inPage = (type, now, timestamp) => page.evaluate(finger, [type, held, now, timestamp]);
  const does = {
    async 'Input.dispatchKeyEvent'({ type, key }) { await page.keyboard[type === 'keyUp' ? 'up' : 'down'](key); },
    /* A finger that comes down and leaves again is a tap, and for that there is a real one. So nothing happens
     * before it is clear what the finger will do. A test that holds it still has to say so with a touchMove. */
    async 'Input.dispatchTouchEvent'({ type, touchPoints = [], timestamp }) {
      const now = touchPoints.map((p, i) => ({ id: p.id || i, x: p.x, y: p.y })), first = waiting;
      waiting = null;
      if (type === 'touchStart' && !held.length && now.length === 1) waiting = { now, timestamp };
      else if (type === 'touchEnd' && first) { held = []; return page.touchscreen.tap(first.now[0].x, first.now[0].y); }
      else {
        if (first) { held = []; await inPage('touchStart', first.now, first.timestamp); held = first.now; }
        await inPage(type, now, timestamp);
      }
      held = now;
    },
    async 'Emulation.setSafeAreaInsetsOverride'({ insets }) {
      const text = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8').replace(/env\(safe-area-inset-/g, 'var(--test-inset-');
      await page.evaluate(([text, insets]) => {
        if (!document.querySelector('#test-styles')) {
          const style = Object.assign(document.createElement('style'), { id: 'test-styles', textContent: text }), link = document.querySelector('link[rel="stylesheet"]');
          link.after(style);
          link.disabled = true;
        }
        for (const side of ['top', 'right', 'bottom', 'left']) document.documentElement.style.setProperty('--test-inset-' + side, (insets[side] || 0) + 'px');
      }, [text, insets]);
      await settle(page);
    }
  };
  return {
    send(what, details) {
      if (!does[what]) throw new Error(`${ENGINE} cannot do ${what}`);
      return does[what](details);
    }
  };
}

/* Runs in the page: fingers that come down, move and leave. First come the pointer events and then the touch events,
 * as in every browser. A touch stays with the element where it began, and a pointer as well, unless the page
 * sends it to another one with setPointerCapture(). */
function finger([type, before, now, timestamp]) {
  if (!window.fingers) {
    window.fingers = new Map();
    const { setPointerCapture: set, hasPointerCapture: has, releasePointerCapture: release } = Element.prototype, mine = id => fingers.get(id - 10);
    Object.assign(Element.prototype, {
      setPointerCapture(id) { if (mine(id)) mine(id).pointer = this; else set.call(this, id); },
      hasPointerCapture(id) { return mine(id) ? mine(id).pointer === this : has.call(this, id); },
      releasePointerCapture(id) { if (mine(id)) mine(id).pointer = null; else release.call(this, id); }
    });
  }
  const at = ({ x, y }) => document.elementFromPoint(x, y) || document.documentElement;
  const send = (node, event) => {
    if (timestamp) Object.defineProperty(event, 'timeStamp', { value: timestamp * 1000 - performance.timeOrigin });
    node.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  const usual = { bubbles: true, cancelable: true, composed: true };
  const point = (name, f) => send(f.pointer && f.pointer.isConnected ? f.pointer : at(f), new PointerEvent(name, {
    ...usual, pointerId: f.id + 10, pointerType: 'touch', isPrimary: f.first, clientX: f.x, clientY: f.y,
    button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' || name === 'pointercancel' ? 0 : 1
  }));
  const touch = (name, changed) => {
    const list = of => of.map(f => ({ identifier: f.id, target: f.node, clientX: f.x, clientY: f.y }));
    const all = [...fingers.values()].filter(f => !f.gone), same = all.filter(f => f.node === changed.node);
    return send(changed.node, Object.assign(new Event(name, usual), { touches: list(all), targetTouches: list(same), changedTouches: list([changed]) }));
  };
  /* A slider goes along with the finger. That is the browser's own work, so it has to be done here. */
  const pull = (f, name) => {
    const { node } = f;
    if (!node.matches('input[type="range"]')) return;
    const { left, width } = node.getBoundingClientRect(), [low, high, step] = [node.min || 0, node.max || 100, node.step || 1].map(Number), THUMB = 28;
    if (name === 'input') node.value = low + Math.round(Math.max(0, Math.min(1, (f.x - left - THUMB / 2) / (width - THUMB))) * (high - low) / step) * step;
    send(node, new Event(name, { bubbles: true }));
  };

  for (const p of now) {
    const f = fingers.get(p.id);
    if (!f) {
      const node = at(p), fresh = { ...p, node, pointer: node, first: !fingers.size, from: p, far: false, quiet: false };
      for (const other of fingers.values()) other.far = fresh.far = true;      // more than one finger make no click
      fingers.set(p.id, fresh);
      point('pointerdown', fresh);
      fresh.quiet = !touch('touchstart', fresh);
      pull(fresh, 'input');
    } else if (type === 'touchMove') {
      Object.assign(f, { x: p.x, y: p.y });
      if (Math.hypot(p.x - f.from.x, p.y - f.from.y) > 10) f.far = true;
      point('pointermove', f);
      if (touch('touchmove', f)) pull(f, 'input');
    }
  }
  for (const { id } of before) {
    if (now.some(p => p.id === id)) continue;
    const f = fingers.get(id), cancel = type === 'touchCancel';
    point(cancel ? 'pointercancel' : 'pointerup', f);
    f.gone = true;
    const click = touch(cancel ? 'touchcancel' : 'touchend', f);
    fingers.delete(id);
    pull(f, 'change');
    if (click && !cancel && !f.far && !f.quiet) send(at(f), new PointerEvent('click', { ...usual, pointerId: id + 10, pointerType: 'touch', clientX: f.x, clientY: f.y, detail: 1 }));
  }
}

module.exports = { ENGINE, launch, mortal, missing, together, PATIENCE };
