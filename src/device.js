/* device.js: the page as an app on a phone.
 *
 *   installing   links the manifest, and makes the offer for the start menu: see offer()
 *   offline      starts sw.js, which keeps the game ready for a start without a network
 *   awake        keeps the screen on while people play together, because a phone that falls asleep
 *                loses its connections
 *
 * Opened from a folder, inside another page or in a private window, some of this is not possible. Then
 * nothing happens, and nobody hears about it.
 */
(function (IT) {
  'use strict';

  const REST = 600000;                  // ten minutes without news, and the screen may go dark after all

  const framed = window !== window.top, onTheWeb = /^https?:$/.test(location.protocol) && !framed;
  const agent = navigator.userAgent;
  /* An iPad says that it is a Mac. But no Mac has a touch screen. */
  const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  const safari = /Version\/[\d.]+.* Safari\//.test(agent);      // Chrome and the others on an iPhone leave the version out

  /* Was it opened from the Home Screen? */
  const isApp = () => navigator.standalone === true ||
    matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches;

  /* Where to keep what a reload must not lose. A tab has a memory of its own. An app from the Home Screen loses
   * that when the phone stops it in the background, but then it has only one window. */
  const memory = () => (isApp() ? localStorage : sessionStorage);

  /* ---- Installing ------------------------------------------------------------------------------ */

  /* Chromium complains about a manifest in a folder, hence not in index.html. With the cookies, because
   * a site that asks people to sign in would refuse it otherwise. */
  if (onTheWeb) {
    const link = document.createElement('link');
    Object.assign(link, { rel: 'manifest', crossOrigin: 'use-credentials', href: 'manifest.webmanifest' });
    document.head.append(link);
  }

  let prompt = null;                    // the browser's own offer. It can be used once
  function offered(event) {
    prompt = event;
    if (IT.game && IT.game.state) IT.UI.update([]);
  }
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); offered(event); });
  addEventListener('appinstalled', () => offered(null));

  /* For the start menu: a button while the browser can install the game, or how to do it on an iPhone. */
  function offer() {
    if (framed || isApp()) return '';
    if (prompt) return IT.Dialogs.parts.button('install', 'Install', 'quiet');
    return apple && safari && onTheWeb ? '<p class="menu-hint">To play it like an app: Share, then Add to Home Screen.</p>' : '';
  }

  function install() {
    const event = prompt;
    offered(null);
    if (event) Promise.resolve(event.prompt()).catch(() => {});
  }

  /* ---- Offline ----------------------------------------------------------------------------------- */

  /* After the page has loaded, so that it has the network for itself until then. */
  if (onTheWeb && isSecureContext && navigator.serviceWorker) {
    const register = () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    if (document.readyState === 'complete') register(); else addEventListener('load', register);
  }

  /* ---- Awake --------------------------------------------------------------------------------------- */

  let wanted = false, lock = null, asking = false, rest = null;

  async function hold() {
    if (!wanted || lock || asking || document.hidden || !navigator.wakeLock) return;
    asking = true;
    try {
      const got = lock = await navigator.wakeLock.request('screen');
      got.addEventListener('release', () => { if (lock === got) lock = null; });      // the browser does it whenever the page is hidden
    } catch (e) { /* low on battery, perhaps */ }
    asking = false;
    if (!wanted) letGo();
  }
  function letGo() {
    wanted = false;
    if (lock) lock.release().catch(() => {});
    lock = null;
  }

  /* Runs after every change to the room or the game. */
  function watch() {
    const room = IT.Room.info(), { state } = IT.game;
    clearTimeout(rest);
    if (!room || room.status === 'failed' || (state.online && state.phase === 'over')) return letGo();
    wanted = true;
    rest = setTimeout(letGo, REST);
    hold();
  }
  document.addEventListener('visibilitychange', hold);

  IT.Device = { isApp, memory, offer, install, watch };
})(globalThis.IT = globalThis.IT || {});
